// OWNER-3 — fairway result, backward-compatible extension of the per-hole stat cell.
//
// Stored schema (unchanged keys, one additive key):
//   cell.fir    : boolean            — true = fairway hit, false = fairway missed (every existing reader keeps
//                                      working: FW% counts fir === true / fir === false on par 4+ only)
//   cell.fwMiss : "L" | "R"          — NEW, optional: which side a miss went. Only ever present with fir === false.
// A missing fir is UNKNOWN (never counted). Old cells ({ fir: false } with no fwMiss) read as "miss" (side
// unknown) — nothing is rewritten.
//
// Wire value for the existing "fir" stat op (GolfRound + CupEvent): true | false | "L" | "R" | null.
//   true → hit (clears fwMiss) · false → miss, side unknown (clears fwMiss) · "L"/"R" → fir=false + fwMiss
//   null → unknown (clears both). One op per choice, so a hit/miss and its side can never disagree.
export type FairwayVal = "hit" | "left" | "right" | "miss" | null;
export type FirWire = boolean | "L" | "R" | null;

export function fairwayOf(cell: any): FairwayVal {
  if (!cell) return null;
  const f = cell.fir;
  if (f === true) return "hit";
  if (f === "L") return "left";          // tolerate an optimistic echo of the wire value
  if (f === "R") return "right";
  if (f === false) return cell.fwMiss === "L" ? "left" : cell.fwMiss === "R" ? "right" : "miss";
  return null;
}

export function firWire(v: FairwayVal): FirWire {
  return v === "hit" ? true : v === "left" ? "L" : v === "right" ? "R" : v === "miss" ? false : null;
}

export const validFirWire = (v: unknown): v is FirWire => v === null || v === true || v === false || v === "L" || v === "R";

// Apply a wire value to a cell IN PLACE (server + optimistic client share this exact rule).
export function applyFirWire(cell: any, v: FirWire): void {
  if (v === null) { delete cell.fir; delete cell.fwMiss; return; }
  if (v === true) { cell.fir = true; delete cell.fwMiss; return; }
  cell.fir = false;
  if (v === "L" || v === "R") cell.fwMiss = v; else delete cell.fwMiss;
}

export const fairwayLabel = (v: FairwayVal): string =>
  v === "hit" ? "Hit" : v === "left" ? "Missed left" : v === "right" ? "Missed right" : v === "miss" ? "Missed" : "Not recorded";
