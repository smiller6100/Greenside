#!/usr/bin/env python3
"""Each golf course's own website, asked politely, for the scorecard it publishes. It collects documents; card_read.py reads them.

  crawl.py <area folder from osm_extract.py> <work folder> [--sites sites.json] [--only id,id] [--limit 25] [--hosts allowed.txt] [--render]
  crawl.py --report <work folder>

  --sites   {"osm_w123": "https://club.example/"}: an official website a person has confirmed, before or instead of the one OpenStreetMap names
  --hosts   only these hosts are asked (one a line); any other is written down as "not allowed from here", and nothing is sent to it
  --render  a page that is empty without its scripts is opened once in a browser (Playwright), under the same rules

What it keeps to
  - robots.txt is read first and obeyed: for every program, and for AI readers by name (a site that shuts those out has said no to this one too). When
    robots.txt cannot be read, nothing else on that site is asked for.
  - One request at a time per site, two seconds apart or more if the site says so; at most 8 pages and 6 documents of a site in one run, 20 MB each.
  - A refusal (401, 403, 429, a login, a CAPTCHA, "you have been blocked") ends the visit. It is never worked around, and not asked again for 30 days.
  - It only follows links from the club's own pages. Listings, booking services and card databases are not the club and are never read.
What it remembers (<work>/crawl.sqlite): every site, page and document, their fingerprints, the last good visit, what failed and why, when to ask again.
A second run asks "has it changed?" (ETag, Last-Modified) and downloads nothing it has. A club whose card disappeared is not a club without a card.

How a course ends
  collected          at least one document that looks like a scorecard            none-published    its pages were read and link to no scorecard
  not-confirmed      the site does not say that it is this course                  no-website        nobody has named one
  needs-permission   robots.txt, a refusal, a login or a CAPTCHA                   unavailable       no answer, or the server is broken: asked again later
  not-allowed-here   this machine's network does not let it out                    not-the-club      the link goes to a listing or a social page
"""
import argparse, gzip, hashlib, http.client, json, re, socket, sqlite3, ssl, sys, threading, time, urllib.error, urllib.request, urllib.robotparser
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import urldefrag, urljoin, urlparse
from bs4 import BeautifulSoup

AGENT = "golf-course-survey/1.0"
AI_NAMES = ("ClaudeBot", "Claude-Web", "anthropic-ai", "GPTBot", "CCBot")
NOT_CLUBS = ("facebook.com", "instagram.com", "twitter.com", "x.com", "youtube.com", "golfnow.com", "golflink.com", "golfpass.com", "golfadvisor.com", "teeoff.com", "golfcourseindex", "golfdigest.com", "ghin.com",
             "usga.org", "18birdies.com", "thegrint.com", "bluegolf.com", "greenskeeper.org", "mscorecard.com", "wikipedia.org", "wikidata.org", "yelp.com", "tripadvisor.", "google.", "maps.apple.com", "foreupsoftware.com", "chronogolf.com", "golfcourseranking", "offcourse.co", "linktr.ee")
PAGES, DOCS, BIG, GAP, TRIES = 8, 6, 20_000_000, 2.0, 3
DAY = 86400
CARD = re.compile(r"score[\s_-]*cards?|scorecard", re.I)
MAYBE = re.compile(r"\bcard\b|yardage|course[\s_-]*(info|details|map|layout|tour|overview|guide|stats)|the[\s_-]*course|our[\s_-]*course|\bcourse\b|\bgolf\b|\brates?\b", re.I)
NOISE = re.compile(r"gift|credit|business|loyalty|rewards?|member(ship)?[\s_-]*card|menu|wedding|event|outing|banquet|shop|career|contact|blog|news|login|cart|checkout|privacy|tournament|results|leader", re.I)
WALL = re.compile(r"captcha|you have been blocked|attention required|access denied|verify you are (a )?human|checking your browser|unusual traffic|cf-chl|px-captcha|enable javascript and cookies to continue", re.I)
COMMON = set("golf course courses club country the at of and park resort links municipal county hills public".split())


class Refused(Exception): pass      # the site said no
class Down(Exception): pass         # nobody answered properly
class Barred(Exception): pass       # this machine may not ask


def now(): return int(time.time())
def words(s): return [w for w in re.findall(r"[a-z0-9]+", re.sub(r"['\u2019]", "", (s or "").lower())) if len(w) > 2 and w not in COMMON]


class Stay(urllib.request.HTTPRedirectHandler):
    """A redirect is an answer, not an order: where it leads is asked under that site's own rules (Net.get)."""
    def redirect_request(self, *a, **k): return None


class Store:
    def __init__(self, work: Path):
        work.mkdir(parents=True, exist_ok=True); (work / "docs").mkdir(exist_ok=True); self.work, self.lock = work, threading.RLock()
        self.db = sqlite3.connect(work / "crawl.sqlite", check_same_thread=False); self.db.row_factory = sqlite3.Row
        self.db.executescript("""PRAGMA journal_mode=WAL;
          CREATE TABLE IF NOT EXISTS course(id TEXT PRIMARY KEY, name TEXT, area TEXT, site TEXT, said TEXT, state TEXT, why TEXT, seen INTEGER, good INTEGER, next INTEGER DEFAULT 0, tries INTEGER DEFAULT 0);
          CREATE TABLE IF NOT EXISTS host(host TEXT PRIMARY KEY, robots TEXT, code INTEGER, at INTEGER, state TEXT, why TEXT, next INTEGER DEFAULT 0, tries INTEGER DEFAULT 0);
          CREATE TABLE IF NOT EXISTS page(url TEXT PRIMARY KEY, sha TEXT, kind TEXT, etag TEXT, modified TEXT, at INTEGER, code INTEGER, bytes INTEGER);
          CREATE TABLE IF NOT EXISTS doc(course TEXT, url TEXT, sha TEXT, kind TEXT, source TEXT, words TEXT, first INTEGER, last INTEGER, gone INTEGER, was TEXT, PRIMARY KEY(course, url));
          CREATE TABLE IF NOT EXISTS log(at INTEGER, host TEXT, url TEXT, code INTEGER, what TEXT);""")
    def q(self, sql, *a):
        with self.lock:
            c = self.db.execute(sql, a); r = c.fetchall() if c.description else None; self.db.commit(); return r
    def body(self, sha): return (self.work / "docs" / sha).read_bytes()
    def keep(self, data):
        sha = hashlib.sha256(data).hexdigest(); f = self.work / "docs" / sha
        if not f.exists(): t = f.with_suffix(f".{threading.get_ident()}"); t.write_bytes(data); t.replace(f)
        return sha


class Net:
    """The only way out. It keeps the distance between two requests to one site and turns every answer into yes, refused, down or barred."""
    def __init__(self, store, hosts=None, gap=GAP, opener=None):
        self.s, self.hosts, self.gap, self.last, self.wait, self.robots, self.open = store, hosts, gap, {}, {}, {}, opener or urllib.request.build_opener(Stay()).open
    def raw(self, url, head=None):
        u = urlparse(url)
        if u.scheme not in ("http", "https") or not u.hostname: raise Down("not a web address")
        if self.hosts is not None and u.hostname not in self.hosts: raise Barred(u.hostname)
        w = self.last.get(u.hostname, 0) + self.wait.get(u.hostname, self.gap) - time.time()
        if w > 0: time.sleep(w)
        code, what = 0, ""
        try:
            with self.open(urllib.request.Request(url, headers={"User-Agent": AGENT, "Accept": "*/*", **(head or {})}), timeout=25) as r:
                code, data = r.status, r.read(BIG + 1)
                if len(data) > BIG: raise Down("the document is larger than 20 MB")
                return code, dict((k.lower(), v) for k, v in r.headers.items()), data, r.geturl()
        except urllib.error.HTTPError as e:
            code = e.code; body = b"" if code == 304 else (e.read(20000) or b""); return code, dict((k.lower(), v) for k, v in (e.headers or {}).items()), body, url
        except (urllib.error.URLError, OSError, ssl.SSLError, socket.timeout, http.client.HTTPException, ValueError) as e:
            what = str(getattr(e, "reason", e))[:160]
            if "Tunnel connection failed: 403" in what or "Tunnel connection failed: 407" in what: raise Barred(u.hostname)
            raise Down(what or type(e).__name__)
        finally:
            self.last[u.hostname] = time.time(); self.s.q("INSERT INTO log VALUES(?,?,?,?,?)", now(), u.hostname, url[:400], code, what)
    def rules(self, url):
        """robots.txt of the site, read once a day. Not there (404, 410) = no rules. Refused or broken = nothing is asked."""
        u = urlparse(url); host = u.netloc
        if host in self.robots: return self.robots[host]
        h = self.s.q("SELECT * FROM host WHERE host=?", host); h = h[0] if h else None
        if h and h["at"] and now() - h["at"] < DAY and h["code"]: code, text = h["code"], h["robots"] or ""
        else:
            at = f"{u.scheme}://{host}/robots.txt"
            for _ in range(4):                                  # (http to https, a name without www: the usual ways)
                code, head, data, _x = self.raw(at)
                if code not in (301, 302, 303, 307, 308) or not head.get("location"): break
                at = urljoin(at, head["location"])
            text = data.decode("utf-8", "replace") if code == 200 else ""
            if "<html" in text[:400].lower(): text = "" if not WALL.search(text) else text
            self.s.q("INSERT INTO host(host,robots,code,at,state) VALUES(?,?,?,?,'') ON CONFLICT(host) DO UPDATE SET robots=excluded.robots, code=excluded.code, at=excluded.at", host, text, code, now())
        if code in (401, 403, 429) or WALL.search(text[:3000]): raise Refused(f"robots.txt is refused ({code})")
        if code >= 500: raise Down(f"robots.txt answers {code}")
        rp = urllib.robotparser.RobotFileParser(); rp.parse(text.splitlines()); d = rp.crawl_delay(AGENT) or 0; self.wait[u.hostname] = max(self.gap, min(float(d), 30.0)); self.robots[host] = rp; return rp
    def get(self, url):
        """A page or document: (kind, sha, final url, changed). What was fetched before is asked for only if it changed."""
        rp = self.rules(url); full = urlparse(url); path = full._replace(scheme="", netloc="").geturl() or "/"
        if not rp.can_fetch(AGENT, url) or any(not rp.can_fetch(n, url) for n in AI_NAMES): raise Refused(f"robots.txt does not allow {path[:80]}")
        had = self.s.q("SELECT * FROM page WHERE url=?", url); had = had[0] if had else None
        head = {k: v for k, v in (("If-None-Match", had and had["etag"]), ("If-Modified-Since", had and had["modified"])) if v and had["sha"] and (self.s.work / "docs" / had["sha"]).exists()}
        final = url
        for hop in range(6):
            code, h, data, _ = self.raw(final, head if hop == 0 else None)
            if code not in (301, 302, 303, 307, 308) or not h.get("location"): break
            final = urldefrag(urljoin(final, h["location"]))[0]
            if not club_site(final): raise Refused(f"it leads to {urlparse(final).hostname}, which is not the club")
            rp = self.rules(final)
            if any(not rp.can_fetch(n, final) for n in (AGENT, *AI_NAMES)): raise Refused(f"robots.txt of {urlparse(final).hostname} does not allow it")
        else: raise Down("it redirects without end")
        if code == 304 and had: self.s.q("UPDATE page SET at=? WHERE url=?", now(), url); return had["kind"], had["sha"], url, False
        if code in (401, 402, 403, 407, 429, 451): raise Refused(f"the site refuses it ({code})")
        if code in (404, 410): return "gone", None, url, bool(had and had["sha"])
        if code != 200: raise Down(f"it answers {code}")
        kind = kind_of(h.get("content-type", ""), data)
        if kind == "html" and len(data) < 60000 and WALL.search(data[:60000].decode("utf-8", "replace")) and len(BeautifulSoup(data, "html.parser").get_text(" ", strip=True)) < 1500: raise Refused("the site asks for a person (a CAPTCHA or a block page)")
        sha = self.s.keep(data); self.s.q("INSERT OR REPLACE INTO page VALUES(?,?,?,?,?,?,?,?)", url, sha, kind, h.get("etag"), h.get("last-modified"), now(), code, len(data))
        return kind, sha, final, not had or had["sha"] != sha


def kind_of(ctype, data):
    b = data[:16]
    if b.startswith(b"%PDF"): return "pdf"
    if b.startswith((b"\x89PNG", b"\xff\xd8", b"GIF8")) or (b[:4] == b"RIFF" and b[8:12] == b"WEBP"): return "image"
    if "html" in ctype or b"<html" in data[:2000].lower() or b"<!doctype html" in data[:200].lower(): return "html"
    return "other"


def club_site(url):
    h = (urlparse(url).hostname or "").lower(); return bool(h) and not any(x in h for x in NOT_CLUBS)


def confirm(name, soup, text):
    """Does this site say it is this course? Its own words of the name (not "golf", "club") must be in the title, the headings, the address or the text."""
    want = words(name)
    if not want: return True if re.search(r"\bgolf\b", text, re.I) else False
    head = " ".join([soup.title.get_text(" ") if soup.title else ""] + [m.get("content", "") for m in soup.find_all("meta", attrs={"property": re.compile("og:(site_name|title)")})] + [x.get_text(" ") for x in soup.find_all(["h1", "h2"])[:12]])
    has = lambda t: all(w in set(words(t)) or w in re.sub(r"[^a-z0-9]", "", t.lower()) for w in want)
    return (has(head) or has(text)) and bool(re.search(r"\bgolf\b|tee time|clubhouse|\bholes?\b", text, re.I))


def links(soup, base):
    """Every link and picture with the words around it, best first: what says "scorecard" before what says "the course"."""
    out = {}
    def add(url, said, pic=False):
        url = urldefrag(urljoin(base, (url or "").strip()))[0]
        if not url.startswith("http") or len(url) > 500: return
        name = urlparse(url).path.rsplit("/", 1)[-1]; s = f"{said} {name}"; score = 10 if CARD.search(s) else 0
        if not score and pic: return
        if not score: score = 3 if MAYBE.search(said) or MAYBE.search(name) else 0
        if NOISE.search(s) and not CARD.search(s): score = 0
        if re.search(r"\.pdf($|\?)", url, re.I) and score: score += 2
        if score and (url not in out or out[url][0] < score): out[url] = (score, " ".join(said.split())[:120], pic)
    for a in soup.find_all("a", href=True): add(a["href"], " ".join([a.get_text(" "), a.get("title") or "", a.get("aria-label") or ""] + [i.get("alt") or "" for i in a.find_all("img")]))
    for i in soup.find_all(["img", "source"]):
        srcs = [i.get("data-src") or i.get("data-lazy-src") or i.get("src") or ""] + [x.split()[0] for x in (i.get("srcset") or "").split(",") if x.strip()][-1:]
        for x in srcs: add(x, i.get("alt") or i.get("title") or "", True)
    for i in soup.find_all(["iframe", "embed", "object"]): add(i.get("src") or i.get("data") or "", i.get("title") or "")
    return sorted(((v[0], u, v[1], v[2]) for u, v in out.items()), key=lambda x: (-x[0], len(x[1])))


def has_card_table(soup):
    """A page that prints the card itself: a table with nine or more yardages or pars in a row."""
    for t in soup.find_all("table"):
        rows = [[c.get_text(" ", strip=True) for c in r.find_all(["td", "th"])] for r in t.find_all("tr")]
        nums = [sum(bool(re.fullmatch(r"\d{1,3}", c)) for c in r) for r in rows]
        if sum(n >= 9 for n in nums) >= 3 or (len(rows) >= 10 and sum(n >= 3 for n in nums) >= 9): return True
    return False


def render(url):
    """The page as a browser has it, after its scripts. The rules for asking were checked before."""
    from playwright.sync_api import sync_playwright
    with sync_playwright() as p:
        b = p.chromium.launch(); pg = b.new_page(user_agent=AGENT); pg.goto(url, wait_until="networkidle", timeout=30000); h = pg.content(); b.close(); return h


def visit(store, net, c, use_render=False):
    """One course. Returns (state, why). Everything found is kept as it is found, so an interruption loses nothing."""
    site = c["site"]
    if not site: return "no-website", ""
    if not club_site(site): return "not-the-club", urlparse(site).hostname or site[:80]
    todo, seen, found, good, trouble = [(100, site, "", False)], set(), set(), False, []
    pages = docs = 0
    while todo and pages < PAGES and docs < DOCS:
        todo.sort(key=lambda x: -x[0]); score, url, said, pic = todo.pop(0)
        if url in seen: continue
        seen.add(url)
        if pages and not club_site(url): continue
        try: kind, sha, final, _ = net.get(url)
        except (Refused, Down, Barred) as e:
            if not pages: raise                      # the front door is closed
            trouble.append((type(e).__name__, str(e), url, score)); continue
        if kind == "gone":
            if not pages: raise Down("its address does not exist any more (404)")
            old = store.q("SELECT * FROM doc WHERE course=? AND url=? AND gone IS NULL", c["id"], url)
            if old: store.q("UPDATE doc SET gone=? WHERE course=? AND url=?", now(), c["id"], url)
            continue
        if kind in ("pdf", "image"):
            if score < 10: continue
            if kind == "image" and len(store.body(sha)) < 15000: continue        # a button that says "scorecard"
            docs += 1; found.add(url); record(store, c["id"], url, sha, kind, site, said); continue
        if kind != "html": continue
        pages += 1; html = store.body(sha).decode("utf-8", "replace"); soup = BeautifulSoup(html, "html.parser"); text = soup.get_text(" ", strip=True)
        if use_render and len(text) < 400 and len(html) > 2000: soup = BeautifulSoup(render(final), "html.parser"); text = soup.get_text(" ", strip=True)
        if pages == 1:
            good = confirm(c["name"], soup, text)
            if not good: return "not-confirmed", (soup.title.get_text(" ", strip=True) if soup.title else "")[:120]
        if has_card_table(soup): docs += 1; found.add(url); record(store, c["id"], url, sha, "html", site, said)
        for x in links(soup, final):
            same = urlparse(x[1]).hostname == urlparse(final).hostname
            if x[1] not in seen and (same or x[0] >= 10): todo.append((x[0] + (0.5 if same else 0) - pages * 0.1, *x[1:]))
    if found: return "collected", f"{len(found)} document{'s' if len(found) > 1 else ''}"
    was = store.q("SELECT count(*) n FROM doc WHERE course=?", c["id"])[0]["n"]
    hard = [t for t in trouble if t[3] >= 10]          # something that says "scorecard" and could not be read is not "no scorecard"
    if hard:
        k, why, url, _ = hard[0]; return {"Refused": "needs-permission", "Barred": "not-allowed-here", "Down": "unavailable"}[k], f"{why}: {url[:160]}"
    return ("unavailable", "the scorecard it had is not linked any more") if was else ("none-published", f"{pages} page{'s' if pages != 1 else ''} read")


def record(store, cid, url, sha, kind, site, said):
    had = store.q("SELECT * FROM doc WHERE course=? AND url=?", cid, url)
    if not had: store.q("INSERT INTO doc VALUES(?,?,?,?,?,?,?,?,NULL,NULL)", cid, url, sha, kind, site, said, now(), now())
    elif had[0]["sha"] != sha: store.q("UPDATE doc SET sha=?, kind=?, last=?, gone=NULL, was=? WHERE course=? AND url=?", sha, kind, now(), had[0]["sha"], cid, url)   # the club changed its card: the old one stays, a person compares
    else: store.q("UPDATE doc SET last=?, gone=NULL WHERE course=? AND url=?", now(), cid, url)


def one(store, net, c, use_render):
    t = c["tries"] or 0
    try: state, why = visit(store, net, c, use_render); t = 0
    except Refused as e: state, why = "needs-permission", str(e)
    except Barred as e: state, why = "not-allowed-here", str(e)
    except Down as e: state, why, t = "unavailable", str(e), t + 1
    except Exception as e: state, why, t = "unavailable", f"{type(e).__name__}: {str(e)[:120]}", t + 1
    # when to look again: a card in 90 days, a refusal in 30, a silent server after 1 hour, 1 day, then weekly
    again = {"collected": 90 * DAY, "none-published": 60 * DAY, "needs-permission": 30 * DAY, "not-confirmed": 30 * DAY, "unavailable": (3600, DAY)[t - 1] if 0 < t < TRIES else 7 * DAY}.get(state, 0)
    store.q("UPDATE course SET state=?, why=?, seen=?, good=CASE WHEN ? IN ('collected','none-published') THEN ? ELSE good END, next=?, tries=? WHERE id=?", state, why, now(), state, now(), now() + again if again else 0, t, c["id"])
    return state, why


def report(store):
    rows = store.q("SELECT state, count(*) n FROM course GROUP BY state ORDER BY n DESC"); d = store.q("SELECT kind, count(*) n FROM doc WHERE gone IS NULL GROUP BY kind"); ch = store.q("SELECT count(*) n FROM doc WHERE was IS NOT NULL")[0]["n"]
    l = store.q("SELECT count(*) n, count(DISTINCT host) h FROM log")[0]
    return {"courses": {r["state"] or "not asked yet": r["n"] for r in rows}, "documents": {r["kind"]: r["n"] for r in d}, "changedSinceFirstSeen": ch, "requests": l["n"], "sites": l["h"]}


def main():
    a = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    a.add_argument("area", type=Path, nargs="?"); a.add_argument("work", type=Path); a.add_argument("--sites", type=Path); a.add_argument("--hosts", type=Path); a.add_argument("--only", default=""); a.add_argument("--limit", type=int, default=25)
    a.add_argument("--render", action="store_true"); a.add_argument("--report", action="store_true"); a.add_argument("--jobs", type=int, default=6); o = a.parse_args(); store = Store(o.work)
    if o.area and not o.report:
        said = json.loads(o.sites.read_text()) if o.sites else {}; hosts = {h.strip() for h in o.hosts.read_text().split()} if o.hosts else None
        for l in gzip.open(o.area / "ground.ndjson.gz", "rt"):
            r = json.loads(l); t = r["tags"]; site = said.get(r["id"]) or t.get("website") or t.get("contact:website") or ""; site = site and (site if "//" in site else "https://" + site).split(";")[0].strip()
            store.q("INSERT INTO course(id,name,area,site,said) VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name, next=CASE WHEN site IS NOT excluded.site THEN 0 ELSE next END, state=CASE WHEN site IS NOT excluded.site THEN NULL ELSE state END, site=excluded.site, said=excluded.said", r["id"], t.get("name", ""), o.area.name, site, "a person" if r["id"] in said else "OpenStreetMap" if site else "")
        only = set(filter(None, o.only.split(","))); due = [dict(r) for r in store.q("SELECT * FROM course WHERE area=? AND next<=? ORDER BY state IS NOT NULL, id", o.area.name, now()) if not only or r["id"] in only]
        if hosts is not None:                                   # say so without asking
            for c in [c for c in due if c["site"] and club_site(c["site"]) and urlparse(c["site"]).hostname not in hosts]: store.q("UPDATE course SET state='not-allowed-here', why=?, next=0 WHERE id=?", urlparse(c["site"]).hostname, c["id"]); due.remove(c)
        quick = [c for c in due if not c["site"] or not club_site(c["site"])]; due = [c for c in due if c not in quick][: o.limit]; net = Net(store, hosts); by = {}
        for c in quick: one(store, net, c, False)
        for c in due: by.setdefault(urlparse(c["site"]).hostname, []).append(c)       # one worker per site, so that two never ask the same one at once
        with ThreadPoolExecutor(o.jobs) as ex:
            for l in ex.map(lambda cs: [(c["name"], c["site"], *one(store, net, c, o.render)) for c in cs], by.values()):
                for x in l: print(" | ".join(str(v) for v in x), flush=True)
    print(json.dumps(report(store), indent=1))


if __name__ == "__main__": sys.exit(main())
