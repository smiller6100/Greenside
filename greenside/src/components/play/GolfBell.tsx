// Package 14 (D) — one bell for everything that needs this golfer: friend requests and answers, invitations, changes to a
// planned round, and today's golf. Each is answered here, without opening another screen.
import { useState } from "react";
import { createPortal } from "react-dom";
import { Bell, CalendarDays, CalendarX, Flag, Mail, UserCheck, UserPlus, X } from "lucide-react";
import { Sheet } from "../ui/Sheet";
import { getAccount } from "../../lib/account";
import { useGolfFeed, refreshGolf, markNotices, type Notice } from "../../lib/golfFeed";
import { friendRespond, friendErr } from "../../lib/friendsApi";
import { playReply, playErr } from "../../lib/plays";
import { dismissInvite } from "../../lib/invites";
import { REPLY_LABEL, whenText, timeText, type Reply } from "../../lib/playPlan";

const ICON = { request: UserPlus, accepted: UserCheck, invite: Mail, event: Mail, changed: CalendarDays, cancelled: CalendarX, today: Flag, spot: UserCheck };
const KIND: Record<string, string> = { round: "a round", outing: "an outing", league: "a league", cup: "a Ryder Cup", tournament: "a tournament" };
const dot = (...x: (string | null | undefined | false)[]) => x.filter(Boolean).join(" · ");
export function noticeText(n: Notice): { head: string; sub: string } {
  const what = n.title && n.title !== "Golf" ? n.title : "";
  switch (n.kind) {
    case "request": return { head: `${n.who} wants to be friends`, sub: n.username ? "@" + n.username : "" };
    case "accepted": return { head: `${n.who} accepted your friend request`, sub: "" };
    case "invite": return { head: `${n.who} invited you to play`, sub: dot(what, whenText({ date: n.date || null, time: n.time || null }), n.course) };
    case "event": return { head: `${n.who} invited you to ${KIND[n.event || ""] || "play"}`, sub: dot(n.title, n.sub) };
    case "changed": return { head: `${n.who} changed ${what || "your round"}`, sub: dot(whenText({ date: n.date || null, time: n.time || null }), n.course) };
    case "cancelled": return { head: `${n.who} cancelled ${what || "your round"}`, sub: dot(whenText({ date: n.date || null, time: n.time || null }), n.course) };
    case "spot": return { head: `You have a place in ${n.title || "the event"}`, sub: dot(whenText({ date: n.date || null, time: n.time || null }), n.course) };
    default: return { head: `Today: ${n.title || "Golf"}`, sub: dot(n.time && timeText(n.time), n.sub, n.course) };
  }
}
function Row({ n, go }: { n: Notice; go: (h: string) => void }) {
  const [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const act = async (f: () => Promise<{ ok: boolean; error?: string }>, say: (e: string) => string) => { setBusy(true); setErr(""); const r = await f(); if (r.ok) { await refreshGolf(true); } else setErr(say(r.error || "failed")); setBusy(false); };
  const answer = (r: Reply) => act(() => playReply(n.play!, { reply: r }), playErr);
  const I = ICON[n.kind], t = noticeText(n), open = n.play ? `#/play/${n.play}` : n.hash || "";
  return (
    <li className={"nt-row" + (n.needs || !n.seen ? " new" : "")} data-notice={n.kind}>
      <span className="nt-ico"><I size={19} aria-hidden="true" /></span>
      <div className="nt-main">
        {open ? <a href={open} className="nt-tx" onClick={(e) => { e.preventDefault(); go(open); }}><b>{t.head}</b>{t.sub && <small>{t.sub}</small>}</a> : <div className="nt-tx"><b>{t.head}</b>{t.sub && <small>{t.sub}</small>}</div>}
        {n.kind === "request" && <div className="nt-acts"><button className="fr-btn go" disabled={busy} onClick={() => act(() => friendRespond(n.from!, true), friendErr)}>Accept</button><button className="fr-btn" disabled={busy} onClick={() => act(() => friendRespond(n.from!, false), friendErr)}>Decline</button></div>}
        {(n.kind === "invite" || n.kind === "changed") && <div className="nt-acts three">{(["in", "maybe", "out"] as const).map((r) => <button key={r} className={"fr-btn" + (r === "in" ? " go" : "")} disabled={busy} onClick={() => answer(r)}>{REPLY_LABEL[r]}</button>)}</div>}
        {n.kind === "event" && <div className="nt-acts"><button className="fr-btn go" disabled={busy} onClick={() => go(`#/i/${n.token}`)}>View</button><button className="fr-btn" disabled={busy} onClick={() => act(async () => { await dismissInvite(n.token!); return { ok: true }; }, playErr)}>Decline</button></div>}
        {err && <p className="err" role="alert">{err}</p>}
      </div>
      {!n.needs && n.kind !== "event" && <button className="rm" aria-label={`Clear: ${t.head}`} onClick={() => markNotices([n.id], true)}><X size={16} /></button>}
    </li>
  );
}
export default function GolfBell({ className = "" }: { className?: string }) {
  const { feed, failed } = useGolfFeed(), [open, setOpen] = useState(false);
  if (!getAccount()) return null;
  const n = feed?.count || 0, rows = feed?.notices || [];
  const close = () => { setOpen(false); markNotices(rows.filter((x) => !x.needs && !x.seen).map((x) => x.id)); };
  return (<>
    <button className={"gs-bell " + className} data-testid="bell" aria-label={n ? `Notifications, ${n} new` : "Notifications"} onClick={() => { setOpen(true); void refreshGolf(true); }}>
      <Bell size={21} aria-hidden="true" />{n > 0 && <i data-testid="bell-count" aria-hidden="true">{n > 9 ? "9+" : n}</i>}
    </button>
    {open && createPortal(<div className="gs nt-host"><Sheet title="Notifications" onClose={close} testId="bell-sheet">
      {rows.length ? <ul className="nt-list">{rows.map((x) => <Row key={x.id} n={x} go={(h) => { close(); location.hash = h; }} />)}</ul>
        : <div className="fr-blank"><Bell size={24} aria-hidden="true" /><p>{failed ? "Couldn't load your notifications." : !feed ? "Loading…" : "You're all caught up."}</p>{failed && <button className="fr-btn" onClick={() => void refreshGolf(true)}>Try again</button>}</div>}
    </Sheet></div>, document.body)}{/* out of the top bar: its blur would trap a fixed sheet inside it */}
  </>);
}
