// Package 14 (C, D) — the app's one copy of what is ahead of this golfer and what is new (worker/golfFeed.ts). The bell,
// Today's Golf and Schedule all read this, so they can never disagree. It is asked for when the app opens, when the golfer
// comes back to it and after they act; nothing runs in the background. It belongs to one account and is dropped with it.
import { useRefresh } from "./refresh"; // [P15-REFRESH]
import { useEffect, useSyncExternalStore } from "react";
import { authHeaders, getAccount } from "./account";
import { announceRequests } from "./friendsApi";
import { upcoming, todayIso, PLAYS_EVENT, type Play, type WaitingInvite } from "./plays";

export type EventRow = { key: string; kind: "outing" | "tournament" | "league" | "cup"; title: string; sub?: string; date: string; until?: string; time?: string | null; course?: string | null; hash: string | null; status?: string };
export type Notice = { id: string; kind: "request" | "accepted" | "invite" | "event" | "changed" | "cancelled" | "today" | "spot"; at: number; needs: boolean; seen: boolean; who?: string; from?: string; username?: string | null; token?: string; event?: string; play?: string; title?: string; sub?: string; date?: string | null; time?: string | null; course?: string | null; mine?: boolean; started?: boolean; code?: string | null; hash?: string | null };
export type Feed = { who: string; day: string; plans: Play[]; invites: WaitingInvite[]; events: EventRow[]; notices: Notice[]; count: number };
type State = { feed: Feed | null; failed: boolean };

let st: State = { feed: null, failed: false }, at = 0, going: Promise<void> | null = null, again = false;
const subs = new Set<() => void>();
const set = (n: State) => { st = n; subs.forEach((f) => f()); };
const me = () => getAccount()?.id || "";
// What was ahead of this account when it was last asked, so Today's Golf is on Home from the first moment instead of
// arriving late and pushing the page down. Only that card reads it, only for the account it belongs to; never the bell.
const KEPT = "gs:golfday";
type Kept = Pick<Feed, "who" | "plans" | "events">;
export function keptFeed(): Kept | null { try { const k = JSON.parse(localStorage.getItem(KEPT) || "null"); return k && k.who && k.who === me() && Array.isArray(k.plans) && Array.isArray(k.events) ? k : null; } catch { return null; } }
const keep = (f: Feed | null) => { try { if (f?.who) localStorage.setItem(KEPT, JSON.stringify({ who: f.who, plans: f.plans, events: f.events })); else localStorage.removeItem(KEPT); } catch { /* full storage: it is only a head start */ } };
const countOf = (n: Notice[]) => n.filter((x) => x.needs || !x.seen).length;

// A tournament opened on this phone before Schedule existed: the server adds it only if this account is entered in it.
let told = "";
async function tellTours(who: string): Promise<boolean> {
  let codes: string[] = []; try { codes = (JSON.parse(localStorage.getItem("gs:tournaments") || "[]") as any[]).map((x) => String(x?.code || x || "")).filter((c) => /^[A-Za-z0-9]{3,12}$/.test(c)).slice(0, 12); } catch { /* */ }
  const sig = who + ":" + codes.join(); if (!codes.length || told === sig) return false; told = sig;
  const r = await fetch("/api/golf/tours", { method: "POST", headers: { ...authHeaders(), "content-type": "application/json" }, body: JSON.stringify({ codes }) }).then((x) => x.json()).catch(() => null) as any;
  return !!r?.added;
}
async function read(): Promise<void> {
  const who = me(), day = todayIso(); at = Date.now();
  let f: Feed | null = null;
  if (!who) { const u = await upcoming(); if (!u.failed) f = { who, day, plans: u.plans, invites: [], events: [], notices: [], count: 0 }; }
  else try { const r = await fetch(`/api/golf?day=${day}&spots=1`, { headers: authHeaders() }); const d: any = r.ok ? await r.json() : null; if (d?.ok) f = { who, day, plans: d.plans, invites: d.invites, events: d.events, notices: d.notices, count: d.count }; } catch { /* offline: what is on screen stays */ }
  if (me() !== who) { again = true; return; } // the account changed while this was on its way: not theirs to see
  if (!f) { set({ feed: st.feed && st.feed.who === who ? st.feed : null, failed: true }); return; }
  set({ feed: f, failed: false }); if (who) keep(f);
  if (who) { announceRequests(f.notices.filter((n) => n.kind === "request").length); void tellTours(who).then((n) => { if (n) void refreshGolf(true); }); }
}
/** Ask again. Without `force` an answer less than 15 seconds old is good enough. */
export function refreshGolf(force = false): Promise<void> {
  if (st.feed && st.feed.who !== me()) set({ feed: null, failed: false });
  if (going) { if (force) again = true; return going; }
  if (!force && st.feed && !st.failed && st.feed.day === todayIso() && Date.now() - at < 15000) return Promise.resolve();
  going = (async () => { do { again = false; await read(); } while (again); })().finally(() => { going = null; });
  return going;
}
/** Pull to refresh: joins a read already on its way; false when it could not be read (what is shown stays). */
export const rereadGolf = (): Promise<boolean> => (going || refreshGolf(true)).then(() => !st.failed);
export function useGolfFeed(): State {
  useRefresh(rereadGolf);
  const s = useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => st);
  useEffect(() => { void refreshGolf(); }, []);
  return s.feed && s.feed.who !== me() ? { feed: null, failed: false } : s;
}
/** Looked at (`gone` = cleared). The screen changes at once; the account remembers it for the golfer's other devices. */
export function markNotices(ids: string[], gone = false): void {
  if (!st.feed || !ids.length) return;
  const on = new Set(ids), notices = st.feed.notices.filter((n) => !(gone && on.has(n.id) && !n.needs)).map((n) => (on.has(n.id) ? { ...n, seen: true } : n));
  set({ ...st, feed: { ...st.feed, notices, count: countOf(notices) } });
  void fetch("/api/golf/seen", { method: "POST", headers: { ...authHeaders(), "content-type": "application/json" }, body: JSON.stringify(gone ? { gone: ids } : { ids }) }).catch(() => { /* counted again next time */ });
}
if (typeof window !== "undefined") {
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && subs.size) void refreshGolf(); });
  window.addEventListener(PLAYS_EVENT, () => { at = 0; if (subs.size) void refreshGolf(true); });
  window.addEventListener("online", () => { if (subs.size && st.failed) void refreshGolf(true); });
  window.addEventListener("gs-account", () => { if (!keptFeed()) keep(null); if (st.feed && st.feed.who !== me()) { set({ feed: null, failed: false }); if (subs.size) void refreshGolf(true); } });
}
