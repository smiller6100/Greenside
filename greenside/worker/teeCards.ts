// Tee categories — the card each golfer of an EVERYDAY round is scored on (see src/lib/teeCat.ts).
//
// The client sends only a CHOICE: the round's tee (cfg.teeName), optionally the round's category (cfg.teeCategory),
// and per golfer a tee and / or category (player.tee, player.cat). It never sends a golfer's rows: par, stroke index,
// yardage, rating and slope are resolved HERE and stored on the round (state.playerCards), so strokes received and
// net results follow the card of the tee and category that golfer plays.
//
//   authority   the catalog's record of the course, when the round is on that record's card (the round's own tee row
//               equals the catalog's). Otherwise the round's own tee list (a scanned / typed / edited card is the
//               round's card, exactly as its course row already is). A test-course round reads its own tees only.
//   nines       two nines of a larger course are put together for the round, so the round's own tee list (each tee with its own par, stroke
//               index and women's row for this pair) is the card; the catalog holds the nines apart.
//   never       refused: an everyday round always starts. A choice that cannot be resolved (a tee or category the
//               card does not print) is dropped and that golfer plays the round's card.
//   competitions (outing / league / tournament) carry ONE tee and category per round, checked by the competition
//               gate (worker/compGate.ts); a per-golfer choice is never accepted there.
import { resolveTeeCard, cleanCat, type TeeCard } from "../src/lib/teeCat";

export type PlayerCard = TeeCard & { src: "catalog" | "round" };
const str = (v: any, n: number) => (typeof v === "string" ? v.trim().slice(0, n) : "");
const sameRows = (a: any[], b: any[]) => a.length === b.length && a.every((h, i) => Number(h.num) === Number(b[i].num) && (Number(h.par) || 0) === (Number(b[i].par) || 0) && (Number(h.si) || 0) === (Number(b[i].si) || 0));
export const isCompetitionCfg = (cfg: any) => !!(cfg?.outing || cfg?.league || cfg?.tournament || cfg?.tourParent || cfg?.orgId || (cfg?.roundType && String(cfg.roundType).toLowerCase() !== "casual"));

/** Resolves one (tee, category) for the round's holes from the given tee list. */
export const fromTees = (tees: any, tee: string, cat: string | null, course: any[]): TeeCard | null => resolveTeeCard(Array.isArray(tees) ? tees : [], tee, cat, course.map((h) => ({ num: h.num, nine: h.nine || null })));

/**
 * Mutates cfg: cleans the choices, writes cfg.playerCards (only for golfers whose card differs from the round's) and,
 * for a round-level category, the round's own course rows. `compcheck` asks the catalog (null = do not ask).
 */
export async function applyTeeCards(cfg: any, compcheck: ((body: any) => Promise<any>) | null): Promise<void> {
  delete cfg.playerCards; // never client-authored
  const course: any[] = Array.isArray(cfg.course) ? cfg.course : [];
  const players: any[] = Array.isArray(cfg.players) ? cfg.players : [];
  const roundTee = str(cfg.teeName, 40);
  let roundCat = cleanCat(cfg.teeCategory);
  if (isCompetitionCfg(cfg)) { // one tee and category per round (already checked by the competition gate)
    for (const p of players) if (p && typeof p === "object") { delete p.tee; delete p.cat; }
    if (roundCat && roundTee) cfg.teeCategory = roundCat; else delete cfg.teeCategory;
    if (cfg.teeCard && roundCat) { cfg.rating = cfg.teeCard.rating ?? null; cfg.slope = cfg.teeCard.slope ?? null; }
    delete cfg.teeCard;
    return;
  }
  delete cfg.teeCard;
  const want = players.filter((p) => p && typeof p === "object").map((p) => ({ p, tee: str(p.tee, 40) || roundTee, cat: "cat" in p ? cleanCat(p.cat) : roundCat }));
  for (const w of want) { delete w.p.tee; delete w.p.cat; }
  const composed = cfg.courseLayout === "nines" || (Array.isArray(cfg.nines) && cfg.nines.length > 0);
  const differs = want.filter((w) => w.tee && (w.tee !== roundTee || (w.cat || null) !== (roundCat || null)));
  if (!course.length || !roundTee || (!roundCat && !differs.length)) { delete cfg.teeCategory; return; }
  const played = course.map((h) => ({ num: Number(h.num), nine: h.nine || null }));
  const picks = [{ tee: roundTee, category: null }, { tee: roundTee, category: roundCat }, ...differs.map((w) => ({ tee: w.tee, category: w.cat }))];
  // The catalog is the authority only when this round is on its card (the tee's own row is the catalog's row).
  let cat: (TeeCard | null)[] | null = null;
  if (compcheck && !composed && cfg.courseSource !== "custom" && (cfg.courseId || cfg.courseName)) {
    let r: any = null;
    try { r = await compcheck({ courseId: cfg.courseId || null, name: cfg.courseName || "", where: cfg.courseWhere || "", teeName: roundTee, category: null, picks, played }); } catch { r = null; }
    const base = r && r.found === true && !r.sandbox && !r.needsReview && Array.isArray(r.picked) ? r.picked[0] : null;
    const mine = fromTees(cfg.tees, roundTee, null, course);
    if (base && Array.isArray(base.holes) && sameRows(base.holes, mine ? mine.holes : course)) cat = r.picked;
  }
  // A front / back nine carved out of 18 holes never carries the 18-hole rating and slope.
  const carved = cfg.courseLayout === "front9" || cfg.courseLayout === "back9";
  const fin = (c: TeeCard, src: "catalog" | "round"): PlayerCard => ({ ...c, ...(carved ? { rating: null, slope: null } : {}), src });
  const resolve = (i: number, tee: string, c: string | null): PlayerCard | null => {
    const a = cat ? cat[i] : null;
    if (a && Array.isArray(a.holes) && a.holes.length === course.length) return fin(a, "catalog");
    if (cat) return null; // the catalog knows this course and does not print that tee / category
    const b = fromTees(cfg.tees, tee, c, course);
    return b ? fin(b, "round") : null;
  };
  if (roundCat) {
    const rc = resolve(1, roundTee, roundCat);
    if (rc) { cfg.course = course.map((h, i) => ({ ...h, par: rc.holes[i].par, si: rc.holes[i].si })); cfg.teeCategory = roundCat; if (rc.rating != null) { cfg.rating = rc.rating; cfg.slope = rc.slope; } }
    else { roundCat = null; delete cfg.teeCategory; }
  } else delete cfg.teeCategory;
  const out: Record<string, PlayerCard> = {};
  differs.forEach((w, k) => {
    if (w.tee === roundTee && (w.cat || null) === (roundCat || null)) return; // the round's category was dropped: same card
    const pc = resolve(2 + k, w.tee, w.cat);
    if (!pc || typeof w.p.id !== "string") return;
    out[w.p.id] = pc; if (pc.tee !== roundTee) w.p.tee = pc.tee; if (pc.category) w.p.cat = pc.category;
  });
  if (Object.keys(out).length) cfg.playerCards = out;
}
