// P18 M6 — who may join a league by its code: anyone (as before), after a yes from the people who run it, or nobody;
// and how many places there are. A full league that is open keeps a waiting list, and a place that frees goes to the
// golfer who waits longest. What is kept of a golfer who waits is the name, the index and the account that asked,
// and it is gone with the answer. Nothing here is kept for a league that never used it.
export type JoinRule = { how: "open" | "ask" | "closed"; cap: number | null };
export type Waiting = { id: string; accountId: string; name: string; hcp: number | null; at: number };
type Store = DurableObjectStorage;
const MAX_WAIT = 200, norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");

export const ruleOf = (meta: any): JoinRule => ({ how: meta?.join?.how === "ask" || meta?.join?.how === "closed" ? meta.join.how : "open", cap: Number(meta?.join?.cap) > 0 ? Number(meta.join.cap) : null });
/** null = not a rule. */
export function cleanRule(b: any): JoinRule | null {
  const how = b?.how, cap = b?.cap === null || b?.cap === "" || b?.cap === undefined ? null : Number(b.cap);
  return (how === "open" || how === "ask" || how === "closed") && (cap === null || (Number.isInteger(cap) && cap >= 2 && cap <= 500)) ? { how, cap } : null;
}
export const waiting = async (s: Store): Promise<Waiting[]> => (await s.get<Waiting[]>("joinq")) || [];
const keep = (s: Store, q: Waiting[]) => q.length ? s.put("joinq", q) : s.delete("joinq");
const active = (members: any[]) => members.filter((m) => !m.removedAt);
const full = (r: JoinRule, members: any[]) => r.cap != null && active(members).length >= r.cap;

/** What this account is told about joining: nothing it could not see by trying. */
export async function joinLook(s: Store, meta: any, members: any[], accountId: string | null) {
  const r = ruleOf(meta), q = await waiting(s), i = accountId ? q.findIndex((w) => w.accountId === accountId) : -1;
  return { ok: true, name: meta.name, how: meta.archivedAt ? "closed" : r.how, full: full(r, members), ...(i >= 0 ? { mine: r.how === "ask" ? "asked" : "waiting", place: i + 1 } : {}) };
}
/** Called when a new golfer is about to get a position. null = go ahead; otherwise why not, with the golfer's place in the list. */
export async function joinHeld(s: Store, meta: any, members: any[], who: { accountId: string | null; name: string; hcp: number | null }, id: () => string): Promise<{ error: string; place?: number } | null> {
  const r = ruleOf(meta), q = await waiting(s), at = who.accountId ? q.findIndex((w) => w.accountId === who.accountId) : -1;
  if (at >= 0) return { error: r.how === "ask" ? "asked" : "waiting", place: at + 1 };
  if (r.how === "closed") return { error: "closed" };
  if (r.how === "open" && !full(r, members) && !q.length) return null;
  if (!who.accountId) return { error: "account-required" };
  if (q.length >= MAX_WAIT) return { error: "closed" };
  q.push({ id: id(), accountId: who.accountId, name: who.name, hcp: who.hcp, at: Date.now() }); await keep(s, q);
  return { error: r.how === "ask" ? "asked" : "waiting", place: q.length };
}
export async function joinLeave(s: Store, accountId: string): Promise<boolean> { const q = await waiting(s), n = q.filter((w) => w.accountId !== accountId); if (n.length === q.length) return false; await keep(s, n); return true; }

/** One who waited becomes a member. The name on the roster is theirs, told apart when another golfer has it already. */
function seat(members: any[], w: Waiting, id: () => string): any {
  const back = members.find((m) => m.accountId === w.accountId); if (back && !back.removedAt) return null; // joined meanwhile by their own invitation
  let name = w.name; for (let n = 2; active(members).some((m) => norm(m.name) === norm(name)); n++) name = `${w.name} ${n}`;
  if (back) { back.removedAt = null; back.openedAt = Date.now(); return back; } // (the people who run it said yes again)
  const m = { id: id(), name, accountId: w.accountId, hcp: w.hcp, hcpSource: w.hcp != null ? "gs2" : null, flight: null, joined: Date.now(), openedAt: Date.now(), token: null };
  members.push(m); return m;
}
/** Places that are free go to those who wait, in their order; only while the league is open. Returns who got one. */
export async function fillFromList(s: Store, meta: any, members: any[], id: () => string): Promise<any[]> {
  const r = ruleOf(meta); if (r.how !== "open" || meta.archivedAt) return [];
  const q = await waiting(s), got: any[] = []; if (!q.length) return got;
  while (q.length && !full(r, members)) { const m = seat(members, q.shift()!, id); if (m) got.push(m); }
  await s.put("members", members); await keep(s, q); return got;
}
/** The answer of the people who run it, for one golfer. null = no longer waiting. */
export async function answerWaiting(s: Store, members: any[], wid: string, yes: boolean, id: () => string): Promise<{ name: string; member: any | null } | null> {
  const q = await waiting(s), w = q.find((x) => x.id === wid); if (!w) return null;
  const m = yes ? seat(members, w, id) : null; if (yes) await s.put("members", members);
  await keep(s, q.filter((x) => x !== w)); return { name: w.name, member: m };
}
/** For those who run the league: the rule and who waits (never an account id). */
export const joinView = async (s: Store, meta: any) => ({ join: { ...ruleOf(meta), waiting: (await waiting(s)).map(({ id, name, hcp, at }) => ({ id, name, hcp, at })) } });
