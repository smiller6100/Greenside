// P12E — correcting the course / tee of an everyday round AFTER it was played ("I picked the wrong tee", "that was
// the other course"). Runs inside the round object, so the check and the write are atomic with scoring.
//
// Rules
//   who        the round's coordinator token, or the Worker-VERIFIED account that started the round (kept privately
//              in the object's storage at creation). Anyone else: 403. A client-sent account id is never read.
//   which      everyday rounds only. An outing, league, tournament, Ryder Cup or organisation round is an official
//              competition record: refused here (409 "protected"), whatever credential is presented. Sandbox rounds
//              never reach this handler (the object's sandbox gate answers first).
//   what       (a) another tee of the round's own course (taken from the tees the round already carries, never from
//                  the request), (b) a replacement card for the same holes, or (c) back to the card as played.
//              Scores, putts and fairways are never touched: strokes received, net scores and statistics are all
//              DERIVED from the card and the handicaps, so they recalculate everywhere from the corrected card.
//   safety     the replacement must cover exactly the holes that were played (same numbers), par 3..6 on every hole,
//              stroke indexes distinct in 1..18 (or all unknown), yardages 0 (unknown) or 50..800 (a par 3 from 30). Nothing is repaired:
//              a bad card is refused with the reason.
//   history    the card AS PLAYED is kept the first time a round is corrected (storage "cardOrig") and every
//              correction is appended to an audit list (storage "cardAudit": who, when, from, to, reason). The public
//              state carries only a short marker (state.cardFix) so History can say the round was corrected.
// The shared course catalog is never written from here.

import { resolveTeeCard, categoryOptions, cleanCat } from "../src/lib/teeCat.ts"; // tee categories

type Hole = { num: number; par: number; si: number; yards: number; nine?: string };
const AUDIT_CAP = 50;
const J = (o: any, status = 200) => Response.json(o, { status, headers: { "cache-control": "no-store" } });
const str = (v: any, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** Validates a hole row against the holes the round was played on. Returns the cleaned row or a reason. */
export function cleanHoles(input: any, played: any[]): { ok: true; holes: Hole[] } | { ok: false; reason: string } {
  if (!Array.isArray(input) || !input.length) return { ok: false, reason: "card-missing" };
  if (input.length !== played.length) return { ok: false, reason: "hole-count" };
  const want = played.map((h) => Number(h.num));
  const out: Hole[] = [];
  for (let i = 0; i < input.length; i++) {
    const h = input[i] || {};
    const num = Number(h.num), par = Number(h.par), si = h.si == null ? 0 : Number(h.si), yards = h.yards == null ? 0 : Number(h.yards);
    if (!Number.isInteger(num) || num !== want[i]) return { ok: false, reason: "hole-numbers" };
    if (!Number.isInteger(par) || par < 3 || par > 6) return { ok: false, reason: "par-range" };
    if (!Number.isInteger(si) || si < 0 || si > 18) return { ok: false, reason: "si-range" };
    if (!Number.isFinite(yards) || !(yards === 0 || (yards >= (par === 3 ? 30 : 50) && yards <= 800))) return { ok: false, reason: "yards-range" };
    const row: Hole = { num, par, si, yards: Math.round(yards) };
    if (typeof h.nine === "string" && h.nine) row.nine = h.nine.slice(0, 40);
    out.push(row);
  }
  const known = out.filter((h) => h.si !== 0).map((h) => h.si);
  if (known.length && known.length !== out.length) return { ok: false, reason: "si-partial" };
  if (new Set(known).size !== known.length) return { ok: false, reason: "si-duplicate" };
  return { ok: true, holes: out };
}

const ratingOf = (t: any, holes: number): { rating: number | null; slope: number | null } => {
  // A nine-hole round never carries the 18-hole rating / slope (a separate published value we do not have).
  const r = Number(t?.rating), s = Number(t?.slope);
  if (holes !== 18 || !(r >= 25 && r <= 85) || !(Number.isInteger(s) && s >= 55 && s <= 155)) return { rating: null, slope: null };
  return { rating: r, slope: s };
};
const cardOf = (st: any) => ({ course: st.course, tees: st.tees ?? null, courseName: st.courseName ?? "", courseWhere: st.courseWhere ?? "", courseId: st.courseId ?? null, courseLayout: st.courseLayout ?? null,
  teeName: st.teeName ?? "", defaultTee: st.defaultTee ?? "", rating: st.rating ?? null, slope: st.slope ?? null, lat: st.lat ?? null, lng: st.lng ?? null, nines: st.nines ?? null, siEstimated: st.siEstimated ?? false,
  playerCards: st.playerCards ?? null, teeCategory: st.teeCategory ?? null });
const brief = (c: any) => ({ courseName: String(c.courseName || ""), courseId: c.courseId ?? null, teeName: String(c.teeName || ""), par: (c.course || []).reduce((s: number, h: any) => s + (Number(h.par) || 0), 0),
  yards: (c.course || []).reduce((s: number, h: any) => s + (Number(h.yards) || 0), 0), rating: c.rating ?? null, slope: c.slope ?? null });

/** Why a round can never be corrected by a golfer (null = an everyday round). Fail closed on anything competitive. */
export function protectedReason(st: any, lgTag: any): string | null {
  if (!st) return "not-found";
  if (st.retired) return "retired";
  if (st.outing || st.orgId || st.owner) return "competition";
  if (st.tournament || st.tourParent) return "competition";
  if ((lgTag && !String(lgTag).startsWith("pl:")) || st.league || st.leagueId || st.lgStart) return "competition";
  if (st.cup || st.cupCode || st.eventId) return "competition";
  const rt = String(st.roundType || "").toLowerCase();
  if (rt && rt !== "casual") return "competition";
  return null;
}

export async function cardCorrect(self: any, request: Request): Promise<Response> {
  const storage = self.ctx.storage;
  const st: any = await storage.get("state");
  if (!st) return J({ ok: false, error: "not-found" }, 404);
  const lgTag = await storage.get("lgTag");
  const b: any = request.method === "POST" ? await request.json().catch(() => null) : {};
  if (!b) return J({ ok: false, error: "bad-request" }, 400);
  // Authorization first (so an outsider learns nothing about the round's kind).
  const adminStored = await storage.get("adminToken"), creator = await storage.get("creatorAcct");
  const account = request.headers.get("x-account") || "";
  const token = request.method === "POST" ? String(b.token || "") : (request.headers.get("x-round-token") || "");
  const byToken = !!adminStored && token !== "" && token === adminStored;
  const byAccount = !!creator && account !== "" && account === creator;
  if (!byToken && !byAccount) return J({ ok: false, error: "forbidden" }, 403);
  const prot = protectedReason(st, lgTag);
  if (prot === "retired") return J({ ok: false, error: "retired" }, 410);
  if (prot) return J({ ok: false, error: "protected", reason: prot, message: "This round is part of a competition. Its card is corrected by the organizer, not from personal history." }, 409);

  const orig: any = (await storage.get("cardOrig")) || null;
  const audit: any[] = ((await storage.get("cardAudit")) as any[]) || [];
  const view = () => ({ current: brief(cardOf(st)), asPlayed: orig ? brief(orig.card) : null, corrected: !!orig && !!st.cardFix,
    tees: Array.isArray(st.tees) ? st.tees.map((t: any) => ({ name: String(t.name || ""), total: Number(t.total) || 0, par: (t.holes || []).reduce((s: number, h: any) => s + (Number(h.par) || 0), 0), rating: t.rating ?? null, slope: t.slope ?? null })) : [],
    // Tee categories — one golfer's tee / category can be corrected on its own (an everyday round only).
    teeCats: Array.isArray(st.tees) ? Object.fromEntries(st.tees.map((t: any) => [String(t.name || ""), categoryOptions(t)]).filter((e: any) => e[1].length)) : {},
    players: (Array.isArray(st.players) ? st.players : []).map((p: any) => { const pc = st.playerCards?.[p.id]; return { id: String(p.id), name: String(p.name || ""), tee: pc ? String(pc.tee) : String(st.teeName || ""), category: pc ? (pc.category ?? null) : (st.teeCategory ?? null), own: !!pc }; }),
    card: { holes: (st.course || []).map((h: any) => ({ num: h.num, par: h.par, si: h.si, yards: h.yards, nine: h.nine || null })), category: st.teeCategory ?? null, nines: st.courseLayout === "nines" || (Array.isArray(st.nines) && st.nines.length > 0) },
    audit });
  if (request.method === "GET") return J({ ok: true, ...view() });

  const before = cardOf(st);
  let next: any = null; let kind = "";
  let who = "";
  if (typeof b.player === "string" && b.player) {
    // ONE golfer's tee and / or category. The rows come from the round's own tee list (never from the request); the
    // other golfers, and the round's own card, are untouched.
    const p = (Array.isArray(st.players) ? st.players : []).find((x: any) => x && x.id === b.player);
    if (!p) return J({ ok: false, error: "player-unknown" }, 422);
    if (st.courseLayout === "nines" || (Array.isArray(st.nines) && st.nines.length)) return J({ ok: false, error: "card-invalid", reason: "composed-layout" }, 422);
    const tee = str(b.tee, 40) || String(st.teeName || ""), cat = cleanCat(b.category);
    const pcs: Record<string, any> = { ...(st.playerCards || {}) };
    if (tee === String(st.teeName || "") && (cat || null) === (st.teeCategory || null)) delete pcs[p.id]; // back on the round's card
    else {
      const tc = resolveTeeCard(Array.isArray(st.tees) ? st.tees : [], tee, cat, (st.course || []).map((h: any) => ({ num: h.num, nine: h.nine || null })));
      if (!tc) return J({ ok: false, error: "tee-unknown" }, 422);
      const c = cleanHoles(tc.holes, st.course || []);
      if (!c.ok) return J({ ok: false, error: "card-invalid", reason: c.reason }, 422);
      pcs[p.id] = { tee: tc.tee, category: tc.category, ...ratingOf(tc, c.holes.length), holes: c.holes, src: "round" };
    }
    next = { ...before, playerCards: Object.keys(pcs).length ? pcs : null }; kind = "player"; who = String(p.name || p.id);
  } else if (b.revert === true) {
    if (!orig) return J({ ok: false, error: "nothing-to-revert" }, 409);
    next = { playerCards: null, teeCategory: null, ...orig.card }; kind = "revert";
  } else if (typeof b.tee === "string" && b.tee) {
    const tees: any[] = Array.isArray(st.tees) ? st.tees : [];
    const t = tees.find((x) => x && String(x.name) === b.tee);
    if (!t) return J({ ok: false, error: "tee-unknown" }, 422);
    const c = cleanHoles(t.holes, st.course || []);
    if (!c.ok) return J({ ok: false, error: "card-invalid", reason: c.reason }, 422);
    next = { ...before, course: c.holes, teeName: String(t.name), defaultTee: String(t.name), teeCategory: null, ...ratingOf(t, c.holes.length) }; kind = "tee";
  } else if (b.card && typeof b.card === "object") {
    const k = b.card;
    const c = cleanHoles(k.course, st.course || []);
    if (!c.ok) return J({ ok: false, error: "card-invalid", reason: c.reason }, 422);
    const courseName = str(k.courseName, 120);
    if (!courseName) return J({ ok: false, error: "card-invalid", reason: "course-name" }, 422);
    let tees: any[] | null = null;
    if (Array.isArray(k.tees) && k.tees.length) {
      tees = [];
      for (const t of k.tees.slice(0, 12)) {
        const tc = cleanHoles(t?.holes, st.course || []); const nm = str(t?.name, 40);
        if (!tc.ok || !nm) return J({ ok: false, error: "card-invalid", reason: tc.ok ? "tee-name" : "tee-" + tc.reason }, 422);
        const rs = ratingOf(t, 18); // kept on the tee as published; applied to the round only for 18 holes
        tees.push({ name: nm, total: tc.holes.reduce((s, h) => s + h.yards, 0), holes: tc.holes, ...(rs.rating != null ? rs : {}) });
      }
      if (new Set(tees.map((t) => t.name)).size !== tees.length) return J({ ok: false, error: "card-invalid", reason: "tee-duplicate" }, 422);
    }
    const teeName = str(k.teeName, 40);
    const lat = Number(k.lat), lng = Number(k.lng); const hasLL = Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0);
    next = { course: c.holes, tees, courseName, courseWhere: str(k.courseWhere, 120), courseId: typeof k.courseId === "string" && k.courseId ? k.courseId.slice(0, 80) : null, courseLayout: before.courseLayout,
      teeName, defaultTee: teeName, ...ratingOf({ rating: k.rating, slope: k.slope }, c.holes.length), lat: hasLL ? lat : null, lng: hasLL ? lng : null, nines: null, siEstimated: false, playerCards: null, teeCategory: null }; // another course: every golfer is on its card
    kind = "course";
    // P13 — the SAME course and tee with its corrected scorecard (the Worker builds this card from the catalog): a golfer
    // who played another tee stays on it, with that tee's corrected rows; one whose tee is no longer listed keeps their card
    if (b.refresh === true && next.courseId && next.courseId === before.courseId && teeName === String(st.teeName || "")) {
      kind = "refresh"; next.teeCategory = cleanCat(k.teeCategory) || null; const pcs: Record<string, any> = {};
      for (const [pid, pc] of Object.entries(st.playerCards || {}) as [string, any][]) { const tc = resolveTeeCard(tees || [], String(pc.tee), pc.category ?? null, c.holes.map((h) => ({ num: h.num, nine: h.nine || null }))); const x = tc ? cleanHoles(tc.holes, st.course || []) : null;
        pcs[pid] = tc && x && x.ok ? { tee: tc.tee, category: tc.category, ...ratingOf(tc, x.holes.length), holes: x.holes, src: "round" } : pc; }
      if (Object.keys(pcs).length) next.playerCards = pcs;
    }
  } else return J({ ok: false, error: "bad-request" }, 400);

  if (JSON.stringify(brief(next)) === JSON.stringify(brief(before)) && JSON.stringify(next.course) === JSON.stringify(before.course) && JSON.stringify(next.playerCards ?? null) === JSON.stringify(before.playerCards ?? null)) return J({ ok: true, unchanged: true, ...view() });
  if (self.retiredNow) return J({ ok: false, error: "retired" }, 410);
  const ts = Date.now();
  if (!orig) await storage.put("cardOrig", { ts, card: before });
  const entry = { ts, by: byAccount ? "account:" + account : "coordinator", kind, from: brief(before), to: brief(next), reason: str(b.reason, 200),
    ...(kind === "player" ? { player: String(b.player), name: who, card: next.playerCards?.[b.player] ? { tee: next.playerCards[b.player].tee, category: next.playerCards[b.player].category } : null } : {}) };
  audit.push(entry); while (audit.length > AUDIT_CAP) audit.shift();
  await storage.put("cardAudit", audit);
  Object.assign(st, next);
  for (const k of ["playerCards", "teeCategory"]) if (st[k] == null) delete st[k];
  // each golfer's own tee / category label follows their card
  for (const p of (Array.isArray(st.players) ? st.players : [])) { const pc = st.playerCards?.[p.id]; delete p.tee; delete p.cat; if (pc) { if (pc.tee !== st.teeName) p.tee = pc.tee; if (pc.category) p.cat = pc.category; } }
  const first = orig ? orig.card : before;
  if (kind === "revert") delete st.cardFix;
  else st.cardFix = { ts, n: audit.filter((a) => a.kind !== "revert").length, from: brief(first) };
  await storage.put("state", st);
  self.broadcast({ type: "state", state: st });
  const o2 = (await storage.get("cardOrig")) as any;
  return J({ ok: true, kind, card: cardOf(st), cardFix: st.cardFix ?? null, current: brief(cardOf(st)), asPlayed: o2 ? brief(o2.card) : null, audit });
}
