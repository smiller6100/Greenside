#!/usr/bin/env python3
"""Reads scorecards out of the documents crawl.py collected: pars, stroke indexes, yardages of every tee, totals, ratings, each with where it stands.

  card_read.py <file.pdf|.png|.jpg|.html> ... [--out card.json]          one card, from one or more documents of the same club
  card_read.py --crawl <crawl work folder> --out <folder> [--ground <area folder>] [--only osm_w1]

What is read is a proposal, never a published card. Nothing is filled in, corrected or guessed: a value that cannot be read is null, a total that does
not add up is said, a row nobody can name is kept under "unplaced".

  Method A   the document's own text: a web table's cells, the words of a PDF with their places.        (A picture has none.)
  Method B   optical reading (Tesseract) of the page as it looks: the whole page, then every box again by itself, enlarged.
A and B share nothing but the page, so where both read a value they check each other. A picture has only B, read twice by one engine: that is no
independent check, and it says so ("one-engine"). What can check it is the card itself (printed totals, each stroke index once) and the course's map.

Every row carries: kind, label, values, printed out/in/total, `from` (document, fingerprint, page, place on the page, methods), and `sure`:
  agreed      A and B read the same digits                adds-up     one method, and the printed totals (or 1-18, each once) confirm it
  one-method  read once, nothing to check it with         conflict    A and B differ, or the sum is not the printed total: a person looks
"""
import argparse, gzip, hashlib, inspect, io, json, math, re, sqlite3, statistics as st, subprocess, sys, tempfile, time
from collections import Counter, defaultdict
from datetime import datetime
from email.utils import parsedate_to_datetime
from pathlib import Path
from urllib.parse import urlparse

NUM = re.compile(r"^\d{1,4}$"); RATE = re.compile(r"(\d{2}\.\d)\s*(?:/|\||-|\s)\s*(\d{2,3})(?!\d|\.)")
HCP = re.compile(r"h(?:an)?d?i?c?a?p|hcp|hdcp|hdc\b|index|\bs\.?i\.?\b", re.I); PAR = re.compile(r"\bpar\b", re.I); HOLE = re.compile(r"\bholes?\b|\bno\.?\b|#", re.I)
SUM = [("out", re.compile(r"^(out|front)$", re.I)), ("in", re.compile(r"^(in|back)$", re.I)), ("tot", re.compile(r"^(tot(al)?s?\.?|tl)$", re.I))]
SKIP = re.compile(r"\b(attest|scorer|date|marker|player|initials|signature|time|net|hcp\s*adj|copyright|\+/-)\b", re.I)


class W:  # a word and its place
    __slots__ = ("x0", "x1", "y0", "y1", "t", "cut")
    def __init__(s, x0, x1, y0, y1, t, cut=False): s.x0, s.x1, s.y0, s.y1, s.t, s.cut = x0, x1, y0, y1, t, cut     # cut: a piece of a longer string, its place is an estimate
    @property
    def x(s): return (s.x0 + s.x1) / 2
    @property
    def y(s): return (s.y0 + s.y1) / 2


# ---- the pages of a document, as words with places
def cell_text(td):
    """What a cell shows. <b>B</b>lack is one word; two paragraphs are two."""
    out = []
    for x in td.descendants:
        if getattr(x, "name", None) in ("br", "p", "div", "li", "tr", "td", "table", "h1", "h2", "h3", "h4", "sup", "sub"): out.append(" ")
        elif isinstance(x, str) and type(x).__name__ == "NavigableString": out.append(str(x))
        if getattr(x, "name", None) is None and x.parent.name in ("p", "div", "li", "sup", "sub"): out.append(" ")
    return re.sub(r"\s+", " ", "".join(out)).strip()


def initials(ws):
    """"B LACK": a large first letter and small capitals are one word."""
    out = []
    for w in ws:
        i = next((i for i, a in enumerate(out) if re.fullmatch(r"[A-Z]", a.t) and not (w.t.islower() and a.t in "AI") and abs(a.y1 - w.y1) < 0.3 * (a.y1 - a.y0) and -0.15 * (a.y1 - a.y0) <= w.x0 - a.x1 < 0.3 * (a.y1 - a.y0)), None) if re.fullmatch(r"[A-Z]{2,}|[a-z]{2,}", w.t) else None
        if i is None: out.append(w)
        else: a = out[i]; out[i] = W(a.x0, w.x1, min(a.y0, w.y0), w.y1, a.t + w.t)       # the file may have other words between the two
    return out


def html_pages(data):
    from bs4 import BeautifulSoup
    out = []
    for t in BeautifulSoup(data, "html.parser").find_all("table"):
        if t.find("table"): continue
        ws, carry = [], {}
        for r, tr in enumerate(t.find_all("tr")):
            c = 0
            for td in tr.find_all(["td", "th"]):
                while carry.get((r, c)): c += 1
                span, down = int(td.get("colspan") or 1) if str(td.get("colspan") or 1).isdigit() else 1, int(td.get("rowspan") or 1) if str(td.get("rowspan") or 1).isdigit() else 1
                for i in range(span):
                    for j in range(1, min(down, 30)): carry[(r + j, c + i)] = True
                s = cell_text(td)
                if s: ws.append(W(c * 100 + 10, (c + span) * 100 - 10, r * 100 + 10, r * 100 + 90, s))
                c += span
        if ws: out.append(ws)
    return out


def pdf_pages(data):
    import pdfplumber
    out = []
    with pdfplumber.open(io.BytesIO(data)) as pdf:
        for p in pdf.pages[:6]:
            out.append(initials([W(w["x0"], w["x1"], w["top"], w["bottom"], w["text"]) for w in p.extract_words(x_tolerance=1.5, y_tolerance=2, keep_blank_chars=False)]))
    return out


def pictures(data, kind):
    from PIL import Image
    if kind == "pdf":
        import pypdfium2 as pdfium
        d = pdfium.PdfDocument(data); return [d[i].render(scale=300 / 72).to_pil().convert("RGB") for i in range(min(len(d), 6))]
    im = Image.open(io.BytesIO(data)); return [im.convert("RGB")]


def tess(im, *a):
    with tempfile.NamedTemporaryFile(suffix=".png") as f:
        im.save(f.name)
        try: return subprocess.run(["tesseract", f.name, "-", *a], capture_output=True, text=True, timeout=120).stdout
        except subprocess.TimeoutExpired: return ""  # one picture too hard to read: the document's other reading still counts, and says it stands alone


def level(im):
    """The picture as black print on white, box by box, without the lines of the table. (picture, how much larger it is)"""
    import cv2, numpy as np
    from PIL import Image
    k = max(1.0, min(4.0, 3000 / im.width)); g = cv2.cvtColor(np.asarray(im), cv2.COLOR_RGB2GRAY); g = cv2.resize(g, None, fx=k, fy=k, interpolation=cv2.INTER_CUBIC) if k != 1 else g; H, w = g.shape; rule = np.zeros_like(g)
    for x in (g, 255 - g):
        e = cv2.adaptiveThreshold(x, 255, cv2.ADAPTIVE_THRESH_MEAN_C, cv2.THRESH_BINARY_INV, 31, 8)
        rule |= cv2.dilate(cv2.morphologyEx(e, cv2.MORPH_OPEN, np.ones((1, max(9, w // 22)), np.uint8)), np.ones((3, 1), np.uint8)); rule |= cv2.dilate(cv2.morphologyEx(e, cv2.MORPH_OPEN, np.ones((max(9, H // 9), 1), np.uint8)), np.ones((1, 3), np.uint8))
    bg = cv2.medianBlur(cv2.medianBlur(g, max(5, H // 45 | 1)), 51); f = g.astype(int); bg = bg.astype(int)
    n = np.where(bg < 128, 255 - np.clip((f - bg) * 255 // np.maximum(1, 255 - bg), 0, 255), np.clip(f * 255 // np.maximum(1, bg), 0, 255)).astype(np.uint8); n[rule > 0] = 255
    return Image.fromarray(n), k


def ocr_page(im, k):
    """The whole page, twice: as one block of text, and as words wherever they stand."""
    out = []
    for psm in ("11", "6"):
        ws = []
        for l in tess(im, "--psm", psm, "tsv").splitlines()[1:]:
            c = l.split("\t")
            if len(c) >= 12 and c[11].strip() and float(c[10]) >= 0: x, y, w, h = map(int, c[6:10]); ws.append(W(x / k, (x + w) / k, y / k, (y + h) / k, c[11].strip()))
        out.append(ws)
    return out


def ocr_boxes(im, k, boxes):
    """The boxes of one row, each cut out, enlarged and set apart from the next, digits only. One number for each box, or None."""
    from PIL import Image
    pitch, tall = 300, 72; strip = Image.new("L", (pitch * len(boxes) + 60, tall + 60), 255)
    for i, b in enumerate(boxes):
        x0, y0, x1, y1 = (v * k for v in b); x0, y0 = max(0, int(x0)), max(0, int(y0)); c = im.crop((x0, y0, max(x0, min(im.width, int(x1))), max(y0, min(im.height, int(y1)))))
        if c.width > 5 and c.height > 5: q = min(tall / c.height, (pitch - 90) / c.width); strip.paste(c.resize((max(4, int(c.width * q)), max(4, int(c.height * q))), 3), (30 + i * pitch, 30))
    got = defaultdict(list)
    for l in tess(strip, "--psm", "7", "-c", "tessedit_char_whitelist=0123456789", "tsv").splitlines()[1:]:
        c = l.split("\t")
        if len(c) >= 12 and NUM.match(c[11].strip()): x, w = int(c[6]), int(c[8]); got[int((x + w / 2 - 15) // pitch)].append(c[11].strip()) if w < pitch else None
    return [int(got[i][0]) if len(got.get(i, [])) == 1 else None for i in range(len(boxes))]


# ---- words into rows, rows into cards
def lines(ws):
    """Words on one line. A line is what overlaps in height with its neighbours; a card's print is not always level."""
    if not ws: return []
    h = st.median([w.y1 - w.y0 for w in ws]) or 1; out = []
    for w in sorted(ws, key=lambda w: w.y):
        l = next((l for l in reversed(out[-6:]) if abs(l["y"] - w.y) < h * 0.55), None)
        if l: l["w"].append(w); l["y"] = st.mean([v.y for v in l["w"]])
        else: out.append({"y": w.y, "w": [w]})
    for l in out: l["w"].sort(key=lambda w: w.x0)
    return sorted(out, key=lambda l: l["y"])


def split_glued(ws):
    """A web cell such as "4 5 4" or "383/375" stays one word; "1 2 3 ... 9" read as one word by a PDF is cut into its numbers."""
    out = []
    for w in ws:
        p = w.t.split()
        if len(p) > 1 and all(NUM.match(x) for x in p): d = (w.x1 - w.x0) / len(p); out += [W(w.x0 + i * d, w.x0 + (i + 1) * d, w.y0, w.y1, x, True) for i, x in enumerate(p)]
        else: out.append(w)
    return out


def heads(ls):
    """The lines that number the holes: {y, col: {hole: x}, sums: {out: x, ...}, step, x0, x1}. Three nines side by side number 1-9 three times."""
    out = []
    for i, l in enumerate(ls):
        left = [(int(w.t), w) for w in l["w"] if NUM.match(w.t) and 1 <= int(w.t) <= 36]
        while True:
            best = None
            for s in range(len(left)):
                run = [left[s]]
                for m in left[s + 1:]:
                    if run[-1][0] < m[0] <= run[-1][0] + 3 and (m[0] == run[-1][0] + 1 or len(run) > 2): run.append(m)
                    elif m[0] <= run[-1][0] and len(run) > 6: break
                if len(run) >= 6 and run[0][0] in (1, 2, 3, 10, 11, 12, 19, 20, 28) and (best is None or len(run) > len(best)): best = run
            if not best: break
            used = {id(w) for _, w in best}; left = [x for x in left if id(x[1]) not in used]
            col = {k: w.x for k, w in best}; ks = sorted(col); first = 1 if ks[0] <= 3 else 10 if ks[0] <= 12 else 19 if ks[0] <= 20 else 28; last = first + (17 if first == 1 and ks[-1] > 9 else 8); col = {k: x for k, x in col.items() if first <= k <= last}; ks = sorted(col)
            half = [k for k in ks if k < first + 9]; gaps = [(col[b] - col[a]) / (b - a) for a, b in zip(half, half[1:])]; step = st.median(gaps) if gaps else 0
            if step <= 0 or sum(abs(g / step - 1) > 0.45 for g in gaps) > 1: continue
            for k in range(first, last + 1):            # a number of the header that could not be read stands between its neighbours
                if k not in col:
                    a = max([x for x in ks if x < k and (x - 1) // 9 == (k - 1) // 9], default=None); b = min([x for x in ks if x > k and (x - 1) // 9 == (k - 1) // 9], default=None)
                    if a and b: col[k] = col[a] + (col[b] - col[a]) * (k - a) / (b - a)
                    elif a: col[k] = col[a] + step * (k - a)
                    elif b: col[k] = col[b] - step * (b - k)
            if len(col) != last - first + 1: continue
            sums = {}
            for w in l["w"] + (ls[i - 1]["w"] if i and l["y"] - ls[i - 1]["y"] < step else []) + (ls[i + 1]["w"] if i + 1 < len(ls) and ls[i + 1]["y"] - l["y"] < step else []):
                for name, rx in SUM:
                    if rx.match(w.t) and name not in sums and w.x > col[first] and all(abs(w.x - x) > step * 0.4 for x in col.values()): sums[name] = w.x
            if last == 18 and first == 1:               # what stands between 9 and 10, and after 18, are the totals, named or not
                if col[10] - col[9] > step * 1.6: sums.setdefault("out", col[9] + min(step, (col[10] - col[9]) / 2))
                sums.setdefault("in", col[18] + step * 1.05); sums.setdefault("tot", sums["in"] + step * 1.1)
            out.append({"y": l["y"], "read": len(best), "col": col, "sums": {k: x for k, x in sums.items() if last > first + 8 or x - col[last] < step * 6}, "step": step, "left": min(col.values()) - step * 0.6})
    out.sort(key=lambda h: (h["y"], h["left"])); same = defaultdict(list)
    for h in out: same[round(h["y"])].append(h)
    for g in same.values():
        for a, b in zip(g, g[1:]): a["sums"] = {k: x for k, x in a["sums"].items() if x < b["left"]}; b["next"] = True; b["from"] = max([*a["col"].values(), *a["sums"].values()]) + a["step"] * 0.4
    return out


def heads_by_sum(ls, have):
    """Hole numbers that nobody can read (white on green, in a circle, over a drawing): nine yardages followed by a number that is exactly their sum are
    nine holes in their order. With "sum, whole" after it a nine is the back one. Only where no numbering was read for that place."""
    spots = []
    for l in ls:
        w = [(int(x.t.strip("|_.,'~- ")), x) for x in l["w"] if NUM.match(x.t.strip("|_.,'~- "))]; i = 0
        while i + 9 < len(w):
            nine = w[i:i + 9]; t = w[i + 9]; step = (nine[8][1].x - nine[0][1].x) / 8
            if step > 0 and all(40 <= v <= 700 for v, _ in nine) and t[0] == sum(v for v, _ in nine):
                whole = w[i + 10][1] if i + 10 < len(w) and t[0] < w[i + 10][0] < 9000 and w[i + 10][0] > 1.6 * t[0] else None; s = next((s for s in spots if abs(s["mid"] - nine[4][1].x) < 1.5 * step), None)
                if not s: s = {"mid": nine[4][1].x, "y": l["y"] - 0.5 * (nine[0][1].y1 - nine[0][1].y0), "x": [x.x for _, x in nine], "sum": t[1].x, "step": step, "whole": None}; spots.append(s)
                s["whole"] = s["whole"] or (whole and whole.x); i += 10
            else: i += 1
    spots.sort(key=lambda s: s["mid"]); best = {}
    for n, s in enumerate(spots):
        if len(spots) > 2 or any(h["left"] < s["mid"] < max(h["col"].values()) for h in have): continue
        back = bool(s["whole"]) or (n == 1 and not spots[0]["whole"]); first = 10 if back else 1; best[first] = {"y": s["y"], "read": 9, "col": {first + j: x for j, x in enumerate(s["x"])}, "sums": {"in" if back else "out": s["sum"], **({"tot": s["whole"]} if s["whole"] else {})}, "step": s["step"], "left": s["x"][0] - s["step"] * 0.6, "summed": True}
    out = sorted(best.values(), key=lambda h: h["left"])
    for h in out: h["y"] = min(x["y"] for x in out)
    for a, b in zip(out, out[1:]): b["next"] = True; b["from"] = max([*a["col"].values(), *a["sums"].values()]) + a["step"] * 0.4
    return out


def all_heads(ls):
    """Every header of the page. A nine whose numbers nobody could read, beside one whose numbers were read, is the other half of the same card."""
    h = heads(ls); more = heads_by_sum(ls, h)
    for b in more:
        a = max((a for a in h if a["y"] <= b["y"] + 2 and b["y"] - a["y"] < 1.2 * a["step"] and max(a["col"].values()) < b["left"]), key=lambda a: max(a["col"].values()), default=None)
        if a and not b.get("next"): b.update(y=a["y"], next=True); b["from"] = max([*a["col"].values(), *(x for x in a["sums"].values() if x < b["left"])]) + a["step"] * 0.4
    return sorted(h + more, key=lambda x: (x["y"], x["left"]))


def table(ws, ask=None, hs=None):
    """Every row under every hole header. `ask(boxes)` reads the boxes of a row again (pictures). `hs`: the headers, when another reading of the page found them."""
    ws = split_glued(ws); ls = lines(ws); hs = all_heads(ls) if hs is None else hs; rows = []; tops = sorted({h["y"] for h in hs})
    for a, h in enumerate(hs):
        below = min([y for y in tops if y > h["y"] + h["step"] * 0.3], default=1e9); hole = sorted(h["col"]); edge = max([*h["col"].values(), *h["sums"].values()]) + h["step"] * 0.6; up = h["y"] == tops[0] or h.get("summed")
        for l in ls:                                    # rows are printed under the numbers; a few cards print tees above them as well
            if not (h["y"] - (1e9 if up else 0) < l["y"] < below) or abs(l["y"] - h["y"]) < 2: continue
            vals = {}; sums = {}; label = []; extra = []; tall = st.median([w.y1 - w.y0 for w in l["w"]])
            for w in l["w"]:
                if w.x < h.get("from", -1e9): continue             # the nine to the left of this one
                if w.x < h["left"] - h["step"] * 0.2 or w.x > edge: (label if w.x < h["left"] else extra).append(w.t); continue
                near = min(hole, key=lambda k: abs(h["col"][k] - w.x)); d = abs(h["col"][near] - w.x); s = min(h["sums"], key=lambda k: abs(h["sums"][k] - w.x), default=None); t = w.t.strip("|_.,'~- ")
                if re.fullmatch(r"\d{6,8}", t) and w.x1 - w.x0 > h["step"] * 0.8:            # two boxes read as one number: 405 3338
                    cut = len(t) - 4; sums.setdefault(max(h["sums"], key=lambda k: h["sums"][k]), t[cut:]) if h["sums"] else None; continue
                if s and abs(h["sums"][s] - w.x) < min(h["step"] * 0.75, d + 1) and re.search(r"\d", t): sums.setdefault(s, t); continue
                if d < h["step"] * 0.5 and (NUM.match(t) or re.fullmatch(r"\d{1,3}\s*[/\\|]\s*\d{1,3}", t)):
                    if near in vals and not ask and vals[near] != t: vals[near] = f"{vals[near]}/{t}"       # two values printed in one box: both, for a person
                    else: vals.setdefault(near, t)
                    continue
                (label if w.x < h["left"] + h["step"] * 0.2 else extra).append(w.t)
            if len(vals) < max(5, len(hole) * 0.5): continue
            y0, y1 = min(w.y0 for w in l["w"]), max(w.y1 for w in l["w"]); mid, tall = l["y"], min(max(tall, 1), h["step"]); again = box = None
            if ask:
                box = lambda x: (x - h["step"] * 0.47, mid - tall * 0.95, x + h["step"] * 0.47, mid + tall * 0.95); names = list(h["sums"]); read = ask([box(h["col"][k]) for k in hole] + [box(h["sums"][k]) for k in names]); again = read[:len(hole)]
                for k, v in zip(names, read[len(hole):]):
                    if v: sums[k] = f"{sums[k]} {v}" if k in sums and sums[k] != str(v) else str(v)
            rows.append({"label": " ".join(label).strip(" :.|_-'\"~"), "holes": hole, "values": [vals[k].replace(" ", "").replace("\\", "/").replace("|", "/") if k in vals else None for k in hole], "again": again, "sums": sums, "extra": " ".join(extra), "at": [round(h["col"][hole[0]] - h["step"]), round(y0), round(h["col"][hole[-1]] + h["step"]), round(y1)], "y": l["y"], "block": a})
    # three nines side by side: the row's name stands once, at the left
    for r in rows:
        if not r["label"] and hs[r["block"]].get("next"): r["label"] = next((q["label"] for q in rows if q["label"] and q["block"] < r["block"] and abs(q["y"] - r["y"]) < hs[r["block"]]["step"] * 0.3), "")
    return rows


def standing(ws):
    """A card printed with one line per hole (web pages do): turned so that the holes run across."""
    ls = lines(ws); n = [(l, int(l["w"][0].t.split()[-1])) for l in ls if l["w"] and re.fullmatch(r"(hole\s*)?\d{1,2}", l["w"][0].t, re.I)]
    if len(n) < 9 or [v for _, v in n][:9] not in ([*range(1, 10)], [*range(10, 19)]): return None
    return [W(w.y0, w.y1, w.x0, w.x1, w.t) for w in ws]


def kind_of(r):
    v = [int(x) for x in r["values"] if x and NUM.match(x)]; lab = r["label"]
    if not v or SKIP.search(lab) or sum(x is not None and str(x) == str(h) for x, h in zip(r["values"], r["holes"])) >= len(v) * 0.6 and not PAR.search(lab): return None   # the hole numbers themselves
    if HCP.search(lab) and max(v) <= 18: return "handicap"
    if PAR.search(lab) and max(v) <= 6: return "par"
    if HOLE.search(lab) and v[:3] in ([1, 2, 3], [10, 11, 12]): return None
    if max(v) <= 6 and min(v) >= 3: return "par"
    if max(v) <= 18 and len(set(v)) == len(v): return None if v == sorted(v) else "handicap"
    if st.median(v) >= 80 and max(v) <= 800: return "yards"
    return None


def join(rows):
    """Front and back printed one under the other, or on two pages: the same label (or the same place in the same order) is one row."""
    f = [r for r in rows if r["holes"] == [*range(1, 10)]]; b = [r for r in rows if r["holes"] == [*range(10, 19)]]; whole = [r for r in rows if len(r["holes"]) > 9 or r["holes"][0] > 18]; key = lambda s: re.sub(r"[^a-z0-9]", "", s.lower())
    if not f or not b or len({r['block'] for r in f}) > 1 and len({r['block'] for r in b}) == 0: return whole + f + b
    out, used = [], set()
    for kind in ("yards", "par", "handicap"):
        ff, bb = [r for r in f if r["kind"] == kind], [r for r in b if r["kind"] == kind]
        for i, r in enumerate(ff):
            level_ = lambda q: q["page"] == r["page"] and abs(q["y"] - r["y"]) < (r["at"][3] - r["at"][1]) * 0.7
            j = next((j for j, q in enumerate(bb) if id(q) not in used and level_(q)), None)               # on the same line of the card
            if j is None: j = next((j for j, q in enumerate(bb) if id(q) not in used and key(q["label"]) == key(r["label"])), None)
            if j is None and len(ff) == len(bb) and id(bb[i]) not in used and (not key(bb[i]["label"]) or not key(r["label"])): j = i
            if j is None: out.append(r); continue
            q = bb[j]; used.add(id(q)); s = {**r["sums"]}
            for k, v in q["sums"].items(): s.setdefault(k, v)
            if "out" in q["sums"] and "in" not in q["sums"] and "out" in r["sums"]: s["in"] = q["sums"]["out"]
            out.append({**r, "label": r["label"] or q["label"], "holes": r["holes"] + q["holes"], "values": r["values"] + q["values"], "again": (r["again"] or [None] * 9) + (q["again"] or [None] * 9) if r["again"] or q["again"] else None, "sums": s, "extra": f"{r['extra']} {q['extra']}".strip()})
    return whole + out + [r for r in b if id(r) not in used]


def read_pages(pages, ask=None, hs=None):
    rows = []
    for n, ws in enumerate(pages):
        a = ask(n) if ask else None; got = table(ws, a, hs and hs[n])
        if not got and (t := standing(ws)): got = table(t)
        for r in got: r["page"] = n + 1; r["kind"] = kind_of(r)
        rows += got
    return join([r for r in rows if r["kind"]]), [r for r in rows if not r["kind"]]


# ---- what the card says about itself
def intv(x): return int(x) if x and NUM.match(str(x)) else None
def printed(r, k):
    """The numbers printed as a total. "3635" under the pars is 36/35 without its stroke."""
    x = [int(v) for v in re.findall(r"\d+", str(r["sums"].get(k) or "").replace(",", ""))]; return [int(str(v)[i:i + 2]) for v in x for i in (0, 2)] if r["kind"] == "par" and any(v > 999 for v in x) else x


def sums_ok(r):
    """None = nothing printed to compare with. Otherwise the list of totals that do not fit. ("36/35": the card prints two, one of them has to fit.)"""
    v = [intv(str(x).split("/")[0]) if x else None for x in r["values"]]; n = len(v); s = {k: printed(r, k) for k in r["sums"]}
    if any(x is None for x in v): return None
    want = {"in": sum(v)} if n == 9 and r["holes"][0] == 10 else {"tot": sum(v)} if n == 9 else {"out": sum(v[:9]), "in": sum(v[9:]), "tot": sum(v)}
    if n == 9 and "tot" not in s and r["holes"][0] != 10: want = {k: sum(v) for k in ("out", "in") if k in s}
    have = [(k, "/".join(map(str, s[k])), w, w in s[k]) for k, w in want.items() if s.get(k)]
    return None if not have else [(k, p, w) for k, p, w, fit in have if not fit]


def total(r, k):
    """The printed total: the reading that fits the holes if the readings differ, else what was read."""
    x = printed(r, k); v = [intv(str(q).split("/")[0]) if q else None for q in r["values"]]
    if None not in v:
        w = sum(v) if k == "tot" or len(v) == 9 else sum(v[:9]) if k == "out" else sum(v[9:])
        if w in x: return w
    return x[0] if x else None


def judge(r, other=None):
    """How sure a row is, from the second method (`other`: values) and from the card's own arithmetic."""
    v = r["values"]; miss = [h for h, x in zip(r["holes"], v) if x is None]; bad = sums_ok(r); n = [intv(x) for x in v]; once = r["kind"] == "handicap" and None not in n and (sorted(n) == [*range(1, len(n) + 1)] or (len(n) == 9 and len(set(n)) == 9 and len({x % 2 for x in n}) == 1))   # every index once; nine holes: 1-9, or all odd, or all even
    diff = [h for h, x, y in zip(r["holes"], v, other) if y is not None and x is not None and str(x) != str(y)] if other else []; both = other is not None and not diff and sum(y is not None for y in other) == len(v)
    two = [h for h, x in zip(r["holes"], v) if x and "/" in str(x)]      # one box, two values: which one a tee plays is for a person, whatever the sums say
    if miss or two: s = "conflict"
    elif bad == [] or once: s = "agreed" if both else "adds-up"
    elif bad: s = "conflict"
    elif r["kind"] == "handicap" and not once: s = "conflict"
    elif diff: s = "conflict"
    else: s = "agreed" if both else "one-method"
    return s, {k: x for k, x in (("unread", miss), ("two values", two), ("differ", diff), ("totals", [f"{k} printed {p}, holes {w}" for k, p, w in bad or []])) if x}


def mend(r):
    """A picture read twice by the same engine: where the two readings of a box differ, the one that makes the printed totals true is the reading, and
    only when exactly one choice does. Nothing is worked out from a total: a value nobody read stays null."""
    a = r.get("again")
    if not a: return r
    v = r["values"]; ok = (lambda x: x is not None and ((3 <= x <= 6) if r["kind"] == "par" else (1 <= x <= 18) if r["kind"] == "handicap" else 30 <= x <= 800))
    opts = [[str(q) for q in dict.fromkeys([intv(x), y]) if ok(q)] or [None] for x, y in zip(v, a)]; r = {**r, "first": v}; pick = [o[0] for o in opts]; open_ = [i for i, o in enumerate(opts) if len(o) > 1]
    if open_ and len(open_) <= 10 and None not in pick:
        import itertools
        good = []
        for c in itertools.product(*[opts[i] for i in open_]):
            t = list(pick)
            for i, x in zip(open_, c): t[i] = x
            q = {**r, "values": t}
            if (sorted(map(int, t)) == [*range(1, len(t) + 1)]) if r["kind"] == "handicap" else sums_ok(q) == []: good.append(t)
            if len(good) > 1: break
        if len(good) == 1: r["values"] = good[0]; r["chosen"] = [r["holes"][i] for i in open_]; return r
    r["values"] = pick; r["open"] = [r["holes"][i] for i in open_]; return r


def ratings(text):
    """Every "71.2/121" with the words before it. Whose it is, is said only when the words say it."""
    out = []; t = re.sub(r"\s+", " ", text)
    for m in RATE.finditer(t):
        r, s = float(m[1]), int(m[2])
        if not (25 <= r <= 85 and 55 <= s <= 155): continue
        before = t[max(0, m.start() - 40):m.start()]; after = t[m.end():m.end() + 12]; w = re.search(r"(\b(women'?s?|ladies'?)\b|\((w|l|f)\))\W*$", before, re.I) or re.match(r"\W*\((women|ladies|w|l)\)", after, re.I); mm = re.search(r"(\bmen'?s?\b|\(m\))\W*$", before, re.I) or re.match(r"\W*\((men|m)\)", after, re.I)
        out.append({"rating": r, "slope": s, "who": "women" if w else "men" if mm else None, "words": re.sub(r"[\d./()|:]+", " ", before).split()[-3:]})
    return out


def read_doc(data, kind, name="", sha=""):
    """One document: its rows box by box, and its ratings."""
    import card_grid as G
    rows, rates, engines, words_ = [], [], set(), set(); plain = []; note = lambda ws: plain.append(" ".join(w.t for w in ws)) or words_.update(x for w in ws for x in re.findall(r"[a-z]{4,}", w.t.lower()))
    if kind == "html":
        for n, ws in enumerate(html_pages(data)):
            for w in (ws, standing(ws)):
                if not w: continue
                hs = G.grid_of({"A": w})
                if hs: got = G.read_grid({"A": w}, lambda b: {}, hs, n + 1); rows += got; engines.add("A")
                if hs and got: break
        from bs4 import BeautifulSoup
        ws = [W(0, 1, i, i + 1, l) for i, l in enumerate(BeautifulSoup(data, "html.parser").get_text("\n", strip=True).split("\n"))]; note(ws); rates += G.rates({"A": ws}, [])
    else:
        text = pdf_pages(data) if kind == "pdf" else []
        for n, im in enumerate(pictures(data, kind)):
            a = text[n] if n < len(text) else []; got = []; hs = []; note(a)
            for w, turned in ((a, False), (a and standing(a), True)):         # the document's own words, checked by reading the same boxes in the picture
                if not w or got: continue
                hs = G.grid_of({"A": w}); k = im.width / page_width(data, n) if hs else 1; flip = (lambda b: (b[1], b[0], b[3], b[2])) if turned else (lambda b: b)
                if hs: got = G.read_grid({"A": w}, lambda bs: {"R": G.rapid_boxes(im, [tuple(v * k for v in flip(b)) for b in bs])}, hs, n + 1); engines |= {"A", "R"}
            if got: rows += got; rates += G.rates({"A": a}, [r for r in got]); continue
            best = None
            if max(im.size) > 3000: im = im.resize((round(im.width * 3000 / max(im.size)), round(im.height * 3000 / max(im.size))), 3)
            for turn in (0, 90, 270):                   # which way up: the second engine alone, quickly
                p = G.upright(im.rotate(turn, expand=True) if turn else im); r = G.rapid_page(p); hs = G.grid_of({"R": r}); note(r); seen = sum(len(h["col"]) for h in hs); many = sum(len(re.findall(r"(?<!\d)\d{3}(?!\d)", w.t)) for w in r)
                if best is None or (seen, many) > best[0]: best = ((seen, many), p, r)
                if seen >= 9 or turn == 0 and len(r) < 8: break
            (seen, many), p, r = best
            if seen < 9 and many < 12: rates += G.rates({"R": r}, []); engines.add("R"); continue        # a cover, a drawing, the local rules: no card on this page
            flat, k = level(p); words = {"R": r}; words["T11"], words["T6"] = ocr_page(flat, k); hs = []
            engines |= {"T", "R"}
            ask = lambda bs: {"T": ocr_boxes(flat, k, bs), "R": G.rapid_boxes(p, bs)}
            if hs := G.grid_of(words, ask): got = G.read_grid(words, ask, hs, n + 1); rows += got
            rates += G.rates(words, got)
    return {"raw": rows, "rates": rates, "engines": sorted(engines), "words": sorted(words_), "text": " ".join(plain)[:6000]}


def page_width(data, n):
    import pypdfium2 as pdfium
    return pdfium.PdfDocument(data)[n].get_width()


def against_map(rows, holes):
    """The course's own map, drawn by other people from the air: does each hole's par agree, and do the yardages follow the drawn lengths?"""
    out = {}; m = {h["num"]: h for h in holes}
    for r in rows:
        if r["kind"] == "par": n = [(h, intv(v), m[h]["par"]) for h, v in zip(r["holes"], r["values"]) if h in m and m[h].get("par") and intv(v)]; out.setdefault("par", []).append({"label": r["label"], "same": sum(a == b for _, a, b in n), "of": len(n), "differ": [f"{h}: card {a}, map {b}" for h, a, b in n if a != b]})
        if r["kind"] == "yards": n = [(h, intv(v) / m[h]["yards"]) for h, v in zip(r["holes"], r["values"]) if h in m and m[h].get("yards") and intv(v)]; mid = st.median([q for _, q in n]) if n else None; out.setdefault("yards", []).append({"label": r["label"], "of": len(n), "middle": mid and round(mid, 3), "far": [h for h, q in n if abs(q / mid - 1) > 0.2]})
    return out


COMMON = set("golf course courses club country park municipal county city the of at and resort links center centre public scorecard score card map gc cc hills ridge springs creek lake river".split())
words_of = lambda s: set(re.findall(r"[a-z0-9]{3,}", s.lower())) - COMMON


PLAIN = set("the of at and golf course courses club country gc cc".split())
glue = lambda t: re.sub(r"[^a-z]", "", t.lower())
one_word = lambda name: glue("".join(w for w in re.findall(r"[a-z]{2,}", name.lower()) if w not in PLAIN))
def joined(name, text):
    """The whole name, however it is divided: "Fox Creek" in "foxcreekscorecard.jpg", "Idylwyld" in "Idyl-Wyld-2014.jpg". Short names say too little."""
    return len(n := one_word(name)) >= 7 and n in glue(text)


def whose(text, own, others):
    """A site with several courses links to all their cards from every page. The name of another of its courses that the words of a document give, and not
    this course's name: that document is the other one's. None when nothing says so."""
    t = words_of(re.sub(r"([a-z])([A-Z])", r"\1 \2", text)); mine = words_of(own)
    if mine & t or joined(own, text): return None
    return next((o for o in others if (words_of(o) - mine) & t or joined(o, text) and one_word(o) not in one_word(own)), None)


def says(d, own, others, about=""):
    """Does something say that this document is the card of `own`, on a site that several courses share? The file's name or the words of its link name it; or the
    card's own words do and name none of the others (a card may list all its sister courses). A file named after two of them holds two cards. "Lake Park" is only ordinary words: then the whole name has to stand in the file's."""
    mine = words_of(own); file = called(d["name"]); last = urlparse(d["name"]).path.rsplit("/", 1)[-1]; name = [w for w in re.findall(r"[a-z]{3,}", own.lower()) if w not in PLAIN]
    theirs = set().union(*(words_of(o) for o in others)) - mine if others else set(); split = lambda s: words_of(re.sub(r"([a-z])([A-Z])", r"\1 \2", s))
    if split(file) & theirs or any(joined(o, last) and one_word(o) not in one_word(own) for o in others): return False
    if joined(own, last) or len(w := glue("".join(w for w in name if w in mine))) >= 7 and w in glue(last): return True
    if mine & split(file): return True
    if split(about) & theirs or not mine: return False
    if mine & split(about): return True
    return not (words_of(file) - words_of(urlparse(d["name"]).netloc.replace(".", " "))) and bool(mine & set(d["words"])) and not theirs & set(d["words"])


def disagree(a, b):
    """What two readings of cards of one club say differently at the same address (tee or golfers, hole). Only values both are certain of count."""
    at = lambda rows: {(r["kind"], (r.get("tee") or "").lower() if r["kind"] == "yards" else r["who"], h): v for r in rows for h, v, s in zip(r["holes"], r["values"], r["sure"]) if s == "high" and (r["kind"] != "yards" or r["tee"])}; x, y = at(a), at(b); both = [k for k in x if k in y]; return both, [f"{k[0]} {k[1]} hole {k[2]}: {x[k]} and {y[k]}" for k in both if x[k] != y[k]]


NOT_NAME = set("scorecard score card scorecards front back inside outside image images scaled final copy page print printable updated update version download golf course club file files side grid screenshot".split())
def called(url):
    """What a file is called besides "scorecard" and a date: a club with several courses names its files after them."""
    return " ".join(w for w in re.findall(r"[a-z]+", re.sub(r"([a-z])([A-Z])", r"\1 \2", urlparse(url).path.rsplit("/", 1)[-1].rsplit(".", 1)[0]).lower()) if len(w) > 2 and w not in NOT_NAME)


def largest(docs, what):
    """A site keeps one picture in several sizes: the largest is read. what(doc) -> (address, kind, bytes)."""
    out = {}
    for d in docs:
        u, k, n = what(d); key = re.sub(r"-\d{2,4}x\d{2,4}(?=\.\w+$)|-scaled(?=\.\w+$)", "", urlparse(u)._replace(query="").geturl())
        if key not in out or k == "image" and n > what(out[key])[2]: out[key] = d
    return list(out.values())


def played_twice(rows):
    """Nine holes whose card numbers them 1 to 18: every yardage of 10 to 18 is that of 1 to 9 again. It is a course of nine holes; a box that was doubtful the
    first time and certain the second is certain. The stroke indexes of the second round belong to no hole of their own and are kept in the row's notes."""
    y = [r for r in rows if r["kind"] == "yards"]
    if not y or any(len(r["holes"]) != 18 or r["values"][:9] != r["values"][9:] or None in r["values"] for r in y): return rows
    out = []
    for r in rows:
        if len(r["holes"]) != 18: out.append(r); continue
        v, s, why = list(r["values"][:9]), list(r["sure"][:9]), {h: w for h, w in r["why"].items() if int(h) < 10}; again = r["values"][9:]
        if r["kind"] != "handicap":
            for i in range(9):
                if s[i] != "high" and r["sure"][9 + i] == "high" and v[i] in (None, again[i]): v[i] = again[i]; s[i] = "high"; why.pop(str(i + 1), None)
        note = [f"the second time round: {' '.join(x or '?' for x in again)}"] if r["kind"] == "handicap" else []; out.append({**r, "holes": r["holes"][:9], "values": v, "sure": s, "why": why, "in": None, "tot": r.get("out"), "out": None, "totSure": ["tot"] if "out" in r["totSure"] else [], "notes": r["notes"] + note, "twice": True})
    return out


def one_course(docs, holes=None, own="", others=(), read=read_doc, shared=None, who=None):
    """docs: [(bytes, kind, name, sha[, {words, dated}])] -> the course's card as a proposal. The document with most certain values is the card, the newest first
    among those read about as well; a front and a back in two files are one card; the others are compared with it. What is not certain about the document as a
    whole (whose card it is, which of the club's courses) makes every value of it "low"."""
    import card_grid as G, card_identity as I
    who = who or {}; maps = who.get("maps") or {}      # who: {id, maps: {id: {hole: yards}}, place, site, proof}: what is known about whose card a card is
    not_ours = [(d[2], o) for d in docs if len(d) > 4 and (o := whose(f"{d[2]} {d[4].get('words') or ''}", own, others))]; docs = [d for d in docs if d[2] not in {u for u, _ in not_ours}]; about = {d[2]: d[4] if len(d) > 4 else {} for d in docs}; dated = {u: m.get("dated") for u, m in about.items()}
    got = []
    for data, kind, name, sha, *_ in largest(docs, lambda d: (d[2], d[1], len(d[0]))):
        try: r = read(data, kind, name, sha)
        except Exception as e: r = {"raw": [], "rates": [], "engines": [], "words": [], "error": f"{type(e).__name__}: {str(e)[:160]}"}
        got.append({"name": name, "sha": sha, **r, "rows": G.decide(r["raw"])})
    ground = lambda x: I.ground([[intv(dict(zip(r["holes"], r["values"])).get(h)) for h in range(1, (18 if max(r["holes"]) > 9 else 9) + 1)] for r in x["rows"] if r["kind"] == "yards"], who.get("id"), maps) if maps and x["rows"] else None
    for x in got: x["ground"] = ground(x)
    theirs = [x for x in got if (x["ground"] or {}).get("says") == "another"]      # its yardages are another course's holes
    if len(theirs) < len(got): not_ours += [(x["name"], f"another course ({x['ground']['is']}), by its yardages") for x in theirs]; got = [x for x in got if x not in theirs]
    mine = words_of(own); high = lambda d: sum(s == "high" for r in d["rows"] for s in r["sure"]); size = lambda d: 3 * high(d) + sum(v is not None for r in d["rows"] for v in r["values"]); halves = lambda d: {r["holes"][0] for r in d["rows"]} | ({10} if any(len(r["holes"]) == 18 for r in d["rows"]) else set())
    fronts, backs = [[d for d in got if halves(d) == {h} and high(d) > 8] for h in (1, 10)]
    for f in fronts:                                    # out and in, each in its own file
        b = next((b for b in backs if called(b["name"]) and set(called(b["name"]).split()) - {"out"} <= set(called(f["name"]).split()) | {"in"}), backs[0] if len(fronts) == len(backs) == 1 else None)
        if not b: continue
        raw = f["raw"] + [{**r, "page": r["page"] + 50} for r in b["raw"]]; rows = G.decide(raw)
        if sum(len(r["holes"]) == 18 for r in rows) > 2: got = [d for d in got if d is not f and d is not b] + [{**f, "raw": raw, "rows": rows, "rates": f["rates"] + b["rates"], "words": f["words"] + b["words"], "text": f.get("text", "") + " " + b.get("text", ""), "also": b["name"]}]; got[-1]["ground"] = ground(got[-1])
    of_us = lambda d: bool(mine & set(called(d["name"]).split())) or joined(own, urlparse(d["name"]).path.rsplit("/", 1)[-1]); home = [d for d in got if (d["ground"] or {}).get("says") == "this"]; ours = home or [d for d in got if others and of_us(d) and size(d) > 0]; got.sort(key=lambda d: -size(d)); top = size((ours or got)[0]) if got else 0; got.sort(key=lambda d: (bool(ours) and d not in ours, size(d) < top * 0.7, -(dated.get(d["name"]) or 0) if size(d) >= top * 0.7 else 0, -size(d))); d = got[0] if got else {"name": "", "rows": [], "rates": [], "sha": "", "words": [], "ground": None}; todo, doubt = [], []
    # is it this course's card, and which of its courses?
    said = says(d, own, others, about.get(d["name"], {}).get("words") or "")
    fits = (d.get("ground") or {}).get("says") == "this"; also = shared(d["name"]) if shared else []           # also: courses the crawler found this very document for
    card_says = bool(mine and (mine <= set(d["words"]) or joined(own, d.get("text", ""))) and not (others and set().union(*(words_of(o) for o in others)) - mine & set(d["words"]))) if d["rows"] else False
    file_says = True if others and says(d, own, others, about.get(d["name"], {}).get("words") or "") and (mine & words_of(called(d["name"]) + " " + (about.get(d["name"], {}).get("words") or "")) or joined(own, urlparse(d["name"]).path)) else False if others and not said and whose(f"{called(d['name'])}", own, others) else None
    identity = I.verdict(card_says, I.printed(d.get("text", ""), who.get("place"), who.get("site")), file_says, bool(others), d.get("ground"), also, who.get("proof") or "")
    if who and d["rows"] and identity["state"] != "proved": doubt.append("whose card is this? " + ("; ".join(identity["against"]) or (f"only this says that it is this course's: {identity['for'][0]}" if identity["for"] else "nothing but the website says that it is this course's")))
    if others and not said and not fits: doubt.append("the club's site has several courses and nothing says whose card this is")
    cards = [d]; others_ = {}; file = lambda x: set(called(x["name"]).split()); elsewhere = lambda x: others and of_us(d) and file(x) and not of_us(x)       # a site of several courses: "Grant-26.png" is not a card of Dretzka's
    not_ours = [*not_ours, *((x["name"], "another course of the site, by the file's name") for x in got[1:] if elsewhere(x))]; got = [d, *(x for x in got[1:] if not elsewhere(x))] if got else got
    for x in got[1:]:
        both, diff = disagree(d["rows"], x["rows"])
        if len(both) >= 18 and len(diff) > 0.5 * len(both): cards.append(x)
        elif diff: others_[x["name"]] = diff
    m = against_map(d["rows"], holes) if holes and d["rows"] else None; best = max((p for p in (m or {}).get("par", []) if p["of"] >= 5), key=lambda p: p["same"] / p["of"], default=None)
    unlike = f"is this the card of this course? The map's par is another at {best['of'] - best['same']} of {best['of']} holes ({', '.join(best['differ'][:6])})" if best and best["same"] < best["of"] * 0.75 else ""
    if unlike and others and not fits: doubt.append(unlike)
    if also and not said and not fits: doubt.append("the same document was found for " + ", ".join(also) + ": whose card is it?")
    names = [called(x["name"]) for x in cards]
    if len(cards) > 1:
        if others and not all(of_us(x) for x in cards): cards = [d]; doubt.append("the club's site has cards of several courses, and not every one says whose it is")
        elif len(set(names)) == len(names) and all(names):
            for x, n in zip(cards, names):
                for r in x["rows"]: r["layout"] = n.title()
            todo.append("the club has " + str(len(cards)) + " cards with other holes: " + ", ".join(n.title() for n in names) + "; the names come from the files")
        else: cards = [d]; doubt.append("the club has another card with other holes, and nothing says which course is which")
    fronts = {(r["page"], r["block"]) for r in d["rows"] if r["holes"][0] == 1 and r["kind"] == "yards"}
    if len(fronts) > 1: doubt.append(f"{len(fronts)} sets of holes 1 to {'18' if any(len(r['holes']) == 18 for r in d['rows']) else '9'} on one card: which course or nine each is has to be said")
    twice = [t for t, n in Counter(((r["tee"] or "").lower(), r["holes"][0]) for r in played_twice(d["rows"]) if r["kind"] == "yards" and r["tee"] and not any(q is not r and q["values"] == r["values"] and q["tee"] == r["tee"] for q in d["rows"])).items() if n > 1]
    if len(twice) > 1 and len(fronts) < 2: doubt.append(f"{len(twice)} tees stand on it twice, each time with other yardages: two sets of holes on one card, and which course each is has to be said")
    for x in cards: x["rows"] = G.addressed(played_twice(x["rows"]))
    rows = [{**r, "from": {"document": x["name"], "sha256": x["sha"], "page": r["page"], "at": r["at"]}} for x in cards for r in x["rows"]]
    if doubt:
        for r in rows: r["why"] = {str(h): r["why"].get(str(h)) or "whose card it is" for h in r["holes"]}; r["sure"] = ["low"] * len(r["sure"]); r["totSure"] = []
    rate = G.agreed([q for x in ([d] if len(cards) > 1 else got) for q in x["rates"]])
    if doubt or len(cards) > 1:
        for q in rate: q["sure"] = "low"
    k = lambda t: [r for r in rows if r["kind"] == t]; todo = doubt + todo
    if not k("yards"): todo.append("no yardage row could be read")
    if not k("par"): todo.append("no par row could be read")
    if not k("handicap"): todo.append("no stroke index row could be read")
    for r in rows:
        low = [h for h, s in zip(r["holes"], r["sure"]) if s != "high"]
        if r["kind"] == "yards" and not (r["tee"] and r["teeSure"]): todo.append(f"which tee is this? \"{r['label'][:40]}\": {' '.join(v or '?' for v in r['values'][:4])} ...")
        if r["kind"] != "yards" and r["who"] == "unsaid": todo.append(f"{r['kind']} \"{r['label'][:30]}\": the card does not say for whom")
        if low and not doubt: todo.append(f"{r['kind']} \"{(r.get('tee') or r['label'])[:30]}\": hole{'s' if len(low) > 1 else ''} {', '.join(map(str, low[:18]))}: {'; '.join(r['notes']) or next(iter(r['why'].values()))}")
    if not rate: todo.append("no rating was found")
    if holes and rows and max(max(r["holes"]) for r in rows) < max(h["num"] for h in holes): todo.append(f"the map has {len(holes)} holes, {max(len(r['holes']) for r in rows)} were read")
    if unlike and unlike not in todo: todo.append(unlike)
    day = lambda n: time.strftime("%Y-%m-%d", time.gmtime(dated[n])) if dated.get(n) else "no date"
    todo += [f"another card of the club's ({day(n)}, this one {day(d['name'])}) says otherwise: {'; '.join(w[:8])}" for n, w in others_.items()]
    return {**({"error": d["error"]} if d.get("error") else {}), "status": "nothing-read" if not rows else "review" if todo else "ready-for-review", "document": d["name"], "identity": identity, **({"also": d["also"]} if d.get("also") else {}), **({"dated": day(d["name"])} if dated.get(d["name"]) else {}), "rows": rows, "ratings": rate, "todo": todo, **({"map": m} if m else {}), "others": [{"document": x["name"], "rows": len(x["rows"]), **({"differs": others_[x["name"]][:20]} if x["name"] in others_ else {}), **({"error": x["error"]} if "error" in x else {})} for x in got if x not in cards] + [{"document": u, "of": o} for u, o in not_ours]}


def when(m):
    """The day a server says a file was changed. Not every server writes it the way it should."""
    for f in (parsedate_to_datetime, lambda x: datetime.fromisoformat(x.replace("Z", "+00:00"))):
        try: return int(f(m).timestamp())
        except (ValueError, TypeError, AttributeError, OverflowError): pass
    return None


def kind_file(p, data): return "pdf" if data[:4] == b"%PDF" else "html" if b"<" in data[:200] and (b"<html" in data[:4000].lower() or b"<table" in data.lower()) else "image"


def main():
    a = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter); a.add_argument("files", nargs="*", type=Path); a.add_argument("--crawl", type=Path); a.add_argument("--maps", type=Path, action="append", default=[], help="maps.ndjson.gz of osm_read.mjs --maps; give every state's: a card is compared with all of them"); a.add_argument("--out", type=Path); a.add_argument("--only", default=""); a.add_argument("--jobs", type=int, default=3); o = a.parse_args()
    if o.files:
        docs = [(d := p.read_bytes(), kind_file(p, d), p.name, hashlib.sha256(d).hexdigest()) for p in o.files]; r = one_course(docs); s = json.dumps(r, ensure_ascii=False, indent=1)
        print(s) if not o.out else o.out.write_text(s); return 0
    from concurrent.futures import ProcessPoolExecutor
    import card_identity as I
    maps, ground = {}, {}
    for f in o.maps:
        for l in gzip.open(f, "rt"):
            if l.strip(): m = json.loads(l); ground.update({m["id"]: g} if (g := I.drawn(m["map"])) else {}); maps[m["id"]] = [{"num": int(h.get("ref") or h.get("num") or 0), "par": h.get("par"), "yards": h.get("teeToGreenYds")} for h in m["map"]["holes"]]
    db = sqlite3.connect(o.crawl / "crawl.sqlite"); by = defaultdict(list); o.out.mkdir(parents=True, exist_ok=True); only = set(filter(None, o.only.split(",")))
    host = lambda u: urlparse(u or "").netloc.lower().removeprefix("www.")
    for c, u, s, k, w, m in db.execute("SELECT course,doc.url,doc.sha,doc.kind,words,modified FROM doc LEFT JOIN page USING(url) WHERE gone IS NULL ORDER BY course,doc.url"): by[c].append((u, s, k, w, when(m)))
    sites = defaultdict(list); names = {}
    told = {}
    for c, n, u, p, w in db.execute("SELECT id,name,site,place,proof FROM course"): names[c] = n or ""; sites[host(u)].append(c); told[c] = {"id": c, "maps": ground, "place": json.loads(p) if p else {}, "site": u or "", "proof": w or ""}
    near = {c: [names[x] for x in g if x != c] for h, g in sites.items() if h for c in g}
    used = defaultdict(set)
    for c, l in by.items():
        for d in l: used[d[1]].add(c)
    tool = hashlib.sha1((inspect.getsource(read_doc) + "".join(inspect.getsource(f) for f in (html_pages, pdf_pages, pictures, ocr_page, ocr_boxes, level)) + (Path(__file__).parent / "card_grid.py").read_text()).encode()).hexdigest()[:12]; keep = o.out / "read"; keep.mkdir(exist_ok=True); todo = [c for c in by if not only or c in only]
    want = {d[1]: (str(o.crawl / "docs" / d[1]), d[2], str(keep / f"{d[1][:24]}.{tool}.json")) for c in todo for d in largest(by[c], lambda d: (d[0], d[2], (o.crawl / "docs" / d[1]).stat().st_size))}; want = {s: w for s, w in want.items() if not Path(w[2]).exists()}; size = lambda w: Path(w[0]).stat().st_size
    with ProcessPoolExecutor(o.jobs) as ex:                # one document, one reading, whichever course asks for it
        for n, (s, sec, err) in enumerate(ex.map(read_file, sorted(want.values(), key=size, reverse=True)), 1): print(f"  {n}/{len(want)} {s} {sec:.0f} s {err}", flush=True)
    def read(data, kind, name, sha): return json.loads((keep / f"{sha[:24]}.{tool}.json").read_text())
    for c in todo:
        r = one_course([((o.crawl / "docs" / s).read_bytes(), k, u, s, {"words": w, "dated": t}) for u, s, k, w, t in by[c]], maps.get(c), names.get(c, ""), near.get(c, []), read, lambda doc: sorted({names.get(x, x) for u, h, *_ in by[c] if u == doc for x in used[h] if x != c}), told.get(c))
        (o.out / f"{c}.json").write_text(json.dumps({"id": c, "reader": tool, **r}, ensure_ascii=False)); print(c, r["status"], names.get(c, ""), f"{sum(x == 'high' for q in r['rows'] for x in q['sure'])} certain of {sum(len(q['values']) for q in r['rows'])}", flush=True)
    return 0


def read_file(job):
    path, kind, out = job; t = time.time(); data = Path(path).read_bytes()
    try: r = read_doc(data, kind); err = ""
    except Exception as e: r = {"raw": [], "rates": [], "engines": [], "words": [], "error": f"{type(e).__name__}: {str(e)[:160]}"}; err = r["error"]
    Path(out).write_text(json.dumps(r, ensure_ascii=False)); return Path(path).name[:12], time.time() - t, err


if __name__ == "__main__": sys.exit(main())
