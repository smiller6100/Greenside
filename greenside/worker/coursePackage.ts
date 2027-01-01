// Prepared courses (src/courses/<state>.json): what adding one would do to GS2, decided from what GS2 holds now. PURE: nothing here reads or writes.
// The Course Catalog (CourseCatalog.ts, /coursepackage) asks for this decision before it shows a course and again before it writes it.
//
//   add       GS2 does not have it                         card      GS2 has it, and nothing contradicts: only what is MISSING is filled in
//   done      it already holds all of this card            kept      its scorecard was verified by a person: never written over
//   differs   something it holds says otherwise: every     look      a course that may be the same one: a person says so first
//             difference is shown and a person chooses     clash     its names and numbers lead to different records: reconciliation settles it
//   check     software read it and nobody compared it with the club's card yet: it can only go in as an unfinished scorecard, for a person to save
//   working   somebody has an unfinished scorecard there   archived  an administrator took it away                held   the card itself has an open question
//
// MISSING is not CONTRADICTORY. A value GS2 does not have is filled; a value it has is never replaced without a person who saw both; a value the club's
// card does not print (a rating somebody added) stays. That goes for pars, stroke indexes, yardages, a women's row, both values of a box that prints two,
// ratings (of the tee, of two nines, of nine holes played twice) and printed totals alike.
import { validateCard, type CardIssue } from "./cardValidate";
import { clubCard, clubKey, type Ask, type ClubCard } from "../src/lib/clubCard";
import { cardLevel } from "../src/lib/cardLevel";
import { kmApart } from "../src/lib/courseAlias";

export type PackAct = "add" | "card" | "done" | "kept" | "differs" | "look" | "clash" | "working" | "archived" | "held" | "check";
/** One value GS2 has and the club's card contradicts. */
export type Diff = { tee: string; what: string; hole?: string; have: string; club: string };
export type HaveCourse = { id: string; name: string; where: string; lat: number | null; lng: number | null; holes: any[]; tees: any[]; defaultTee: string | null; unit?: string | null; verified: boolean; provenance: string | null; archived: boolean; draft: boolean; version: number; plays: number; maps: number;
  /** every number it is known by, its merged records' included: "osm:w123", "gca:456"; and "pkg:<key>" once a prepared card was written to it */ ids: string[]; /** an administrator's unfinished scorecard */ unfinished?: { by: string; at: number; from?: string } | null };
export type PackPlan = { key: string; act: PackAct; name: string; say: string; id?: string; near?: { id: string; name: string }; records?: { id: string; name: string }[]; why?: string; diff?: Diff[]; adds?: string[]; keepsMap?: boolean; /** its card has a question golfers cannot answer for the whole course: it goes in as a draft */ waits?: boolean; level: string; missing: string[] };

const flat = (s: unknown) => String(s ?? "").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
const COMMON = new Set(["golf", "course", "courses", "club", "country", "the", "at", "of", "and", "park", "resort", "links", "municipal", "county", "hills", "public", "north", "south", "east", "west"]);
const own = (s: string) => s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2 && !COMMON.has(w));
const at = (h: any) => `${h?.nine || ""}#${Number(h?.num)}`, lab = (h: any) => `${h?.nine ? `${h.nine} ` : ""}${h?.num}`;
const has = (v: any) => v != null && v !== "" && v !== 0, js = JSON.stringify, txt = (v: any) => (Array.isArray(v) ? v.join(" or ") : typeof v === "object" ? js(v) : String(v));
const NAMES: Record<string, string> = { par: "par", si: "stroke index", yards: "yards", rating: "rating", slope: "slope", printed: "printed total", F: "women's", M: "men's", twice: "played twice", out: "out", in: "in", tot: "total" };

/** GS2's card and the club's laid together. `against`: what contradicts, all of it. `adds`: what GS2 lacks. `card`: GS2's own values with the gaps filled, and, where
 *  something contradicts, the club's value: so with nothing in `against` nothing GS2 has is changed. */
export function mergeCard(have: { holes: any[]; tees: any[]; defaultTee?: string | null; unit?: string | null }, club: { holes: any[]; tees: any[]; defaultTee: string }): { against: Diff[]; adds: string[]; card: { holes: any[]; tees: any[]; defaultTee: string } } {
  const against: Diff[] = [], got = new Map<string, number>(), add = (tee: string, what: string) => { const k = `${tee}\u0000${what}`; got.set(k, (got.get(k) || 0) + 1); };
  if (!have.holes.length && !have.tees.length) return { against, adds: ["The whole scorecard"], card: club };
  const metres = have.unit === "m"; if (metres) against.push({ tee: "", what: "unit", have: "metres", club: "yards" });
  // a card without tees: its one row is the tee whose yardages it repeats most
  let mine: any[] = have.tees; if (!mine.length) { const near = [...club.tees].map((t) => ({ t, n: t.holes.filter((h: any) => have.holes.some((x) => Number(x.num) === Number(h.num) && (!x.nine || x.nine === h.nine) && has(x.yards) && Number(x.yards) === Number(h.yards))).length })).sort((a, b) => b.n - a.n)[0]; mine = [{ name: near?.n ? near.t.name : club.defaultTee, holes: have.holes }]; }
  const keys = new Set(club.holes.map(at)), nums = new Set(club.holes.map((h) => Number(h.num))), loose = nums.size === club.holes.length && have.holes.every((h) => !h.nine), key = (h: any) => (loose ? `#${Number(h.num)}` : at(h)), all: any[] = have.holes.length ? have.holes : mine[0]?.holes || [];
  if (all.length !== club.holes.length || (!loose && all.some((h) => !keys.has(at(h))))) against.push({ tee: "", what: "holes", have: String(all.length), club: String(club.holes.length) });
  // one value: x with both printed values ax, against y with ay
  const val = (tee: string, what: string, hole: string | undefined, x: any, ax: any, y: any, ay: any): { v: any; alt?: any } => {
    const p = (Array.isArray(ax) && ax.length > 1 ? ax : null), q = (Array.isArray(ay) && ay.length > 1 ? ay : null), no = () => { against.push({ tee, what, ...(hole ? { hole } : {}), have: p && !has(x) ? txt(p) : txt(x), club: q ? txt(q) : txt(y) }); return { v: y, alt: q }; };
    if (!has(x) && !p) { if (has(y) || q) add(tee, what); return { v: has(y) ? y : null, alt: q }; }
    if (!has(y) && !q) return { v: x, alt: p };
    if (p && q) return js(p) === js(q) ? { v: has(x) ? x : y, alt: p } : no();
    if (q) { if (!q.includes(x)) return no(); add(tee, `${what}, the other printed value`); return { v: x, alt: q }; } // GS2 has one of the two the card prints: that answer stays
    if (p) return !has(x) || x !== y ? no() : { v: x, alt: p };
    return x === y ? { v: x } : no(); };
  // everything that belongs to a tee as a whole, or to one group of golfers: compared leaf by leaf, whatever is only in GS2 stays
  const deep = (tee: string, path: string[], hole: string | undefined, a: any, b: any): any => { const what = path.map((k) => NAMES[k] || k).join(" ");
    if (b == null || b === "") return a; if (a == null || a === "") { if (typeof b !== "object" || Object.keys(b).length) add(tee, what); return b; }
    if (typeof a === "object" && typeof b === "object" && !Array.isArray(a) && !Array.isArray(b)) { const o: any = { ...a }; for (const k of Object.keys(b)) o[k] = deep(tee, [...path, k], hole, a[k], b[k]); return o; }
    if (js(a) === js(b)) return a; against.push({ tee, what, ...(hole ? { hole } : {}), have: txt(a), club: txt(b) }); return b; };
  const row = new Map(have.holes.map((h) => [key(h), h])), pk = (l: any[]) => [...l].map(String).sort().join(" + ");
  const tees = club.tees.map((t) => { const m = mine.find((x) => flat(x.name) === flat(t.name)); if (!m) { add("", t.name); return t; } const mh = new Map((m.holes || []).map((h: any) => [key(h), h]));
    const holes = t.holes.map((c: any) => { const x: any = mh.get(key(c)) || {}, r: any = row.get(key(c)) || {}, L = lab(c), par = val(t.name, "par", L, has(x.par) || x.alt?.par ? x.par : r.par, x.alt?.par ?? (has(x.par) ? null : r.alt?.par), c.par, c.alt?.par), si = val(t.name, "stroke index", L, has(x.si) ? x.si : r.si, null, c.si, null), yd = metres ? { v: c.yards, alt: c.alt?.yards } : val(t.name, "yards", L, x.yards, x.alt?.yards, c.yards, c.alt?.yards), cat = deep(t.name, [], L, x.byCat, c.byCat);
      const { alt: _a, byCat: _b, ...rest } = x, alt = { ...(par.alt ? { par: par.alt } : {}), ...(yd.alt ? { yards: yd.alt } : {}) };
      return { ...rest, num: c.num, ...(c.nine ? { nine: c.nine } : {}), par: par.v ?? null, si: si.v ?? null, yards: yd.v ?? null, ...(cat ? { byCat: cat } : {}), ...(Object.keys(alt).length ? { alt } : {}) }; });
    const out: any = { ...m, name: m.name ?? t.name, holes }; delete out.unit;
    for (const f of ["rating", "slope", "ratings", "twice", "printed"]) { const v = deep(t.name, f === "ratings" ? [] : [f], undefined, m[f], t[f]); if (v != null) out[f] = v; }
    const pairs = [...(m.pairs || [])]; for (const q of t.pairs || []) { const i = pairs.findIndex((x: any) => pk(x.nines) === pk(q.nines)), { nines, ...b } = q; if (i < 0) { add(t.name, `${nines.join(" + ")} rating`); pairs.push(q); } else { const { nines: n0, ...a } = pairs[i]; pairs[i] = { nines: n0, ...deep(t.name, [nines.join(" + ")], undefined, a, b) }; } } if (pairs.length) out.pairs = pairs;
    if (holes.every((h: any) => h.yards)) out.total = holes.reduce((s: number, h: any) => s + h.yards, 0); else delete out.total; return out; });
  for (const m of mine) if (!club.tees.some((t) => flat(t.name) === flat(m.name))) against.push({ tee: String(m.name), what: "tee", have: "in GS2", club: "not on the club's card" });
  const keep = tees.find((t) => flat(t.name) === flat(have.defaultTee || (have.tees.length ? "" : mine[0].name))) || tees.find((t) => t.name === club.defaultTee) || tees[0];
  // the course's own row, where it says something else than the tee it opens on
  if (have.tees.length) for (const h of keep.holes) { const r: any = row.get(key(h)); for (const [f, w] of [["par", "par"], ["si", "stroke index"]] as const) if (r && has(r[f]) && r[f] !== h[f] && !against.some((d) => d.what === w && d.hole === lab(h) && flat(d.tee) === flat(keep.name))) against.push({ tee: "Course", what: w, hole: lab(h), have: txt(r[f]), club: txt(h[f] ?? h.alt?.[f] ?? "open") }); }
  const by = new Map<string, string[]>(); for (const [k, n] of got) { const [tee, what] = k.split("\u0000"); by.set(tee, [...(by.get(tee) || []), n > 1 && n < club.holes.length ? `${what} on ${n} holes` : what]); }
  return { against, adds: [...by].map(([tee, l]) => (tee ? `${tee}: ${l.join(", ")}` : `Tees: ${l.join(", ")}`)), card: { holes: keep.holes.map(({ byCat: _c, ...h }: any) => ({ ...h })), tees, defaultTee: keep.name } };
}

const WORDS: Record<string, string> = { "si-duplicate": "a stroke index is printed twice", "si-missing": "a stroke index is missing", "par-missing": "a par is missing", "yards-missing": "a yardage is missing" };
/** `same`: the record a person has said is this course, where names and numbers alone did not settle it. */
export function planCourse(c: ClubCard, have: HaveCourse[], same?: string | null): PackPlan & { card: ReturnType<typeof clubCard>["card"]; version?: number; mark: string } {
  const { card, open } = clubCard(c), key = clubKey(c), iss: CardIssue[] = validateCard(card, { complete: true }).filter((i) => i.code !== "par-choice"), where = { lat: Number(c.lat), lng: Number(c.lng) };
  const lv = (x: typeof card) => { const l = cardLevel(x); return { level: l.level, missing: l.missing, ...(l.level === "attention" ? { waits: true } : {}) }; }, base = { key, name: c.name, ...lv(card), card };
  const km = (x: HaveCourse) => (x.lat == null || x.lng == null ? null : kmApart({ lat: x.lat, lng: x.lng }, where) ?? null);
  // EVERY way this course can be known is followed before any of them is believed
  const ids = [...(c.course ? [] : [`osm:${c.id}`]), ...(c.listing ? [`gca:${c.listing}`] : [])], mineBy = `pkg:${key}`, byId = have.filter((x) => x.ids.includes(mineBy) || x.ids.some((i) => ids.includes(i))), named = have.filter((x) => flat(x.name) === flat(c.name) && (km(x) ?? 99) < 3), all = [...new Map([...byId, ...named].map((x) => [x.id, x])).values()], live = all.filter((x) => !x.archived), hits = live.length ? live : byId.length ? byId : named.slice(0, 1); // (one an administrator took away does not stand against one that is there)
  const seal = (p: any, x?: HaveCourse | null) => ({ ...p, ...(x ? { version: x.version } : {}), mark: mark([key, p.act, p.near?.id, p.records?.map((r: any) => r.id), x || null, p.card]) }), brief = (x: HaveCourse) => ({ id: x.id, name: x.name });
  if (hits.length > 1) return seal({ ...base, act: "clash", records: hits.map(brief), why: "records", say: `${hits.length} courses in GS2 answer to it: ${hits.map((x) => x.name).join(", ")}. Settle which one it is first.` });
  const said = same ? have.find((x) => x.id === same) || null : null; if (said && hits.length && hits[0].id !== said.id) return seal({ ...base, act: "clash", records: [hits[0], said].map(brief), why: "records", say: `${hits[0].name} already answers to it. Settle which one it is first.` });
  const it = hits[0] || said;
  if (it) { // the record found by one of its numbers or its name, but tied to another number of the same kind
    const other = ids.find((i) => !it.ids.includes(i) && it.ids.some((o) => o.split(":")[0] === i.split(":")[0]));
    if (other && !said && !it.archived && !it.ids.includes(mineBy)) return seal({ ...base, act: "look", why: "other-id", near: brief(it), say: `${it.name} in GS2 is tied to another ${other.startsWith("osm") ? "outline on the map" : "listing"}. Is it the same course?` }, it);
    const m = mergeCard(it, card), d = m.against, fine = !d.length && !m.adds.length, b = { ...base, waits: undefined, ...lv(m.card), card: m.card, id: it.id, keepsMap: it.maps > 0 }, bad = d.length ? iss : validateCard(m.card, { complete: true }).filter((i) => i.code !== "par-choice"), n = d.length;
    if (it.archived) return seal({ ...b, act: "archived", say: "It was archived. Restore it first." }, it);
    if (fine) return seal({ ...b, act: "done", say: it.draft ? "In GS2, not published." : "In GS2 with this scorecard." }, it);
    if (it.verified) return seal({ ...b, act: "kept", say: "Its verified scorecard stays.", diff: d, adds: m.adds }, it);
    if (it.unfinished && c.by === "reader" && it.unfinished.from === c.url.slice(0, 200)) return seal({ ...b, act: "working", say: "Its scorecard waits to be compared with the club's own.", diff: d }, it);
    if (it.unfinished) return seal({ ...b, act: "working", say: "Somebody has an unfinished scorecard there. Save or discard it first.", diff: d }, it);
    if (c.by === "reader") return seal({ ...b, waits: true, act: c.hold ? "held" : "check", say: c.hold || readBy(c), diff: d, adds: m.adds }, it);
    if (c.hold || bad.length || open.length) return seal({ ...b, act: "held", say: c.hold || held(bad, open), diff: d }, it);
    if (n) return seal({ ...b, act: "differs", say: `In GS2 with another scorecard: ${n} value${n > 1 ? "s" : ""} differ${n > 1 ? "" : "s"}.`, diff: d, adds: m.adds }, it);
    return seal({ ...b, act: "card", say: it.holes.length ? "In GS2. The club's scorecard fills in what is missing." : "In GS2 without a scorecard.", adds: m.adds }, it); }
  const mineW = own(c.name), close = have.filter((x) => !x.archived).map((x) => ({ x, d: km(x) })).filter(({ x, d }) => (c.course && flat(x.name).startsWith(flat(c.name.split(" \u2014 ")[0])) && flat(x.name) !== flat(c.name.split(" \u2014 ")[0]) ? false : d == null ? flat(x.name) === flat(c.name) : d < 0.6 || (d < 8 && own(x.name).some((w) => mineW.includes(w))))).sort((a, b) => (a.d ?? 0) - (b.d ?? 0))[0];
  if (c.by === "reader" && !c.hold) return close ? seal({ ...base, waits: true, act: "look", why: "near", near: brief(close.x), say: nearBy(close) }, close.x) : seal({ ...base, waits: true, act: "check", say: readBy(c) });
  if (c.hold || iss.length || open.length) return seal({ ...base, act: "held", say: c.hold || held(iss, open) });
  if (close) return seal({ ...base, act: "look", why: "near", near: brief(close.x), say: nearBy(close) }, close.x);
  return seal({ ...base, act: "add", say: base.waits ? `Not in GS2. ${base.missing[0]}` : "Not in GS2." });
}
const nearBy = (c: { x: HaveCourse; d: number | null }) => `${c.x.name} is ${c.d == null ? "in GS2 without a place" : c.d < 0.6 ? "at the same place" : `${c.d.toFixed(1)} km away`}. Is it the same course?`;
const readBy = (c: ClubCard) => { const n = c.ask?.length || 0; return `Read by software${n ? `, ${n} question${n > 1 ? "s" : ""}` : ""}. Compare it with the club's card.`; };
const held = (iss: CardIssue[], open: string[]) => (open.length ? "A row of the scorecard has no tee of its own yet." : `The scorecard cannot be stored: ${WORDS[iss[0].code] || iss[0].code}${iss[0].hole ? ` on hole ${iss[0].hole}` : ""}.`);
/** The questions of a reader, as they are kept beside an unfinished scorecard: only these fields, each short, at most 300. */
export function asked(l: unknown): Ask[] {
  const t = (v: any, n: number) => (typeof v === "string" && v ? v.slice(0, n) : undefined);
  return (Array.isArray(l) ? l : []).slice(0, 300).flatMap((a: any) => { const what = t(a?.what, 12); if (!what) return []; const o: any = { layout: t(a.layout, 40), tee: t(a.tee, 40), row: t(a.row, 60), hole: Number.isInteger(a.hole) && a.hole > 0 && a.hole <= 36 ? a.hole : undefined, what, read: t(a.read, 120), why: t(a.why, 120) }; for (const k of Object.keys(o)) if (o[k] === undefined) delete o[k]; return [o]; });
}
/** Names one exact state of anything that can be written down (cyrb53): a prepared card, or everything a person was shown before they agreed. */
export function mark(v: any): string { const s = JSON.stringify(v); let a = 0xdeadbeef, b = 0x41c6ce57; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); } a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909); b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909); return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36); }
