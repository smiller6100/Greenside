#!/usr/bin/env node
// From the reader's proposals to a package an administrator can look at: which course, whose card, which tees, what is certain and what a person has to look up.
//
//   node --experimental-strip-types tools/courses/assemble.ts <area folder> <cards folder of card_read.py> <src/courses/auto/wi.json> --checked src/courses/wi.json [--places sites.json]
//
// A value goes into the package only when the reader calls it certain, at one address: layout, tee or golfers, hole. Everything else stays empty and becomes a
// question ("Blue, yards, hole 5: 332 or 336") that opens the scorecard at that place. The package says it was read by software (`by: "reader"`); GS2 takes such a
// card only as an unfinished draft, and a person saves and publishes it. A course that somebody already prepared from its card is not prepared twice: where the
// two readings differ, it is listed.
import { readdirSync, readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs"; import { dirname, join, resolve } from "node:path";
import { clubCard, clubCourses, clubKey, type Ask, type ClubCard } from "../../src/lib/clubCard.ts"; import { labelScope } from "../../src/lib/cardScope.ts"; import { cardLevel } from "../../src/lib/cardLevel.ts";

type Row = { kind: "yards" | "par" | "handicap"; label: string; tee?: string; teeSure?: boolean; who?: string; layout?: string; holes: number[]; values: (string | null)[]; sure: string[]; why: Record<string, string>; out?: number; in?: number; tot?: number; totSure: string[]; notes: string[] };
export type Read = { id: string; status: string; document: string; dated?: string; rows: Row[]; ratings: { tee: string; who: string | null; rating: number; slope: number; sure: string }[]; todo: string[]; map?: any };
export type Place = { id: string; name: string; lat: number; lng: number; holes?: number; geo?: string };

const WHAT = { yards: "yards", par: "par", handicap: "handicap" }, NAME: Record<string, string> = { men: "Men's", women: "Ladies'", all: "", unsaid: "" };
const whole = (v: (string | null)[]) => v.every((x) => x != null);

/** One reading as a card. null and why: there is nothing in it that could be given to a course. */
export function assemble(r: Read, at: Place, x: { town?: string; state?: string; site?: string } = {}): { card: ClubCard & { by: "reader"; certain: [number, number]; ask: Ask[] } | null; why?: string } {
  if (!at.name.trim()) return { card: null, why: "the map gives this course no name" };
  if (!r.rows.length) return { card: null, why: "nothing could be read" };
  const doubt = r.todo.find((t) => /whose card|which course|which nine|sets of holes|is this the card/.test(t)); if (doubt) return { card: null, why: doubt };
  const ask: Ask[] = [], names = [...new Set(r.rows.map((q) => q.layout || ""))]; let sure = 0, all = 0;
  const layouts = names.map((L) => {
    const rows = r.rows.filter((q) => (q.layout || "") === L), n = Math.max(...rows.map((q) => q.holes.length)), full = rows.filter((q) => q.holes.length === n && q.holes[0] === 1), l = L ? { layout: L } : {};
    for (const q of rows) if (!full.includes(q)) ask.push({ ...l, row: q.label, what: WHAT[q.kind], why: `only holes ${q.holes[0]} to ${q.holes.at(-1)} were read` });
    // what is certain, and a question for each box that is not
    const put = (q: Row, who: Partial<Ask>) => q.holes.map((h, i) => { all++; const v = q.values[i]; if (v != null && q.sure[i] === "high" && /^\d+$/.test(v)) { sure++; return v; } ask.push({ ...l, ...who, hole: h, what: WHAT[q.kind], ...(v != null ? { read: v } : {}), why: q.why[String(h)] || "not certain" }); return "0"; }).join(" ");
    const seen = new Set<string>(), tees = full.filter((q) => q.kind === "yards").flatMap((q) => {
      if (!q.tee || q.teeSure === false || seen.has(q.tee.toLowerCase())) { all += q.values.length; ask.push({ ...l, row: q.label || "a row without a name", what: "tee", why: q.tee && seen.has(q.tee.toLowerCase()) ? `there are two rows called ${q.tee}` : "which tee is this?", read: q.values.map((v) => v ?? "?").join(" ") }); return []; }
      seen.add(q.tee.toLowerCase()); const yards = put(q, { tee: q.tee }), printed = Object.fromEntries((["out", "in", "tot"] as const).filter((k) => q[k] != null && q.totSure.includes(k)).map((k) => [n === 9 && k === "out" ? "tot" : k, q[k]]));
      const of = (w: string) => r.ratings.filter((t) => t.sure === "high" && t.tee.toLowerCase() === q.tee!.toLowerCase() && (w === "F" ? t.who === "women" : t.who === "men" || t.who === "all")), m = of("M"), f = of("F");
      return [{ name: q.tee, yards, ...(Object.keys(printed).length ? { printed } : {}), ...(m.length === 1 ? { rating: m[0].rating, slope: m[0].slope } : {}), ...(f.length === 1 ? { ratingW: f[0].rating, slopeW: f[0].slope } : {}) }]; });
    const lines: any[] = [], tn = tees.map((t) => t.name);
    for (const q of full) { if (q.kind === "yards") { if (q.tee && tn.includes(q.tee)) lines.push({ label: q.tee, kind: "yards" }); continue; }
      const same = full.filter((o) => o.kind === q.kind), scope = labelScope(q.label, tn), twin = same.find((o) => o !== q && o.who === "unsaid" && o.values.join() === q.values.join()), word = q.kind === "par" ? "Par" : "Handicap", who = scope.tees.length ? `${scope.tees.join("/")} ${word}` : `${NAME[q.who || ""] ?? ""} ${word}`.trim();
      if (q.who === "unsaid" && !scope.tees.length && same.length > 1 && !(twin && same.length === 2)) { all += q.values.length; ask.push({ ...l, row: q.label || word, what: WHAT[q.kind], why: "the card does not say for whom", read: q.values.map((v) => v ?? "?").join(" ") }); if (q.kind === "par" && same.every((o) => o === q || o.who === "women")) lines.push({ label: word, kind: "par", values: q.values.map(() => "0").join(" ") }); /* it is there, and open: the ladies' par beside it is not everybody's */ continue; }
      if (twin && full.indexOf(twin) < full.indexOf(q)) continue;                                // the same row printed twice
      const v = put(q, { row: who }), zero = v.split(" ").includes("0"); lines.push({ label: who, kind: q.kind, ...(q.kind === "handicap" && zero ? {} : { values: v }), ...(q.kind === "handicap" && zero ? { open: true } : {}) }); }
    for (const t of r.ratings) if (t.sure !== "high") ask.push({ ...l, ...(t.tee ? { tee: t.tee } : {}), what: "rating", read: `${t.rating}/${t.slope}`, why: t.tee ? (t.who ? "not certain" : "the card does not say for whom") : "which tee is this?" });
    return { name: L, lines: lines.filter((q) => !q.open), tees };
  });
  if (layouts.some((l) => !l.tees.length)) return { card: null, why: "no tee can be named with certainty" };
  if (!sure) return { card: null, why: "no value could be read with certainty" };
  // the length drawn on the map against each tee: where the map starts its holes at the front (or back) tees, the person comparing should know it
  const far = names.length > 1 ? [] : ((r.map?.yards || []) as { label: string; of: number; middle: number | null }[]).filter((y) => y.of >= 9 && y.middle).map((y) => ({ tee: r.rows.find((q) => q.label === y.label)?.tee, m: y.middle! })).filter((y) => y.tee), near = [...far].sort((a, b) => Math.abs(a.m - 1) - Math.abs(b.m - 1))[0], most = [...far].sort((a, b) => a.m - b.m)[far.length >> 1];
  const note = near && Math.abs(near.m - 1) < 0.06 && Math.abs(most.m - 1) > 0.1 ? `OpenStreetMap starts its holes at the ${near.tee} tees.` : "";
  return { card: { id: at.id.replace(/^osm_/, ""), name: at.name, ...(x.town ? { town: x.town } : {}), ...(x.state ? { state: x.state } : {}), lat: at.lat, lng: at.lng, url: r.document, kind: "read by software from the club's own document", ...(r.dated && r.dated !== "no date" ? { dated: r.dated } : {}), ...(at.geo ? { map: at.geo, mapHoles: at.holes } : {}), ...(note ? { note } : {}), ...(layouts.length > 1 ? { separate: true } : {}), layouts, by: "reader", certain: [sure, all], ask } as any };
}

/** What a reading and a card somebody checked say differently, value by value at the same address. */
export function against(card: ClubCard, checked: ClubCard): string[] {
  const flat = (c: ClubCard) => new Map(clubCourses(c).flatMap((x) => (clubCard(x) as any).card.tees.flatMap((t: any) => t.holes.flatMap((h: any) => (["par", "si", "yards"] as const).filter((f) => h[f] && !h.alt?.[f]).map((f) => [`${x.course || ""}|${t.name.toLowerCase()}|${h.nine || ""}|${h.num}|${f}`, h[f]] as [string, number])))));
  const a = flat(card), b = flat(checked), alt = new Set(clubCourses(checked).flatMap((x) => (clubCard(x) as any).card.tees.flatMap((t: any) => t.holes.flatMap((h: any) => Object.keys(h.alt || {}).map((f) => `${x.course || ""}|${t.name.toLowerCase()}|${h.nine || ""}|${h.num}|${f}`)))));
  return [...a].filter(([k, v]) => b.has(k) && !alt.has(k) && b.get(k) !== v).map(([k, v]) => { const [l, t, n, h, f] = k.split("|"); return `${[l, n, t].filter(Boolean).join(" ")} hole ${h} ${f}: read ${v}, checked ${b.get(k)}`; });
}

function main() {
  const a = process.argv.slice(2), opt = (n: string) => { const i = a.indexOf(n); return i < 0 ? null : a[i + 1]; }, [area, cards, out] = a, json = (f: string) => JSON.parse(readFileSync(resolve(f), "utf8"));
  if (!out) { console.error("usage: assemble.ts <area folder> <cards folder> <out.json> [--checked file] [--places file]"); process.exit(2); }
  const s = json(join(area, "survey.json")), rows = new Map<string, Place>(s.rows.map((r: any) => [r.id, r])), checked: ClubCard[] = opt("--checked") && existsSync(opt("--checked")!) ? json(opt("--checked")!) : [], place = opt("--places") ? json(opt("--places")!) : {}, state = String(s.area).split("-").at(-1), made: any[] = [], no: string[] = [], differ: string[] = [];
  for (const f of readdirSync(resolve(cards)).filter((n) => /^osm_[wr]\d+\.json$/.test(n)).sort()) {
    const r: Read = json(join(cards, f)), at = rows.get(r.id); if (!at) continue; const p = place[r.id], was = checked.find((c) => `osm_${c.id}` === r.id), { card, why } = assemble(r, { ...at, name: at.name || p?.name || "" }, { town: p?.place?.town, state });
    if (!card) { if (!was) no.push(`${at.name || r.id}: ${why}`); continue; }
    if (was) { const d = against(card, was); if (d.length) differ.push(`${was.name}: ${d.join("; ")}`); continue; }
    try { for (const c of clubCourses(card)) clubKey(c), clubCard(c); } catch (e) { no.push(`${at.name}: ${String(e).slice(0, 120)}`); continue; }
    made.push(card);
  }
  mkdirSync(dirname(resolve(out)), { recursive: true }); writeFileSync(resolve(out), "[\n" + made.map((c) => JSON.stringify(c)).join(",\n") + "\n]\n");
  const lv = made.flatMap((c) => clubCourses(c).map((x) => cardLevel((clubCard(x) as any).card).level)), n = (w: string) => lv.filter((x) => x === w).length;
  console.log(`${made.length} courses assembled (${n("complete")} whole, ${n("usable")} can be scored, ${n("attention")} need a par), ${made.reduce((t, c) => t + c.certain[0], 0)} of ${made.reduce((t, c) => t + c.certain[1], 0)} values certain, ${made.reduce((t, c) => t + c.ask.length, 0)} questions`);
  if (no.length) console.log(`not assembled (${no.length}):\n  ${no.join("\n  ")}`); if (differ.length) console.log(`differ from the checked card (${differ.length}):\n  ${differ.join("\n  ")}`);
}
if (process.argv[1] && import.meta.url === new URL(`file://${resolve(process.argv[1])}`).href) main();
