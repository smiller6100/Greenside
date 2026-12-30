// Prepared courses (src/courses/<state>.json): what adding one would do to GS2, decided from what GS2 holds now. PURE: nothing here reads or writes.
// The Course Catalog (CourseCatalog.ts, /coursepackage) asks for this decision before it shows a course and again before it writes it.
//
//   add       GS2 does not have it                         card      GS2 has it without a whole scorecard of its own: the club's card completes it
//   done      it already holds this card                   kept      its scorecard was verified by a person: never written over
//   differs   it holds another whole card: a person        look      a course that may be the same one is close by: a person says so first
//             chooses                                      archived  an administrator took it away                held   the card itself has an open question
import { validateCard, type CardIssue } from "./cardValidate";
import { clubCard, clubKey, type ClubCard } from "../src/lib/clubCard";
import { cardLevel } from "../src/lib/cardLevel";
import { kmApart } from "../src/lib/courseAlias";

export type PackAct = "add" | "card" | "done" | "kept" | "differs" | "look" | "archived" | "held";
export type HaveCourse = { id: string; name: string; where: string; lat: number | null; lng: number | null; holes: any[]; tees: any[]; defaultTee: string | null; verified: boolean; provenance: string | null; archived: boolean; draft: boolean; version: number; plays: number; maps: number; mapVerified: boolean; osm?: string | null; listing?: string | null };
export type PackPlan = { key: string; act: PackAct; name: string; say: string; id?: string; near?: { id: string; name: string }; diff?: string[]; keepsMap?: boolean; /** its card has a question golfers cannot answer for the whole course: it goes in as a draft */ waits?: boolean; level: string; missing: string[] };

const flat = (s: unknown) => String(s ?? "").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
const COMMON = new Set(["golf", "course", "courses", "club", "country", "the", "at", "of", "and", "park", "resort", "links", "municipal", "county", "hills", "public", "north", "south", "east", "west"]);
const own = (s: string) => s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2 && !COMMON.has(w));
const at = (h: any) => `${h?.nine || ""}#${h?.num}`;

/** What a stored card says against the club's: values that contradict it, and whether the club's card has more. */
export function cardDiff(have: { holes: any[]; tees: any[] }, club: { holes: any[]; tees: any[] }): { against: string[]; more: boolean } {
  const against: string[] = []; let more = false; const one = (t: string, a: any, b: any) => { for (const [f, w] of [["par", "par"], ["si", "index"], ["yards", "yards"]] as const) { const x = Number(a?.[f]) || 0, y = Number(b?.[f]) || 0; if (x && y && x !== y) against.push(`${t ? `${t}, ` : ""}hole ${b.nine ? `${b.nine} ` : ""}${b.num}: ${w} ${x}, the club's card has ${y}`); else if (!x && y) more = true; } };
  if (!have.tees.length) { if (have.holes.length) { for (const h of club.holes) one("", have.holes.find((x) => at(x) === at(h)) || (!h.nine && have.holes.find((x) => Number(x.num) === Number(h.num))), h); if (have.holes.length !== club.holes.length) against.push(`${have.holes.length} holes, the club's card has ${club.holes.length}`); } more = true; return { against, more }; }
  for (const t of club.tees) { const m = have.tees.find((x) => flat(x.name) === flat(t.name)); if (!m) { more = true; continue; } for (const h of t.holes) one(t.name, (m.holes || []).find((x: any) => at(x) === at(h)), h); for (const f of ["rating", "slope"]) { const x = m[f], y = t[f]; if (x != null && y != null && x !== y) against.push(`${t.name}: ${f} ${x}, the club's card has ${y}`); else if (x == null && y != null) more = true; } if (JSON.stringify([t.pairs, t.twice, t.printed]) !== JSON.stringify([m.pairs, m.twice, m.printed]) || t.holes.some((h: any) => (h.byCat || h.alt) && JSON.stringify([h.byCat, h.alt]) !== JSON.stringify((({ byCat, alt }) => [byCat, alt])((m.holes || []).find((x: any) => at(x) === at(h)) || {})))) more = true; }
  for (const t of have.tees) if (!club.tees.some((x) => flat(x.name) === flat(t.name))) against.push(`${t.name} is not on the club's card`);
  return { against, more };
}
const WORDS: Record<string, string> = { "si-duplicate": "a stroke index is printed twice", "si-missing": "a stroke index is missing", "par-missing": "a par is missing", "yards-missing": "a yardage is missing" };
export function planCourse(c: ClubCard, have: HaveCourse[]): PackPlan & { card: ReturnType<typeof clubCard>["card"] } {
  const { card, open } = clubCard(c), key = clubKey(c), lvl = cardLevel(card), iss: CardIssue[] = validateCard(card, { complete: true }).filter((i) => i.code !== "par-choice"), where = { lat: Number(c.lat), lng: Number(c.lng) }, base = { key, name: c.name, level: lvl.level, missing: lvl.missing, ...(lvl.level === "attention" ? { waits: true } : {}), card };
  const km = (x: HaveCourse) => (x.lat == null || x.lng == null ? null : kmApart({ lat: x.lat, lng: x.lng }, where) ?? null);
  const it = (!c.course && have.find((x) => x.osm === c.id)) || (c.listing && have.find((x) => x.listing === c.listing)) || have.find((x) => flat(x.name) === flat(c.name) && (km(x) ?? 99) < 3);
  if (it) { const b = { ...base, id: it.id, keepsMap: it.maps > 0 }, d = cardDiff(it, card);
    if (it.archived) return { ...b, act: "archived", say: "It was archived. Restore it first." };
    if (!d.against.length && !d.more) return { ...b, act: "done", say: it.draft ? "In GS2, not published." : "In GS2 with this scorecard." };
    if (it.verified) return { ...b, act: "kept", say: "Its verified scorecard stays.", diff: d.against.slice(0, 8) };
    if (c.hold || iss.length || open.length) return { ...b, act: "held", say: c.hold || held(iss, open) };
    const whole = ["complete", "usable"].includes(cardLevel({ holes: it.holes, tees: it.tees }).level) && it.provenance !== "osm";
    if (whole && d.against.length) return { ...b, act: "differs", say: `In GS2 with another scorecard: ${d.against.length} value${d.against.length > 1 ? "s" : ""} differ${d.against.length > 1 ? "" : "s"}.`, diff: d.against.slice(0, 8) };
    return { ...b, act: "card", say: it.holes.length ? "In GS2. The club's scorecard completes it." : "In GS2 without a scorecard.", diff: d.against.slice(0, 8) }; }
  const mine = own(c.name), close = have.filter((x) => !x.archived && (!c.course || x.osm !== c.id)).map((x) => ({ x, d: km(x) })).filter(({ x, d }) => (c.course && flat(x.name).startsWith(flat(c.name.split(" \u2014 ")[0])) && flat(x.name) !== flat(c.name.split(" \u2014 ")[0]) ? false : d == null ? flat(x.name) === flat(c.name) : d < 0.6 || (d < 8 && own(x.name).some((w) => mine.includes(w))))).sort((a, b) => (a.d ?? 0) - (b.d ?? 0))[0];
  if (c.hold || iss.length || open.length) return { ...base, act: "held", say: c.hold || held(iss, open) };
  if (close) return { ...base, act: "look", near: { id: close.x.id, name: close.x.name }, say: `${close.x.name} is ${close.d == null ? "in GS2 without a place" : close.d < 0.6 ? "at the same place" : `${close.d.toFixed(1)} km away`}. Is it the same course?` };
  return { ...base, act: "add", say: lvl.level === "attention" ? `Not in GS2. ${lvl.missing[0]}` : "Not in GS2." };
}
const held = (iss: CardIssue[], open: string[]) => (open.length ? "A row of the scorecard has no tee of its own yet." : `The scorecard cannot be stored: ${WORDS[iss[0].code] || iss[0].code}${iss[0].hole ? ` on hole ${iss[0].hole}` : ""}.`);
/** Names one version of a prepared card, so that the same one is never written twice. */
export function cardMark(card: any): string { let h = 5381; const s = JSON.stringify(card); for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0; return h.toString(36); }
