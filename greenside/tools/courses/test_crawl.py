#!/usr/bin/env python3
"""crawl.py against websites made up here, on this machine. No outside request. Run: python3 tools/courses/test_crawl.py (needs beautifulsoup4)"""
import io, gzip, json, os, subprocess, sys, tempfile, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
HERE = Path(__file__).resolve().parent; sys.path.insert(0, str(HERE)); sys.dont_write_bytecode = True
import crawl
crawl.LOCAL = True                    # the websites below live on this machine; test_rules() turns it off again for the addresses that must stay closed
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
    # an address that moved, an old http address, and a site that answers only under a name that is shut
    setup(); put("good", "/old/page"); W.pop((IP["good"], "/old/page")); s9 = crawl.Store(t / "w9"); net = crawl.Net(s9, set(IP.values()), 0.02); c0 = lambda name, u: {"id": "osm_x", "name": name, "site": u, "cands": None, "said": "OpenStreetMap", "tries": 0, "sure": True}
    w = crawl.visit(s9, net, c0("Oak Hollow Golf Course", U("good", "/old/page"))); ok(w[0] == "collected", f"the page is gone, the club is not: its front door is asked: {w}"); w = crawl.visit(s9, net, c0("Cedar Ridge Golf Club", U("good", "/old/page"))); ok(w[0] == "not-confirmed", f"and the front door has to say itself whose it is: {w}")
    tried, real, crawl.LOCAL = [], crawl.visit, False
    def fake(st, n, c, r=False): tried.append(c["site"]); raise crawl.Down("silent") if c["site"].startswith("https") else crawl.Refused("no")
    crawl.visit = fake; w = crawl.one(s, net, {**c0("X", "http://club.example/"), "cands": '[{"url": "http://club.example/", "from": "OpenStreetMap"}]'}, False); crawl.visit, crawl.LOCAL = real, True; ok(tried == ["https://club.example/", "http://club.example/"] and w[0] == "needs-permission", f"an old http address: the safe one first, then the one that was given: {tried, w}")
    import urllib.error, email.message; hd = email.message.Message(); hd["Location"] = "https://www.club.example/robots.txt"
    def back(req, timeout=0): raise urllib.error.HTTPError(req.full_url, 301, "moved", hd, io.BytesIO(b""))
    n2 = crawl.Net(crawl.Store(t / "w10"), {"club.example"}, 0); n2.open = back
    try: n2.rules("https://www.club.example/"); w = "answered"
    except crawl.Barred as e: w = f"barred {e}"
    ok(w == "barred www.club.example", f"only the name without www may be opened, and it sends back to the other: not allowed from here, not broken: {w}")
    s.q("UPDATE course SET next=0"); s.q("UPDATE host SET at=0"); s, r = go(); ok(sum(a[4] is not None for a in asked) >= 4 and s.q("SELECT count(*) n FROM doc WHERE was IS NOT NULL")[0]["n"] == 0, "asked again: only whether it changed")
    s.q("UPDATE course SET next=0"); put("good", "/f/card.pdf", kind="application/pdf", body=PDF + b" new"); put("slow", "/s.pdf", 404); W.pop((IP["slow"], "/s.pdf")); s, r = go(); x = s.q("SELECT * FROM doc WHERE url=?", U("good", "/f/card.pdf"))[0]; ok(x["was"] and s.body(x["was"]) == PDF and s.body(x["sha"]) == PDF + b" new", "a changed card: both are kept"); ok(r["slow"]["state"] == "unavailable" and r["slow"]["good"], f"a card that is gone is not 'no scorecard': {r['slow']['state']}")
    for i in range(3): s.q("UPDATE course SET next=0 WHERE id='osm_broken'"); s.q("UPDATE host SET at=0"); s, r = go("--only", "osm_broken")
    ok(r["broken"]["tries"] >= 3 and r["broken"]["next"] - crawl.now() > 6 * crawl.DAY, "a server that stays silent is asked weekly, not for ever"); setup(); W[(IP["broken"], "/robots.txt")] = (404, "text/plain", b""); s.q("UPDATE course SET next=0 WHERE id='osm_broken'"); s.q("UPDATE host SET at=0"); s, r = go("--only", "osm_broken"); ok(r["broken"]["state"] == "none-published" and r["broken"]["tries"] == 0, "and is read when it is back")
    (t / "sites.json").write_text(json.dumps({"osm_wrong": U("good")})); s, r = go("--sites", str(t / "sites.json"), "--only", "osm_wrong"); ok(r["wrong"]["said"] == "a person" and r["wrong"]["state"] == "not-confirmed", "another club's site given by mistake is noticed")
# ---- a card whose file has any name: on the scorecard page everything that can be a document is one to look at
from bs4 import BeautifulSoup
B0 = lambda h: BeautifulSoup(h, "html.parser"); top = '<header><img src="/up/99.png"></header><img src="/up/hero.jpg"><a href="/course/scorecard/">Scorecard</a>'; at = "https://club.example/course/scorecard/"
sp = B0(f'<title>Course | Oak</title>{top}<a href="/up/image0-3-1.png"><img src="/up/image0-300x200.png" width="300"></a><img srcset="/up/b-400.jpg 400w, /up/b-1600.jpg 1600w" src="/up/b.jpg"><img src="/up/oak-logo.png"><img src="/up/tiny.jpg" width="40"><a href="/up/27H_1.9.pdf">Print</a><a href="/up/Menu-2026.pdf">Menu</a><footer><a href="/up/job.pdf">Jobs</a><img src="/up/f.jpg"></footer>')
front = {u for u, _ in crawl.pictures(B0(top), "https://club.example/")}; L = {u.rsplit("/", 1)[1]: (n, pic) for n, u, _, pic in crawl.links(sp, at, front)}
ok({k for k, v in L.items() if v[0] >= 9} == {"", "image0-3-1.png", "b-1600.jpg", "27H_1.9.pdf"}, f"the pictures and the paper of the scorecard page, at their full size; no logo, menu, small, foot or front-page picture: {L}")
ok(not any(v[0] >= 9 and k for k, v in {u.rsplit("/", 1)[1]: (n, 0) for n, u, *_ in crawl.links(sp, "https://club.example/rates")}.items()), "the same pictures on another page are not taken"); ok([x[0] for x in crawl.links(B0('<img src="/up/2021-Yardages.jpg"><img src="/up/sunset.jpg">'), "https://club.example/course")] == [9], "a picture that says yardages is one, on any page")
said = lambda f: " ".join(f(i) for i in range(1, 10)); ok(crawl.has_card_words(said(lambda i: f"Hole {i} Par 4 | {300 + i} yards from the back.")) and crawl.has_card_words("Hole " + said(str) + " Out Par " + said(lambda i: str(3 + i % 3)) + " 36 Blue " + said(lambda i: str(150 + 40 * i)) + " 3200"), "nine holes told in words, or laid out without a table, are a card")
ok(not any(map(crawl.has_card_words, ("Our 18 holes play 6,800 yards, par 72. Hole 7 is 165 yards.", said(lambda i: f"Hole {i} sponsor: ACME"), "Rates 25 30 35 40 45 50 55 60 65 70 75", "Call 920 555 1234 or 920 555 1235"))), "a few numbers, sponsors, prices and telephones are not"); ok([crawl.kind_of("image/avif", b"\0\0\0 ftypavif" + b"0" * 9), crawl.kind_of("image/bmp", b"BM" + b"0" * 20000), crawl.kind_of("text/html", b"BM" + b"0" * 20000)] == ["image", "image", "html"], "the newer and the oldest kinds of picture")
# ---- robots.txt as the standard has it
R = crawl.Robots("User-agent: *\nDisallow: /*.pdf$\nDisallow: /members/\nAllow: /members/scorecard\nDisallow: /*?print=\nCrawl-delay: 45\n\nUser-agent: GPTBot\nUser-agent: CCBot\nDisallow: /cards/\n"); B = "https://club.example"
ok([R.ok(B + p) for p in ("/card.pdf", "/card.pdf?v=2", "/members/list", "/members/scorecard.jpg", "/a?print=1", "/cards/a.jpg", "/course", "/%63ard.pdf")] == [False, True, False, True, False, False, True, False], "wildcards, line ends, the longest rule, and what is closed to one AI reader by name"); ok(R.gap() == 45, f"the distance it asks for is not shortened: {R.gap()}")
ok(crawl.Robots("").ok(B + "/x") and not crawl.Robots("User-agent: golf-course-survey\nDisallow: /").ok(B + "/x") and crawl.Robots("User-agent: *\nDisallow:\n").ok(B + "/x") and crawl.Robots("User-agent: a\nRequest-rate: 1/10\nUser-agent: *\nRequest-rate: 2/1m\n").gap() == 30, "no rules, our own name, an empty rule, and a rate")
# ---- addresses
def shut(u, exc=crawl.Down):
    try: crawl.address(u); return False
    except exc: return True
crawl.LOCAL = False
ok(all(map(shut, ("http://127.0.0.1/", "http://10.1.2.3/x", "http://[::1]/", "http://2130706433/", "http://0x7f000001/", "http://localhost/", "http://router/", "http://nas.local/", "http://metadata.google.internal/", "http://169.254.169.254/latest", "http://club.example:8080/", "http://a:b@club.com/", "file:///etc/passwd", "ftp://club.com/", "http://club.com:x/"))) and not shut("https://club.com/x") and not shut("http://club.com:80/"), "this machine, private networks, odd ports, passwords and other kinds of address are never opened")
# ---- a wall, and a page that only has a contact form with a CAPTCHA of its own
ok(all(crawl.wall(h, t) for h, t in (("<title>Just a moment...</title><script src=/cdn-cgi/challenge-platform/h/b/x>", "Just a moment..."), ("<div class=g-recaptcha>", "Please complete the check"), ("", "Attention Required! You have been blocked"))) and not any(crawl.wall(h, t) for h, t in (("<script src='https://www.google.com/recaptcha/api.js'></script>", "Oak Hollow Golf Course. Rates and tee times. " * 8), ("<div class=g-recaptcha>", "Contact us. " * 25 + "This site is protected by reCAPTCHA and the Google Privacy Policy and Terms of Service apply."))), "a block page is a wall; a club's page with a protected contact form is not")
class Hosts:                                 # an address under the other usual name of a site that may be asked
    def q(self, *a): return []
got = []; n = crawl.Net(Hosts(), {"www.club.example", "other.example"}, 0, lambda q, **k: (got.append(q.full_url), (_ for _ in ()).throw(OSError("stop")))[1])
for u in ("https://club.example/a", "https://www.other.example/b", "https://shop.club.example/c"):
    try: n.raw(u)
    except (crawl.Down, crawl.Barred) as e: got.append(type(e).__name__)
ok(got == ["https://www.club.example/a", "Down", "https://other.example/b", "Down", "Barred"], f"club.example and www.club.example are one site; shop.club.example is not on the list: {got}")
import http.client, socket, urllib.request
real, proxies = socket.getaddrinfo, urllib.request.getproxies
try:
    urllib.request.getproxies = lambda: {}; res = {"rebind.example": "10.0.0.8", "mixed.example": "192.168.1.1"}; socket.getaddrinfo = lambda h, *a, **k: [(2, 1, 6, "", (x, 80)) for x in ([res[h]] if h == "rebind.example" else ["93.184.216.34", res[h]])]
    said = []
    for h in res:
        try: crawl.dial(http.client.HTTPConnection(h, timeout=2)).connect(); said.append("open")
        except OSError as e: said.append(str(e))
    ok(said == ["the name leads to a private network"] * 2, f"a public name that leads inside is not connected to: {said}"); ok(crawl.public("93.184.216.34") and not any(map(crawl.public, ("127.0.0.1", "10.0.0.1", "172.16.0.1", "192.168.0.1", "169.254.1.1", "::1", "fc00::1", "fe80::1", "::ffff:10.0.0.1", "0.0.0.0", "100.64.0.1", "224.0.0.1"))), "what a public address is")
finally: socket.getaddrinfo, urllib.request.getproxies = real, proxies; crawl.LOCAL = True
ok(all(map(crawl.club_site, ("https://phoenix.com", "https://www.foxx.com/a", "https://golfwithus.com"))) and not any(map(crawl.club_site, ("https://x.com/a", "https://m.facebook.com/a", "https://www.google.com/maps", "https://www.tripadvisor.co.uk/x", "https://foo.golfnow.com"))), "a listing is known by its whole name, not by letters inside another one")
# ---- the other ways of saying no
def fresh(t, **k):
    (t).mkdir(parents=True, exist_ok=True); s = crawl.Store(t); return s, crawl.Net(s, None, 0.02, None)
def end(net, s, n, **c):
    s.q("INSERT OR REPLACE INTO course(id,name,site,said,cands,place,twin) VALUES(?,?,?,?,?,?,0)", n, c.get("name", "Oak Hollow Golf Course"), U(n), "OpenStreetMap", json.dumps(c.get("cands", [{"url": U(n), "from": "OpenStreetMap"}])), json.dumps(c.get("place"))); return crawl.one(s, net, dict(s.q("SELECT * FROM course WHERE id=?", n)[0]), c.get("render", False))
card = '<a href="/card.pdf">Scorecard</a>'; site = lambda n, body=card, **h: (put(n, "/", body=page("Oak Hollow Golf Course", body), **h), put(n, "/card.pdf", kind="application/pdf", body=PDF))
with tempfile.TemporaryDirectory() as t:
    t = Path(t); W.clear(); s, net = fresh(t / "a")
    site("good", card + '<meta name="robots" content="noai, noimageai">'); a = end(net, s, "good"); site("refuse", tdm_reservation="1"); b = end(net, s, "refuse"); site("wall", card + '<a href="/terms-of-use">Terms</a>'); put("wall", "/terms-of-use", body=page("Terms", "<p>You may read these pages. You agree not to use any robot, spider or other automated means to access the Site for any purpose. Enjoy.</p>")); c = end(net, s, "wall")
    site("ai", card + '<a href="/terms">Terms of use</a>'); put("ai", "/terms", body=page("Terms", "<p>Tee times are not refundable. Automated sprinklers may start without notice.</p>")); d = end(net, s, "ai"); put("broken", "/", body=b"<html><title>Members</title><form><input type='password'></form></html>"); e = end(net, s, "broken")
    ok([x[0] for x in (a, b, c, d, e)] == ["needs-permission", "needs-permission", "needs-permission", "collected", "needs-permission"] and "robot, spider" in c[1] and "login" in e[1], f"a noai mark, a rights reservation, terms that forbid robots, ordinary terms, a login: {[a, b, c, d, e]}")
    ok(not s.q("SELECT * FROM doc WHERE course IN ('good','refuse','wall','broken')"), "nothing was taken from the four that said no")
    site("none", card + '<a href="/course">The course</a>'); put("none", "/card.pdf", 429, Retry_After="7200"); asked.clear(); x = end(net, s, "none"); n1 = len(asked); s2, net2 = crawl.Store(t / "a"), None; net2 = crawl.Net(s2, None, 0.02, None); y = end(net2, s2, "none"); ok(x[0] == y[0] == "needs-permission" and len(asked) == n1 and [q[2] for q in asked][-1] == "/card.pdf", f"told to come back later, it stops at once, and a new run does not ask either: {x}, {y}")
    # what it remembers goes to another machine, without the documents
    n = crawl.save(s, t / "m.gz"); one_ = (t / "m.gz").read_bytes(); crawl.save(s, t / "m2.gz"); s3 = crawl.Store(t / "other"); crawl.load(s3, t / "m.gz"); net3 = crawl.Net(s3, None, 0.02, None); asked.clear(); y = end(net3, s3, "none"); ok(y[0] == "needs-permission" and not asked, f"another machine keeps to the waiting time as well, and asks nothing: {y}, {asked}")
    ok(one_ == (t / "m2.gz").read_bytes() and PDF not in __import__("gzip").decompress(one_) and n["course"] >= 6 and not list((t / "other/docs").iterdir()), f"the same memory is the same file, and no document is in it ({n})"); s3.q("UPDATE course SET state='collected', seen=? WHERE id='ai'", crawl.now() + 99); crawl.load(s3, t / "m.gz"); ok(s3.q("SELECT seen FROM course WHERE id='ai'")[0]["seen"] > crawl.now(), "what is newer here stays")
    asked.clear(); y = end(net3, s3, "ai"); ok(y[0] == "collected" and any(q[2] == "/card.pdf" for q in asked) and len(list((t / "other/docs").iterdir())) >= 1, f"a document that machine does not have is asked for again ({y})")
    put("slow", "/robots.txt", kind="text/plain", body=b"User-agent: *\nCrawl-delay: 600\n"); site("slow"); asked.clear(); z = end(net, s, "slow"); ok(z[0] == "needs-permission" and len(asked) == 1, f"ten minutes between requests: left alone ({z})")
    put("late", "/", 302, Location="http://169.254.169.254/latest/meta-data"); crawl_local = crawl.LOCAL; seen = []; real_open = net.open; net.open = lambda q, **k: (seen.append(q.full_url), real_open(q, **k))[1]
    def strict(u, was=crawl.address):
        crawl.LOCAL = "127.0.0." in u
        try: return was(u)
        finally: crawl.LOCAL = True
    was = crawl.address; crawl.address = strict; w = end(net, s, "late"); crawl.address = was; net.open = real_open; ok(w[0] == "unavailable" and not any("169.254" in u for u in seen), f"a redirect to a private address is not followed: {w}")
    put("table", "/", body=page("Oak Hollow Golf Course", card)); put("table", "/card.pdf", kind="application/pdf", body=PDF, Content_Length="30000000"); v = crawl.BIG; crawl.BIG = 5000; put("table", "/card.pdf", kind="application/pdf", body=PDF + b"x" * 9000); q = end(net, s, "table"); crawl.BIG = v; ok(q[0] == "unavailable" and "larger than" in q[1], f"a document that is too large is not kept: {q}")
    # which club is it
    W.clear(); s, net = fresh(t / "b"); pl = {"phone": "+1 715-555-0142", "town": "Millbrook", "postcode": "54000", "street": "12 County Road A"}; found = lambda n: [{"url": U(n), "from": "Overture Maps"}]
    put("good", "/", body=page("Oak Hollow Golf Course", card + "<p>Millbrook, Ohio</p>")); put("good", "/card.pdf", kind="application/pdf", body=PDF); put("wrong", "/", body=page("Oak Hollow Golf Course", card + "<p>Elsewhere, Texas</p>")); put("none", "/", body=page("The Hollow at Millbrook", card + "<p>Call (715) 555-0142</p>")); put("none", "/card.pdf", kind="application/pdf", body=PDF)
    put("table", "/", body=page("Oak Hollow", card + '<a href="/contact">Contact us</a>')); put("table", "/contact", body=page("Contact", "<p>12 County Rd A, Millbrook</p>")); put("table", "/card.pdf", kind="application/pdf", body=PDF)
    g = {n: end(net, s, n, cands=found(n), place=pl) for n in ("good", "wrong", "none", "table")}; pr = {r["id"]: r["proof"] for r in s.q("SELECT * FROM course")}
    ok({k: v[0] for k, v in g.items()} == {"good": "collected", "wrong": "not-confirmed", "none": "collected", "table": "collected"} and "town" in pr["good"] and pr["none"] == "phone" and "street" in pr["table"], f"an address from a directory needs the place as well: a namesake elsewhere is refused, a new name with the club's telephone is accepted, the contact page is read ({g}, {pr})")
    h = end(net, s, "moved", cands=[{"url": "https://www.facebook.com/oak", "from": "OpenStreetMap"}, {"url": U("wrong"), "from": "Overture Maps"}, {"url": U("good"), "from": "Overture Maps"}], place=pl); m = s.q("SELECT * FROM course WHERE id='moved'")[0]; ok(h[0] == "collected" and m["site"] == U("good") and m["said"] == "Overture Maps", f"the next address is tried when one is not the club: {h}")
    # ---- the browser has no way out of its own
    try: import playwright; browser = True
    except ImportError: browser = False
    if browser:
        W.clear(); s, net = fresh(t / "c"); js = f"""<html><head><title>x</title></head><body><script src="/app.js"></script><script src="{U('refuse', '/other.js')}"></script><img src="{U('wall', '/pixel.gif')}"><iframe src="{U('wall', '/frame')}"></iframe>{'<!-- pad -->' * 250}</body></html>""".encode()
        put("good", "/robots.txt", kind="text/plain", body=b"User-agent: *\nDisallow: /private\n"); put("good", "/", body=js); put("good", "/app.js", kind="text/javascript", body=f"""fetch('/data.json').then(r=>r.json()).then(d=>{{document.title=d.t;document.body.insertAdjacentHTML('beforeend','<h1>'+d.t+'</h1><p>Golf and tee times. {'word ' * 100}</p><a href="/card.pdf">Scorecard</a>')}});fetch('/private/x');fetch('/post',{{method:'POST'}});new WebSocket('ws://{IP['wall']}:{P}/s');navigator.sendBeacon('{U('wall', '/beacon')}')""".encode()); put("good", "/data.json", kind="application/json", body=b'{"t":"Oak Hollow Golf Course"}'); put("good", "/card.pdf", kind="application/pdf", body=PDF); put("refuse", "/robots.txt", kind="text/plain", body=b"User-agent: *\nDisallow: /\n"); put("refuse", "/other.js", kind="text/javascript", body=b"1")
        asked.clear(); r = end(net, s, "good", render=True); by = [(n, p, ua) for _, h, p, ua, _x in asked for n in IP if IP[n] == h]; paths = {(n, p) for n, p, _ in by}
        ok(r[0] == "collected" and ("good", "/data.json") in paths, f"a page that is empty without its scripts is read ({r})"); ok(paths == {("good", "/robots.txt"), ("good", "/"), ("good", "/app.js"), ("good", "/data.json"), ("good", "/card.pdf"), ("refuse", "/robots.txt")} and all(u == crawl.AGENT for *_, u in by), f"and nothing else is asked: no closed folder, no script of a site that says no, no picture, frame, post, beacon or socket ({sorted(paths)})")
        ok(len(s.q("SELECT * FROM log")) == len(asked), "every request of the browser is in the log")
    elif os.environ.get("NEED_BROWSER"): ok(False, "the browser part has to run here, and Playwright is missing")
    else: print("  (no Playwright here: the browser part was not run)")
print(f"crawl: {PASS} passed, {FAIL} failed"); sys.exit(1 if FAIL else 0)
