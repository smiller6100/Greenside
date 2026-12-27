// Workstream G — client calls for friends (worker/friendRoutes.ts). Every call is made as the signed-in account.
import { authHeaders } from "./account";

export type FriendRef = { id: string; name: string; username?: string | null; since?: number; ts?: number };
export type FriendList = { friends: FriendRef[]; incoming: FriendRef[]; outgoing: FriendRef[]; blocked: FriendRef[]; privacy: Privacy };
/** find: others can find me by username. The rest is what an accepted friend sees; all of it is off until switched on. */
export type Privacy = { find: boolean; friends: boolean; hcp: boolean; stats: boolean; rounds: boolean; cards: boolean; name: boolean; list: boolean; chosen?: boolean }; // P14-A: name/list = who may find you; chosen = this golfer has decided
export const ALL_PRIVATE: Privacy = { find: false, friends: false, hcp: false, stats: false, rounds: false, cards: false, name: false, list: false };
/** `key` is present when the scorecard may be opened. `gross` is null for a team round; `kind` "total" = a total with no holes. */
export type FriendRound = { courseName: string; playedAt: number; gross: number | null; toPar: number | null; holesPlayed: number | null; kind: "full18" | "full9" | "partial" | "total"; key?: string; team?: boolean; sim?: boolean };
export type FriendCard = FriendRound & { holes: { num: number; par: number | null; si: number | null; yards: number | null; score: number | null }[] };
export type FriendView = {
  name: string; shares: Partial<Omit<Privacy, "find">>;
  rounds?: FriendRound[]; hcp?: { index: number; basis: "estimate" | "entered" } | null;
  stats?: { rounds: number; full18: { n: number; avgGross: number | null; avgToPar: number | null; best: number | null }; full9: { n: number; avgToPar: number | null }; puttsPerHole: number | null; fairways: { hit: number; of: number } | null; greens: { hit: number; of: number } | null };
};
type Res<T = {}> = ({ ok: true } & T) | { ok: false; error: string; status: number };

async function call<T>(path: string, method = "GET", body?: any): Promise<Res<T>> {
  try {
    const r = await fetch(path, { method, headers: { ...authHeaders(), "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
    const d: any = await r.json().catch(() => null);
    if (r.ok && d && d.ok) return d;
    return { ok: false, error: r.status === 429 ? "rate" : (d && typeof d.error === "string" ? d.error : "failed"), status: r.status };
  } catch { return { ok: false, error: "offline", status: 0 }; }
}
export const friendList = () => call<FriendList>("/api/friends");
/** Golfers by exact friend code, exact username, or the parts of a name or username their owner lets others search (P14-A). */
export type Found = { id: string; name: string; username: string | null; state: "none" | "friends" | "sent" | "incoming" };
export const golferFind = (q: string) => call<{ golfers: Found[] }>("/api/friends/find?q=" + encodeURIComponent(q));
export const friendRequest = (who: { username: string } | { code: string }) => call<{ state: "sent" | "friends" | "incoming"; id: string; name: string }>("/api/friends/request", "POST", who);
export const friendRespond = (id: string, accept: boolean) => call<{ state: string }>("/api/friends/respond", "POST", { id, accept });
export const friendCancel = (id: string) => call("/api/friends/cancel", "POST", { id });
export const friendRemove = (id: string) => call("/api/friends/remove", "POST", { id });
export const friendBlock = (id: string, on: boolean, name?: string) => call<{ blocked: boolean }>("/api/friends/block", "POST", { id, on, name });
export const friendPrivacy = (p: Partial<Privacy>) => call<{ privacy: Partial<Privacy> }>("/api/friends/privacy", "PUT", p);
export const friendView = (id: string) => call<FriendView>("/api/friends/view/" + encodeURIComponent(id) + "?v=2");
export const friendCard = (id: string, key: string) => call<{ card: FriendCard }>("/api/friends/view/" + encodeURIComponent(id) + "/card/" + key);
export const friendFriends = (id: string) => call<{ friends: string[] }>("/api/friends/view/" + encodeURIComponent(id) + "/friends");
/** Anything that shows how many requests are waiting listens for this (sent when a list was read or changed). */
export const FRIENDS_EVENT = "gs-friends";
export const announceRequests = (n: number) => { try { window.dispatchEvent(new CustomEvent(FRIENDS_EVENT, { detail: n })); } catch { /* */ } };

export const FRIEND_ERR: Record<string, string> = {
  "not-found": "No golfer has that exact username or code. Check the spelling and try again.",
  self: "That is your own account.",
  rate: "Too many requests for now. Try again in a little while.",
  "blocked-by-you": "You have blocked this golfer. Unblock them below first.",
  "too-many-pending": "You have too many requests waiting. Withdraw one first.",
  "too-many-friends": "Your friends list is full.",
  "no-request": "That request is no longer there.",
  "not-friends": "You can only view a friend's golf.",
  private: "They no longer share this.",
  offline: "You're offline. Try again when you have a connection.",
  failed: "That didn't go through. Try again.",
};
export const friendErr = (e: string) => FRIEND_ERR[e] || FRIEND_ERR.failed;
