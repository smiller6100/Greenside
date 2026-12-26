// Workstream G — client calls for friends (worker/friendRoutes.ts). Every call is made as the signed-in account.
import { authHeaders } from "./account";

export type FriendRef = { id: string; name: string; username?: string | null; since?: number; ts?: number };
export type FriendList = { friends: FriendRef[]; incoming: FriendRef[]; outgoing: FriendRef[]; blocked: FriendRef[]; privacy: { rounds: boolean; stats: boolean } };
export type FriendView = {
  name: string; shares: { rounds: boolean; stats: boolean };
  rounds?: { courseName: string; playedAt: number; gross: number; toPar: number; holesPlayed: number; kind: "full18" | "full9" | "partial" }[];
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
export const friendRequest = (who: { username: string } | { code: string }) => call<{ state: "sent" | "friends" | "incoming"; id: string; name: string }>("/api/friends/request", "POST", who);
export const friendRespond = (id: string, accept: boolean) => call<{ state: string }>("/api/friends/respond", "POST", { id, accept });
export const friendCancel = (id: string) => call("/api/friends/cancel", "POST", { id });
export const friendRemove = (id: string) => call("/api/friends/remove", "POST", { id });
export const friendBlock = (id: string, on: boolean, name?: string) => call<{ blocked: boolean }>("/api/friends/block", "POST", { id, on, name });
export const friendPrivacy = (p: { rounds?: boolean; stats?: boolean }) => call<{ privacy: { rounds: boolean; stats: boolean } }>("/api/friends/privacy", "PUT", p);
export const friendView = (id: string) => call<FriendView>(`/api/friends/view/${encodeURIComponent(id)}`);

export const FRIEND_ERR: Record<string, string> = {
  "not-found": "No golfer has that exact username or code. Check the spelling and try again.",
  self: "That is your own account.",
  rate: "Too many requests for now. Try again in a little while.",
  "blocked-by-you": "You have blocked this golfer. Unblock them below first.",
  "too-many-pending": "You have too many requests waiting. Withdraw one first.",
  "too-many-friends": "Your friends list is full.",
  "no-request": "That request is no longer there.",
  "not-friends": "You can only view a friend's golf.",
  offline: "You're offline. Try again when you have a connection.",
  failed: "That didn't go through. Try again.",
};
export const friendErr = (e: string) => FRIEND_ERR[e] || FRIEND_ERR.failed;
