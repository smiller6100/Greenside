"""A scorecard as a grid: every box read by two engines that share nothing, then settled by the card's own arithmetic. Used by card_read.py.

  T   Tesseract: the page as a block, the page as scattered words, and every box cut out by itself
  R   RapidOCR (PP-OCR on onnxruntime, models inside the package, nothing is sent anywhere): the page, and every box cut out by itself
  A   the document's own words (PDF, web page): exact digits; what can be wrong is only which box they stand in

A value is "high" only when all of this is so, otherwise it is "low" and says why:
  the holes are numbered on the card, and each nine's numbers were read where the columns are;  the row's own arithmetic, printed on the card, comes out (its
  total; or each stroke index once);  and two of A, T, R read the same, or only one of the readings of a box makes that arithmetic true.
Nothing is worked out from a total: a value no engine read stays null.
"""
import itertools, re, statistics as st
from collections import Counter, defaultdict
import card_read as C

COLOURS = "black blue white gold red green silver yellow orange purple copper bronze teal gray grey maroon burgundy brown tan pink scarlet platinum navy combo mixed blended championship champion tournament tips back middle forward senior seniors junior family member members".split()
WOMEN, MEN = re.compile(r"\bwom[ea]?n?'?s?\b|\blad(y|ies)'?s?\b|\bfemale\b|\b[wl]\b(?!/)", re.I), re.compile(r"\bmen'?s?\b|\bmale\b|\bm\b", re.I)
letters = lambda s: re.sub(r"[^a-z]", "", (s or "").lower())
_engine = None


def rapid():
    global _engine
    if _engine is None:
        import logging; logging.disable(logging.INFO)
        from rapidocr_onnxruntime import RapidOCR
        _engine = RapidOCR(intra_op_num_threads=1, inter_op_num_threads=1, print_verbose=False)
    return _engine


def upright(im):
    """A photograph a little askew, made level by the long lines of its table. Turns by quarters are the caller's."""
    import cv2, numpy as np
    from PIL import Image
    g = cv2.cvtColor(np.asarray(im), cv2.COLOR_RGB2GRAY); k = min(1, 1600 / im.width); s = cv2.resize(g, None, fx=k, fy=k) if k < 1 else g
    l = cv2.HoughLinesP(cv2.Canny(s, 60, 180), 1, np.pi / 1800, 120, minLineLength=s.shape[1] // 5, maxLineGap=12)
    if l is None: return im
    a = [np.degrees(np.arctan2(y1 - y0, x1 - x0)) for x0, y0, x1, y1 in l.reshape(-1, 4)]; a = [x for x in a if abs(x) < 6]
    if len(a) < 3 or len(a) < 6 and np.ptp(a) > 0.4 or abs(t := float(np.median(a))) < 0.12: return im          # a few long lines are enough when they agree
    return im.rotate(t, resample=Image.BICUBIC, expand=False, fillcolor=(255, 255, 255))


# ---- words of the page
def unglue(w):
    """"10111213141516" is seven numbers of a header; "1718InTot" two numbers and two words. A yardage row read as one string is left alone: the boxes read it."""
    t = re.sub(r"(?i)0UT", "OUT", re.sub(r"(?i)T0T", "TOT", w.t.strip()))
    if len(t) < 3 or not re.search(r"\d", t): return [w]
    parts, i = [], 0
    for m in re.finditer(r"\d+|[A-Z]?[a-z]+|[A-Z]+|[^\w\s]+|\s+", t):
        x = m[0]
        if x.isdigit() and len(x) > 2:
            run, p = [], 0
            for size in (1, 2):
                a = int(x[:size]); s, n = "", a
                while len(s) < len(x): s += str(n); n += 1
                if s == x and n - a > 2: run = list(range(a, n)); break
            if run:
                for n in run: parts.append((str(n), m.start() + p)); p += len(str(n))
                continue
        if x.strip(): parts.append((x, m.start()))
    if len(parts) < 2 or not any(b.isdigit() for b, _ in parts) or re.fullmatch(r"[\d.,/|() -]+", t) and not all(b.isdigit() and int(b) < 37 for b, _ in parts): return [w]
    if not all(b.isdigit() and int(b) <= 36 or b.lower() in ("in", "out", "tot", "total", "hole", "adj", "net", "hcp", "hdcp", "nel") for b, _ in parts): return [w]
    d = (w.x1 - w.x0) / len(t); return [C.W(w.x0 + at * d, w.x0 + (at + len(b)) * d, w.y0, w.y1, b, True) for b, at in parts]


def rapid_page(im):
    import numpy as np
    k = max(1.0, min(3.0, 2400 / im.width)); k = min(k, 4200 / max(im.size)); b = im.resize((int(im.width * k), int(im.height * k)), 3) if abs(k - 1) > 0.02 else im
    got, _ = rapid()(np.asarray(b)[:, :, ::-1]); out = []
    for q, t, sc in got or []:
        xs, ys = [p[0] / k for p in q], [p[1] / k for p in q]
        if max(ys) - min(ys) > 2.5 * (max(xs) - min(xs)) and len(t) > 3: continue      # print that stands on its side
        for w in [C.W(min(xs), max(xs), min(ys), max(ys), t.strip())]: out += unglue(w)
    return [w for w in out if w.t]


def rapid_boxes(im, boxes):
    """Each box by itself: one number, "4/5", or None. A reader of lines is poor at a lone digit, so the box is printed three times in a row and has to come back
    as the same thing three times."""
    import cv2, numpy as np
    a = np.asarray(im)[:, :, ::-1]; crops, at = [], []
    for i, (x0, y0, x1, y1) in enumerate(boxes):
        c = a[max(0, int(y0)):int(y1) + 1, max(0, int(x0)):int(x1) + 1]
        if c.shape[0] <= 5 or c.shape[1] <= 5: continue
        k = max(1, 48 / c.shape[0]); c = cv2.resize(c, None, fx=k, fy=k, interpolation=cv2.INTER_CUBIC) if k > 1 else c
        g = cv2.cvtColor(c, cv2.COLOR_BGR2GRAY).astype(int); off = abs(g - np.median(np.concatenate([g[:, :3].ravel(), g[:, -3:].ravel()]))); col = np.where((off > max(40, off.max() * 0.45)).sum(0) >= 2)[0]
        if len(col) < 2: continue                       # nothing printed in it
        p = c.shape[0] // 6; c = c[:, max(0, col[0] - p):col[-1] + p + 1]; crops.append(np.concatenate([c] * 3, 1)); at.append(i)
    out = [None] * len(boxes)
    if crops:
        for i, (t, sc) in zip(at, rapid().text_recognizer(crops)[0]):
            t = re.sub(r"[\s.,:;'`~_()\[\]{}-]", "", t).replace("|", "/"); n = len(t) // 3
            if sc > 0.35 and n and len(t) == 3 * n and t[:n] == t[n:2 * n] == t[2 * n:] and re.fullmatch(r"\d{1,4}|\d{1,3}/\d{1,3}", t[:n]): out[i] = t[:n]
    return out


# ---- the grid
def refine(hs, rows):
    """Where the columns really are: the middle of the numbers that stand in them, not of the hole's number above."""
    for b, h in enumerate(hs):
        for k in h["col"]:
            x = [w for r in rows if r["block"] == b for kk, w in r["xs"].items() if kk == k]
            if len(x) >= 3: h["col"][k] = st.median(x)


def candidates(pages, hs):
    """Every line that may be a row, from every reading of the page: (block, y, height, {reading: (label, {hole: text}, {sum: text})})."""
    out = []; tops = sorted({h["y"] for h in hs}); wide = lambda h: (min(h["col"].values()), max(h["col"].values()))
    for src, ws in pages.items():
        ls = C.lines(C.split_glued(ws))
        for b, h in enumerate(hs):
            step, hole = h["step"], sorted(h["col"]); (x0, x1) = wide(h); below = min([g["y"] for g in hs if g["y"] > h["y"] + step * 0.3 and min(x1, wide(g)[1]) > max(x0, wide(g)[0])], default=1e9); up = h["y"] == tops[0] or h.get("summed"); edge = max([*h["col"].values(), *h["sums"].values()]) + step * 0.6
            for l in ls:
                if not (h["y"] - (1e9 if up else 0) < l["y"] < below) or abs(l["y"] - h["y"]) < 0.35 * step and abs(l["y"] - h["y"]) < 6: continue
                vals, xs, sums, label, extra = {}, {}, {}, [], []
                for w in l["w"]:
                    if w.x < h.get("from", -1e9): continue
                    if w.x < h["left"] or w.x > edge: (label if w.x < h["left"] else extra).append(w); continue
                    near = min(hole, key=lambda k: abs(h["col"][k] - w.x)); d = abs(h["col"][near] - w.x); s = min(h["sums"], key=lambda k: abs(h["sums"][k] - w.x), default=None); t = w.t.strip("|_.,'~- ")
                    if s and abs(h["sums"][s] - w.x) < min(step * 0.75, d + 1) and re.search(r"\d", t): sums.setdefault(s, t); continue
                    if d < step * 0.45 and re.fullmatch(r"\d{1,4}|\d{1,3}\s*[/\\|]\s*\d{1,3}", t): vals.setdefault(near, t.replace(" ", "").replace("\\", "/").replace("|", "/")) if src != "A" or near not in vals or "/" in vals[near] or vals[near] == t else vals.update({near: f"{vals[near]}/{t}"}); xs.setdefault(near, w.x); continue
                    if w.x0 < h["left"] and not re.search(r"\d{3}", w.t): label.append(w)
                lab = " ".join(w.t for w in label); says = C.HCP.search(lab) or C.PAR.search(lab) or any(c in letters(lab) for c in COLOURS)
                if len(vals) >= max(4, len(hole) * 0.34) or says and (vals or len(label) < 6) and h["y"] - 20 * step < l["y"]:
                    num = [w for w in l["w"] if h["left"] < w.x < edge and re.search(r"\d", w.t)]; tall = st.median([w.y1 - w.y0 for w in num or label]); out.append({"block": b, "y": st.median([w.y for w in num]) if num else l["y"], "tall": tall, "src": src, "label": lab, "vals": vals, "xs": xs, "sums": sums, "extra": " ".join(w.t for w in extra)})
    return out


def merged(cs, hs):
    rows = []
    for c in sorted(cs, key=lambda c: (c["block"], -len(c["vals"]))):
        r = next((r for r in rows if r["block"] == c["block"] and abs(r["y"] - c["y"]) < 0.6 * max(r["tall"], c["tall"])), None)
        if not r: rows.append(r := {"block": c["block"], "y": c["y"], "tall": c["tall"], "of": [], "ys": []})
        r["of"].append(c)
        if len(c["vals"]) > 3: r["ys"].append((c["y"], c["tall"]))
    for r in rows:
        if r["ys"]: r["y"] = st.median([y for y, _ in r["ys"]]); r["tall"] = st.median([t for _, t in r["ys"]])
        r["xs"] = {}
        for c in r["of"]: r["xs"].update(c["xs"])
    return sorted(rows, key=lambda r: (r["block"], r["y"]))


# ---- what a row is
SHORT = {"blk": "black", "bla": "black", "blu": "blue", "wht": "white", "whi": "white", "gld": "gold", "gol": "gold", "grn": "green", "slv": "silver", "sil": "silver", "ylw": "yellow", "yel": "yellow", "org": "orange", "brz": "bronze", "cop": "copper"}


def name_of(label):
    """The tee a row's words name: "White 68.9/120" and "WHITE TEE" are White. '' when the words name none."""
    s = re.sub(r"\([^)]*\)", " ", re.sub(r"\d{2}(\.\d)?\s*[/|-]?\s*\d{2,3}(?!\d)|[\d.]+", " ", label)); s = re.sub(r"(?i)\b(tee?s?|yards?|yardage|hole|holes|rating|slope|men'?s?|women'?s?|lad(y|ies)'?s?|hcp|m|w|l)\b", " ", s); s = re.sub(r"(?i)(tees?)\b", " ", s) if any(c in letters(s) for c in COLOURS) else s
    s = re.sub(r"[^A-Za-z/&\s-]", " ", s); parts = [re.sub(r"\s+", " ", p).strip(" -&") for p in re.split(r"\s*/\s*", s)]; parts = [p for p in parts if len(p) > 1]; return "/".join(letters(p).capitalize() if letters(p) in COLOURS else " ".join(SHORT.get(x.lower(), x).capitalize() for x in p.split()) for p in parts[:2])  # "G OLD" is Gold


def known(n): return bool(n) and all(p.lower() in COLOURS for p in n.split("/"))


def tee_name(labels):
    """[(engine, label)] -> (name, sure). Sure: two engines read the same name, or one engine a colour every card uses while no other says another."""
    got = defaultdict(set)
    for e, l in labels:
        n = name_of(l)
        if n: got[n].add(e)
    if not got: return "", False
    keys = defaultdict(list)
    for n in got: keys[letters(n)].append(n)
    best = max(keys.values(), key=lambda ns: (len(set().union(*(got[n] for n in ns))), known(ns[0]), sum(len(got[n]) for n in ns))); n = max(best, key=lambda n: ("/" in n, len(got[n]))); e = set().union(*(got[x] for x in best)); rival = [m for m in got if letters(m) != letters(n) and known(m)]
    return n, (len(e) > 1 or "A" in e or known(n)) and not (rival and known(n) and len(e) < 2)


def who_of(label): w, m = bool(WOMEN.search(label)), bool(MEN.search(re.sub(r"(?i)wom[ea]n'?s?", " ", label))); return "all" if w and m else "women" if w else "men" if m else None


def kind(label, vals):
    v = [int(x) for x in vals if x and x.isdigit()]
    if C.SKIP.search(label) and not C.HCP.search(label) and not C.PAR.search(label) or not v: return None
    if C.HCP.search(label): return "handicap" if sum(x <= 18 for x in v) >= len(v) * 0.7 else None
    if C.PAR.search(label): return "par" if sum(3 <= x <= 6 for x in v) >= len(v) * 0.6 else None
    if sum(3 <= x <= 6 for x in v) >= len(v) * 0.85: return "par"
    if sum(80 <= x <= 700 for x in v) >= len(v) * 0.7: return "yards"
    if sum(x <= 18 for x in v) >= len(v) * 0.85: return "handicap" if v != sorted(v) else None
    return None


FITS = {"par": lambda x: 3 <= x <= 6, "handicap": lambda x: 1 <= x <= 18, "yards": lambda x: 40 <= x <= 750}


def settle(kind, holes, reads, sums, numbered=True):
    """One row. reads: [{engine: [texts]}] for each hole; sums: {out|in|tot: {engine: [texts]}}. -> cells [{v, sure, why, read}], totals {k: {v, sure}}, notes."""
    ok = FITS[kind]; cells, opts, notes = [], [], []
    for r in reads:
        two = Counter(x for e in r for x in set(r[e]) if "/" in x); n = Counter(); fam = defaultdict(set)
        for e, xs in r.items():
            for x in xs:
                if x.isdigit() and ok(int(x)): n[int(x)] += 1; fam[int(x)].add(e)
        if two and (len(two) and max(two.values()) > 1 or not n):
            v = two.most_common(1)[0][0]; cells.append({"v": v, "by": 2 if two[v] > 1 else 1, "two": True}); opts.append([v]); continue
        order = sorted(n, key=lambda x: (-len(fam[x]), -n[x])); cells.append({"v": order[0] if order else None, "by": len(fam[order[0]]) if order else 0, "clear": len(order) == 1 or bool(order) and len(fam[order[0]]) > len(fam[order[1]])}); opts.append(order)
        far = lambda a, b: len(str(a)) == len(str(b)) == 3 and sum(x != y for x, y in zip(str(a), str(b))) > 1
        if len(order) > 1 and far(order[0], order[1]) and not fam[order[0]] & fam[order[1]] and all(n[x] > 1 or len(r) > 1 for x in order[:2]): cells[-1]["apart"] = (order[0], order[1])
    # the printed totals, read the same way
    tot = {}
    for k, r in sums.items():
        n = Counter(); fam = defaultdict(set)
        for e, xs in r.items():
            for x in xs:
                for y in re.findall(r"\d+", x.replace(",", "")):
                    y = int(y)
                    if (kind == "par" and 24 <= y <= 80 and (k == "tot" or y <= 42)) or (kind == "yards" and 400 < y < 9000): n[y] += 1; fam[y].add(e)
        if n: o = sorted(n, key=lambda x: (-len(fam[x]), -n[x])); tot[k] = {"v": o[0], "by": len(fam[o[0]]), "all": o}
    N = len(holes); halves = [range(0, 9), range(9, 18)] if N == 18 else [range(N)]; names = ["out", "in"] if N == 18 else ["in" if holes[0] == 10 else "out"]; fit = {}
    def pick(ix, good):
        """The choice among what was read that makes `good` true, when exactly one does."""
        o = [opts[i] for i in ix]
        if any(not x for x in o) or any(cells[i].get("two") for i in ix): return None
        base = [x[0] for x in o]
        if good(base): return base
        free = [j for j, x in enumerate(o) if len(x) > 1 and not (cells[ix[j]]["by"] > 1 and cells[ix[j]]["clear"])]
        if not free or len(free) > 9: return None
        found = []
        for c in itertools.product(*(o[j] for j in free)):
            t = list(base)
            for j, x in zip(free, c): t[j] = x
            if good(t): found.append(t)
            if len(found) > 1: return None
        return found[0] if found else None
    if kind == "handicap":
        ix = range(N); good = lambda t: len(set(t)) == N and (sorted(t) == list(range(1, N + 1)) or N == 9 and len({x % 2 for x in t}) == 1)
        p = pick(ix, good) if N in (9, 18) else None; fit = {i: bool(p) for i in ix}
        if p:
            for i, v in zip(ix, p): cells[i]["v"] = v
        else: notes.append("the stroke indexes are not 1 to %d, each once" % N)
    else:
        for ix, nm in zip(halves, names):
            t = tot.get(nm) or (tot.get("tot") if N == 9 else None)
            if not t: fit.update({i: None for i in ix}); continue
            hit = None
            for want in t["all"][:4]:
                p = pick(ix, lambda x, w=want: sum(x) == w)
                if p: hit = (p, want); break
            if hit:
                for i, v in zip(ix, hit[0]): cells[i]["v"] = v
                t["v"] = hit[1]; t["fits"] = True
            else: notes.append(f"{nm} printed {t['v']}, the holes make {sum(c['v'] for i in ix for c in [cells[i]] if isinstance(c['v'], int))}")
            fit.update({i: bool(hit) for i in ix})
        if N == 18 and "tot" in tot:
            s = [c["v"] for c in cells]
            if all(isinstance(x, int) for x in s):
                w = sum(s); t = tot["tot"]
                if w in t["all"]:
                    t["v"] = w; t["fits"] = True
                    for i in range(N):
                        if fit.get(i) is None: fit[i] = True
                else: notes.append(f"total printed {t['v']}, the holes make {w}")
    for i, c in enumerate(cells):
        why = None
        if c["v"] is None: why = "not read"
        elif c.get("two"): why = "two values in one box"
        elif c.get("apart"): why = f"read as {c['apart'][0]} and as {c['apart'][1]}: the box may print both"        # not one number misread
        elif not numbered: why = "the holes are not numbered on the card"
        elif fit.get(i) is False: why = "the row does not add up" if kind != "handicap" else "the indexes do not fit"
        elif c["by"] < 2 and not fit.get(i): why = "one reading, nothing to check it with"
        elif fit.get(i) is None: why = "no printed total to check it with"
        c.update(sure="low" if why else "high", why=why)
    for k, t in tot.items(): t["sure"] = "high" if t.get("fits") or t["by"] > 1 and k == "tot" and N == 18 and t.get("fits") else "low"
    return cells, tot, notes


# ---- a page
def read_grid(pages, ask, hs, page=1):
    """pages: {"A"|"T11"|"T6"|"R": words}; ask(boxes) -> {engine: [text]} reads boxes again; hs: the headers. -> rows as they were read, nothing decided yet."""
    fam = lambda s: s[0]; rows = merged(candidates(pages, hs), hs); refine(hs, rows); out = []
    for i, h in enumerate(hs):                          # nines side by side: a row of the one goes on in the other, even when nobody saw its small numbers there
        for g in ([hs[i - 1]] if i and h.get("next") else []):
            for a, b in ((i - 1, i), (i, i - 1)):
                rows += [{**r, "block": b, "of": []} for r in rows if r["block"] == a and not any(q["block"] == b and abs(q["y"] - r["y"]) < 0.8 * max(q["tall"], r["tall"]) for q in rows)]
    rows.sort(key=lambda r: (r["block"], r["y"]))
    for r in rows:
        h = hs[r["block"]]; hole = sorted(h["col"]); step, tall = h["step"], min(max(r["tall"], 1), h["step"] * 0.9); names = list(h["sums"]); box = lambda x, w: (x - step * w, r["y"] - tall * 0.8, x + step * w, r["y"] + tall * 0.8)
        gap = {k: min([abs(x - h["col"][k]) for kk, x in [*h["col"].items(), *h["sums"].items()] if kk != k] + [step * 1.1]) for k in hole}; boxes = [box(h["col"][k], 0.49 * min(1.1, gap[k] / step)) for k in hole] + [box(h["sums"][k], 0.55) for k in names]
        labels = [(fam(c["src"]), c["label"]) for c in r["of"] if c["label"]]
        if h.get("next") and not any(C.HCP.search(l) or C.PAR.search(l) or any(c in letters(l) for c in COLOURS) for _, l in labels): labels = next((q["labels"] for q in out if q["labels"] and q["block"] < r["block"] and abs(q["y"] - r["y"]) < max(step * 0.3, 0.6 * tall)), labels)   # nines side by side: the row's name stands once, at the left
        lab = max((l for _, l in labels), key=lambda l: (bool(C.HCP.search(l) or C.PAR.search(l) or known(name_of(l))), len(letters(l))), default=""); reads = [defaultdict(list) for _ in hole]; sums = {k: defaultdict(list) for k in names}
        for c in r["of"]:
            for i, k in enumerate(hole):
                if k in c["vals"]: reads[i][fam(c["src"])].append(c["vals"][k])
            for k, t in c["sums"].items(): sums[k][fam(c["src"])].append(t)
        for e, got in ask(boxes).items():
            for i, t in enumerate(got):
                if t is not None: (reads[i] if i < len(hole) else sums[names[i - len(hole)]])[e].append(str(t))
        most = [Counter(x for xs in q.values() for x in xs).most_common(1)[0][0] if any(q.values()) else None for q in reads]
        if sum(m == str(k) for m, k in zip(most, hole)) >= len(hole) * 0.7 and not C.PAR.search(lab): continue      # the numbers of the holes again
        kd = kind(lab, most)
        if not kd or sum(x is not None for x in most) < len(hole) * 0.6: continue
        out.append({"kind": kd, "label": re.sub(r"\s+", " ", lab).strip(" :.|_-'\"~"), "labels": labels, "holes": hole, "reads": reads, "sums": sums, "numbered": h["numbered"], "block": r["block"], "page": page, "y": r["y"], "tall": tall, "extra": " ".join(c["extra"] for c in r["of"][:1]), "at": [round(h["col"][hole[0]] - step), round(r["y"] - tall), round(h["col"][hole[-1]] + step), round(r["y"] + tall)]})
    return out


def join(rows):
    """A front and a back that are printed apart (side by side, one under the other, on two pages) are one row: on the same line, else by name, else by place."""
    F, B = [r for r in rows if r["holes"] == [*range(1, 10)]], [r for r in rows if r["holes"] == [*range(10, 19)]]; out = [r for r in rows if r not in F and r not in B]
    fb, bb = [list(dict.fromkeys((r["page"], r["block"]) for r in x)) for x in (F, B)]
    if not fb or not bb: return rows
    used = set()
    for i, f in enumerate(fb):
        mine = [r for r in F if (r["page"], r["block"]) == f]; free = [b for b in bb if b not in used]; key = lambda r: letters(name_of(r["label"]) if r["kind"] == "yards" else r["label"])
        if not free: out += mine; continue
        b = max(free, key=lambda b: (b[0] == f[0] and sum(any(abs(q["y"] - r["y"]) < 0.6 * r["tall"] for q in B if (q["page"], q["block"]) == b) for r in mine) >= len(mine) * 0.5, sum(any(key(q) == key(r) for q in B if (q["page"], q["block"]) == b) for r in mine), -bb.index(b))); used.add(b); yours = [q for q in B if (q["page"], q["block"]) == b]; taken = set()
        for r in mine:
            same = [q for q in yours if q["kind"] == r["kind"] and id(q) not in taken]; q = next((q for q in same if q["page"] == r["page"] and abs(q["y"] - r["y"]) < 0.6 * r["tall"]), None)
            if q is None:
                named = sorted((x for x in same if key(x) and key(x) == key(r) and (x["page"] != r["page"] or abs(x["y"] - r["y"]) < 2 * r["tall"] or abs(x["y"] - r["y"]) > 6 * r["tall"])), key=lambda x: abs(x["y"] - r["y"]) if x["page"] == r["page"] else 0); apart = not any(x["page"] == r["page"] and abs(x["y"] - r["y"]) < 3 * r["tall"] for x in yours); peers = [x for x in mine if x["kind"] == r["kind"]]
                q = named[0] if named else same[0] if apart and same and not key(same[0]) and len(peers) == len([x for x in yours if x["kind"] == r["kind"]]) else None
            if q is None: out.append(r); continue
            taken.add(id(q)); s = {k: v for k, v in r["sums"].items()}
            for k, v in q["sums"].items():
                if k not in s: s[k] = v
            out.append({**r, "holes": r["holes"] + q["holes"], "reads": r["reads"] + q["reads"], "sums": s, "labels": r["labels"] or q["labels"], "label": r["label"] or q["label"], "numbered": r["numbered"] and q["numbered"], "extra": f"{r['extra']} {q['extra']}".strip()})
        out += [q for q in yours if id(q) not in taken]
    return out + [q for q in B if (q["page"], q["block"]) not in used]


def decide(rows):
    """Rows as read -> rows with a value, and how sure it is, in every box; whose row it is; what a person has to look at."""
    out = []
    for r in join(rows):
        cells, tot, notes = settle(r["kind"], r["holes"], r["reads"], r["sums"], r["numbered"])
        if r["kind"] != "yards" and not (C.PAR if r["kind"] == "par" else C.HCP).search(r["label"]):       # known by its numbers only: a card may have two such rows
            for c in cells:
                if c["sure"] == "high": c.update(sure="low", why="the row has no name")
        n, sure = tee_name(r["labels"]) if r["kind"] == "yards" else ("", None)
        out.append({"kind": r["kind"], "label": r["label"], **({"tee": n, "teeSure": sure} if r["kind"] == "yards" else {"who": who_of(r["label"])}), "holes": r["holes"], "values": [None if c["v"] is None else str(c["v"]) for c in cells], "sure": [c["sure"] for c in cells], "why": {str(h): c["why"] for h, c in zip(r["holes"], cells) if c["why"]}, **{k: tot[k]["v"] if k in tot else None for k in ("out", "in", "tot")}, "totSure": [k for k in tot if tot[k]["sure"] == "high"], "notes": notes, "extra": r["extra"], "page": r["page"], "block": r["block"], "y": r["y"], "tall": r["tall"], "at": r["at"], "read": [{e: v for e, v in q.items()} for q in r["reads"]]})
    for k in ("par", "handicap"):                       # one row of its kind on a card is everybody's; two without a word for whom are for a person
        for b in {(r["page"], r["block"]) for r in out}:
            l = [r for r in out if r["kind"] == k and (r["page"], r["block"]) == b]
            for r in l:
                if r["who"] is None: r["who"] = "all" if len(l) == 1 else "women" if len(l) == 2 and [x["who"] for x in l if x is not r] == ["men"] and False else "unsaid"
    return out


def addressed(rows):
    """A value is certain only when its whole address is: which row, which tee or golfers. The right number in a row nobody can name is not a certain value.
    A row that the card prints twice, word for word, is one row."""
    out = []; at = lambda r: (r.get("layout") or "", r["kind"], (r.get("tee") or "").lower() if r["kind"] == "yards" else r["who"])
    def down(r, why): r["why"] = {**{str(h): why for h, s in zip(r["holes"], r["sure"]) if s == "high"}, **r["why"]}; r["sure"] = ["low"] * len(r["sure"]); r["totSure"] = []
    for k in ("par", "handicap"):                       # printed once for each group of tees, the same every time: it is everybody's
        l = [r for r in rows if r["kind"] == k]
        for y in {r.get("layout") or "" for r in l}:
            q = [r for r in l if (r.get("layout") or "") == y]
            if len(q) > 1 and all(r["who"] == "unsaid" and r["holes"] == q[0]["holes"] and r["values"] == q[0]["values"] and None not in r["values"] for r in q):
                for r in q: r["who"] = "all"
    for r in rows:
        same = next((q for q in out if at(q) == at(r) and q["holes"] == r["holes"] and q["values"] == r["values"] and (r["kind"] != "yards" or r["tee"]) and r.get("who") != "unsaid"), None)
        if same:
            if r["sure"].count("high") > same["sure"].count("high"): out[out.index(same)] = r
        else: out.append(r)
    for r in out:
        if r["kind"] == "yards" and not (r["tee"] and r["teeSure"] and known(r["tee"])): down(r, "which tee it is")
        if r["kind"] != "yards" and r["who"] == "unsaid": down(r, "for whom it is")
        if any(q is not r and at(q) == at(r) and set(q["holes"]) & set(r["holes"]) for q in out) and r.get("who") != "unsaid": down(r, "the card has two rows of this name")
    return out


def grid_of(pages, ask=None):
    """The headers: from the reading that saw most of the holes' numbers, or from all readings laid over each other. A header counts as numbered when the
    numbers were read, by whichever engine: 60 % of them, in each nine. What is still open is read box by box, on the line that says "Hole"."""
    pool = [w for ws in pages.values() for w in C.split_glued(ws)]; pool = [w for w in pool if (C.NUM.match(w.t) and int(w.t) <= 36) or any(rx.match(w.t) for _, rx in C.SUM)]
    found = {s: C.all_heads(C.lines(C.split_glued(ws))) for s, ws in pages.items()}
    if len(pages) > 1: found["all"] = C.heads(C.lines(pool))
    def seen(h):
        """The holes whose own number was read at their column, on the header's line. A number cut out of a longer string says nothing about its place."""
        return {k for k, x in h["col"].items() if any(w.t == str(k) and not w.cut and abs(w.x - x) < 0.3 * h["step"] and abs(w.y - h["y"]) < 0.45 * h["step"] for w in pool)}
    rows = [[w for w in l["w"] if re.fullmatch(r"\d{2,3}", w.t) and int(w.t) > 60] for ws in pages.values() for l in C.lines(C.split_glued(ws))]; rows = [r for r in rows if len(r) >= 6]
    def stands(h):
        """Do yardages stand in its columns? The numbers under a row of little drawings of the holes look like a header and are none."""
        return min(3, sum(sum(any(abs(w.x - x) < 0.22 * h["step"] for w in r if w.y > h["y"]) for x in h["col"].values()) >= 0.6 * len(h["col"]) for r in rows))
    every = [h for l in found.values() for h in l]; held = {id(h): stands(h) for h in every}
    order = sorted((h for h in every if held[id(h)] > 1 or not any(held[id(g)] > 1 and abs(g["y"] - h["y"]) < 6 * g["step"] and min(max(g["col"].values()), max(h["col"].values())) > max(min(g["col"].values()), min(h["col"].values())) for g in every)), key=lambda h: (held[id(h)] < 2, -len(seen(h)), bool(h.get("summed")), -len(h["col"]), -len(h["sums"]))); hs = []
    for h in order:                                     # of every place on the page the header that was seen best; the others lend it the totals they saw
        x0, x1 = min(h["col"].values()), max(h["col"].values()); over = [g for g in hs if abs(g["y"] - h["y"]) < 1.2 * g["step"] and min(x1, max(g["col"].values())) - max(x0, min(g["col"].values())) > 0.3 * min(x1 - x0, max(g["col"].values()) - min(g["col"].values()))]
        if h.get("summed") and len(seen(h)) < 5 and any(min(x1, max(g["col"].values())) - max(x0, min(g["col"].values())) > 0.3 * (x1 - x0) for g in hs): continue
        if not over: hs.append({**h, "col": dict(h["col"]), "sums": dict(h["sums"])}); continue
        for g in over:
            for k, x in h["sums"].items():
                if k not in g["sums"] and x > min(g["col"].values()) and all(abs(x - z) > 0.4 * g["step"] for z in [*g["col"].values(), *g["sums"].values()]) and set(h["col"]) & set(g["col"]) and x - max(g["col"].values()) < 6 * g["step"]: g["sums"][k] = x
    for h in hs: h.pop("next", None); h.pop("from", None)
    for a in hs:                                        # nines side by side: what stands left of one belongs to the other
        right = sorted((b for b in hs if b is not a and abs(b["y"] - a["y"]) < 1.2 * a["step"] and min(b["col"].values()) > max(a["col"].values())), key=lambda b: b["left"])
        if right: b = right[0]; a["sums"] = {k: x for k, x in a["sums"].items() if x < b["left"]}; b["next"] = True; b["from"] = max([*a["col"].values(), *a["sums"].values()]) + a["step"] * 0.4; b["y"] = a["y"]
    hs.sort(key=lambda h: (h["y"], h["left"]))
    for h in hs:
        n = seen(h); nines = [[k for k in h["col"] if (k - 1) // 9 == q] for q in {(k - 1) // 9 for k in h["col"]}]; full = lambda n: all(sum(k in n for k in q) >= 0.6 * len(q) for q in nines); h["numbered"] = full(n)
        if h["numbered"] or not ask: continue
        ks = sorted(h["col"]); near = [w.y for ws in pages.values() for w in ws if re.match(r"(?i)holes?\b", w.t) and abs(w.y - h["y"]) < 6 * h["step"]] + ([] if h.get("summed") else [h["y"]]) + [w.y for w in pool if w.t.isdigit() and any(int(w.t) == k and abs(w.x - x) < 0.3 * h["step"] for k, x in h["col"].items()) and abs(w.y - h["y"]) < 3 * h["step"]]
        tall = st.median([w.y1 - w.y0 for w in pool]) if pool else h["step"] * 0.4; ys = []
        for y in sorted(near, key=lambda y: -sum(abs(z - y) < 0.4 * tall for z in near)):
            if all(abs(y - z) > 0.5 * tall for z in ys): ys.append(y)
        for y in ys[:5]:
            got = ask([(h["col"][k] - h["step"] * 0.46, y - tall * 0.85, h["col"][k] + h["step"] * 0.46, y + tall * 0.85) for k in ks]); m = {k for r in got.values() for k, t in zip(ks, r) if t is not None and str(t) == str(k)}
            if full(m | (n if abs(y - h["y"]) < tall else set())): h["numbered"] = True; h["y"] = min(h["y"], y) if h.get("summed") else h["y"]; break
    for a, b in zip(hs, hs[1:]):
        if b.get("next") and abs(a["y"] - b["y"]) < 1.2 * a["step"]: a["y"] = b["y"] = min(a["y"], b["y"])
    return totals(pages, hs)


def totals(pages, hs):
    """A column of totals that no word names: the number after the last hole that is, in two rows or more, exactly the sum of the row."""
    for h in hs:
        ks = sorted(h["col"]); last = h["col"][ks[-1]]
        if len(ks) != 9 or any(last < x < last + 3 * h["step"] for x in h["sums"].values()): continue
        end = min([g["left"] for g in hs if g is not h and g["left"] > last and abs(g["y"] - h["y"]) < 1.2 * h["step"]], default=last + 4 * h["step"]); fit = {}
        for ws in pages.values():
            for l in C.lines(C.split_glued(ws)):
                w = [x for x in l["w"] if x.t.isdigit()]; row = [next((int(x.t) for x in w if abs(x.x - h["col"][k]) < 0.4 * h["step"]), None) for k in ks]
                if None in row or sum(row) < 24: continue
                for x in w:
                    if last + 0.6 * h["step"] < x.x < end and int(x.t) == sum(row): fit.setdefault(round(l["y"] / 6), x.x)
        if len(fit) < 2: continue
        x = st.median(fit.values()); h["sums"]["in" if ks[0] == 10 else "out"] = x
        for g in hs:
            if g.get("next") and g["left"] > last and abs(g["y"] - h["y"]) < 1.2 * h["step"] and g["left"] > x: g["from"] = max(g.get("from", 0), min(x + h["step"] * 0.6, g["left"]))
    return hs


# ---- ratings
RATE = re.compile(r"(?<![\d.])(\d{2}[.,]\d)\s*(?:/|\||-|\s)\s*(\d{2,3})(?![\d.])|(?<![\d.])(\d{2,3})\s*/\s*(\d{2}[.,]\d)(?!\d)")

def rates(pages, rows):
    """Every "71.2/121" (or "121/71.2") with the tee and the golfers its place gives it: the row it stands in, else the words left of it, else the words above."""
    out = []; yard = [r for r in rows if r["kind"] == "yards"]
    for src, ws in pages.items():
        ls = C.lines([w for w in ws]); h = st.median([w.y1 - w.y0 for w in ws]) if ws else 1
        for n, l in enumerate(ls):
            text, at = "", []
            for w in l["w"]: at.append((len(text), w)); text += w.t + " "
            last = 0
            for m in RATE.finditer(text):
                r, s = (float(m[1].replace(",", ".")), int(m[2])) if m[1] else (float(m[4].replace(",", ".")), int(m[3]))
                if not (27 <= r <= 85 and 55 <= s <= 155): continue
                w = next(w for i, w in reversed(at) if i <= m.start()); before = text[last:m.start()]; after = text[m.end():m.end() + 10]; last = m.end(); near = min(yard, key=lambda q: abs(q["y"] - w.y), default=None)
                said = who_of(after.split(")")[0]) if re.match(r"\s*\(", after) else None       # "68.5/115 (M) 73.8/127 (W)": the word behind a rating is that rating's
                who = said or who_of(re.sub(r"\d[\d./]*", " ", before)[-22:])
                tee, named = tee_name(near["labels"]) if near and abs(near["y"] - w.y) < 0.9 * max(near["tall"], h) else ("", True)
                if not tee: x = name_of(re.sub(r"(?i)rating|slope|course", " ", text[:m.start()])); tee = " ".join(p for p in x.split() if p.lower() in COLOURS) if "/" not in x else x if known(x) else ""
                if not tee or not who:              # words above it, in its own column
                    above = " ".join(v.t for q in reversed(ls[max(0, n - 12):n]) if sum(v.t.isdigit() for v in q["w"]) < 5 for v in q["w"] if v.x0 < w.x1 + h and v.x1 > w.x0 - h and (l["y"] - q["y"] < 2.2 * h or re.search(r"rating|slope", v.t, re.I)))
                    who = who or who_of(above)
                    if not tee: x = [p for p in re.findall(r"[a-z]+", name_of(above).lower()) if p in COLOURS]; tee = x[0].capitalize() if len(set(x)) == 1 else ""
                out.append({"tee": tee, "who": who, "rating": r, "slope": s, "by": src[0], **({} if named else {"unsure": True})})
    return out


def agreed(found):
    """One line for each rating. High: two engines, or the document's own words, say the same number for the same tee and the same golfers."""
    n = defaultdict(set); doubt = {f["tee"].lower() for f in found if f.get("unsure")}
    for f in found: n[(f["tee"].lower(), f["who"], f["rating"], f["slope"])].add(f["by"])
    out = []
    for (tee, who, r, s), e in sorted(n.items(), key=lambda x: -len(x[1])):
        clash = any(t == tee and (w == who and len(x) >= len(e) or who == "all") and (a, b) != (r, s) for (t, w, a, b), x in n.items())       # "W M 68.6/129 73.8/134": which of the two is whose?
        out.append({"tee": tee.title() if tee else "", "who": who, "rating": r, "slope": s, "by": sorted(e), "sure": "high" if tee and who and known(tee) and tee.lower() not in doubt and (len(e) > 1 or "A" in e) and not clash else "low"})
    return out
