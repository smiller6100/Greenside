import { useState, useEffect } from "react";
import Home from "./screens/Home";
import Round from "./screens/Round";
import Stats from "./screens/Stats";
import Profile from "./screens/Profile";
import Leagues from "./screens/Leagues";
import Tournament from "./screens/Tournament";
import Cup from "./screens/Cup";
import CourseMgmt from "./screens/CourseMgmt";
import PublicSignup from "./screens/PublicSignup";
import GroupCheckin from "./screens/GroupCheckin";
import JoinOuting from "./screens/JoinOuting";
import History from "./screens/History";
import ImportRound from "./screens/ImportRound";
import MyBag from "./components/MyBag";
import Friends from "./screens/Friends";
import PendingReconciler from "./components/PendingReconciler";
import { CupOpsFlusher } from "./components/cup/CupOpsIndicator"; // P0-CUP
import ClubTv from "./screens/ClubTv";
import TourWatch from "./screens/TourWatch"; // WS-T5 — public spectator board (revocable link)
import PaceShare from "./screens/PaceShare";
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

export default function App() {
  fixLegacyHash(); // [INTEL-NAV] idempotent; must run before the route flags below read the hash
  const [route, setRoute] = useState(resolveRoute);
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
    const on = () => { fixLegacyHash(); setHash(location.hash); setRoute(resolveRoute()); setStats(location.hash.startsWith("#/stats")); setProfile(location.hash.startsWith("#/profile")); setLeagues(location.hash.startsWith("#/leagues")); setCup(location.hash.startsWith("#/cup")); setOrg(location.hash.startsWith("#/org")); setGci(location.hash.startsWith("#/gci")); setJoin(location.hash.startsWith("#/join")); setHist(location.hash.startsWith("#/history")); setImp(location.hash.startsWith("#/import")); setBag(location.hash.startsWith("#/bag")); setFriends(location.hash.startsWith("#/friends")); setTour(isTour()); setSignup(location.hash.startsWith("#/signup") || location.hash.startsWith("#/manage") || location.hash.startsWith("#/claim")); };
    window.addEventListener("hashchange", on);
    window.addEventListener("pageshow", on); // re-check when iOS restores the tab
    return () => { window.removeEventListener("hashchange", on); window.removeEventListener("pageshow", on); };
  }, []);
  useEffect(() => {
    if (!route && !stats && !profile && !leagues && location.hash.includes("/r/")) {
      try { history.replaceState(null, "", location.pathname + location.search); } catch { /* */ }
    }
  }, [route, stats, profile, leagues]);
  const screen = (() => {
    if (hash.startsWith("#/watch/")) return <TourWatch key={hash} />; // WS-T5 — tournament spectator link (no sign-in)
    if (hash.startsWith("#/tv/")) return <ClubTv key={hash} />; // F-D — public clubhouse display (display key, no sign-in)
    if (hash.startsWith("#/pace-share/")) return <PaceShare key={hash} />; // F2 — share a round's pace with a club
    if (imp) return <ImportRound key={hash} />;
    if (bag) return <MyBag key={hash} />;
    if (friends) return <Friends key={hash} />;
    if (tour) return <Tournament />;
    if (hist) return <History key={hash} />;
    if (join) return <JoinOuting key={hash} />;
    if (gci) return <GroupCheckin key={hash} />;
    if (signup) return <PublicSignup key={hash} />;
    if (org) return <CourseMgmt />;
    if (cup) return <Cup />;
    if (profile) return <Profile />;
    if (leagues) return <Leagues />;
    if (stats) return <Stats />;
    return route ? <Round key={route.code + (route.group || "")} code={route.code} joinGroup={route.group} /> : <Home />;
  })();
  // The reconciler runs on EVERY screen so a round finished offline converges with the authoritative GolfRound
  // as soon as the app is back online — wherever the golfer happens to be. The open round flushes itself, so it
  // is excluded here to avoid a duplicate connection.
  // P0-CUP: CupOpsFlusher sends queued Ryder Cup ops from anywhere in the app (identity-checked per op).
  // [DESK8] #24 — golfer screens get the persistent desktop rail at >= 1024 px (invisible below). Not the round / hole view,
  // Course Management (own shell), public spectator / display pages or the sign-up / join / check-in flows.
  const golferScreen = !hash.startsWith("#/watch/") && !hash.startsWith("#/tv/") && !hash.startsWith("#/pace-share/") && !join && !gci && !signup && !org && !(route && !stats && !profile && !leagues && !cup && !tour && !hist && !imp && !bag && !friends);
  return <><DesktopShell hash={hash} enabled={golferScreen}>{screen}</DesktopShell><PendingReconciler currentCode={route?.code} /><CupOpsFlusher /></>;
}
