// LGDASH9 — client side of Start My Round. The server decides (worker/leagueStart.ts); this file asks, installs the
// golfer's seat on this phone exactly as every other round entry does (gs:me / gs:sk / gs:claimed, host token only
// for the golfer who started it), and opens the ordinary round on its Play tab.
import { leagueHeaders, type MyLeague } from "./leagues";
import { compFetch } from "./sandboxPass"; // GAP-4a

export type StartAnswer =
  | { ok: true; roundCode: string; playerId: string; sk: string; host?: string; resume?: boolean; started?: boolean; startedBy?: string | null; skipped?: { name: string; why: string }[]; group?: string[] }
  | { ok: false; error: string; message: string; recover?: string; offline?: boolean };

// A cached seat lets a golfer reopen a round they already started when the league can't be reached (offline on the
// course). Keyed by league + member + week, so another golfer on this phone never inherits it.
const cacheKey = (league: string, member: string, ev: string) => `gs:lgStart:${league}:${member}:${ev}`;
export function cachedSeat(l: MyLeague, eventId: string): { roundCode: string; playerId: string } | null {
  try { const v = JSON.parse(localStorage.getItem(cacheKey(l.code, l.memberId || "-", eventId)) || "null"); return v && v.roundCode && localStorage.getItem(`gs:sk:${v.roundCode}:${v.playerId}`) ? v : null; } catch { return null; }
}

/** Every week's cached seat for this golfer in this league (offline: the dashboard can't load, the round can). */
export function cachedSeats(l: MyLeague): { eventId: string; roundCode: string; playerId: string }[] {
  const out: { eventId: string; roundCode: string; playerId: string }[] = [];
  try {
    const pre = `gs:lgStart:${l.code}:${l.memberId || "-"}:`;
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i) || ""; if (!k.startsWith(pre)) continue;
      const v = JSON.parse(localStorage.getItem(k) || "null");
      if (v?.roundCode && localStorage.getItem(`gs:sk:${v.roundCode}:${v.playerId}`) && localStorage.getItem(`gs:ended:${v.roundCode}`) !== "1") out.push({ eventId: k.slice(pre.length), ...v });
    }
  } catch { /* */ }
  return out;
}

export function installSeat(l: MyLeague, eventId: string, d: { roundCode: string; playerId: string; sk: string; host?: string }) {
  try {
    const c = d.roundCode;
    localStorage.setItem(`gs:sk:${c}:${d.playerId}`, d.sk);
    localStorage.setItem(`gs:me:${c}`, d.playerId);
    localStorage.setItem(`gs:claimed:${c}`, "1");
    if (d.host) localStorage.setItem(`gs:admin:${c}`, d.host);
    localStorage.removeItem(`gs:ended:${c}`);
    localStorage.setItem(cacheKey(l.code, l.memberId || "-", eventId), JSON.stringify({ roundCode: c, playerId: d.playerId }));
  } catch { /* */ }
}

/** Open a round on its Play tab (or the Leaderboard's Submit to league sheet). */
export function openRound(code: string, opts: { submit?: boolean } = {}) {
  try {
    localStorage.setItem("gs:lastRound", code);
    if (opts.submit) sessionStorage.setItem(`gs:lgSubmit:${code}`, "1");
    else sessionStorage.setItem(`gs:openScore:${code}`, "1");
  } catch { /* */ }
  location.hash = `#/r/${code}`;
}

const post = async (l: MyLeague, body: any) => {
  const r = await compFetch(`/api/league/${l.code}/start`, { method: "POST", headers: leagueHeaders(l), body: JSON.stringify(body) });
  const d: any = await r.json().catch(() => ({ ok: false, error: "bad", message: "Something went wrong. Try again." }));
  return d;
};

/** Start (or resume) this golfer's round for a week. A second tap or another phone gets the same round. */
export async function startLeagueRound(l: MyLeague, eventId: string, group: { partners?: string[]; subs?: string[]; guests?: { name: string; hcp?: number | null }[] } = {}): Promise<StartAnswer> {
  try {
    let d: any = null;
    for (let i = 0; i < 6; i++) {
      d = await post(l, { eventId, ...group });
      if (!(d && !d.ok && d.error === "starting")) break;
      await new Promise((r) => setTimeout(r, 900)); // the same golfer's other tap / phone is setting it up: then resume
    }
    if (d?.ok) { installSeat(l, eventId, d); return d; }
    return { ok: false, error: d?.error || "bad", message: d?.message || "Couldn't start the round. Try again.", recover: d?.recover };
  } catch {
    const seat = cachedSeat(l, eventId);
    if (seat) return { ok: true, roundCode: seat.roundCode, playerId: seat.playerId, sk: localStorage.getItem(`gs:sk:${seat.roundCode}:${seat.playerId}`) || "", resume: true };
    return { ok: false, error: "offline", offline: true, message: "You're offline. Starting a league round needs a connection once, to reserve your card for the week." };
  }
}

export async function releaseLeagueRound(l: MyLeague, eventId: string): Promise<{ ok: boolean; message?: string }> {
  try {
    const d = await post(l, { eventId, action: "release" });
    if (d?.ok) { try { localStorage.removeItem(cacheKey(l.code, l.memberId || "-", eventId)); } catch { /* */ } }
    return { ok: !!d?.ok, message: d?.message };
  } catch { return { ok: false, message: "You're offline. Try again when you have a connection." }; }
}

/** The round's own progress for my seat (Saved · thru N), read from the public round state. */
export async function roundProgress(code: string, pid: string): Promise<{ thru: number; holes: number } | null> {
  try {
    const r = await fetch(`/api/round/${code}`); if (!r.ok) return null;
    const d: any = await r.json(); const st = d?.state || d;
    const holes = Array.isArray(st?.course) ? st.course.length : 0;
    const sc = st?.scores?.[pid] || {};
    return { thru: Object.values(sc).filter((v) => typeof v === "number").length, holes };
  } catch { return null; }
}
