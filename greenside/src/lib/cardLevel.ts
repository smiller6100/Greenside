// P13 — ONE plain answer to "is this scorecard good enough?", used by the course list, the dashboard and the scorecard
// page, so they can never disagree and nothing is called complete that is not:
//   verified   a person confirmed the card (and nothing on it is in doubt)
//   complete   par, stroke index and every tee's yardage are all there and nothing looks wrong; not confirmed by a person
//   usable     golfers can score on it (every par is there and plausible), but something is missing: `missing` says what
//   attention  a par is missing or looks wrong, or the card has no usable hole list: `missing` says what to fix
// Nothing here changes a card, and a missing stroke index or yardage is only ever reported, never worked out.
export type CardLevel = "verified" | "complete" | "usable" | "attention";
export type CardLevelInput = { holes?: any[] | null; tees?: any[] | null; verified?: boolean; status?: string | null; doubt?: number[] | null; scan?: number };
export const CARD_LEVEL_LABEL: Record<CardLevel, string> = { verified: "Verified", complete: "Complete", usable: "Usable", attention: "Needs attention" };

const list = (a: number[]) => `hole${a.length > 1 ? "s" : ""} ${a.slice(0, 6).join(", ")}${a.length > 6 ? ` and ${a.length - 6} more` : ""}`;
const okPar = (p: any) => Number.isInteger(Number(p)) && Number(p) >= 3 && Number(p) <= 6;

/** Stroke index: every hole has one and none repeats (per nine on a multi-nine card). */
export function siState(holes: any[]): "ok" | "missing" | "repeated" {
  if (!holes.length || holes.some((h) => !(Number(h?.si) >= 1 && Number(h?.si) <= 18))) return "missing";
  const nines = [...new Set(holes.map((h) => String(h?.nine || "")))];
  const groups = holes.length > 18 && nines.length > 1 ? nines.map((n) => holes.filter((h) => String(h?.nine || "") === n)) : [holes];
  return groups.some((g) => new Set(g.map((h) => Number(h.si))).size !== g.length) ? "repeated" : "ok";
}

export function cardLevel(c: CardLevelInput): { level: CardLevel; missing: string[] } {
  const holes = Array.isArray(c.holes) ? c.holes : [], tees = Array.isArray(c.tees) ? c.tees : [];
  const bad: string[] = [], gaps: string[] = [];
  if (!holes.length) return { level: "attention", missing: ["There is no scorecard yet."] };
  if (![9, 18, 27, 36].includes(holes.length)) bad.push(`The scorecard has ${holes.length} holes.`);
  const noPar = holes.filter((h) => !okPar(h?.par)).map((h) => Number(h?.num));
  if (noPar.length) bad.push(`Par is missing on ${list(noPar)}.`);
  const doubt = (c.doubt || []).filter((n) => !noPar.includes(n));
  if (doubt.length === holes.length) bad.push("Every hole is par 4: the real pars are missing.");
  else if (doubt.length) bad.push(`Par looks wrong on ${list(doubt)}.`);
  else if ((c.status === "review" || c.status === "invalid") && !bad.length) bad.push("The scorecard does not add up. Check it against the printed card.");
  if (Number(c.scan) > 0 && !bad.length) bad.push("A scanned scorecard disagrees with this one.");
  const si = siState(holes);
  if (si !== "ok") gaps.push(si === "missing" ? "Some stroke indexes are missing: handicap strokes cannot be placed on those holes." : "A stroke index is used twice.");
  if (!tees.length && holes.some((h) => !(Number(h?.yards) > 0))) gaps.push("No yardages.");
  for (const t of tees) { const th = Array.isArray(t?.holes) ? t.holes : []; const n = holes.filter((h) => !th.some((x: any) => Number(x?.num) === Number(h.num) && String(x?.nine || "") === String(h.nine || "") && Number(x?.yards) > 0)).length; if (n) gaps.push(`${t?.name || "A tee"}: ${n === holes.length ? "no yardages" : `yardage missing on ${n} hole${n > 1 ? "s" : ""}`}.`); }
  if (bad.length) return { level: "attention", missing: [...bad, ...gaps] };
  return { level: gaps.length ? "usable" : c.verified ? "verified" : "complete", missing: gaps };
}
