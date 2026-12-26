// Package 13 (K) — what is ahead: a small list on Everyday golf (nothing at all when there is nothing), and the same
// rows on the Upcoming rounds page.
import { useEffect, useState } from "react";
import { CalendarDays, ChevronRight, Mail, X } from "lucide-react";
import { upcoming, isPast, bySoonest, type Play, type WaitingInvite } from "../../lib/plays";
import { dismissInvite } from "../../lib/invites";
import { whenText } from "../../lib/playPlan";

const KIND: Record<string, string> = { round: "a round", outing: "an outing", league: "a league", cup: "a Ryder Cup", tournament: "a tournament", play: "play golf" };
export const statusOf = (p: Play): string => {
  if (p.cancelled) return "Cancelled"; if (p.started) return "Started";
  const me = p.people.find((x) => x.pid === p.me); const n = p.people.filter((x) => x.reply === "in").length;
  if (me && !p.organizer && (!me.reply || me.old)) return me.old ? "Changed: answer again" : "Waiting for your answer";
  return `${n} in`;
};
export function PlayRow({ p }: { p: Play }) {
  return (
    <a className="pl-row" href={`#/play/${p.id}`} data-play={p.id}>
      <CalendarDays size={20} aria-hidden="true" /><span><b>{p.course?.name || p.title}</b><small>{whenText(p)}</small></span><em>{statusOf(p)}</em><ChevronRight size={18} aria-hidden="true" />
    </a>
  );
}
export function InviteRow({ x, onGone }: { x: WaitingInvite; onGone: () => void }) {
  return (
    <div className="pl-row pl-inv" data-invite={x.token}>
      <a href={`#/i/${x.token}`}><Mail size={20} aria-hidden="true" /><span><b>{x.from} invited you to {KIND[x.kind] || "play"}</b><small>{[x.name, x.sub].filter(Boolean).join(" · ")}</small></span></a>
      <button type="button" className="rm" aria-label={`Clear the invitation from ${x.from}`} onClick={() => { onGone(); void dismissInvite(x.token); }}><X size={16} /></button>
    </div>
  );
}
export default function PlayUpcoming() {
  const [d, setD] = useState<{ plans: Play[]; invites: WaitingInvite[] }>({ plans: [], invites: [] });
  useEffect(() => { let on = true; void upcoming().then((r) => { if (on && !r.failed) setD(r); }); return () => { on = false; }; }, []);
  const plans = d.plans.filter((p) => !isPast(p)).sort(bySoonest);
  if (!plans.length && !d.invites.length) return null;
  return (
    <section className="pl-home" data-testid="home-upcoming" aria-label="Upcoming rounds">
      <div className="pl-homeh"><h2>Upcoming</h2>{plans.length + d.invites.length > 2 && <a href="#/play">See all</a>}</div>
      {d.invites.slice(0, 2).map((x) => <InviteRow key={x.token} x={x} onGone={() => setD({ ...d, invites: d.invites.filter((y) => y.token !== x.token) })} />)}
      {plans.slice(0, Math.max(1, 2 - d.invites.length)).map((p) => <PlayRow key={p.id} p={p} />)}
    </section>
  );
}
