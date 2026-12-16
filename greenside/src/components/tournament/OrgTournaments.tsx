// WS-T5 (T5) — Course management integration: the club's tournaments in Course management > Outings, for the
// club's staff. Each row shows status (live / registration / official), the field and whether a spectator link or
// the clubhouse display is on; it opens the tournament page (Manage tab for organizers). Read access follows the
// server: the tournament view re-checks the staff role on every load; Create is offered only to event managers.
import { useEffect, useState } from "react";
import { Trophy, Plus, Tv, Eye, ChevronRight } from "lucide-react";
import { getTournament, fmtWhen, type TourView } from "../../lib/tournamentApi";
import { StatusChip } from "./TourPrimitives";

// The Course management screen re-creates its sections on every poll; a short cache keeps the rows steady.
const CACHE = new Map<string, { at: number; v: TourView | null }>();

export default function OrgTournaments({ orgId, events, canEvents, isTest }: { orgId: string; events: { type: string; code: string; name: string; env: string; createdAt: number }[]; canEvents: boolean; isTest: boolean }) {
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
  if (!list.length && !isTest) return null;
  return (
    <div className="cm-panel t5-orgtour">
      <div className="t5-orgtour-h"><h3><Trophy size={15} /> Tournaments</h3>
        {canEvents && <a className="cm-btn ghost sm" href={`#/tournaments/new/${orgId}`} style={{ textDecoration: "none" }}><Plus size={15} /> New tournament</a>}</div>
      {!list.length ? <p className="cm-help" style={{ marginTop: 0 }}>No tournaments yet. Stroke play, match play knockouts and team events run here with live boards, official results and a public spectator link.</p> : list.map((e) => {
        const v = views[e.code];
        const fmt = v?.cfg.match ? "Match play" : v?.cfg.team ? (v.cfg.team.kind === "fourball" ? "Better ball" : v.cfg.team.kind === "scramble" ? "Scramble" : "Team aggregate") : "Stroke play";
        return (
          <a key={e.code} className="cm-roster od-row t5-orgtour-row" href={`#/t/${e.code}`}>
            <span className="av"><Trophy size={15} /></span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="nm">{v?.cfg.name || e.name || e.code}</div>
              <div className="sub">{[v?.cfg.startsAt ? fmtWhen(v.cfg.startsAt) : null, v ? fmt : null, v ? `${v.counts.entered} golfers` : null, e.env === "test" ? "test" : null].filter(Boolean).join(" · ")}</div>
            </div>
            {v && <span className="t5-orgtour-flags">{v.share?.spectator ? <Eye size={14} aria-label="Spectator link on" /> : null}{v.share?.display ? <Tv size={14} aria-label="On the clubhouse display" /> : null}<StatusChip status={v.status} /></span>}
            <ChevronRight size={16} style={{ opacity: 0.45, flexShrink: 0 }} />
          </a>
        );
      })}
    </div>
  );
}
