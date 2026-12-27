// P15 — what Home shows at the top (rounds to resume, Today's Golf) and when. Both come partly from the account, after the
// page can already be drawn. A phone that has asked before draws at once from what it kept. A phone that never has waits for
// the two first answers together, at most HOLD_MS. Whatever comes after the page is drawn is offered in a bar that moves
// nothing (LateGolf) and takes its place on the next visit, or at once when the golfer asks for it.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { getAccount } from "./account";
import { useGolfFeed, keptFeed, type EventRow } from "./golfFeed";
import { isPast, todayIso, type Play } from "./plays";
import type { ResumeItem } from "./homeResume";

export const HOLD_MS = 350;
export type TodayRows = { plans: Play[]; events: EventRow[]; later: Play[] };
const NONE: TodayRows = { plans: [], events: [], later: [] };
const ended = (code: string) => { try { return !!localStorage.getItem(`gs:ended:${code}`); } catch { return false; } };

/** `resuming` = rounds Home already offers to resume, so one round is never offered twice. */
export function todayRows(feed: { who: string; plans: Play[]; events: EventRow[] } | null, resuming: string[], day = todayIso()): TodayRows {
  if (!feed) return NONE;
  return {
    plans: feed.plans.filter((p) => p.date === day && !isPast(p) && p.people.find((x) => x.pid === p.me)?.reply !== "out" && !(p.code && (resuming.includes(p.code) || ended(p.code)))),
    events: feed.events.filter((e) => e.date === day && !e.until && e.status !== "Cancelled"),
    // A guest has no Friends screen: the rounds this phone answered stay findable here.
    later: feed.who ? [] : feed.plans.filter((p) => !isPast(p) && p.date !== day),
  };
}

/** `synced` = the account's rounds have answered, or failed to. */
export function useHomeArrivals(items: ResumeItem[], synced: boolean) {
  const { feed: live, failed } = useGolfFeed(), feed = live || keptFeed(), account = getAccount()?.id || "";
  const [first] = useState(() => !!account && navigator.onLine !== false && !keptFeed()), [over, setOver] = useState(false), [late, setLate] = useState<string[]>([]);
  useEffect(() => { if (!first) return; const t = setTimeout(() => setOver(true), HOLD_MS); return () => clearTimeout(t); }, [first]);
  const answered = synced && (!!live || failed), hold = first && !over && !answered;
  const isLate = new Set(late), resume = items.filter((x) => !isLate.has("r:" + x.code));
  const all = todayRows(feed, resume.map((x) => x.code)), plans = all.plans.filter((p) => !isLate.has("p:" + p.id)), events = all.events.filter((e) => !isLate.has("e:" + e.key));
  const keys = [...items.map((x) => "r:" + x.code), ...all.plans.map((p) => "p:" + p.id), ...all.events.map((e) => "e:" + e.key)];
  // Only the first answers can surprise the golfer; what changes later is something they did, or a return to the app.
  // A layout effect, so a late round is taken out again before it is ever painted.
  const drawn = useRef<Set<string> | null>(null), settled = useRef(false);
  useLayoutEffect(() => {
    if (hold || !account || settled.current) return;
    if (drawn.current) { const fresh = keys.filter((k) => !drawn.current!.has(k) && !isLate.has(k)); if (fresh.length) setLate((l) => [...l, ...fresh]); }
    else drawn.current = new Set(keys);
    if (answered) settled.current = true;
  });
  const inToday = new Set(plans.map((p) => p.code).filter(Boolean)), lateRounds = items.filter((x) => isLate.has("r:" + x.code) && !inToday.has(x.code)), lateCodes = new Set(lateRounds.map((x) => x.code));
  return {
    hold, resume, today: { plans, events, later: all.later } as TodayRows,
    lateRounds, latePlans: all.plans.filter((p) => isLate.has("p:" + p.id) && !(p.code && lateCodes.has(p.code))), lateEvents: all.events.filter((e) => isLate.has("e:" + e.key)),
    reveal: () => { settled.current = true; setLate([]); },
  };
}
