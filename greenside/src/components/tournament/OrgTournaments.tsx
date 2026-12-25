// WS-T5 (T5) — Course management integration: the club's tournaments in Course management > Outings, for the
// club's staff. Each row shows status (live / registration / official), the field and whether a spectator link or
// the clubhouse display is on; it opens the tournament page (Manage tab for organizers). Read access follows the
// server: the tournament view re-checks the staff role on every load; Create is offered only to event managers.
import { useEffect, useState } from "react";
import { Trophy, Plus, Tv, Eye } from "lucide-react";
import { getTournament, fmtWhen, type TourView } from "../../lib/tournamentApi";
import { EventRow, toneOf } from "../desk8/EventRow"; // [DESK8] one event row
import { tourSpectStatus, plural } from "../../lib/spectStatus"; // [DESK8] #23 one status

// T6 — the journey from Course management: opening or creating a tournament here remembers where the organizer came
// from, so Back on the tournament screens returns to Course management > Outings (not the Tournaments hub).
const FROM = "gs:tour:from";
export function markFromCourseMgmt() { try { sessionStorage.setItem(FROM, "#/org"); } catch { /* */ } }
export function tourBackTarget(): { hash: string; label: string } {
  try { if (sessionStorage.getItem(FROM)) return { hash: "#/org", label: "Course management" }; } catch { /* */ }
  return { hash: "#/tournaments", label: "Tournaments" };
}
export function goTourBack() {
  const b = tourBackTarget();
  try { if (b.hash === "#/org") { sessionStorage.removeItem(FROM); sessionStorage.setItem("gs:cm:return", "tournaments"); } } catch { /* */ } // COURSE-COMP: Tournaments is its own section
  location.hash = b.hash;
}
// What the organizer does next, in a few words (the row's second line).
function nextStep(v: TourView): string | null {
  if (v.status === "draft") return "Draft — publish to open entries";
  if (v.status === "registration" || v.status === "published") {
    if ((v.match?.rule.kind === "fourball" || v.match?.rule.kind === "foursomes") && !Object.keys(v.match.pairs || {}).length) return "Next: form the pairs";
    if (v.match && (!v.match.seeded || v.match.stale)) return "Next: seed the bracket";
    if (!v.match && !v.groups.length && v.counts.entered) return "Next: draw the groups";
    return v.counts.entered ? "Ready to start" : "Open for entries";
  }
  if (v.status === "in_progress" || v.status === "resumed") return v.rounds.length > 1 ? `Live · round ${v.cur} of ${v.rounds.length}` : "Live";
  if (v.status === "suspended") return "Suspended";
  if (v.status === "finalized" || v.status === "corrected") return "Official";
  return null;
}
// The Course management screen re-creates its sections on every poll; a short cache keeps the rows steady.
const CACHE = new Map<string, { at: number; v: TourView | null }>();

export default function OrgTournaments({ orgId, events, canEvents, isTest, open }: { orgId: string; events: { type: string; code: string; name: string; env: string; createdAt: number }[]; canEvents: boolean; isTest: boolean; open?: boolean }) {
  const avail = isTest || !!open; // COURSE-COMP — tournaments stay test-environment gated (test club, or where they are open)
  const list = events.filter((e) => e.type === "tournament").sort((a, b) => b.createdAt - a.createdAt).slice(0, 12);
  const [views, setViews] = useState<Record<string, TourView | null>>(() => Object.fromEntries(list.map((e) => [e.code, CACHE.get(e.code)?.v ?? null])));
  const key = list.map((e) => e.code).join();
  useEffect(() => {
    let live = true;
    (async () => {
      const out: Record<string, TourView | null> = {};
      await Promise.all(list.map(async (e) => {
        const c = CACHE.get(e.code); if (c && Date.now() - c.at < 30000) { out[e.code] = c.v; return; }
        const v = await getTournament(e.code); out[e.code] = v.ok ? (v as TourView) : null; CACHE.set(e.code, { at: Date.now(), v: out[e.code] });
      }));
      if (live) setViews(out);
    })();
    return () => { live = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  // COURSE-COMP — Tournaments is its own Course Management section now (no longer under Outings), so it always renders.
  return (
    <div className="cm-panel t5-orgtour cc-panel">
      <div className="t5-orgtour-h cc-head"><h3><Trophy size={15} /> Club tournaments</h3>
        {canEvents && avail && <a className="cm-btn primary sm" href={`#/tournaments/new/${orgId}`} onClick={markFromCourseMgmt} style={{ textDecoration: "none" }}><Plus size={15} /> New tournament</a>}</div>
      <p className="cc-lede">Stroke play, match play knockouts and team events: registration, groups and tee times, live boards, official results, corrections and a public spectator link.</p>
      {!list.length ? <div className="cm-empty cc-empty"><div className="eic"><Trophy size={22} /></div><p>No club tournaments yet.</p><p className="s">{avail ? (canEvents ? "Create one: name, date and course; everything else has sensible defaults." : "Your event managers create club tournaments here.") : "Tournaments are in pilot: run them from the GS2 Test Golf Club until they open to clubs."}</p></div> : list.map((e) => {
        const v = views[e.code];
        const fmt = v?.cfg.match ? (v.cfg.match.kind === "fourball" ? "Better-ball knockout" : v.cfg.match.kind === "foursomes" ? "Foursomes knockout" : "Match play") : v?.cfg.team ? (v.cfg.team.kind === "fourball" ? "Better ball" : v.cfg.team.kind === "scramble" ? "Scramble" : "Team aggregate") : "Stroke play";
        return (
          // [DESK8] the shared Course Management event row (same component as club leagues, Cups and outings)
          <EventRow key={e.code} rowClass="t5-orgtour-row" tailClass="t5-orgtour-flags" nextClass="t6-next" href={`#/t/${e.code}`} onLinkClick={markFromCourseMgmt}
            icon={<Trophy size={15} />} name={v?.cfg.name || e.name || e.code}
            line={[v?.cfg.startsAt ? fmtWhen(v.cfg.startsAt) : null, v ? fmt : null, v ? plural(v.counts.entered, "golfer") : null, e.env === "test" ? "test" : null].filter(Boolean).join(" · ")}
            next={v ? nextStep(v) : null}
            flags={v ? <>{v.share?.spectator ? <Eye size={14} aria-label="Spectator link on" /> : null}{v.share?.display ? <Tv size={14} aria-label="On the clubhouse display" /> : null}</> : null}
            chip={v ? (() => { const ss = tourSpectStatus(v.status, v.rounds?.[v.cur - 1] ? { n: v.cur, of: v.rounds.length, status: v.rounds[v.cur - 1].status } : null); return { t: ss.label, k: ss.key === "completed" ? "final" : toneOf(ss.tone) }; })() : null} />
        );
      })}
    </div>
  );
}
