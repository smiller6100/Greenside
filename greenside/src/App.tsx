import PullToRefresh from "./components/PullToRefresh"; // [P15-REFRESH]
import { useState, useEffect } from "react";
// PERF8 — route-level code splitting. Home stays in the entry chunk (it is the launch screen); every other
// screen is its own chunk, fetched when its route opens, so a golfer never downloads Course Management,
// tournament organiser tools, league admin, the Cup commissioner, import/scan, Stats or account screens to
// score a round. The everyday round is split too but never waits: main.tsx starts its chunk in parallel with
// the entry on a round deep link, and Home warms it at idle time (screens/Home.tsx -> prefetchRound).
import Home from "./screens/Home";
// History stays in the entry too: it is the golfer's offline record and must open with no signal even on the first
// launch of a new version (premium gate offline_history). Small (about 8 kB gzip with its detail views).
import History from "./screens/History";
import { lazyScreen } from "./lib/lazyScreen";
import { RouteBoundary } from "./components/RouteFallback";
import { loadRound, prefetchRound } from "./lib/roundChunk";
const Round = lazyScreen(loadRound);
const Stats = lazyScreen(() => import("./screens/Stats"));
const Profile = lazyScreen(() => import("./screens/Profile"));
const Leagues = lazyScreen(() => import("./screens/Leagues"));
const Tournament = lazyScreen(() => import("./screens/Tournament"));
const Cup = lazyScreen(() => import("./screens/Cup"));
const CourseMgmt = lazyScreen(() => import("./screens/CourseMgmt"));
const PublicSignup = lazyScreen(() => import("./screens/PublicSignup"));
const GroupCheckin = lazyScreen(() => import("./screens/GroupCheckin"));
const JoinOuting = lazyScreen(() => import("./screens/JoinOuting"));
const ImportRound = lazyScreen(() => import("./screens/ImportRound"));
const SimRound = lazyScreen(() => import("./screens/SimRound")); // Package 13 M: a saved or running simulator round; "#/import/sim" alone is Add a past round, switched on
const MyBag = lazyScreen(() => import("./components/MyBag"));
const Friends = lazyScreen(() => import("./screens/Friends"));
const Invite = lazyScreen(() => import("./screens/Invite")); // P13-H
const Play = lazyScreen(() => import("./screens/Play")); // P13-K
import ReportIssue from "./components/ReportIssue"; // P16
import PendingReconciler from "./components/PendingReconciler";
import { CupOpsFlusher } from "./components/cup/CupOpsIndicator"; // P0-CUP
const ClubTv = lazyScreen(() => import("./screens/ClubTv"));
const TourWatch = lazyScreen(() => import("./screens/TourWatch")); // WS-T5 — public spectator board (revocable link)
const PaceShare = lazyScreen(() => import("./screens/PaceShare"));
const CourseDataAdmin = lazyScreen(() => import("./screens/CourseDataAdmin")); // P12 §3
import UpdatePrompt from "./components/UpdatePrompt"; // PERF8 (#32) — calm "Update available", deferred while scoring/queued
import { legacyRedirect } from "./lib/navRoutes"; // [INTEL-NAV] old dashboard routes land inside Course Management
import DesktopShell from "./components/desk8/DesktopShell"; // [DESK8] #24 responsive golfer shell (>= 1024 px)

// [INTEL-NAV] #/outing and #/clubhouse were golfer-menu dashboards; they now live in Course Management. Rewrite the
// URL in place (no extra history entry) so bookmarks and shared links keep working.
function fixLegacyHash() {
  const to = legacyRedirect(location.hash);
  if (to) { try { history.replaceState(null, "", location.pathname + location.search + to); } catch { location.hash = to; } }
}

function parseHash(): { code: string; group: string | null } | null {
  const m = location.hash.match(/#\/r\/([A-Za-z0-9]+)(?:-(\d{1,2}))?/);
  if (!m) return null;
  const group = m[2] && Number(m[2]) >= 1 && Number(m[2]) <= 36 ? String(Number(m[2])) : null;
  return { code: m[1].toUpperCase(), group };
}

// A round the user has ended on this device must never auto-reopen — even if
// iOS restores the old URL when the app is killed and relaunched.
function resolveRoute(): { code: string; group: string | null } | null {
  const r = parseHash();
  if (r && localStorage.getItem(`gs:ended:${r.code}`) === "1") return null;
  return r;
}
// ...but a golfer who opens the round's own link or QR again is told why the round did not open, and can reopen it
// in one tap, instead of landing on the Start screen with no explanation.
function endedInHash(): { code: string; group: string | null } | null {
  const r = parseHash();
  return r && localStorage.getItem(`gs:ended:${r.code}`) === "1" ? r : null;
}

export default function App() {
  fixLegacyHash(); // [INTEL-NAV] idempotent; must run before the route flags below read the hash
  const [route, setRoute] = useState(resolveRoute);
  const [endedLink, setEndedLink] = useState(endedInHash);
  const [stats, setStats] = useState(() => location.hash.startsWith("#/stats"));
  const [profile, setProfile] = useState(() => location.hash.startsWith("#/profile"));
  const [leagues, setLeagues] = useState(() => location.hash.startsWith("#/leagues"));
  const [cup, setCup] = useState(() => location.hash.startsWith("#/cup"));
  const [org, setOrg] = useState(() => location.hash.startsWith("#/org"));
  const [gci, setGci] = useState(() => location.hash.startsWith("#/gci"));
  const [join, setJoin] = useState(() => location.hash.startsWith("#/join"));
  const [hist, setHist] = useState(() => location.hash.startsWith("#/history"));
  const [imp, setImp] = useState(() => location.hash.startsWith("#/import"));
  const [bag, setBag] = useState(() => location.hash.startsWith("#/bag"));
  const [friends, setFriends] = useState(() => location.hash.startsWith("#/friends"));
  const isTour = () => location.hash.startsWith("#/tournaments") || location.hash.startsWith("#/t/");
  const [tour, setTour] = useState(isTour);
  const [signup, setSignup] = useState(() => location.hash.startsWith("#/signup") || location.hash.startsWith("#/manage") || location.hash.startsWith("#/claim"));
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const on = () => { fixLegacyHash(); setHash(location.hash); setRoute(resolveRoute()); { const e = endedInHash(); if (e) setEndedLink(e); else if (location.hash.length > 2) setEndedLink(null); } setStats(location.hash.startsWith("#/stats")); setProfile(location.hash.startsWith("#/profile")); setLeagues(location.hash.startsWith("#/leagues")); setCup(location.hash.startsWith("#/cup")); setOrg(location.hash.startsWith("#/org")); setGci(location.hash.startsWith("#/gci")); setJoin(location.hash.startsWith("#/join")); setHist(location.hash.startsWith("#/history")); setImp(location.hash.startsWith("#/import")); setBag(location.hash.startsWith("#/bag")); setFriends(location.hash.startsWith("#/friends")); setTour(isTour()); setSignup(location.hash.startsWith("#/signup") || location.hash.startsWith("#/manage") || location.hash.startsWith("#/claim")); };
    window.addEventListener("hashchange", on);
    window.addEventListener("pageshow", on); // re-check when iOS restores the tab
    // The address may have changed between the first render and this (deferred) effect, with its hashchange delivered
    // before the listener above existed: nothing would ever tell the app. Catch up once, against the address as it is.
    if (location.hash !== hash) on();
    return () => { window.removeEventListener("hashchange", on); window.removeEventListener("pageshow", on); };
  }, []);
  useEffect(() => {
    // Decided against the address as it is NOW. This effect is scheduled by a render and runs later: a link opened in
    // between (the hash already names a round, its hashchange not yet delivered) used to be erased here because the
    // render's own `route` was still empty, and the golfer landed on Home instead of the round.
    if (!route && !stats && !profile && !leagues && location.hash.includes("/r/") && !resolveRoute()) {
      try { history.replaceState(null, "", location.pathname + location.search); } catch { /* */ }
      setHash(location.hash); // keep the app's own idea of the address in step, or the same link opened again would look unchanged
    }
  }, [route, stats, profile, leagues, hash]); // `hash`: an ended round's link opened a second time is cleared again, so a third opening is still a navigation
  let onHome = false; // PERF8
  const screen = (() => {
    if (hash.startsWith("#/watch/")) return <TourWatch key={hash} />; // WS-T5 — tournament spectator link (no sign-in)
    if (hash.startsWith("#/tv/")) return <ClubTv key={hash} />; // F-D — public clubhouse display (display key, no sign-in)
    if (hash.startsWith("#/pace-share/")) return <PaceShare key={hash} />; // F2 — share a round's pace with a club
    if (hash.startsWith("#/admin")) return <CourseDataAdmin />; // P12 §3 — platform Course Data Admin (own full-screen shell)
    if (imp && hash.startsWith("#/import/sim/")) return <SimRound key={hash} />;
    if (hash.startsWith("#/i/")) return <Invite key={hash} />;
    if (hash.startsWith("#/play")) return <Play key={hash} />;
    if (imp) return <ImportRound key={hash} />;
    if (bag) return <MyBag key={hash} />;
    if (friends) return <Friends hash={hash} />;
    if (tour) return <Tournament />;
    if (hist) return <History key="history" hash={hash} />; // one screen for #/history and #/history/<code>: the start-up re-read of the address must not close the round it opened
    if (join) return <JoinOuting key={hash} />;
    if (gci) return <GroupCheckin key={hash} />;
    if (signup) return <PublicSignup key={hash} />;
    if (org) return <CourseMgmt />;
    if (cup) return <Cup />;
    if (profile) return <Profile />;
    if (leagues) return <Leagues />;
    if (stats) return <Stats />;
    onHome = !route;
    return route ? <Round key={route.code + (route.group || "")} code={route.code} joinGroup={route.group} /> : <Home endedLink={endedLink} onEndedLinkDone={() => setEndedLink(null)} />;
  })();
  // PERF8 — from Home only, and only when the browser is idle: warm the everyday round chunk (the next tap is
  // usually Start / Resume). Nothing else is prefetched.
  useEffect(() => { if (onHome) return prefetchRound(); }, [onHome]);
  // The reconciler runs on EVERY screen so a round finished offline converges with the authoritative GolfRound
  // as soon as the app is back online — wherever the golfer happens to be. The open round flushes itself, so it
  // is excluded here to avoid a duplicate connection.
  // P0-CUP: CupOpsFlusher sends queued Ryder Cup ops from anywhere in the app (identity-checked per op).
  // [DESK8] #24 — golfer screens get the persistent desktop rail at >= 1024 px (invisible below). Not the round / hole view,
  // Course Management (own shell), public spectator / display pages or the sign-up / join / check-in flows.
  const golferScreen = !hash.startsWith("#/admin") && !hash.startsWith("#/watch/") && !hash.startsWith("#/tv/") && !hash.startsWith("#/pace-share/") && !hash.startsWith("#/i/") && !join && !gci && !signup && !org && !(route && !stats && !profile && !leagues && !cup && !tour && !hist && !imp && !bag && !friends);
  // PERF8 — one Suspense/chunk-error boundary for the routed screen (keyed by route so a failed chunk can retry). [P8-INTEG] It sits
  // INSIDE the DESK8 rail so the rail stays put while a lazy screen chunk loads.
  return <><PullToRefresh /><DesktopShell hash={hash} enabled={golferScreen}><RouteBoundary routeKey={(hist ? "#/history" : hash) + (route?.code || "")}>{screen}</RouteBoundary></DesktopShell><PendingReconciler currentCode={route?.code} /><CupOpsFlusher /><ReportIssue /><UpdatePrompt routeCode={route?.code || null} /></>;
}
