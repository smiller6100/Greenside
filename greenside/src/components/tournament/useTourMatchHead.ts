// T6 — the live match line of the hole selector on the Round screen (P15-A; it was in the totals card).
// For a golfer in a tournament match play round, the event view says who plays whom (singles or better-ball pairs),
// the course handicaps and the rule; the status itself is computed here from the round's OWN live cards with the
// shared engines (src/lib/tourT6.ts liveMatch -> cup.ts computeMatch -> matchStatus.ts), so it moves with every
// score instantly. A result recorded by the committee or a concession comes from the event view.
import { useEffect, useState } from "react";
import { getTournament, type TourView, type LiveMatchView } from "../../lib/tournamentApi";
import { liveMatch, matchHeadline, foursomesConflicts } from "../../lib/tourT6"; // WHS8: foursomesConflicts

type Head = { label: string; value: string; detail?: string; tone?: "up" | "down" | "even" | "won" | "lost"; mine?: string[]; theirs?: string[] }; // P15-A: whose match it is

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
  const who = { mine: ctx.live.sides[ctx.live.mySide] || [], theirs: ctx.live.sides[ctx.live.mySide === "A" ? "B" : "A"] || [] };
  const holes: { num: number; par: number; si: number }[] = state.course;
  const used = ctx.live.count ? holes.slice(0, ctx.live.count) : holes;
  const st = liveMatch({ course: { holeNums: used.map((h) => h.num), pars: used.map((h) => h.par), si: used.map((h) => h.si) }, sides: ctx.live.sides, scores: state.scores || {}, courseHcp: ctx.live.ch, allowance: ctx.rule.allowance, method: ctx.rule.method, kind: ctx.rule.kind, calc: ctx.live.calcV || ctx.live.calc, fsRes: ctx.live.fsRes || null }); // TOUR7: versioned, foursomes (WHS8: exact version, resolutions)
  // WHS8 — foursomes: my pair's cards disagree on a hole (one ball, one score) -> say so in the same card
  if (ctx.rule.kind === "foursomes" && !ctx.live.decided) {
    const mine = ctx.live.sides[ctx.live.mySide] || [];
    const cf = foursomesConflicts({ holeNums: used.map((x) => x.num), a: mine, b: [], scores: state.scores || {}, fsRes: ctx.live.fsRes || null, calc: ctx.live.calcV || ctx.live.calc });
    if (cf.length) { const h0 = matchHeadline(st, ctx.live.mySide, null); return { label: "Pairs match", value: h0.value, detail: ((n) => `Cards differ · ${n.length > 2 ? `${n.length} holes` : `hole ${n.join(", ")}`}`)([...new Set(cf.map((k) => k.hole))]), tone: h0.tone, ...who }; }
  }
  const h = matchHeadline(st, ctx.live.mySide, ctx.live.decided && (ctx.live.decided.label === "Conceded" || /Committee|Won at/.test(ctx.live.decided.label)) ? ctx.live.decided : null);
  return { label: ctx.rule.kind === "fourball" || ctx.rule.kind === "foursomes" ? "Pairs match" : "Match", value: h.value, detail: h.detail, tone: h.tone, ...who };
}
