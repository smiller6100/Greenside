#!/usr/bin/env python3
"""Greens and tee boxes as CANDIDATES from free public aerial photographs, by a small image network trained here on courses OpenStreetMap has whole.

  aerial_net.py fetch      <osm folder with us-xx areas> <work> --split split.json --part train|val|test     the photographs, one request at a time
  aerial_net.py train      <osm> <work> --split split.json [--minutes 40]        goes on from its last checkpoint; takes photographs as they arrive
  aerial_net.py candidates <osm> <work> --split split.json --part val|test       <work>/cand/<id>.json: greens, tees, fairways with their scores
  aerial_net.py score      <osm> <work> --split split.json --part val|test       found, spare and centre error against OpenStreetMap

split.json: {"train": [{"id", "st"}], "val": [...], "test": [...]}, drawn by lot before training, the parts at least 5 km apart.
Measured once on 12 Wisconsin courses it had never seen (18 holes each, limits set on 8 others, 51 training courses, 54 minutes on two processor cores):
greens 96% found with 1.5 candidates for each, centre 2 yards off; tee boxes 86% with 2.9 for each. Given only these and the club's printed card, the
course solver put 176 of 216 holes on the right green (81%; with OpenStreetMap's own shapes 98%); all 49 holes it called sure were right. Three courses
came out badly (3, 5 and 11 of 18), so a person must still look. The outline of the course has to be known. aerial.py found 12% of greens (on another test).
The photographs are the same as in aerial.py (NAIP, red, green, blue, near infrared), read at 1.2 m; its fetch and its label pictures are used. They stay in
<work>, never in the repository. The network sees the photograph only: colours measured against the rest of the same photograph, turned, mirrored, stretched
and recoloured at random while it learns. It answers per 1.2 m with green, tee, fairway, sand and water, and with a hill on every green and tee centre;
the tops of the hills are the candidates. Limits are set on the val courses. The output is for the course solver and a person, never for golfers.
"""
import argparse, copy, json, math, sys, time
from pathlib import Path
import cv2, numpy as np, torch, torch.nn as nn, torch.nn.functional as F
from scipy.optimize import linear_sum_assignment
sys.path.insert(0, str(Path(__file__).resolve().parent))
import aerial
aerial.RES = RES = 1.2
YD, CROP, BATCH, STEP = 1.09361, 512, 4, 32
AREA = ["green", "tee", "fairway", "bunker", "water"]; HEAT = {"green": 3.2, "tee": 2.0}      # the hill's half width, in pixels
LIMITS = {"green": [.04, 16], "tee": [.05, 7], "fairway": .5}      # what is written down: least score, and yards between two candidates
COUNT, HOLES = {"green": .08, "tee": .12}, 18                         # what `score` counts as a candidate; holes on the card
USE = {"green": (1, .8, 30), "tee": (2, .5, 200)}                    # what the solver gets ("use"): at least .8 of the score of the 18th best green, .5 of that of the 36th best tee
torch.set_num_threads(2); cv2.setNumThreads(1)


# ---------------------------------------------------------------- the ground: photograph, label pictures, centres
def mid(r):
    p = np.asarray(r, float); q = p - p[0]; a, b = q[:-1], q[1:]; c = a[:, 0] * b[:, 1] - b[:, 0] * a[:, 1]; s = c.sum()
    return p[:-1].mean(0) if abs(s) < 1e-9 else p[0] + ((a + b) * c[:, None]).sum(0) / (3 * s)


def course(g, work):
    """Everything the network needs of one course, kept beside the photograph."""
    keep = work / "ready" / f"{g.id}.npz"
    if keep.exists(): z = np.load(keep); return {k: z[k] for k in z.files}
    f = aerial.Frame.open(work / "naip" / f"{g.id}.tif"); inside, lab, _ = aerial.truth(g, f); bits = np.zeros(f.hw, np.uint8)
    for i, k in enumerate(AREA):
        m = np.zeros(f.hw, np.uint8)
        for kind, o, n in g.drawn:
            if kind == k: f.paint((o, n), m)
        bits |= (m > 0).astype(np.uint8) << i
    use = (inside & (lab != aerial.SKIP)).astype(np.uint8); img = f.img[:4]; med = np.percentile(img[:, inside], (50, 10, 90), axis=1)
    c = {k: np.array([mid(f.px(o[0])) for kind, o, _ in g.drawn if kind == k]).reshape(-1, 2) for k in HEAT}
    d = dict(img=img, bits=bits, use=use, inside=inside.astype(np.uint8), med=med.astype(np.float32), green=c["green"], tee=c["tee"])
    keep.parent.mkdir(exist_ok=True); np.savez_compressed(keep, **d); return d


def look(img, med, rng=None):
    """Four bands against the photograph's own middle and spread, and two plant indexes."""
    x = (img.astype(np.float32) - med[0][:, None, None]) / np.maximum(12, med[2] - med[1])[:, None, None]; b = img.astype(np.float32) + 1
    v = np.stack([(b[3] - b[0]) / (b[3] + b[0]), (b[1] - b[0]) / (b[1] + b[0]) * 3]); v -= np.stack([(med[0][3] - med[0][0]) / (med[0][3] + med[0][0] + 2), (med[0][1] - med[0][0]) / (med[0][1] + med[0][0] + 2) * 3])[:, None, None]
    x = np.concatenate([x, v * 2])
    if rng is not None:
        x = x * rng.uniform(.7, 1.35) * rng.uniform(.8, 1.25, (6, 1, 1)).astype(np.float32) + (rng.normal(0, .15) + rng.normal(0, .15, (6, 1, 1))).astype(np.float32)
        if rng.random() < .3: x += rng.normal(0, rng.uniform(.02, .12), x.shape).astype(np.float32)
        if rng.random() < .15: x[rng.integers(0, 6)] = 0
        if rng.random() < .25: x = np.stack([cv2.GaussianBlur(a, (0, 0), rng.uniform(.4, 1.1)) for a in x])
    return np.clip(x, -4, 4).astype(np.float32)


def sample(c, rng):
    """One window of a course, turned, mirrored and stretched, with its answers."""
    h, w = c["use"].shape
    if rng.random() < .6 and len(c["green"]): k = "tee" if rng.random() < .3 and len(c["tee"]) else "green"; p = c[k][rng.integers(len(c[k]))] + rng.uniform(-200, 200, 2)
    else: ys, xs = c["yx"]; i = rng.integers(len(ys)); p = np.array([xs[i], ys[i]], float)
    a, s, m = rng.uniform(0, 2 * math.pi), math.exp(rng.uniform(-.2, .2)), rng.choice([-1, 1]); A = s * np.array([[math.cos(a) * m, -math.sin(a)], [math.sin(a) * m, math.cos(a)]]); M = np.hstack([A, (np.array([CROP / 2, CROP / 2]) - A @ p)[:, None]])
    img = np.stack([cv2.warpAffine(b, M, (CROP, CROP), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REFLECT) for b in c["img"]])
    bits, use = (cv2.warpAffine(c[k], M, (CROP, CROP), flags=cv2.INTER_NEAREST, borderValue=0) for k in ("bits", "use")); hills = np.zeros((2, CROP, CROP), np.float32)
    for i, (k, sg) in enumerate(HEAT.items()):
        for q in c[k] @ A.T + M[:, 2]:
            x, y, r = q[0], q[1], int(sg * s * 4) + 1; x0, x1, y0, y1 = max(0, int(x) - r), min(CROP, int(x) + r + 2), max(0, int(y) - r), min(CROP, int(y) + r + 2)
            if x0 < x1 and y0 < y1: yy, xx = np.mgrid[y0:y1, x0:x1]; hills[i, y0:y1, x0:x1] = np.maximum(hills[i, y0:y1, x0:x1], np.exp(-((xx - x) ** 2 + (yy - y) ** 2) / (2 * (sg * s) ** 2)))
    return look(img, c["med"], rng), np.concatenate([np.stack([(bits >> i) & 1 for i in range(5)]).astype(np.float32), hills]), use.astype(np.float32)


# ---------------------------------------------------------------- the network
class Block(nn.Module):
    def __init__(s, a, b): super().__init__(); s.f = nn.Sequential(nn.Conv2d(a, b, 3, padding=1, bias=False), nn.BatchNorm2d(b), nn.SiLU(), nn.Conv2d(b, b, 3, padding=1, bias=False), nn.BatchNorm2d(b)); s.j = nn.Conv2d(a, b, 1) if a != b else nn.Identity()
    def forward(s, x): return F.silu(s.f(x) + s.j(x))


class Net(nn.Module):
    """A U-shaped network that works at 2.4 m and answers at 1.2 m; it sees about 300 m round each place."""
    def __init__(s, W=(40, 64, 96, 144, 192)):
        super().__init__(); s.stem = nn.Sequential(nn.PixelUnshuffle(2), nn.Conv2d(24, W[0], 3, padding=1)); s.down = nn.ModuleList([Block(W[0] if i == 0 else W[i - 1], w) for i, w in enumerate(W)]); s.deep = Block(W[-1], W[-1])
        s.up = nn.ModuleList([Block(W[i + 1] + W[i], W[i]) for i in range(len(W) - 1)]); s.out = nn.Conv2d(W[0], 7 * 4, 3, padding=1); s.out.bias.data.fill_(-3.)
    def forward(s, x):
        x, keep = s.stem(x), []
        for i, d in enumerate(s.down): x = d(x if i == 0 else F.max_pool2d(x, 2)); keep.append(x)
        x = s.deep(x)
        for i in range(len(s.up) - 1, -1, -1): x = s.up[i](torch.cat([F.interpolate(x, scale_factor=2, mode="nearest"), keep[i]], 1))
        return F.pixel_shuffle(s.out(x), 2)


def loss(o, y, use):
    o = o.float(); u = use[:, None]; a, t = o[:, :5], y[:, :5]; pw = torch.tensor([6., 8., 1.5, 4., 2.]).view(1, 5, 1, 1)
    bce = (F.binary_cross_entropy_with_logits(a, t, pos_weight=pw, reduction="none") * u).sum((0, 2, 3)) / u.sum().clamp(min=1); p = torch.sigmoid(a) * u; dice = 1 - (2 * (p * t).sum((0, 2, 3)) + 50) / ((p + t * u).sum((0, 2, 3)) + 50)
    h, z = o[:, 5:], y[:, 5:]; q = torch.sigmoid(h).clamp(1e-5, 1 - 1e-5); top = (z > .9).float(); f = -(top * (1 - q) ** 2 * torch.log(q) + (1 - top) * (1 - z) ** 4 * q ** 2 * torch.log(1 - q)) * u
    heat = f.sum((0, 2, 3)) / (top * u).sum((0, 2, 3)).clamp(min=20)
    return (bce * torch.tensor([2., 2., .7, 1., .4])).sum() + (dice * torch.tensor([1., 1., .5, .6, .2])).sum() + (heat * torch.tensor([1., 1.2])).sum() * .5, (bce.detach(), dice.detach(), heat.detach())


def grounds(osm, part):
    out = {}
    for st in sorted({c["st"] for c in part}): out.update({g.id: g for g in aerial.grounds(Path(osm) / f"us-{st}", [c["id"] for c in part if c["st"] == st])})
    return [out[c["id"]] for c in part]


def train(gs, work, minutes, lr=2.5e-3):
    rng = np.random.default_rng(); C, ck = {}, work / "net.pt"; net = Net().to(memory_format=torch.channels_last); slow = copy.deepcopy(net).eval(); opt = torch.optim.AdamW(net.parameters(), lr, weight_decay=.02, betas=(.9, .98)); n = 0; spent = 0.
    if ck.exists(): s = torch.load(ck); net.load_state_dict(s["net"]); slow.load_state_dict(s["slow"]); opt.load_state_dict(s["opt"]); n, spent = s["n"], s["spent"]
    def more():
        for g in gs:
            if g.id not in C and (work / "naip" / f"{g.id}.json").exists(): c = course(g, work); c["yx"] = np.nonzero(c["use"][::4, ::4]); c["yx"] = tuple(a * 4 for a in c["yx"]); C[g.id] = c
    more(); t0, was, seen = time.time(), spent, []; print(f"from step {n}, {len(C)} courses", flush=True)
    while spent < minutes * 60:
        u = spent / (minutes * 60); now = lr * min(1, (n + 1) / 100) * (.5 + .5 * math.cos(math.pi * u) if u > 0 else 1) + 1e-5
        for g in opt.param_groups: g["lr"] = now
        k = list(C); X, Y, U = zip(*(sample(C[k[rng.integers(len(k))]], rng) for _ in range(BATCH))); X, Y, U = (torch.from_numpy(np.stack(a)) for a in (X, Y, U))
        with torch.autocast("cpu", torch.bfloat16): o = net(X.contiguous(memory_format=torch.channels_last))
        l, parts = loss(o, Y, U); opt.zero_grad(); l.backward(); nn.utils.clip_grad_norm_(net.parameters(), 2.); opt.step(); n += 1; d = min(.998, 1 - 1 / (n / 5 + 1))
        with torch.no_grad():
            for a, b in zip(slow.state_dict().values(), net.state_dict().values()): a.lerp_(b, 1 - d) if a.is_floating_point() else a.copy_(b)
        spent = was + time.time() - t0; seen.append([l.item()] + [float(v) for p in parts for v in p])
        if n % 50 == 0: m = np.mean(seen, 0); seen = []; print(f"{time.strftime('%H:%M')} step {n} {spent / 60:.1f} min, {len(C)} courses, lr {now:.1e}, loss {m[0]:.3f}, dice loss green {m[6]:.2f} tee {m[7]:.2f} fairway {m[8]:.2f} sand {m[9]:.2f}, hills {m[11]:.2f} {m[12]:.2f}", flush=True)
        if n % 200 == 0 or spent >= minutes * 60: torch.save(dict(net=net.state_dict(), slow=slow.state_dict(), opt=opt.state_dict(), n=n, spent=spent, courses=sorted(C)), ck.with_suffix(".tmp")); ck.with_suffix(".tmp").replace(ck); more()


# ---------------------------------------------------------------- candidates
@torch.no_grad()
def answer(net, c, turns=8):
    x = look(c["img"], c["med"]); H, W = x.shape[1:]; h, w = (math.ceil((v + 32) / STEP) * STEP for v in (H, W)); s = max(h, w); x = np.pad(x, ((0, 0), (0, h - H), (0, w - W)), mode="reflect" if h - H < H and w - W < W else "edge"); x = torch.from_numpy(x)[None]; out = 0
    for t in range(turns):
        y = torch.rot90(x, t % 4, (2, 3)); y = y.flip(3) if t > 3 else y
        with torch.autocast("cpu", torch.bfloat16): o = net(y.contiguous(memory_format=torch.channels_last))
        o = torch.sigmoid(o.float()); o = o.flip(3) if t > 3 else o; out = out + torch.rot90(o, -(t % 4), (2, 3))
    return (out[0, :, :H, :W] / turns).numpy()


def peaks(P, kind, inside, least, apart_yd):
    """Tops of the hills, the highest first, none within apart_yd of a higher one; each centre moved to the middle of the area the network paints there."""
    i = list(HEAT).index(kind); hill = cv2.GaussianBlur(P[5 + i], (0, 0), 1.2 if kind == "green" else .8); area = P[AREA.index(kind)]; v = hill * .5 + .5 * np.sqrt(np.maximum(hill * cv2.GaussianBlur(area, (0, 0), 2 if kind == "green" else 1), 0))
    v = v * (cv2.dilate(inside, np.ones((17, 17), np.uint8)) > 0); top = (v >= cv2.dilate(v, np.ones((5, 5), np.uint8))) & (v > least); ys, xs = np.nonzero(top); out = []; r = 9 if kind == "green" else 4
    for j in np.argsort(-v[ys, xs]):
        y, x = ys[j], xs[j]
        if any(math.hypot(x - q[3], y - q[4]) * RES * YD < apart_yd for q in out): continue
        y0, x0 = max(0, y - r), max(0, x - r); w = (area[y0:y + r + 1, x0:x + r + 1] ** 2) * v[y0:y + r + 1, x0:x + r + 1] ** .5 + 1e-9; yy, xx = np.mgrid[y0:y0 + w.shape[0], x0:x0 + w.shape[1]]
        out.append((float((w * xx).sum() / w.sum()), float((w * yy).sum() / w.sum()), float(v[y, x]), x, y))
    return out


def candidates(g, work, net, LIM):
    c = course(g, work); f = aerial.Frame.open(work / "naip" / f"{g.id}.tif"); keep = work / "prob" / f"{g.id}.npy"
    P = answer(net, c); keep.parent.mkdir(exist_ok=True); np.save(keep, (P * 255).astype(np.uint8)); return write(g, work, c, f, P, LIM)


def write(g, work, c, f, P, LIM):
    out = {"id": g.id, "limits": LIM}
    for k in HEAT:
        q = peaks(P, k, c["inside"], *LIM[k]); ll = f.ll([a[:2] for a in q]) if q else []; out[k + "s"] = [{"id": f"{k[0]}{i}", "c": [b, a], "score": round(s[2], 3), "px": [round(s[0], 1), round(s[1], 1)]} for i, ((a, b), s) in enumerate(zip(ll, q))]
    out["use"] = {k + "s": [q["id"] for q in out[k + "s"] if q["score"] >= part * out[k + "s"][min(n * HOLES, len(out[k + "s"])) - 1]["score"]][:most] for k, (n, part, most) in USE.items()}
    m = ((cv2.GaussianBlur(P[AREA.index("fairway")], (0, 0), 1.5) > LIM["fairway"]) & (c["inside"] > 0)).astype(np.uint8); m = cv2.morphologyEx(m, cv2.MORPH_OPEN, np.ones((5, 5), np.uint8)); out["fairways"] = []
    for r in cv2.findContours(m, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)[0]:
        if cv2.contourArea(r) * RES ** 2 > 500: r = cv2.approxPolyDP(r, 1.2, True)[:, 0]; out["fairways"].append([[b, a] for a, b in f.ll(np.vstack([r, r[:1]]))])
    (work / "cand").mkdir(exist_ok=True); (work / "cand" / f"{g.id}.json").write_text(json.dumps(out)); return out


def score(c, out, kind, yd=15):
    t, q = c[kind], np.array([a["px"] for a in out[kind + "s"] if a["score"] >= COUNT[kind]], float).reshape(-1, 2); h, w = c["inside"].shape
    if not len(t) or not len(q): return dict(true=len(t), cand=len(q), found=0, off=[])
    d = np.hypot(*(t[:, None] - q[None]).transpose(2, 0, 1)) * RES * YD; a, b = linear_sum_assignment(np.where(d <= yd, d, 1e4)); ok = d[a, b] <= yd
    return dict(true=len(t), cand=len(q), found=int(ok.sum()), off=[round(float(v), 1) for v in d[a, b][ok]])


def main():
    a = argparse.ArgumentParser(); a.add_argument("do", choices=["fetch", "train", "candidates", "score"]); a.add_argument("osm"); a.add_argument("work", type=Path); a.add_argument("--split", type=Path, required=True); a.add_argument("--part", default="train"); a.add_argument("--minutes", type=float, default=40); a.add_argument("--limits", type=json.loads, default=LIMITS); o = a.parse_args()
    gs = grounds(o.osm, json.loads(o.split.read_text())[o.part])
    if o.do == "fetch":
        for g in gs: print(json.dumps(aerial.fetch(g, o.work)), flush=True)
        return
    if o.do == "train": return train(gs, o.work, o.minutes)
    if o.do == "candidates": net = Net(); net.load_state_dict(torch.load(o.work / "net.pt")["slow"]); net = net.to(memory_format=torch.channels_last).eval()
    T = {k: dict(true=0, cand=0, found=0, off=[]) for k in HEAT}
    for g in gs:
        if not (o.work / "naip" / f"{g.id}.json").exists(): print("no photograph", g.id); continue
        t0 = time.time(); out = candidates(g, o.work, net, o.limits) if o.do == "candidates" else json.loads((o.work / "cand" / f"{g.id}.json").read_text()); c = course(g, o.work); row = {k: score(c, out, k) for k in HEAT}
        for k in HEAT:
            for n in T[k]: T[k][n] += row[k][n]
        print(g.id, g.name, {k: f"{r['found']}/{r['true']} of {r['cand']}" for k, r in row.items()}, f"{time.time() - t0:.0f} s", flush=True)
    for k, r in T.items():
        if r["true"]: off = r["off"] or [0]; print(f"{k}: found {r['found']}/{r['true']} = {100 * r['found'] / r['true']:.1f}%, candidates per true one {r['cand'] / r['true']:.2f}, centre off median {np.median(off):.1f}, 90% {np.percentile(off, 90):.1f} yd")


if __name__ == "__main__": sys.exit(main())
