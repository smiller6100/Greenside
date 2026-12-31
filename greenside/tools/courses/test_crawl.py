#!/usr/bin/env python3
"""crawl.py against websites made up here, on this machine. No outside request. Run: python3 tools/courses/test_crawl.py (needs beautifulsoup4)"""
import gzip, json, subprocess, sys, tempfile, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
HERE = Path(__file__).resolve().parent; sys.path.insert(0, str(HERE)); sys.dont_write_bytecode = True
import crawl
PASS = FAIL = 0
def ok(c, m):
    global PASS, FAIL
    if c: PASS += 1
    else: FAIL += 1; print("  FAIL:", m)
PDF = b"%PDF-1.4 card one" + b"x" * 200; PIC = b"\xff\xd8\xff" + b"p" * 20000; asked = []; W = {}
page = lambda title, body="", n=1: f"<html><head><title>{title}</title></head><body><h1>{title}</h1>{body}<p>{'Golf and tee times. ' * 30 * n}</p></body></html>".encode()
class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_GET(self):
        host = self.headers["Host"].split(":")[0]; asked.append((time.time(), host, self.path, self.headers.get("User-Agent"), self.headers.get("If-None-Match"))); r = W.get((host, self.path)); r = r() if callable(r) else r
        if r is None: r = (404, "text/html", b"no")
        code, kind, body, *h = r; tag = '"%s"' % hash(body)
        if code == 200 and self.headers.get("If-None-Match") == tag: self.send_response(304); self.end_headers(); return
        self.send_response(code); self.send_header("Content-Type", kind); self.send_header("ETag", tag)
        for k, v in (h[0] if h else {}).items(): self.send_header(k, v)
        self.end_headers(); self.wfile.write(body)
srv = ThreadingHTTPServer(("127.0.0.1", 0), H); P = srv.server_address[1]; threading.Thread(target=srv.serve_forever, daemon=True).start()
# names of this machine: 127.0.0.2 ... stand for different sites
IP = {n: f"127.0.0.{i + 2}" for i, n in enumerate("good refuse wall ai broken wrong none moved table late slow".split())}; U = lambda n, p="/": f"http://{IP[n]}:{P}{p}"
class S2(ThreadingHTTPServer): pass
for ip in IP.values(): threading.Thread(target=S2((ip, P), H).serve_forever, daemon=True).start()
def put(n, p, code=200, kind="text/html", body=b"", **h): W[(IP[n], p)] = (code, kind, body, {k.replace("_", "-"): v for k, v in h.items()})
def setup():
    W.clear()
    put("good", "/robots.txt", kind="text/plain", body=b"User-agent: *\nDisallow: /private\n"); put("good", "/", body=page("Oak Hollow Golf Club", '<a href="/course">The Course</a><a href="/private/scorecard.pdf">Old scorecard</a><a href="https://www.golfnow.com/x">Scorecard on GolfNow</a><a href="/giftcard">Gift card</a>')); put("good", "/course", body=page("Course", '<a href="/f/card.pdf">Download our Scorecard</a><img src="/f/scorecard.jpg" alt="">')); put("good", "/f/card.pdf", kind="application/pdf", body=PDF); put("good", "/f/scorecard.jpg", kind="image/jpeg", body=PIC)
    put("refuse", "/robots.txt", kind="text/plain", body=b"User-agent: *\nDisallow: /\n"); put("refuse", "/", body=page("Refuse Golf Club"))
    put("wall", "/", 403, body=b"<title>Attention Required!</title>you have been blocked")
    put("ai", "/robots.txt", kind="text/plain", body=b"User-agent: ClaudeBot\nUser-agent: GPTBot\nDisallow: /\n\nUser-agent: *\nAllow: /\n"); put("ai", "/", body=page("Ai Golf Club"))
    put("broken", "/robots.txt", 500); put("broken", "/", body=page("Broken Golf Club")); put("wrong", "/", body=page("Pine Lake Golf Club")); put("none", "/", body=page("Nothing Golf Course", '<a href="/rates">Rates</a>')); put("none", "/rates", body=page("Rates"))
    put("table", "/", body=page("Tabletop Golf", "<table>" + "".join("<tr><td>%s</td>%s</tr>" % (l, "".join(f"<td>{v}</td>" for v in r)) for l, r in (("Hole", range(1, 10)), ("Par", [4] * 9), ("Blue", range(301, 310)))) + "</table>"))
    put("late", "/", body=page("Late Golf Club", '<a href="/card.pdf">Scorecard</a>')); put("late", "/card.pdf", 403)
    put("moved", "/", 301, Location=U("good")); W[(IP["moved"], "/")] = (301, "text/html", b"", {"Location": U("refuse")})
    put("slow", "/robots.txt", kind="text/plain", body=b"User-agent: *\nCrawl-delay: 1\n"); put("slow", "/", body=page("Slow Golf Club", '<a href="/s.pdf">Scorecard</a>')); put("slow", "/s.pdf", kind="application/pdf", body=PDF)
NAMES = {"good": "Oak Hollow Golf Course", "refuse": "Refuse Golf Club", "wall": "Wall Golf Club", "ai": "Ai Golf Club", "broken": "Broken Golf Club", "wrong": "Cedar Ridge Golf Club", "none": "Nothing Golf Course", "table": "Tabletop Golf", "late": "Late Golf Club", "slow": "Slow Golf Club", "moved": "Moved Golf Club"}
with tempfile.TemporaryDirectory() as t:
    t = Path(t); (t / "a").mkdir(); setup()
    rows = [{"id": f"osm_{k}", "tags": {"name": v, "website": U(k)}} for k, v in NAMES.items()] + [{"id": "osm_no", "tags": {"name": "Nowhere"}}, {"id": "osm_fb", "tags": {"name": "Social", "website": "https://www.facebook.com/x"}}, {"id": "osm_out", "tags": {"name": "Outside", "website": "https://outside.example/"}}]
    with gzip.open(t / "a/ground.ndjson.gz", "wt") as f: f.write("\n".join(map(json.dumps, rows)))
    (t / "hosts").write_text("\n".join(IP.values())); crawl.GAP = 0.05
    def go(*a):
        sys.argv = ["crawl.py", str(t / "a"), str(t / "w"), "--hosts", str(t / "hosts"), *a]; asked.clear(); net0 = crawl.Net.__init__.__defaults__; crawl.Net.__init__.__defaults__ = (None, 0.05, None)
        import io, contextlib
        with contextlib.redirect_stdout(io.StringIO()): crawl.main()
        crawl.Net.__init__.__defaults__ = net0; s = crawl.Store(t / "w"); return s, {r["id"][4:]: r for r in s.q("SELECT * FROM course")}
    s, r = go(); st = {k: v["state"] for k, v in r.items()}
    ok(st == {"good": "collected", "refuse": "needs-permission", "wall": "needs-permission", "ai": "needs-permission", "broken": "unavailable", "wrong": "not-confirmed", "none": "none-published", "table": "collected", "late": "needs-permission", "slow": "collected", "moved": "needs-permission", "no": "no-website", "fb": "not-the-club", "out": "not-allowed-here"}, f"how each one ends: {st}")
    d = {x["url"]: x for x in s.q("SELECT * FROM doc WHERE course='osm_good'")}; ok(set(d) == {U("good", "/f/card.pdf"), U("good", "/f/scorecard.jpg")}, f"both documents, and neither the private one nor the listing's: {list(d)}"); ok(s.body(d[U("good", "/f/card.pdf")]["sha"]) == PDF and "Scorecard" in d[U("good", "/f/card.pdf")]["words"], "kept byte for byte, with the words of its link")
    paths = lambda n: [p for _, h, p, *_ in asked if h == IP[n]]
    ok(paths("refuse") == ["/robots.txt"] and paths("ai") == ["/robots.txt"] and paths("broken") == ["/robots.txt"], "robots.txt says no, says no to AI readers, or cannot be read: nothing else is asked"); ok(paths("wall") == ["/robots.txt", "/"], "a refusal is asked once")
    ok(paths("moved") == ["/robots.txt", "/"] and "does not allow" in r["moved"]["why"], f"a redirect to a site that says no is not followed: {r['moved']['why']}")
    ok("/private/scorecard.pdf" not in paths("good"), "a closed folder is not opened"); ok("/f/card.pdf" in d[U("good", "/f/card.pdf")]["url"] and "card.pdf" in r["late"]["why"], "a card that is refused is not 'no card'"); ok(all(a[3] == crawl.AGENT for a in asked), "it says its name")
    x = [a[0] for a in asked if a[1] == IP["slow"]]; ok(len(x) == 3 and all(b - a > 0.95 for a, b in zip(x[1:], x[2:])), f"the distance the site asks for: {[round(b - a, 2) for a, b in zip(x, x[1:])]}")
    s, r = go(); ok(not asked, f"nothing is due: nothing is asked: {asked[:3]}")
    s.q("UPDATE course SET next=0"); s.q("UPDATE host SET at=0"); s, r = go(); ok(sum(a[4] is not None for a in asked) >= 4 and s.q("SELECT count(*) n FROM doc WHERE was IS NOT NULL")[0]["n"] == 0, "asked again: only whether it changed")
    s.q("UPDATE course SET next=0"); put("good", "/f/card.pdf", kind="application/pdf", body=PDF + b" new"); put("slow", "/s.pdf", 404); W.pop((IP["slow"], "/s.pdf")); s, r = go(); x = s.q("SELECT * FROM doc WHERE url=?", U("good", "/f/card.pdf"))[0]; ok(x["was"] and s.body(x["was"]) == PDF and s.body(x["sha"]) == PDF + b" new", "a changed card: both are kept"); ok(r["slow"]["state"] == "unavailable" and r["slow"]["good"], f"a card that is gone is not 'no scorecard': {r['slow']['state']}")
    for i in range(3): s.q("UPDATE course SET next=0 WHERE id='osm_broken'"); s.q("UPDATE host SET at=0"); s, r = go("--only", "osm_broken")
    ok(r["broken"]["tries"] >= 3 and r["broken"]["next"] - crawl.now() > 6 * crawl.DAY, "a server that stays silent is asked weekly, not for ever"); setup(); W[(IP["broken"], "/robots.txt")] = (404, "text/plain", b""); s.q("UPDATE course SET next=0 WHERE id='osm_broken'"); s.q("UPDATE host SET at=0"); s, r = go("--only", "osm_broken"); ok(r["broken"]["state"] == "none-published" and r["broken"]["tries"] == 0, "and is read when it is back")
    (t / "sites.json").write_text(json.dumps({"osm_wrong": U("good")})); s, r = go("--sites", str(t / "sites.json"), "--only", "osm_wrong"); ok(r["wrong"]["said"] == "a person" and r["wrong"]["state"] == "not-confirmed", "another club's site given by mistake is noticed")
print(f"crawl: {PASS} passed, {FAIL} failed"); sys.exit(1 if FAIL else 0)
