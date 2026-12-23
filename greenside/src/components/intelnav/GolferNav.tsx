// [INTEL-NAV] The ordinary golfer menu: golf only — Everyday golf, Ryder Cup, Tournaments, Leagues, History, Stats,
// My Bag, Settings. Course Management (where the facility dashboards now live) appears only for members of a club,
// in its own "Club" group; the course-data admin tool sits with it. Hiding is convenience, not security: every
// dashboard data endpoint authorizes the caller server-side.
import { useEffect, useState } from "react";
import { Flag, Swords, Medal, Trophy, ListChecks, BarChart3, Briefcase, Settings, Shield, Wrench, Lock } from "lucide-react";
import { authHeaders } from "../../lib/account";
import { GOLFER_NAV, type GolferNavId } from "../../lib/navRoutes";

const ICON: Record<GolferNavId, any> = { everyday: Flag, cup: Swords, tournaments: Medal, leagues: Trophy, history: ListChecks, stats: BarChart3, bag: Briefcase, settings: Settings };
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

const PADMIN_KEY = "gs:platform-role"; // cache of the last answer (display only; never authorization)
/** Whether to show the Course Data Admin entry. With account administration on: only an account holding the role.
 *  With it off (the shared password only): as before, to club members. The server is the authority either way. */
export function usePlatformAdmin(signedIn: boolean, member: boolean): boolean {
  const [st, setSt] = useState<string>(() => { try { return (signedIn && localStorage.getItem(PADMIN_KEY)) || ""; } catch { return ""; } });
  useEffect(() => {
    if (!signedIn) { setSt(""); return; }
    let live = true;
    fetch("/api/admin/access", { headers: authHeaders() }).then((r) => (r.ok ? r.json() : null)).then((d: any) => {
      if (!live || !d) return;
      const v = d.accounts ? (d.role ? "yes" : "no") : "legacy";
      setSt(v); try { localStorage.setItem(PADMIN_KEY, v); } catch { /* */ }
    }).catch(() => { /* keep the cached answer */ });
    return () => { live = false; };
  }, [signedIn]);
  return st === "yes" || (st === "legacy" && member);
}

export function GolferNavItems({ signedIn, onClose, onAdmin, current = "everyday" }: { signedIn: boolean; roundsCount?: number /* [CLEAN8] unused; kept so callers stay valid */; onClose: () => void; onAdmin: () => void; current?: GolferNavId | "course-mgmt" | null }) { // [DESK8] current: the persistent desktop rail marks the screen it is on
  const member = useClubMember(signedIn);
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
        {locked && <Lock size={14} className="dn-lock" />}
      </button>
    );
  };
  return (
    <nav className="drawer-nav" aria-label="Main menu">
      <div className="drawer-sep">Play</div>
      {(["everyday", "cup", "tournaments", "leagues"] as GolferNavId[]).map(row)}
      <div className="drawer-sep">My golf</div>
      {(["history", "stats", "bag", "settings"] as GolferNavId[]).map(row)}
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
