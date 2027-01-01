// Package 13 (K) — the app's side of planned rounds (worker/plays.ts).
import { authHeaders, getAccount } from "./account";
import type { PlayCore, PlayCourse, Reply } from "./playPlan";

export type Suggestion = { course?: PlayCourse | null; date?: string | null; time?: string | null; at?: number };
export type PlayPerson = { pid: string; name: string; reply: Reply | null; old?: boolean; open?: boolean; org?: boolean; sug?: Suggestion };
export type Play = PlayCore & { id: string; title: string; named: boolean; final: boolean; rev: number; by: string; exp: number; organizer: boolean; me: string | null; started: boolean; code?: string; late?: boolean; people: PlayPerson[] };
export type WaitingInvite = { token: string; from: string; at: number; kind: string; name: string; sub: string };
export type Seed = { name: string; friend?: string };
type Res<T> = ({ ok: true } & T) | { ok: false; error: string; status: number };

// A guest has no account: this phone's own random key is what lets them change their answer later.
const GK = "gs:playKey", MINE = "gs:plays";
export function guestKey(): string {
  let k = ""; try { k = localStorage.getItem(GK) || ""; } catch { /* */ }
  if (!/^[a-f0-9]{32}$/.test(k)) { k = Array.from(crypto.getRandomValues(new Uint8Array(16)), (x) => x.toString(16).padStart(2, "0")).join(""); try { localStorage.setItem(GK, k); } catch { /* */ } }
  return k;
}
export const guestPlays = (): string[] => { try { const l = JSON.parse(localStorage.getItem(MINE) || "[]"); return Array.isArray(l) ? l.filter((x) => typeof x === "string").slice(0, 12) : []; } catch { return []; } };
export const keepGuestPlay = (id: string, on = true) => { try { localStorage.setItem(MINE, JSON.stringify([...(on ? [id] : []), ...guestPlays().filter((x) => x !== id)].slice(0, 12))); } catch { /* */ } };
export const PLAYS_EVENT = "gs-plays";
async function call<T>(path: string, body?: any): Promise<Res<T>> {
  try {
    const r = await fetch("/api/play" + path, { method: body ? "POST" : "GET", headers: { "content-type": "application/json", "x-play-guest": guestKey(), ...(getAccount() ? authHeaders() : {}) }, body: body ? JSON.stringify(body) : undefined });
    const d: any = await r.json().catch(() => null);
    if (body && r.ok && d?.ok) window.dispatchEvent(new Event(PLAYS_EVENT)); // the bell, Schedule and Today's Golf ask again
    return r.ok && d?.ok ? d : { ok: false, error: r.status === 429 ? "rate" : d?.error || "failed", status: r.status };
  } catch { return { ok: false, error: "offline", status: 0 }; }
}
export const playList = () => call<{ plans: Play[]; invites: WaitingInvite[] }>("");
export const playGet = (id: string) => call<{ plan: Play }>("/" + id);
export const playMake = (b: any) => call<{ plan: Play; friends: string[] }>("", b);
export const playReply = (id: string, b: { reply: Reply; name?: string; pid?: string; sug?: Suggestion | null }) => call<{ plan: Play }>(`/${id}/reply`, b);
export const playEdit = (id: string, b: any) => call<{ plan: Play }>(`/${id}/edit`, b);
export const playPeople = (id: string, b: { add?: Seed[]; remove?: string }) => call<{ plan: Play }>(`/${id}/people`, b);
export const playCancel = (id: string) => call<{ plan: Play }>(`/${id}/cancel`, {});
export const playOutlook = (id: string) => call<{ lowF: number; highF: number; rainPct: number | null; windMph: number; by?: string }>(`/${id}/outlook`);
/** Everything ahead of this golfer: their account's plans, or the ones this phone answered as a guest. */
export async function upcoming(): Promise<{ plans: Play[]; invites: WaitingInvite[]; failed?: boolean }> {
  if (getAccount()) { const r = await playList(); return r.ok ? r : { plans: [], invites: [], failed: true }; }
  const ids = guestPlays(); if (!ids.length) return { plans: [], invites: [] };
  const got = await Promise.all(ids.map(async (id) => { const r = await playGet(id); if (!r.ok && r.error === "gone") keepGuestPlay(id, false); return r.ok ? r.plan : null; }));
  return { plans: got.filter((x): x is Play => !!x), invites: [] };
}
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
export const isPast = (p: Play) => !!p.cancelled || (!!p.date && p.date < today());
export const bySoonest = (a: Play, b: Play) => ((a.date || "9999") + (a.time || "99")).localeCompare((b.date || "9999") + (b.time || "99"));
export const todayIso = today;

// Hand-overs between screens (this tab only): who and where to start a new plan from, and a plan to start scoring.
export type PlayDraft = { people?: Seed[]; course?: PlayCourse | null; holes?: 9 | 18; again?: string };
const put = (k: string, v: any) => { try { sessionStorage.setItem(k, JSON.stringify(v)); } catch { /* */ } };
const take = (k: string) => { try { const v = JSON.parse(sessionStorage.getItem(k) || "null"); sessionStorage.removeItem(k); return v; } catch { return null; } };
export const invitePlay = (d: PlayDraft = {}) => { put("gs:playDraft", d); location.hash = "#/play/new"; };
export const takeDraft = (): PlayDraft => take("gs:playDraft") || {};
export type PlayStart = { id: string; title: string; named?: boolean; course: PlayCourse | null; holes: 9 | 18; players: string[] };
export const startPlay = (s: PlayStart) => { put("gs:playStart", s); if (/^#?\/?$/.test(location.hash)) window.dispatchEvent(new Event("gs-playstart")); else location.hash = "#/"; }; // already on Everyday golf (Today's Golf): it takes it from there
export const takeStart = (): PlayStart | null => take("gs:playStart");

export const PLAY_ERR: Record<string, string> = {
  gone: "This round is no longer open. Ask the organizer for a new invitation.", cancelled: "This round was cancelled.", full: "This group is full. Ask the organizer.", name: "Add your name first.",
  rate: "Too many tries. Wait a moment and try again.", offline: "You're offline. Try again when you have a connection.", failed: "That didn't go through. Try again.", forbidden: "Only the organizer can change this.",
};
export const playErr = (e: string) => PLAY_ERR[e] || PLAY_ERR.failed;
