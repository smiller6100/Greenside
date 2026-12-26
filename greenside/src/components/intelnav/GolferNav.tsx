// [INTEL-NAV] The ordinary golfer menu: golf only — Everyday golf, Ryder Cup, Tournaments, Leagues, History, Stats,
// My Bag, Friends, Settings. Course Management (where the facility dashboards now live) appears only for members of a club,
// in its own "Club" group; the course-data admin tool sits with it. Hiding is convenience, not security: every
// dashboard data endpoint authorizes the caller server-side.
import { useEffect, useState } from "react";
import { Flag, Swords, Medal, Trophy, ListChecks, BarChart3, Briefcase, Users, Settings, Shield, Wrench, Lock } from "lucide-react";
import { authHeaders, getAccount } from "../../lib/account";
import { friendList, FRIENDS_EVENT } from "../../lib/friendsApi";
import { GOLFER_NAV, type GolferNavId } from "../../lib/navRoutes";

const ICON: Record<GolferNavId, any> = { everyday: Flag, cup: Swords, tournaments: Medal, leagues: Trophy, history: ListChecks, stats: BarChart3, bag: Briefcase, friends: Users, settings: Settings };
const MEMBER_KEY = "gs:club-member"; // cache of the last membership answer (display only; never authorization)

/** Whether the signed-in account belongs to any club (live from the account; cached for an instant first paint). */
export function useClubMember(signedIn: boolean): boolean {
  const [member, setMember] = useState<boolean>(() => { try { return signedIn && localStorage.getItem(MEMBER_KEY) === "1"; } catch { return false; } });
  useEffect(() => {
    if (!signedIn) { setMember(false); return; }
    let live = true;
    fetch("/api/account/me", { headers: authHeaders() }).then((r) => (r.ok ? r.json() : null)).then((d: any) => {
      if (!live || !d) return;
      const m = Array.isArray(d.orgs) && d.orgs.length > 0;
      setMember(m); try { localStorage.setItem(MEMBER_KEY, m ? "1" : "0"); } catch { /* */ }
    }).catch(() => { /* keep the cached answer */ });
    return () => { live = false; };
  }, [signedIn]);
  return member;
}

/** Friend requests waiting for an answer: read when the menu appears, then kept in step by the Friends screen. */
function useFriendRequests(signedIn: boolean): number {
  const [n, setN] = useState(0);
  const acct = signedIn ? getAccount()?.id || "" : "";
  useEffect(() => {
    if (!acct) { setN(0); return; }
    let live = true;
    friendList().then((r) => { if (live && r.ok) setN(r.incoming.length); });
    const on = (e: Event) => { const d = (e as CustomEvent).detail; if (typeof d === "number") setN(d); };
    window.addEventListener(FRIENDS_EVENT, on);
    return () => { live = false; window.removeEventListener(FRIENDS_EVENT, on); };
  }, [acct]);
  return n;
}

const PADMIN_KEY = "gs:platform-role"; // cache of the last answer (display only; never authorization)
/** Whether to show the Course Data Admin entry. With account administration on: only an account holding the role.
 *  With it off (the shared password only): as before, to club members. The server is the authority either way. */
export function usePlatformAdmin(signedIn: boolean, member: boolean): boolean {
  // P12R3 (review) — the cached answer is ONE account's: it is stored with the account id and ignored for any other
  // (an account switch on a shared device never starts with the previous account's "administrator" entry).
  const acctId = () => { try { return getAccount()?.id || ""; } catch { return ""; } };
  const cached = () => { try { const c = JSON.parse(localStorage.getItem(PADMIN_KEY) || "null"); return signedIn && c && typeof c === "object" && c.a && c.a === acctId() && typeof c.v === "string" ? c.v : ""; } catch { return ""; } };
  const [st, setSt] = useState<string>(cached);
  const [gen, setGen] = useState(0);
  useEffect(() => { const on = () => setGen((n) => n + 1); window.addEventListener("gs-account", on); return () => window.removeEventListener("gs-account", on); }, []);
  useEffect(() => {
    if (!signedIn) { setSt(""); return; }
    setSt(cached());
    let live = true; const forAcct = acctId();
    fetch("/api/admin/access", { headers: authHeaders() }).then((r) => (r.ok ? r.json() : null)).then((d: any) => {
      if (!live || !d) return;
      const v = d.accounts ? (d.role ? "yes" : "no") : "legacy";
      if (acctId() !== forAcct) return; // the account changed while the answer was on its way
      setSt(v); try { localStorage.setItem(PADMIN_KEY, JSON.stringify({ a: forAcct, v })); } catch { /* */ }
    }).catch(() => { /* keep the cached answer */ });
    return () => { live = false; };
  }, [signedIn, gen]);
  return st === "yes" || (st === "legacy" && member);
}

export function GolferNavItems({ signedIn, onClose, onAdmin, current = "everyday" }: { signedIn: boolean; roundsCount?: number /* [CLEAN8] unused; kept so callers stay valid */; onClose: () => void; onAdmin: () => void; current?: GolferNavId | "course-mgmt" | null }) { // [DESK8] current: the persistent desktop rail marks the screen it is on
  const member = useClubMember(signedIn);
  const requests = useFriendRequests(signedIn);
  const platformAdmin = usePlatformAdmin(signedIn, member);
  const go = (hash: string, needsAccount?: boolean) => {
    onClose();
    if (needsAccount && !signedIn) { location.hash = "#/profile"; return; }
    location.hash = hash;
  };
  const row = (id: GolferNavId) => {
    const it = GOLFER_NAV.find((x) => x.id === id)!;
    const Ic = ICON[id]; const locked = !!it.needsAccount && !signedIn;
    return (
      <button key={id} data-nav={id} className={locked ? "locked" : ""} aria-current={id === current ? "page" : undefined} onClick={() => go(it.hash, it.needsAccount)}>
        <Ic size={18} /> {it.label}
        {/* [CLEAN8] no History count badge: a round count needs no attention (device rounds to add are flagged in Settings) */}
        {id === "friends" && requests > 0 && <em className="pf-count dn-count" data-testid="nav-friend-requests" aria-label={`${requests} friend request${requests === 1 ? "" : "s"} waiting`}>{requests > 9 ? "9+" : requests}</em>}
        {locked && <Lock size={14} className="dn-lock" />}
      </button>
    );
  };
  return (
    <nav className="drawer-nav" aria-label="Main menu">
      <div className="drawer-sep">Play</div>
      {(["everyday", "cup", "tournaments", "leagues"] as GolferNavId[]).map(row)}
      <div className="drawer-sep">My golf</div>
      {(["history", "stats", "bag", "friends", "settings"] as GolferNavId[]).map(row)}
      {member && <>
        <div className="drawer-sep">Club</div>
        <button data-nav="course-mgmt" onClick={() => go("#/org")}><Shield size={18} /> Course management</button>
      </>}
      {/* P12 §3 — platform administration is not part of a club's Course Management: its own heading, its own
          full-screen workspace (the server checks every request). P12R3 — where account administration is on, the
          entry is shown only to an account that holds the platform-admin role; otherwise as before. */}
      {platformAdmin && <>
        <div className="drawer-sep">Platform</div>
        <button data-nav="course-admin" onClick={() => { onClose(); onAdmin(); }}><Wrench size={18} /> Course Data Admin</button>
      </>}
    </nav>
  );
}
