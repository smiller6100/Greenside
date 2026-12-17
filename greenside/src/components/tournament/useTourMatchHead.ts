// T6 — the live match line for the Round screen's top-right totals card (OWNER-4: one card, no extra chrome).
// For a golfer in a tournament match play round, the event view says who plays whom (singles or better-ball pairs),
// the course handicaps and the rule; the status itself is computed here from the round's OWN live cards with the
// shared engines (src/lib/tourT6.ts liveMatch -> cup.ts computeMatch -> matchStatus.ts), so it moves with every
// score instantly. A result recorded by the committee or a concession comes from the event view.
import { useEffect, useState } from "react";
import { getTournament, type TourView, type LiveMatchView } from "../../lib/tournamentApi";
import { liveMatch, matchHeadline } from "../../lib/tourT6";

type Head = { label: string; value: string; detail?: string; tone?: "up" | "down" | "even" | "won" | "lost" };

export function useTourMatchHead(code: string, state: any, me: string | null | undefined): Head | null {
  const isTour = !!state?.tournament;
  const parent = String(state?.tourParent || code);
  const [ctx, setCtx] = useState<{ live: LiveMatchView; rule: NonNullable<TourView["match"]>["rule"] } | null>(null);
  useEffect(() => {
    if (!isTour || !me) { setCtx(null); return; }
    let alive = true;
    const load = async () => {
      const v = await getTournament(parent);
      if (!alive || !v.ok) return;
      const tv = v as TourView; const live = tv.match?.me?.live;
      setCtx(live && live.roundCode === code ? { live, rule: tv.match!.rule } : null);
    };
    load();
    const id = setInterval(() => { if (document.visibilityState === "visible") load(); }, 60000);
    return () => { alive = false; clearInterval(id); };
  }, [isTour, parent, code, me]);
  if (!ctx || !state?.course) return null;
  const holes: { num: number; par: number; si: number }[] = state.course;
  const used = ctx.live.count ? holes.slice(0, ctx.live.count) : holes;
  const st = liveMatch({ course: { holeNums: used.map((h) => h.num), pars: used.map((h) => h.par), si: used.map((h) => h.si) }, sides: ctx.live.sides, scores: state.scores || {}, courseHcp: ctx.live.ch, allowance: ctx.rule.allowance, method: ctx.rule.method, kind: ctx.rule.kind, calc: (ctx.live as any).calc }); // TOUR7: versioned, foursomes
  const h = matchHeadline(st, ctx.live.mySide, ctx.live.decided && (ctx.live.decided.label === "Conceded" || /Committee|Won at/.test(ctx.live.decided.label)) ? ctx.live.decided : null);
  return { label: ctx.rule.kind === "fourball" || ctx.rule.kind === "foursomes" ? "Pairs match" : "Match", value: h.value, detail: h.detail, tone: h.tone };
}
