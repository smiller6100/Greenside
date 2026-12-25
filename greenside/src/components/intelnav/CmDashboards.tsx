// [INTEL-NAV] Facility dashboards inside Course Management (own components so CourseMgmt.tsx carries only a small,
// labelled hook-in):
//   * useCmDeepLink — #/org/<section> deep links (and the legacy #/clubhouse / #/outing redirects that land there);
//   * CmOutingBuilder — the former standalone "Outing dashboard" (builder + live cockpit with foursome QR codes),
//     rendered inside the Course Management shell for the current club;
//   * CmIntelSummary — the unified, de-duplicated "on the course now" strip for Live Course: groups / golfers / events
//     by format, how each position is known (measured, app-reported, score-entry, estimate) and what was counted once.
import { useEffect, useState, lazy, Suspense } from "react";
import { ChevronLeft, Layers, Users, Flag } from "lucide-react";
import { cmSectionOf, isCmBuilder, legacyRedirect, type CmDeep } from "../../lib/navRoutes";
import { authHeaders } from "../../lib/account";
import { SOURCE_LABEL, type PaceSource } from "../../lib/pace";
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
      if (s) setSection(s);
    };
    sync();
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const close = () => {
    setBuilder(false);
    if (isCmBuilder(location.hash) || cmSectionOf(location.hash)) { try { history.replaceState(null, "", location.pathname + location.search + "#/org"); } catch { /* */ } }
  };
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

const EV_ORDER = ["measured", "reported", "score-entry", "estimate"] as const;
const EV_WORD: Record<string, string> = { measured: "Measured", reported: "App-reported", "score-entry": "Score-entry timing", estimate: "Estimated" };
const EV_HELP: Record<string, string> = {
  measured: "A validated GPS fix or a staff sighting on the course",
  reported: "The hole open in a golfer's app (device-reported, validated, not geofenced)",
  "score-entry": "When scores reached the server — not when shots were played",
  estimate: "Estimated from holes scored and the pace target",
};
const SRC_ORDER: PaceSource[] = ["outing", "tournament", "league", "cup", "everyday"];

export function CmIntelSummary({ intel }: { intel: any }) {
  if (!intel || !intel.counts) return null;
  const c = intel.counts;
  const bySrc = SRC_ORDER.filter((s) => c.bySource?.[s]?.groups > 0);
  const ev = EV_ORDER.filter((k) => (intel.evidence?.[k] || 0) > 0);
  const folded = Number(intel.dedup?.groups) || 0;
  const unsure: any[] = Array.isArray(intel.dedup?.possible) ? intel.dedup.possible : []; // [INTEL8]
  return (
    <section className="inav-sum" aria-label="On the course now">
      <div className="inav-sum-k">
        <div className="inav-kpi"><b>{c.groups}</b><span>{c.groups === 1 ? "group" : "groups"} out</span></div>
        <div className="inav-kpi"><b>{c.golfers}</b><span>{c.golfers === 1 ? "golfer" : "golfers"}</span></div>
        <div className="inav-kpi"><b>{c.events}</b><span>{c.events === 1 ? "event" : "events"}</span></div>
      </div>
      {bySrc.length > 0 && (
        <div className="inav-row" aria-label="Groups by format">
          <Layers size={14} aria-hidden="true" />
          {bySrc.map((s) => <span key={s} className="inav-chip" data-src={s}>{SOURCE_LABEL[s]} <b>{c.bySource[s].groups}</b></span>)}
        </div>
      )}
      {ev.length > 0 && (
        <div className="inav-row" aria-label="How positions are known">
          <Users size={14} aria-hidden="true" />
          {ev.map((k) => <span key={k} className={"inav-ev inav-ev-" + k} data-ev={k} title={EV_HELP[k]}>{EV_WORD[k]} <b>{intel.evidence[k]}</b></span>)}
        </div>
      )}
      {folded > 0 && <p className="inav-note" role="note">{folded === 1 ? "1 group is" : `${folded} groups are`} also scored in another format (for example a Ryder Cup match kept as an everyday round) — counted once.</p>}
      {/* [INTEL8] unproven associations are shown, never silently merged or silently doubled */}
      {unsure.length > 0 && (
        <div className="inav-note inav-unsure" role="note" data-intel8="uncertain">
          <p>{unsure.length === 1 ? "1 possible duplicate" : `${unsure.length} possible duplicates`}: groups that share a golfer and are out at the same time, but could not be confirmed as one group. Both are shown and counted.</p>
          <ul>{unsure.slice(0, 4).map((u: any, i: number) => <li key={i}>{SOURCE_LABEL[u.a as PaceSource] || u.a} and {SOURCE_LABEL[u.b as PaceSource] || u.b} <span>· unconfirmed</span></li>)}</ul>
        </div>
      )}
    </section>
  );
}
