#!/usr/bin/env python3
"""Each golf course's own website, asked politely, for the scorecard it publishes. It collects documents; card_read.py reads them.

  crawl.py <area folder from osm_extract.py> <work folder> [--sites sites.json] [--only id,id] [--limit 25] [--hosts allowed.txt] [--render]
  crawl.py --report <work folder>
  crawl.py <work folder> --save memory.json.gz | --load memory.json.gz       what it remembers, without the documents: a run on another machine goes on from
            there, keeps to every refusal and waiting time, and asks again only for the documents that machine does not have

  --sites   {"osm_w123": "https://club.example/"}: an official website a person has confirmed, before the one OpenStreetMap names; or the file discover.py
            writes, where a course has several addresses to try, each with where it came from
  --hosts   only these hosts are asked (one a line); any other is written down as "not allowed from here", and nothing is sent to it
  --render  a page that is empty without its scripts is opened once in a browser (Playwright), under the same rules

What it keeps to (Net is the only way out; the browser of --render has no network of its own, everything it wants is asked by Net too)
  - robots.txt is read first and obeyed: for every program, and for AI readers by name (a site that shuts those out has said no to this one too). When
    robots.txt cannot be read, nothing else on that site is asked for.
  - One request at a time per site, two seconds apart or more if the site says so; at most 8 pages and 6 documents of a site in one run, 20 MB each and
    60 MB together. A site that wants more than two minutes between requests is left alone. "Try again later" (Retry-After) is kept to, across runs.
  - A refusal (401, 403, 429, a login, a CAPTCHA, "you have been blocked") ends the visit. It is never worked around, and not asked again for 30 days.
  - A site that reserves its pages against automatic reading in another way has said no as well: a "noai" mark, a rights reservation (TDM), or terms of use
    that forbid robots. The terms a site links to are read before any document is taken.
  - Only public web addresses. A name or a redirect that leads to this machine or a private network is never opened, and the address that was checked is the
    one that is connected to.
  - It only follows links from the club's own pages. Listings, booking services and card databases are not the club and are never read.
What it remembers (<work>/crawl.sqlite): every site, page and document, their fingerprints, the last good visit, what failed and why, when to ask again.
A second run asks "has it changed?" (ETag, Last-Modified) and downloads nothing it has. A club whose card disappeared is not a club without a card.

How a course ends
  collected          at least one document that looks like a scorecard            none-published    its pages were read and link to no scorecard
  not-confirmed      the site does not say that it is this course                  no-website        nobody has named one
  needs-permission   robots.txt, a refusal, a login or a CAPTCHA                   unavailable       no answer, or the server is broken: asked again later
  not-allowed-here   this machine's network does not let it out                    not-the-club      the link goes to a listing or a social page
"""
import argparse, gzip, hashlib, http.client, ipaddress, json, os, re, socket, sqlite3, ssl, sys, threading, time, urllib.error, urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import quote, unquote, urldefrag, urljoin, urlparse
from bs4 import BeautifulSoup

AGENT = "golf-course-survey/1.0"
AI_NAMES = ("ClaudeBot", "Claude-Web", "anthropic-ai", "GPTBot", "CCBot")
NOT_CLUBS = ("facebook.com", "instagram.com", "twitter.com", "x.com", "youtube.com", "golfnow.com", "golflink.com", "golfpass.com", "golfadvisor.com", "teeoff.com", "golfcourseindex", "golfdigest.com", "ghin.com",
             "usga.org", "18birdies.com", "thegrint.com", "bluegolf.com", "greenskeeper.org", "mscorecard.com", "wikipedia.org", "wikidata.org", "yelp.com", "tripadvisor.", "google.", "maps.apple.com", "foreupsoftware.com", "chronogolf.com", "golfcourseranking", "offcourse.co", "linktr.ee", "linkedin.com", "tiktok.com", "bit.ly", "tinyurl.com", "usdirectory.com", "untappd.com", "chamberofcommerce.com", "yourgolfbooking.com", "gallusgolf.com", "wisconsingolf.com", "golfcoursegurus.com", "pinterest.com", "mapquest.com", "foursquare.com", "yellowpages.com", "golf-info-guide.com", "swingu.com", "supremegolf.com", "golfnow.co", "opentable.com", "theknot.com", "weddingwire.com")
PAGES, DOCS, BIG, GAP, TRIES = 8, 6, 20_000_000, 2.0, 3
SITE_BIG, SLOW, LONG = 60_000_000, 120.0, 90            # bytes of one site in a run; the longest distance between requests that is waited for; seconds one answer may take
LOCAL = False                                           # tests only: websites made up on this machine
DAY = 86400
CARD = re.compile(r"score[\s_-]*cards?|scorecard", re.I)
MAYBE = re.compile(r"\bcard\b|yardage|course[\s_-]*(info|details|map|layout|tour|overview|guide|stats)|the[\s_-]*course|our[\s_-]*course|\bcourse\b|\bgolf\b|\brates?\b", re.I)
YARDS = re.compile(r"yardages?\b", re.I)
IMAGE = re.compile(r"\.(jpe?g|png|webp|gif|bmp|tiff?|avif)($|\?)", re.I)
NOT_A_CARD = re.compile(r"logo|icon|facebook|twitter|instagram|youtube|google|banner|slider|sprite|avatar|badge|button|weather|tripadvisor|coupon|\bads?\b|sponsor|loading|placeholder|blank|spacer|pixel", re.I)
NOISE = re.compile(r"gift|credit|business|loyalty|rewards?|member(ship)?[\s_-]*card|menu|wedding|event|outing|banquet|shop|career|contact|blog|news|login|cart|checkout|privacy|tournament|results|leader", re.I)
WALL = re.compile(r"captcha|you have been blocked|attention required|access denied|verify you are (a )?human|checking your browser|unusual traffic|cf-chl|px-captcha|enable javascript and cookies to continue", re.I)
CHALLENGE = re.compile(r"cf-chl|/cdn-cgi/challenge-platform/h/|px-captcha|captcha-delivery\.com|_Incapsula_Resource", re.I)

def wall(html, said):
    """The page is a block or a "show you are a person", not the club's page. A contact form that has a CAPTCHA of its own is not: the page's words are there to read."""
    said = re.sub(r"protected by (hCaptcha|reCAPTCHA)[^.]*\.?", "", said, flags=re.I)
    return bool(WALL.search(said[:3000])) and len(said) < 1500 or bool(CHALLENGE.search(html)) and len(said) < 400 or bool(re.search("captcha", html, re.I)) and len(said) < 200
COMMON = set("golf course courses club country the at of and park resort links municipal county hills public".split())


TERMS = r"terms|conditions of use|legal"
FORBID = re.compile(r"(?=[^.]{0,400}\b(not|prohibit\w*|forbid\w*|without)\b)[^.]{0,400}\b(robots?|spiders?|scrap(e|er|ers|ing)|crawl(er|ers|ing)?|data[\s-]mining|automated (means|access|devices?|systems?|process\w*|quer\w+)|harvest\w*)\b", re.I)


class Refused(Exception): pass      # the site said no
class Down(Exception): pass         # nobody answered properly
class Barred(Exception): pass       # this machine may not ask


def now(): return int(time.time())
def words(s): return [w for w in re.findall(r"[a-z0-9]+", re.sub(r"['\u2019]", "", (s or "").lower())) if len(w) > 2 and w not in COMMON]


class Robots:
    """robots.txt as RFC 9309 has it: * and $ in a path, the longest rule wins, "allow" on a tie. (Python's own reader takes the * of "/*.pdf$" for a letter.)"""
    def __init__(self, text):
        self.groups, names, fresh = [], [], True
        for line in text[:500_000].splitlines():
            k, _, v = line.split("#", 1)[0].partition(":"); k, v = k.strip().lower(), v.strip()
            if k == "user-agent":
                if not fresh: names, fresh = [], True
                if not names: self.groups.append((names, [], {}))
                names.append(v.lower())
            elif k in ("allow", "disallow", "crawl-delay", "request-rate") and self.groups:
                fresh = False; g = self.groups[-1]
                if k in ("allow", "disallow"):
                    if v: g[1].append((len(v), k == "allow", re.compile(".*".join(re.escape(self.norm(x)) for x in v.removesuffix("$").split("*")) + ("$" if v.endswith("$") else ""))))
                else:
                    m = re.match(r"([\d.]+)(?:/([\d.]+)([smh]?))?", v)
                    if m: g[2][k] = float(m[1]) if k == "crawl-delay" else float(m[2] or 1) * {"m": 60, "h": 3600}.get(m[3], 1) / max(float(m[1]), 1e-6)
    @staticmethod
    def norm(p): return quote(unquote(p), safe="/?&=+,;:@!$'()*~%")
    def of(self, agent):
        a = agent.split("/")[0].lower(); mine = [g for g in self.groups if any(n and n != "*" and n.split("/")[0] == a for n in g[0])]; return mine or [g for g in self.groups if "*" in g[0]]
    def allows(self, agent, url):
        u = urlparse(url); path = self.norm((u.path or "/") + (f"?{u.query}" if u.query else ""))
        if path == "/robots.txt": return True
        hits = [(n, yes) for g in self.of(agent) for n, yes, rx in g[1] if rx.match(path)]; return max(hits)[1] if hits else True
    def gap(self): return max([v for a in (AGENT, *AI_NAMES) for g in self.of(a) for v in g[2].values()] or [0.0])
    def ok(self, url): return all(self.allows(a, url) for a in (AGENT, *AI_NAMES))


def public(ip):
    a = ipaddress.ip_address(ip.split("%")[0]); a = getattr(a, "ipv4_mapped", None) or a; return a.is_global and not a.is_multicast

def address(url):
    """Only an ordinary public web address: http(s), its usual port, no password in it, not this machine and not a private network."""
    try: u = urlparse(url); host, port = (u.hostname or "").rstrip(".").lower(), u.port
    except ValueError: raise Down("not a web address")
    if u.scheme not in ("http", "https") or not host or u.username or u.password: raise Down("not a web address")
    if LOCAL: return
    if port not in (None, 80, 443): raise Down(f"an unusual port ({port})")
    if re.fullmatch(r"\[?[0-9a-f:.]*:[0-9a-f:.]*\]?|[0-9.]+|0x[0-9a-f]+", host): raise Down("a number, not the name of a site")
    if "." not in host or re.search(r"\.(local|localhost|internal|intranet|lan|home|corp|arpa|test|invalid|onion)$", host): raise Down("not a public name")


def dial(conn):
    """How a connection is opened. Through this machine's proxy, or straight to an address of the name that was just seen to be public (not looked up a second time)."""
    proxies = {urlparse(x if "//" in x else "//" + x).hostname for x in urllib.request.getproxies().values()}
    def go(addr, timeout=None, source=None):
        if addr[0] in proxies or LOCAL: return socket.create_connection(addr, timeout, source)
        ips = {i[4][0] for i in socket.getaddrinfo(addr[0], addr[1], type=socket.SOCK_STREAM)}
        if not ips or not all(public(i) for i in ips): raise OSError("the name leads to a private network")
        return socket.create_connection((sorted(ips, key=lambda i: ":" in i)[0], addr[1]), timeout, source)
    conn._create_connection = go; return conn

class Plain(urllib.request.HTTPHandler):
    def http_open(self, req): return self.do_open(lambda h, **k: dial(http.client.HTTPConnection(h, **k)), req)
class Secure(urllib.request.HTTPSHandler):
    def https_open(self, req): return self.do_open(lambda h, **k: dial(http.client.HTTPSConnection(h, **k)), req, context=self._context)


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
        have = {r["name"] for r in self.q("PRAGMA table_info(course)")}
        for k, t in (("cands", "TEXT"), ("place", "TEXT"), ("twin", "INTEGER"), ("proof", "TEXT")):      # an older crawl.sqlite goes on as it is
            if k not in have: self.q(f"ALTER TABLE course ADD COLUMN {k} {t}")
    def q(self, sql, *a):
        with self.lock:
            c = self.db.execute(sql, a); r = c.fetchall() if c.description else None; self.db.commit(); return r
    def body(self, sha): return (self.work / "docs" / sha).read_bytes()
    def keep(self, data):
        sha = hashlib.sha256(data).hexdigest(); f = self.work / "docs" / sha
        if not f.exists(): t = f.with_suffix(f".{threading.get_ident()}"); t.write_bytes(data); t.replace(f)
        return sha


MEMORY = ("course", "host", "page", "doc")
def save(store, path):
    """Everything but the clubs' documents and the log of requests, sorted so that the same memory is the same file."""
    d = {t: sorted((dict(r) for r in store.q(f"SELECT * FROM {t}")), key=lambda r: json.dumps(r, sort_keys=True)) for t in MEMORY}
    d["host"] = [{**h, "robots": None, "code": None, "at": 0} for h in d["host"] if h["state"] or h["next"]]      # robots.txt is read again there; what stays is who must not be asked, and until when
    with open(path, "wb") as raw, gzip.GzipFile("", "wb", fileobj=raw, mtime=0) as f: f.write(json.dumps({"kind": "course-crawl-memory", **d}, ensure_ascii=False, separators=(",", ":")).encode())
    return {t: len(l) for t, l in d.items()}
def load(store, path):
    """Into this memory. What is known here already and is newer stays."""
    d = json.loads(gzip.open(path, "rb").read()); out = {}
    if d.get("kind") != "course-crawl-memory": raise ValueError("not a crawl's memory")
    at = {"course": "seen", "host": "at", "page": "at", "doc": "last"}
    for t in MEMORY:
        cols = [r["name"] for r in store.q(f"PRAGMA table_info({t})")]; key = [r["name"] for r in store.q(f"PRAGMA table_info({t})") if r["pk"]]; n = 0
        for r in d[t]:
            r = {k: v for k, v in r.items() if k in cols}; have = store.q(f"SELECT {at[t]} AS a FROM {t} WHERE " + " AND ".join(f"{k}=?" for k in key), *(r[k] for k in key))
            if have and ((have[0]["a"] or 0) >= (r.get(at[t]) or 0) and not (t == "host" and r["next"])): continue
            store.q(f"INSERT OR REPLACE INTO {t}({','.join(r)}) VALUES({','.join('?' * len(r))})", *r.values()); n += 1
        out[t] = n
    return out


class Net:
    """The only way out. It keeps the distance between two requests to one site and turns every answer into yes, refused, down or barred."""
    def __init__(self, store, hosts=None, gap=GAP, opener=None):
        self.s, self.hosts, self.gap, self.last, self.wait, self.robots, self.lock, self.had, self.shut = store, hosts, gap, {}, {}, {}, threading.Lock(), {}, {}
        self.open = opener or urllib.request.build_opener(Stay(), Plain(), Secure()).open
    def shutting(self, host, why, seconds):
        """The site wants to be left alone: for the rest of this run, and the next ones until then."""
        self.shut[host] = why; self.s.q("INSERT INTO host(host,state,why,next) VALUES(?,'shut',?,?) ON CONFLICT(host) DO UPDATE SET state='shut', why=excluded.why, next=excluded.next", host, why, now() + int(seconds)); raise Refused(why)
    def raw(self, url, head=None):
        address(url); u = urlparse(url); host = asked = u.hostname
        if self.hosts is not None and host not in self.hosts:
            also = host.removeprefix("www.") if host.startswith("www.") else "www." + host       # the same site under its other usual name
            if also not in self.hosts: raise Barred(host)
            url, host = u._replace(netloc=u.netloc.lower().replace(host, also)).geturl(), also
        if host in self.shut: raise Refused(self.shut[host])
        h = self.s.q("SELECT * FROM host WHERE host=? AND state='shut' AND next>?", host, now())
        if h: self.shut[host] = h[0]["why"]; raise Refused(h[0]["why"])
        if self.had.get(host, 0) > SITE_BIG: raise Down("more than 60 MB of this site in one visit")
        with self.lock:                                         # a place in the queue of this site: also when several clubs keep their cards on one host
            at = max(time.time(), self.last.get(host, 0) + self.wait.get(host, self.gap)); self.last[host] = at
        if at > time.time(): time.sleep(at - time.time())
        code, what, end = 0, "", time.time() + LONG
        try:
            with self.open(urllib.request.Request(url, headers={"User-Agent": AGENT, "Accept": "*/*", **(head or {})}), timeout=25) as r:
                code = r.status; hd = dict((k.lower(), v) for k, v in r.headers.items()); data = b""
                if (hd.get("content-length") or "0").isdigit() and int(hd.get("content-length") or 0) > BIG: raise Down("the document is larger than 20 MB")
                while True:
                    x = r.read(65536)
                    if not x: break
                    data += x
                    if len(data) > BIG: raise Down("the document is larger than 20 MB")
                    if time.time() > end: raise Down("it answers too slowly")
                self.had[host] = self.had.get(host, 0) + len(data); return code, hd, data, r.geturl()
        except urllib.error.HTTPError as e:
            code = e.code; body = b"" if code == 304 else (e.read(20000) or b""); hd = dict((k.lower(), v) for k, v in (e.headers or {}).items()); ra = hd.get("retry-after", "")
            if asked != host and code in (301, 302, 303, 307, 308) and urlparse(urljoin(url, hd.get("location", ""))).hostname == asked: raise Barred(asked)      # it only answers under the name that may not be opened from here
            if code == 429 or (code == 503 and ra): self.shutting(host, f"the site asks to come back later ({code})", min(max(int(ra) if ra.isdigit() else 0, DAY), 30 * DAY))
            return code, hd, body, url
        except (urllib.error.URLError, OSError, ssl.SSLError, socket.timeout, http.client.HTTPException, ValueError) as e:
            what = str(getattr(e, "reason", e))[:160]
            if "Tunnel connection failed: 403" in what or "Tunnel connection failed: 407" in what: raise Barred(host)
            raise Down(what or type(e).__name__)
        finally:
            self.last[host] = max(self.last.get(host, 0), time.time()); self.s.q("INSERT INTO log VALUES(?,?,?,?,?)", now(), host, url[:400], code, what)
    def rules(self, url):
        """robots.txt of the site, read once a day. Not there (404, 410) = no rules. Refused or broken = nothing is asked."""
        u = urlparse(url); host = u.netloc
        if host in self.robots: return self.robots[host]
        h = self.s.q("SELECT * FROM host WHERE host=?", host); h = h[0] if h else None
        if h and h["at"] and now() - h["at"] < DAY and h["code"]: code, text = h["code"], h["robots"] or ""
        else:
            at = f"{u.scheme}://{host}/robots.txt"
            for _ in range(5):                                  # (http to https, a name without www: the usual ways)
                code, head, data, _x = self.raw(at)
                if code not in (301, 302, 303, 307, 308) or not head.get("location"): break
                at = urljoin(at, head["location"])
            else: raise Down("robots.txt redirects without end")
            text = data.decode("utf-8", "replace") if code == 200 else ""
            if "<html" in text[:400].lower(): text = "" if not WALL.search(text) else text
            self.s.q("INSERT INTO host(host,robots,code,at,state) VALUES(?,?,?,?,'') ON CONFLICT(host) DO UPDATE SET robots=excluded.robots, code=excluded.code, at=excluded.at", host, text, code, now())
        if code in (401, 403, 429) or "<html" in text[:400].lower() and WALL.search(text[:3000]): raise Refused(f"robots.txt is refused ({code})")
        if code >= 500: raise Down(f"robots.txt answers {code}")
        rp = Robots(text); d = rp.gap()
        if d > SLOW: raise Refused(f"it asks for {round(d)} seconds between two requests")
        self.wait[u.hostname] = max(self.gap, d); self.robots[host] = rp; return rp
    def ask(self, url, head=None):
        """One address under all the rules, and where it leads: (code, headers, bytes, final address)."""
        final = url
        for hop in range(6):
            address(final)
            if hop and not club_site(final): raise Refused(f"it leads to {urlparse(final).hostname}, which is not the club")
            if not self.rules(final).ok(final): raise Refused(f"robots.txt {'of ' + urlparse(final).hostname + ' ' if hop else ''}does not allow {(urlparse(final).path or '/')[:80]}")
            code, h, data, _ = self.raw(final, head if hop == 0 else None)
            if code not in (301, 302, 303, 307, 308) or not h.get("location"): break
            final = urldefrag(urljoin(final, h["location"]))[0]
        else: raise Down("it redirects without end")
        if code in (401, 402, 403, 407, 451): raise Refused(f"the site refuses it ({code})")
        tag = " ".join(v for k, v in h.items() if k in ("x-robots-tag", "tdm-reservation"))
        if h.get("tdm-reservation", "").strip() == "1" or re.search(r"\bno(image)?ai\b", tag, re.I): raise Refused("the site reserves it against automatic reading")
        return code, h, data, final
    def get(self, url):
        """A page or document: (kind, sha, final url, changed). What was fetched before is asked for only if it changed."""
        had = self.s.q("SELECT * FROM page WHERE url=?", url); had = had[0] if had else None
        head = {k: v for k, v in (("If-None-Match", had and had["etag"]), ("If-Modified-Since", had and had["modified"])) if v and had["sha"] and (self.s.work / "docs" / had["sha"]).exists()}
        code, h, data, final = self.ask(url, head)
        if code == 304 and had: self.s.q("UPDATE page SET at=? WHERE url=?", now(), url); return had["kind"], had["sha"], url, False
        if code in (404, 410): return "gone", None, url, bool(had and had["sha"])
        if code != 200: raise Down(f"it answers {code}")
        kind = kind_of(h.get("content-type", ""), data)
        if kind == "html": self.page(data, final)
        sha = self.s.keep(data); self.s.q("INSERT OR REPLACE INTO page VALUES(?,?,?,?,?,?,?,?)", url, sha, kind, h.get("etag"), h.get("last-modified"), now(), code, len(data))
        return kind, sha, final, not had or had["sha"] != sha
    def page(self, data, final):
        """A page that is a wall, a login or a reservation is the site saying no."""
        t = data[:200_000].decode("utf-8", "replace"); soup = BeautifulSoup(t, "html.parser"); said = soup.get_text(" ", strip=True)
        if wall(t, said): self.shutting(urlparse(final).hostname, "the site asks for a person (a CAPTCHA or a block page)", 30 * DAY)
        if soup.find("input", attrs={"type": "password"}) and (len(said) < 1500 or re.search(r"log-?in|sign-?in|/account", urlparse(final).path, re.I)): raise Refused("it asks for a login")
        for m in soup.find_all("meta"):
            n, c = str(m.get("name") or "").lower(), str(m.get("content") or "").lower()
            if (n in ("robots", AGENT.split("/")[0]) and re.search(r"\bno(image)?ai\b", c)) or (n == "tdm-reservation" and c.strip() == "1"): raise Refused("the site reserves it against automatic reading")


def kind_of(ctype, data):
    b = data[:16]
    if b.startswith(b"%PDF"): return "pdf"
    if b.startswith((b"\x89PNG", b"\xff\xd8", b"GIF8")) or (b[:4] == b"RIFF" and b[8:12] == b"WEBP") or b[4:12] in (b"ftypavif", b"ftypavis") or (b.startswith(b"BM") and "html" not in ctype and len(data) > 15000): return "image"
    if "html" in ctype or b"<html" in data[:2000].lower() or b"<!doctype html" in data[:200].lower(): return "html"
    return "other"


def club_site(url):
    """Not a listing, a booking service, a social page or a card database. A whole name ("x.com") is that site and its subdomains; the others are parts of a name."""
    h = "." + (urlparse(url).hostname or "").lower(); return h != "." and not any(h.endswith("." + x) if re.search(r"\.[a-z]{2,4}$", x) else ("." + x if x.endswith(".") else x) in h for x in NOT_CLUBS)


def digits(x): return re.sub(r"\D", "", x or "")

def placed(place, text):
    """Does the page say where this course is? Its telephone number, its street, its postcode, or its town. Returns what it says, strongest first."""
    out, p = [], place or {}; tel = digits(p.get("phone"))[-10:]; low = re.sub(r"\s+", " ", text.lower())
    if len(tel) == 10 and tel in re.sub(r"[\s().\-\u2010-\u2015+/]", "", text): out.append("phone")
    st = re.match(r"\s*([nsew]?\d[\dnsew-]*)\s+(.+)", (p.get("street") or "").lower())
    if st and re.search(rf"\b{re.escape(st[1])}\s+(?:[nsew]\.?\s+|north |south |east |west )?{re.escape(re.sub(r'^(?:[nsew]|north|south|east|west)[. ]+', '', st[2]).split()[0])}", low): out.append("street")
    if p.get("postcode") and re.search(rf"\b{re.escape(str(p['postcode'])[:5])}\b", text): out.append("postcode")
    if p.get("town") and re.search(rf"\b{re.escape(p['town'].lower())}\b", low): out.append("town")
    return out

def confirm(name, soup, text, place=None, sure=True):
    """Does this site say it is this course? Its own words of the name (not "golf", "club") must be in the title, the headings, the address or the text. Where the
    address of the site was only found in a directory, or another course has the same name (sure=False), the site must also say it is in the same place.
    A site under another name counts when it has the course's own telephone number or street."""
    want = words(name); at = placed(place, text); golf = bool(re.search(r"\bgolf\b|tee time|clubhouse|\bholes?\b", text, re.I))
    if not golf: return ""
    head = " ".join([soup.title.get_text(" ") if soup.title else ""] + [m.get("content", "") for m in soup.find_all("meta", attrs={"property": re.compile("og:(site_name|title)")})] + [x.get_text(" ") for x in soup.find_all(["h1", "h2"])[:12]])
    has = lambda t: all(w in set(words(t)) or w in re.sub(r"[^a-z0-9]", "", t.lower()) for w in want)
    if (not want and sure) or (want and (has(head) or has(text))):
        if sure: return "name" + (f" and {at[0]}" if at else "")
        if at: return f"name and {at[0]}"
    return at[0] if want and at and at[0] in ("phone", "street") else ""

def forbids(text):
    """The sentence of the terms of use that shuts out automatic reading, or nothing."""
    return next((x.strip()[:160] for x in re.split(r"(?<=[.;])\s+", text) if len(x) < 2500 and FORBID.search(x)), "")


def card_page(soup, url):
    """The page is the club's scorecard page: its address, its title or its heading says so. A menu that links to one does not make it one."""
    return bool(CARD.search(unquote(urlparse(url).path)) or any(CARD.search(x.get_text(" ")) for x in soup.find_all(["title", "h1", "h2"])))


def pictures(soup, base):
    """The pictures of a page that can be a document: not the logo, the menu's, the foot's, or a small one. (address, its words); of one picture the largest size, or the one it opens."""
    out = []
    for i in soup.find_all("img"):
        if i.find_parent(["header", "footer", "nav"]) or any(re.fullmatch(r"\d{1,3}", str(i.get(k) or "")) and int(i[k]) < 250 for k in ("width",)): continue
        a = i.find_parent("a", href=True); sizes = [x.split() for x in (i.get("data-srcset") or i.get("srcset") or "").split(",") if x.strip()]
        big = max(sizes, key=lambda x: float(re.sub(r"[^\d.]", "", x[1]) or 0) if len(x) > 1 else 0)[0] if sizes else ""
        src = a["href"] if a and IMAGE.search(a["href"]) else big or i.get("data-src") or i.get("data-lazy-src") or i.get("src") or ""; u = urldefrag(urljoin(base, src.strip()))[0]; said = f'{i.get("alt") or ""} {i.get("title") or ""}'.strip()
        if u.startswith("http") and len(u) <= 500 and not NOT_A_CARD.search(f"{said} {urlparse(u).path.rsplit('/', 1)[-1]}") and u not in [x[0] for x in out]: out.append((u, said))
    return out


def links(soup, base, common=()):
    """Every link and picture with the words around it, best first: what says "scorecard" before what says "the course". `common`: pictures of the front page. On the scorecard page itself
    every other picture and paper is one to look at, whatever its file is called."""
    out = {}; here = card_page(soup, base)
    def add(url, said, pic=False):
        url = urldefrag(urljoin(base, (url or "").strip()))[0]
        if not url.startswith("http") or len(url) > 500: return
        name = urlparse(url).path.rsplit("/", 1)[-1]; s = f"{said} {name}"; score = 10 if CARD.search(s) else 0
        if not score and pic: score = 9 if YARDS.search(s) else 0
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
    if here:
        for u, said in pictures(soup, base):
            if u not in common and u not in out: out[u] = (9.5, said or "on the scorecard page", True)
        for a in soup.find_all("a", href=True):
            u = urldefrag(urljoin(base, a["href"].strip()))[0]; said = " ".join(a.get_text(" ").split())
            if u.startswith("http") and re.search(r"\.pdf($|\?)", u, re.I) and not a.find_parent(["header", "footer", "nav"]) and not re.search(NOISE.pattern + "|application|registration|policy|rules", f"{said} {u}", re.I) and out.get(u, (0,))[0] < 9: out[u] = (9.5, said[:120], False)
    return sorted(((v[0], u, v[1], v[2]) for u, v in out.items()), key=lambda x: (-x[0], len(x[1])))


def links_to(soup, base, what):
    """The site's own pages whose link says this (contact, terms)."""
    out = []
    for a in soup.find_all("a", href=True):
        u = urldefrag(urljoin(base, a["href"].strip()))[0]
        if u.startswith("http") and urlparse(u).hostname == urlparse(base).hostname and re.search(what, a.get_text(" ") + " " + urlparse(u).path, re.I) and u not in out and u != base: out.append(u)
    return out


def has_card_table(soup):
    """A page that prints the card itself: a table with nine or more yardages or pars in a row."""
    for t in soup.find_all("table"):
        rows = [[c.get_text(" ", strip=True) for c in r.find_all(["td", "th"])] for r in t.find_all("tr")]
        nums = [sum(bool(re.fullmatch(r"\d{1,3}", c)) for c in r) for r in rows]
        if sum(n >= 9 for n in nums) >= 3 or (len(rows) >= 10 and sum(n >= 3 for n in nums) >= 9): return True
    return False


def has_card_words(text):
    """The card without a table: nine holes, each with its yards or its par beside its number ("Hole 4, par 3, 165 yards"), or rows of numbers laid out by other means."""
    holes = {int(x) for x in re.findall(r"\bhole\s*(?:no\.?|number|#)?\s*(\d{1,2})\b", text, re.I)} | {int(x) for x in re.findall(r"\b(\d{1,2})(?:st|nd|rd|th)\s+hole\b", text, re.I)} | {int(x) for x in re.findall(r"#\s?(\d{1,2})\b", text)}
    if len(holes & set(range(1, 10))) == 9 and (len(re.findall(r"\b\d{2,3}\s*(?:yards?|yds?)\b", text, re.I)) >= 9 or len(re.findall(r"\bpar\W{0,3}[3-6]\b", text, re.I)) >= 9): return True
    long = pars = 0
    for run in re.findall(r"(?:\b\d{1,3}\b[\s|]+){9,}", text + " "):
        n = [int(x) for x in re.findall(r"\d+", run)]; w = lambda f: any(all(f(x) for x in n[i:i + 9]) for i in range(len(n) - 8)); long += w(lambda x: 60 <= x <= 680); pars += w(lambda x: 3 <= x <= 6)
    return long >= 1 and pars >= 1


def render(net, url):
    """The page as a browser has it after its scripts. The browser has no network: whatever the page wants is asked by Net, under the same rules, and only what a
    page needs to write its text (no pictures, fonts, films, frames of others, posts or sockets), at most 25 things."""
    from playwright.sync_api import sync_playwright
    left, host, no = [25], urlparse(url).hostname, []
    def answer(route):
        q = route.request
        try:
            if q.method != "GET" or q.resource_type not in ("document", "script", "xhr", "fetch") or left[0] <= 0 or (q.resource_type == "document" and (q.frame.parent_frame or urlparse(q.url).hostname != host)): return route.abort()
            left[0] -= 1; code, h, data, _ = net.ask(q.url)
            route.fulfill(status=code, body=data, headers={k: v for k, v in h.items() if k in ("content-type", "access-control-allow-origin")})
        except (Refused, Down, Barred) as e:
            no.append(str(e))
            try: route.abort()
            except Exception: pass
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=os.environ.get("CHROMIUM") or None, args=["--host-resolver-rules=MAP * ~NOTFOUND", "--disable-background-networking"], proxy={"server": "http://127.0.0.1:9"})
        try:
            cx = b.new_context(user_agent=AGENT, service_workers="block", accept_downloads=False, permissions=[]); cx.route("**/*", answer); cx.route_web_socket("**/*", lambda ws: ws.close()); pg = cx.new_page()
            pg.goto(url, wait_until="networkidle", timeout=90000); return pg.content().encode()
        except Exception as e:
            raise Down(f"it could not be drawn ({no[0] if no else type(e).__name__})")
        finally: b.close()


def visit(store, net, c, use_render=False):
    """One course. Returns (state, why). Everything found is kept as it is found, so an interruption loses nothing."""
    site = c["site"]; src = c.get("src") or site
    if not site: return "no-website", ""
    if not club_site(site): return "not-the-club", urlparse(site).hostname or site[:80]
    todo, seen, found, good, trouble, title = [(100, site, "", False)], set(), set(), "", [], ""
    common = set()
    known = [(9.5, d["url"], d["words"] or "", d["kind"] == "image") for d in store.q("SELECT * FROM doc WHERE course=? AND source=? AND gone IS NULL", c["id"], src)]   # where its card was the last time: asked again, after the front door
    pages = docs = 0; front_host = ""
    while todo and pages < PAGES and docs < DOCS:
        todo.sort(key=lambda x: -x[0]); score, url, said, pic = todo.pop(0)
        if front_host and url.startswith("http://") and urlparse(url).hostname == front_host: url = "https" + url[4:]
        if url in seen: continue
        seen.add(url)
        if pages and not club_site(url): continue
        try: kind, sha, final, _ = net.get(url)
        except (Refused, Down, Barred) as e:
            if not pages: raise                      # the front door is closed
            trouble.append((type(e).__name__, str(e), url, score)); continue
        if kind == "gone":
            root = urljoin(url, "/")
            if not pages and root not in seen: todo.append((100, root, "", False)); continue        # a page that moved: the site's front door, which has to say itself that it is this club
            if not pages: raise Down("its address does not exist any more (404)")
            old = store.q("SELECT * FROM doc WHERE course=? AND url=? AND gone IS NULL", c["id"], url)
            if old: store.q("UPDATE doc SET gone=? WHERE course=? AND url=?", now(), c["id"], url)
            continue
        if kind in ("pdf", "image"):
            if score < 9: continue
            if kind == "image" and len(store.body(sha)) < 15000: continue        # a button that says "scorecard"
            docs += 1; found.add(url); record(store, c["id"], url, sha, kind, src, said); continue
        if kind != "html": continue
        first = not pages
        if first and final.startswith("https:"): front_host = urlparse(final).hostname
        pages += 1; html = store.body(sha).decode("utf-8", "replace"); soup = BeautifulSoup(html, "html.parser"); text = soup.get_text(" ", strip=True)
        if use_render and len(text) < 400 and len(html) > 2000:
            try: data = render(net, final)
            except Down as e: trouble.append(("Down", str(e), url, 5)); data = None
            if data: net.page(data, final); sha = store.keep(data); soup = BeautifulSoup(data, "html.parser"); text = soup.get_text(" ", strip=True)
        if not good:                                   # the front page, or the page that says where the club is
            good = confirm(c["name"], soup, text, c.get("place"), c.get("sure", True)); more = [x for x in links_to(soup, final, r"contact|directions|location|about|find us") if x not in seen]
            if not good and pages == 1 and not c.get("sure", True) and more: todo = [(90, more[0], "", False)]; title = " ".join((soup.title.get_text(" ") if soup.title else "").split())[:120]; front = (soup, final); continue
            if not good: return "not-confirmed", title or " ".join((soup.title.get_text(" ") if soup.title else "").split())[:120]
            c["proof"] = good; t = links_to(soup, final, TERMS)
            for x in t[:1]:                            # what it says about readers like this one, before anything is taken
                try: k, h2, f2, _ = net.get(x)
                except (Refused, Down, Barred): break
                if k == "html" and (no := forbids(BeautifulSoup(store.body(h2), "html.parser").get_text(" ", strip=True))): raise Refused(f"its terms of use do not allow it: {no}")
            if pages > 1: todo += [(x[0], *x[1:]) for x in links(*front)]
            todo += known
        name = " ".join((soup.title.get_text(" ") if soup.title else "").split())[:80]; said = " | ".join(x for x in (said, name) if x)
        if first: common = {u for u, _ in pictures(soup, final)}
        if has_card_table(soup) or has_card_words(text): docs += 1; found.add(url); record(store, c["id"], url, sha, "html", src, said)
        if any(str(m.get("name") or "").lower() == "robots" and "nofollow" in str(m.get("content") or "").lower() for m in soup.find_all("meta")): continue
        for x in links(soup, final, common if not first else ()):
            same = urlparse(x[1]).hostname == urlparse(final).hostname
            if x[1] not in seen and (same or x[0] >= 9): todo.append((x[0] + (0.5 if same else 0) - pages * 0.1, x[1], " | ".join(y for y in (x[2], name) if y), x[3]))
    if found: return "collected", f"{len(found)} document{'s' if len(found) > 1 else ''}"
    was = store.q("SELECT count(*) n FROM doc WHERE course=?", c["id"])[0]["n"]
    hard = [t for t in trouble if t[3] >= 9]           # something that says "scorecard", or stands on the page that does, and could not be read is not "no scorecard"
    if hard:
        k, why, url, _ = hard[0]; return {"Refused": "needs-permission", "Barred": "not-allowed-here", "Down": "unavailable"}[k], f"{why}: {url[:160]}"
    return ("unavailable", "the scorecard it had is not linked any more") if was else ("none-published", f"{pages} page{'s' if pages != 1 else ''} read")


def site_key(url):
    u = urlparse(url); return ((u.hostname or "").lower().removeprefix("www."), u.path.rstrip("/").lower(), u.query)


def record(store, cid, url, sha, kind, site, said):
    had = store.q("SELECT * FROM doc WHERE course=? AND url=?", cid, url)
    if not had: store.q("INSERT INTO doc VALUES(?,?,?,?,?,?,?,?,NULL,NULL)", cid, url, sha, kind, site, said, now(), now())
    elif had[0]["sha"] != sha: store.q("UPDATE doc SET sha=?, kind=?, last=?, gone=NULL, was=? WHERE course=? AND url=?", sha, kind, now(), had[0]["sha"], cid, url)   # the club changed its card: the old one stays, a person compares
    else: store.q("UPDATE doc SET last=?, gone=NULL WHERE course=? AND url=?", now(), cid, url)


RANK = ("collected", "none-published", "needs-permission", "not-allowed-here", "unavailable", "not-confirmed", "not-the-club", "no-website")   # of several addresses, the answer that says most

def one(store, net, c, use_render):
    """A course, over the addresses that are known for it: the next one is tried only when the one before is not this club's, or is dead."""
    t, best = c["tries"] or 0, None; c["place"] = json.loads(c.get("place") or "null")
    for x in json.loads(c.get("cands") or "null") or [{"url": c["site"], "from": c["said"]}]:
        c.update(site=x["url"], sure=x.get("from") in ("OpenStreetMap", "a person") and not c.get("twin"), proof="")
        for site in dict.fromkeys(("https" + x["url"][4:] if x["url"].startswith("http://") and not LOCAL else x["url"], x["url"])):      # an old http address: the safe one first
            c.update(site=site, src=x["url"])
            try: state, why = visit(store, net, c, use_render)
            except Refused as e: state, why = "needs-permission", str(e)
            except Barred as e: state, why = "not-allowed-here", str(e)
            except Down as e: state, why = "unavailable", str(e)
            except Exception as e: state, why = "unavailable", f"{type(e).__name__}: {str(e)[:120]}"
            if state != "unavailable": break
        if best is None or RANK.index(state) < RANK.index(best[0]): best = (state, why, x, c["proof"])
        if state not in ("unavailable", "not-confirmed", "not-the-club", "no-website", "not-allowed-here"): break
    state, why, x, proof = best; t = t + 1 if state == "unavailable" else 0; store.q("UPDATE course SET site=?, said=?, proof=? WHERE id=?", x["url"], x.get("from", ""), proof, c["id"])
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
    a.add_argument("area", type=Path, nargs="?"); a.add_argument("work", type=Path); a.add_argument("--save", type=Path); a.add_argument("--load", type=Path); a.add_argument("--sites", type=Path); a.add_argument("--hosts", type=Path); a.add_argument("--only", default=""); a.add_argument("--limit", type=int, default=25)
    a.add_argument("--render", action="store_true"); a.add_argument("--report", action="store_true"); a.add_argument("--jobs", type=int, default=6); o = a.parse_args(); store = Store(o.work)
    if o.load: print("remembered", json.dumps(load(store, o.load)))
    if o.save: print("saved", json.dumps(save(store, o.save))); return 0
    if o.area and not o.report:
        said = json.loads(o.sites.read_text()) if o.sites else {}; hosts = {h.strip() for h in o.hosts.read_text().split()} if o.hosts else None
        rows = [json.loads(l) for l in gzip.open(o.area / "ground.ndjson.gz", "rt")]; same = {}
        for r in rows: same.setdefault(" ".join(words(r["tags"].get("name"))), []).append(r["id"])
        for r in rows:
            t, x = r["tags"], said.get(r["id"]) or {}; x = {"sites": [{"url": x, "from": "a person"}]} if isinstance(x, str) else x
            own = t.get("website") or t.get("contact:website") or ""; own = own and (own if "//" in own else "https://" + own).split(";")[0].strip(); cands = [y for y in x.get("sites", []) if y.get("from") == "a person"] + ([{"url": own, "from": "OpenStreetMap"}] if own else []) + [y for y in x.get("sites", []) if y.get("from") != "a person"]
            seen = set(); cands = [y for y in cands if not (site_key(y["url"]) in seen or seen.add(site_key(y["url"])))][:4]
            place = {"phone": t.get("phone") or t.get("contact:phone"), "street": f"{t.get('addr:housenumber', '')} {t.get('addr:street', '')}".strip(), "postcode": t.get("addr:postcode"), "town": t.get("addr:city")}; place = {k: v for k, v in {**(x.get("place") or {}), **{k: v for k, v in place.items() if v}}.items() if v}
            twin = int(len(same[" ".join(words(t.get("name")))]) > 1)          # another course of the area has the same own words, or neither has any
            named = t.get("name") or x.get("called") or ""; twin = twin or int(not t.get("name")); js = json.dumps(cands, sort_keys=True); first = cands[0] if cands else {"url": "", "from": ""}
            store.q("""INSERT INTO course(id,name,area,site,said,cands,place,twin) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name, place=excluded.place, twin=excluded.twin, next=CASE WHEN cands IS NOT excluded.cands THEN 0 ELSE next END,
              state=CASE WHEN cands IS NOT excluded.cands THEN NULL ELSE state END, site=CASE WHEN cands IS NOT excluded.cands THEN excluded.site ELSE site END, said=CASE WHEN cands IS NOT excluded.cands THEN excluded.said ELSE said END, cands=excluded.cands""", r["id"], named, o.area.name, first["url"], first["from"], js, json.dumps(place), twin)
        only = set(filter(None, o.only.split(","))); due = [dict(r) for r in store.q("SELECT * FROM course WHERE area=? AND next<=? ORDER BY state IS NOT NULL, id", o.area.name, now()) if not only or r["id"] in only]
        if hosts is not None:                                   # say so without asking
            shut = lambda c: [y for y in json.loads(c["cands"] or "[]") if club_site(y["url"])] and all(not {urlparse(y["url"]).hostname, "www." + urlparse(y["url"]).hostname, urlparse(y["url"]).hostname.removeprefix("www.")} & hosts for y in json.loads(c["cands"]) if club_site(y["url"]))
            for c in [c for c in due if shut(c)]: store.q("UPDATE course SET state='not-allowed-here', why=?, next=0 WHERE id=?", urlparse(c["site"]).hostname, c["id"]); due.remove(c)
        quick = [c for c in due if not c["site"] or not club_site(c["site"])]; due = [c for c in due if c not in quick][: o.limit]; net = Net(store, hosts); by = {}
        for c in quick: one(store, net, c, False)
        for c in due: by.setdefault(urlparse(c["site"]).hostname, []).append(c)       # one worker per site, so that two never ask the same one at once
        with ThreadPoolExecutor(o.jobs) as ex:
            for l in ex.map(lambda cs: [(c["name"], c["site"], *one(store, net, c, o.render)) for c in cs], by.values()):
                for x in l: print(" | ".join(str(v) for v in x), flush=True)
    print(json.dumps(report(store), indent=1))


if __name__ == "__main__": sys.exit(main())
