#!/usr/bin/env python3
"""card_read.py on cards made up here. Run: python3 tools/courses/test_card_read.py (beautifulsoup4, pdfplumber, pypdfium2, pillow, opencv, tesseract)"""
import io, json, sys, tempfile
from pathlib import Path
HERE = Path(__file__).resolve().parent; sys.path.insert(0, str(HERE)); sys.dont_write_bytecode = True
import card_read as c, card_accuracy
PASS = FAIL = 0
def ok(x, m):
    global PASS, FAIL
    if x: PASS += 1
    else: FAIL += 1; print("  FAIL:", m)
P = [4, 4, 3, 5, 4, 4, 3, 4, 5, 4, 3, 5, 4, 4, 4, 3, 4, 5]; H = [7, 3, 17, 1, 9, 13, 15, 5, 11, 8, 18, 2, 10, 6, 14, 16, 4, 12]; B = [401, 388, 172, 531, 377, 402, 189, 415, 520, 366, 158, 548, 391, 420, 405, 203, 399, 512]; R = [x - 60 for x in B]
def row(name, v, sums=True): return [name, *v[:9], sum(v[:9]) if sums else "", *v[9:], sum(v[9:]) if sums else "", sum(v) if sums else ""]
CARD = [["Hole", *range(1, 10), "OUT", *range(10, 19), "IN", "TOT"], row("Blue 71.2/128", B), row("Red (L) 70.1/119", R), row("Par", P), row("Handicap", H, False), ["Attest", *[""] * 21]]
def html(rows): return ("<html><body><table>" + "".join("<tr>" + "".join(f"<td>{x}</td>" for x in r) + "</tr>" for r in rows) + "</table></body></html>").encode()
def picture(rows, dark=(), rotate=0, size=26):
    from PIL import Image, ImageDraw, ImageFont
    f = next((ImageFont.truetype(p, size) for p in ("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf") if Path(p).exists()), ImageFont.load_default(size)); w, h, left = 78, 56, 280; im = Image.new("RGB", (left + w * (len(rows[0]) - 1) + 40, h * len(rows) + 60), "white"); d = ImageDraw.Draw(im)
    for i, r in enumerate(rows):
        y = 30 + i * h
        if i in dark: d.rectangle((20, y, im.width - 20, y + h), fill=(20, 60, 140))
        x = 20
        for j, v in enumerate(r): ww = left - 20 if j == 0 else w; d.rectangle((x, y, x + ww, y + h), outline="black", width=2); t = str(v); d.text((x + (10 if j == 0 else (ww - d.textlength(t, f)) / 2), y + (h - size) / 2 - 2), t, "white" if i in dark else "black", f); x += ww
    im = im.rotate(rotate, expand=True) if rotate else im; b = io.BytesIO(); im.save(b, "PNG"); return b.getvalue(), im
def pdf(pages):
    """A small PDF with real text: (x, y, words) on each page."""
    objs = ["<< /Type /Catalog /Pages 2 0 R >>", None, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"]; kids = []
    for words in pages: s = "BT /F1 9 Tf " + " ".join(f"1 0 0 1 {x} {y} Tm ({t}) Tj" for x, y, t in words) + " ET"; objs.append(f"<< /Length {len(s)} >>\nstream\n{s}\nendstream"); objs.append(f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 900 400] /Contents {len(objs)} 0 R /Resources << /Font << /F1 3 0 R >> >> >>"); kids.append(f"{len(objs)} 0 R")
    objs[1] = f"<< /Type /Pages /Kids [{' '.join(kids)}] /Count {len(kids)} >>"; out, at = "%PDF-1.4\n", []
    for i, o in enumerate(objs): at.append(len(out)); out += f"{i + 1} 0 obj\n{o}\nendobj\n"
    x = len(out); return (out + f"xref\n0 {len(objs) + 1}\n0000000000 65535 f \n" + "".join(f"{a:010} 00000 n \n" for a in at) + f"trailer << /Size {len(objs) + 1} /Root 1 0 R >>\nstartxref\n{x}\n%%EOF").encode("latin1")
def words(rows): return [(40 if j == 0 else 150 + j * 32 - 2 * len(str(v)), 350 - i * 22, v) for i, r in enumerate(rows) for j, v in enumerate(r) if v != ""]
def find(r, kind, label=""): return next((x for x in r["rows"] if x["kind"] == kind and label.lower() in x["label"].lower()), None)
def vals(x): return x and [int(v) if v and v.isdigit() else v for v in x["values"]]

r = c.one_course([(html(CARD), "html", "card.html", "ab")]); b = find(r, "yards", "Blue")
ok(vals(b) == B and vals(find(r, "yards", "Red")) == R and vals(find(r, "par")) == P and vals(find(r, "handicap")) == H, "a web table is read box by box"); ok((b["out"], b["in"], b["tot"]) == (sum(B[:9]), sum(B[9:]), sum(B)) and b["sure"] == "adds-up", f"with its printed totals: {b['sure']}")
ok(b["from"]["document"] == "card.html" and b["from"]["sha256"] == "ab" and b["from"]["methods"] == ["text"], "and where it stands"); ok([(x["rating"], x["slope"], x["who"]) for x in r["ratings"]] == [(71.2, 128, None), (70.1, 119, "women")], f"ratings; whose, only when the card says it: {r['ratings']}")
bad = json.loads(json.dumps(CARD)); bad[1][5] = 337; r = c.one_course([(html(bad), "html", "x", "")]); b = find(r, "yards", "Blue"); ok(b["sure"] == "conflict" and b["values"][4] == "337" and "out printed" in b["why"]["totals"][0] and r["status"] == "review", "a total that does not add up is said, and nothing is corrected")
hole = json.loads(json.dumps(CARD)); hole[1][3] = ""; r = c.one_course([(html(hole), "html", "x", "")]); b = find(r, "yards", "Blue"); ok(b["values"][2] is None and b["sure"] == "conflict" and b["why"]["unread"] == [3], "a box with nothing in it stays empty, although the total would give it away")
two = json.loads(json.dumps(CARD)); two[4][2] = "3/5"; r = c.one_course([(html(two), "html", "x", "")]); b = find(r, "handicap"); ok(b["values"][1] == "3/5" and b["sure"] == "conflict", "two values in one box: both are kept, for a person")
tp = json.loads(json.dumps(CARD)); tp[3][1] = "4/5"; r = c.one_course([(html(tp), "html", "x", "")]); b = find(r, "par"); ok(b["values"][0] == "4/5" and b["sure"] == "conflict" and b["why"] == {"two values": [1]} and r["status"] == "review", f"two pars in one box are for a person, also when the sums are right: {b['sure']}")
dup = json.loads(json.dumps(CARD)); dup[4][2] = 7; r = c.one_course([(html(dup), "html", "x", "")]); ok(find(r, "handicap")["sure"] == "conflict", "a stroke index twice is a conflict")
nototal = [x[:10] + x[11:20] for x in CARD]; r = c.one_course([(html(nototal), "html", "x", "")]); ok(vals(find(r, "yards", "Blue")) == B and find(r, "yards", "Blue")["sure"] == "one-method", "no totals printed: read once is not called sure")
stand = [["Hole", "Par", "Blue", "Handicap"]] + [[i + 1, P[i], B[i], H[i]] for i in range(18)]; r = c.one_course([(html(stand), "html", "x", "")]); ok(vals(find(r, "yards", "Blue")) == B and vals(find(r, "par")) == P, f"a card with one line for each hole: {[(x['kind'], x['label'], len(x['values'])) for x in r['rows']]}")
halves = [[x[:11] for x in CARD], [[x[0], *x[11:21]] for x in CARD]]; r = c.one_course([(pdf([words(halves[0]), words(halves[1])]), "pdf", "two.pdf", "")]); b = find(r, "yards", "Blue"); ok(vals(b) == B and b["holes"] == [*range(1, 19)], f"front and back on two pages are one row: {b and b['values']}")
ok(b and b["from"]["methods"] == ["text", "ocr"] and b["sure"] == "agreed", f"a PDF is read twice, by its text and by its look: {b and (b['from']['methods'], b['sure'], b.get('why'))}")
nines = [["Hole", *range(1, 10), "", *range(1, 10)], ["Gold", *B[:9], "", *B[9:]], ["Par", *P[:9], "", *P[9:]]]; r = c.one_course([(html(nines), "html", "x", "")]); g = [x for x in r["rows"] if x["kind"] == "yards"]; ok([vals(x) for x in g] == [B[:9], B[9:]] and all(x["label"] == "Gold" and x["holes"] == [*range(1, 10)] for x in g), f"named nines side by side stay nines, each with the row's name: {[(x['label'], x['holes'][0], len(x['values'])) for x in g]}")
ok(c.one_course([(html([["a", 1], ["b", 2]]), "html", "x", "")])["status"] == "nothing-read" and "error" in json.dumps(c.one_course([(b"%PDF broken", "pdf", "x", "")])), "no card, or a broken file: nothing is made up, and the error is kept")
# pictures
png, im = picture(CARD, dark=(0, 1)); r = c.one_course([(png, "image", "card.png", "")]); b, d = find(r, "yards", "Blue"), find(r, "yards", "Red"); ok(vals(b) == B and vals(d) == R and b["sure"] == d["sure"] == "adds-up" and "one-engine-twice" in b["from"]["methods"], f"a picture, light on dark too; one engine is never called agreed: {b and (b['values'], b['sure'])}")
png, _ = picture(CARD, rotate=90); r = c.one_course([(png, "image", "x", "")]); ok(vals(find(r, "yards", "Blue")) == B, "a card that lies on its side")
nohead = [[""] * len(CARD[0])] + CARD[1:]; png, _ = picture(nohead); r = c.one_course([(png, "image", "x", "")]); b = find(r, "yards", "Blue"); ok(vals(b) == B and b["holes"] == [*range(1, 19)], f"hole numbers nobody can read: nine yardages and their exact sum tell the columns: {b and b['values']}")
m = c.against_map([{"kind": "par", "label": "Par", "holes": [1, 2], "values": ["4", "5"]}, {"kind": "yards", "label": "B", "holes": [1, 2, 3], "values": ["400", "380", "150"]}], [{"num": 1, "par": 4, "yards": 398}, {"num": 2, "par": 4, "yards": 377}, {"num": 3, "par": 3, "yards": 300}]); ok(m["par"][0]["differ"] == ["2: card 5, map 4"] and m["yards"][0]["far"] == [3], f"against the map: differences are named, not settled: {m}")
card = {"id": "x", "name": "T", "layouts": [{"name": "", "tees": [{"name": "Blue", "yards": " ".join(map(str, B)), "rating": 71.2, "slope": 128}, {"name": "Red", "yards": " ".join(map(str, R))}], "lines": [{"label": "Par", "kind": "par", "values": " ".join(map(str, P))}]}]}
got = c.one_course([(html([*CARD[:2], *CARD[3:]]), "html", "x", "")]); n, bad = card_accuracy.score(card, got); ok(n["yards"]["right"] == 18 and n["yards"]["row not found"] == 18 and n["par"]["right"] == 18 and n["ratings"]["right"] == 1, f"the accuracy count: a row that was not read is not hidden behind another: {dict(n['yards'])}")
apart = [[*x[:11], ""] + x[11:] for x in CARD]; apart[0] = ["Hole", *range(1, 10), "OUT", *[""] * 11, "TOT"]; png, _ = picture(apart); r = c.one_course([(png, "image", "x", "")]); b = find(r, "yards", "Blue"); ok(vals(b) == B and vals(find(r, "handicap")) == H, f"two halves side by side, the second one's numbers unread: one row of eighteen: {b and b['values']}")
# several documents of one club
turned = [CARD[0], *[[x[0], *x[11:20], x[20], *x[1:10], x[10], x[21]] for x in CARD[1:5]]]; two = [(html(CARD), "html", "old.html", "", {"words": "Scorecard", "dated": 1487606400}), (html(turned), "html", "new.html", "", {"words": "Scorecard", "dated": 1620417600})]
r = c.one_course(two); ok(r["document"] == "new.html" and r["dated"] == "2021-05-07" and r["status"] == "review" and "2017-02-20" in r["todo"][-1] and "other way round" in r["todo"][-1], f"an old card and a new one with the nines turned: the new one is read, and a person is told: {r['todo']}")
ok(c.one_course([two[0], (two[0][0], "html", "same.html", "")])["status"] == c.one_course(two[:1])["status"], "the same card twice is nothing to review")
r = c.one_course([(html(CARD), "html", "https://city.example/media/1", "", {"words": "The Glen Golf Park score card"})], None, "Odana Hills Golf Course", ["The Glen Golf Park", "Monona Golf Course"]); ok(r["status"] == "nothing-read" and r["others"] == [{"document": "https://city.example/media/1", "of": "The Glen Golf Park"}], f"a card of another course of the same site is not this one's: {r['others']}")
ok(c.whose("MononaScorecard.png", "Monona Golf Course", ["The Glen Golf Park"]) is None and c.whose("scorecard.pdf", "Monona Golf Course", ["The Glen Golf Park"]) is None, "its own card, or one that says nothing, is")
other = [{"num": i + 1, "par": 3, "yards": 120} for i in range(18)]; r = c.one_course(two[:1], other); ok(r["status"] == "review" and any(t.startswith("is this the card of this course?") for t in r["todo"]), "a championship card on the page of the short course: the map does not agree, and that is asked")
r = c.one_course([(html([x[:11] for x in CARD]), "html", "x", "")], [{"num": i + 1, "par": P[i], "yards": B[i]} for i in range(18)]); ok(r["status"] == "review" and "the map has 18 holes, 9 were read" in r["todo"], "half a card is not ready for an eighteen-hole course")
print(f"card_read: {PASS} passed, {FAIL} failed"); sys.exit(1 if FAIL else 0)
