// [INTEL-NAV] Facility dashboards inside Course Management (own components so CourseMgmt.tsx carries only a small,
// labelled hook-in):
//   * useCmDeepLink — #/org/<section> deep links (and the legacy #/clubhouse / #/outing redirects that land there);
//   * CmOutingBuilder — the former standalone "Outing dashboard" (builder + live cockpit with foursome QR codes),
//     rendered inside the Course Management shell for the current club;
import { useEffect, useState, lazy, Suspense } from "react";
import { ChevronLeft, Flag } from "lucide-react";
import { cmSectionOf, isCmBuilder, legacyRedirect, type CmDeep } from "../../lib/navRoutes";
import { authHeaders } from "../../lib/account";
const OutingDash = lazy(() => import("../../screens/OutingDash"));

/** Follow #/org/<section> and #/org/new-outing. Returns [builderOpen, closeBuilder]. */
export function useCmDeepLink(setSection: (s: CmDeep) => void): [boolean, () => void] {
  // Resolve legacy hashes here too: listener order vs App's redirect (replaceState fires no hashchange) is not fixed.
  const cur = () => legacyRedirect(location.hash) || location.hash;
  const [builder, setBuilder] = useState(() => isCmBuilder(cur()));
  useEffect(() => {
    const sync = () => {
      const h = cur();
      setBuilder(isCmBuilder(h));
      const s = isCmBuilder(h) ? "outings" : cmSectionOf(h); // the builder lives under Events > Outings
      if (s) setSection(s); else if (/^#\/org\/?$/.test(h)) setSection("overview"); // P13-NAV: the address decides (Back, refresh)
    };
    sync();
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const close = () => setBuilder(false); // P13-NAV: the caller moves the address to the section it opens
  return [builder, close];
}

export function CmOutingBuilder({ orgId, canEvents, onBack }: { orgId: string; canEvents: boolean; onBack: () => void }) {
  // On a fresh deep link (#/org/new-outing) the Course Management view may not be loaded yet, so the builder
  // resolves the club and the signed-in role itself from /api/account/me (the server re-checks on every call).
  const [me, setMe] = useState<{ orgs: { orgId: string; role: string }[] } | null>(null);
  useEffect(() => {
    if (orgId && canEvents) return;
    let live = true;
    fetch("/api/account/me", { headers: authHeaders() }).then((r) => (r.ok ? r.json() : null)).then((d: any) => { if (live) setMe({ orgs: (d && d.orgs) || [] }); }).catch(() => { if (live) setMe({ orgs: [] }); });
    return () => { live = false; };
  }, [orgId, canEvents]);
  const resolved = orgId && canEvents ? null : me;
  if (!(orgId && canEvents) && !resolved) return <div className="cm-gl-load"><span className="spin sm" /> Loading…</div>;
  const mine = resolved ? (resolved.orgs.find((o) => o.orgId === orgId) || (!orgId ? resolved.orgs[0] : undefined)) : undefined;
  const effOrg = orgId || mine?.orgId || "";
  const effCan = canEvents || (!!mine && (mine.role === "owner" || mine.role === "admin" || mine.role === "manager"));
  // [DESK8] #28 — a golfer with no club (e.g. an old #/outing link) runs a PRIVATE outing here, private by default; the old
  // copy pointed at an "Outing" choice that Everyday golf no longer has.
  if (!effOrg) return (
    <div className="inav-builder">
      <button className="cm-btn ghost sm inav-back" onClick={onBack}><ChevronLeft size={15} /> Back</button>
      <p className="d8-private"><Flag size={14} /> Private outing: you run it yourself and no club can see it.</p>
      <Suspense fallback={<div className="cm-gl-load"><span className="spin sm" /> Loading…</div>}>
        <OutingDash embedded={{ orgId: "", onBack }} />
      </Suspense>
    </div>
  );
  if (!effCan) return <div className="cm-empty"><div className="eic"><Flag size={22} /></div><p>Your role can't create outings.</p><p className="s">Ask an owner, administrator or event manager.</p></div>;
  return (
    <div className="inav-builder">
      <button className="cm-btn ghost sm inav-back" onClick={onBack}><ChevronLeft size={15} /> Outings</button>
      <Suspense fallback={<div className="cm-gl-load"><span className="spin sm" /> Loading…</div>}>
        <OutingDash embedded={{ orgId: effOrg, onBack }} />
      </Suspense>
    </div>
  );
}
