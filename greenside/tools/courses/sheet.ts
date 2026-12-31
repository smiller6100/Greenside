// The prepared scorecards as tables a person can read beside the club's own card: one file per batch, made from the file GS2 itself imports.
//   node --experimental-strip-types tools/courses/sheet.ts     (writes docs/review/p16/wisconsin/scorecards_batch_*.md)
import { clubCard, clubCourses } from "../../src/lib/clubCard.ts";
import { cardLevel } from "../../src/lib/cardLevel.ts";
import { rowGroups } from "../../src/lib/cardScope.ts";
import { readFileSync, writeFileSync } from "fs";
const R = new URL("../../", import.meta.url).pathname, all = JSON.parse(readFileSync(R + "src/courses/wi.json", "utf8"));
const W = (id: string) => ({ w: "way", r: "relation", n: "node" } as any)[id[0]] + " " + id.slice(1);
const parTxt = (h: any) => h.alt?.par ? h.alt.par.join("/") : h.par ?? "-", yd = (h: any) => h.alt?.yards ? h.alt.yards.join("/") : h.yards ?? "-";
const rt = (t: any) => { const f = (r: any, l: string) => (r?.rating ? `${l}${Number(r.rating).toFixed(1)} / ${r.slope}` : ""); return [f(t, "M or not labelled "), f(t.ratings?.F, "W ")].filter(Boolean).join("; ") || (t.twice?.rating ? `18 holes: ${t.twice.rating.toFixed(1)} / ${t.twice.slope}` : t.pairs ? t.pairs.map((p: any) => `${p.nines.join("+")} ${p.rating}/${p.slope}`).join("; ") : "-"); };
function sheet(list: any[], title: string) {
  let o = `# ${title}\n\nRead from each club's own published card on 2026-12-30. Made from \`src/courses/wi.json\`, the file GS2 itself reads. SI is the stroke index (handicap). "4/5" means the card prints both.\n"W" is a row or rating the card labels women's. A dash was not printed or not stored. Nothing was corrected.\nPlease read each card again at its link and mark every value that differs.\n`, i = 0;
  for (const f of list) for (const c of clubCourses(f)) { const { card } = clubCard(c) as any, lv = cardLevel(card), H = card.holes; o += `\n## ${++i}. ${c.name}, ${f.town}\nSource: ${f.url} (${f.kind}). Card dated: ${f.dated || "not printed"}. OpenStreetMap: ${W(f.id)}.\n`;
    const nines = [...new Set(H.map((h: any) => h.nine || ""))] as string[];
    for (const n of nines) { const at = H.map((h: any, k: number) => k).filter((k: number) => (H[k].nine || "") === n), row = (l: string, v: any[], x = "") => `| ${l} | ${v.join(" | ")} | ${x}\n`;
      o += `\n${n ? `**${n}**\n\n` : ""}` + row("", at.map((k: number) => H[k].num), "Holes add to | Printed total | Rating / slope |") + "|---".repeat(at.length + 4) + "|\n"; const tee = (nm: string) => card.tees.find((t: any) => t.name === nm);
      for (const [kind, lab] of [["par", "Par"], ["si", "SI"]] as const) for (const g of rowGroups(card.tees.map((t: any) => ({ ...t, holes: at.map((k: number) => ({ ...t.holes[k], par: parTxt(t.holes[k]) })) })), kind)) { const hs = at.map((k: number) => tee(g[0]).holes[k]), many = g.length < card.tees.length; o += row(`${lab}${many ? ` (${g.join(", ")})` : ""}`, hs.map((h: any) => (kind === "par" ? parTxt(h) : h.si ?? "-")), `${kind === "par" && hs.every((h: any) => h.par) ? hs.reduce((s: number, h: any) => s + h.par, 0) : ""} | | |`); }
      const seen = new Set<string>(); for (const kind of ["par", "si"] as const) for (const t of card.tees) { const v = at.map((k: number) => t.holes[k].byCat?.F?.[kind]); if (v.some((x: any) => x == null) || seen.has(kind + v)) continue; if (kind === "par" && v.every((x: any, j: number) => x === t.holes[at[j]].par)) continue; seen.add(kind + v); o += row(`W ${kind === "par" ? "par" : "SI"}`, v, `${kind === "par" ? v.reduce((a: number, b: number) => a + b, 0) : ""} | | |`); }
      for (const t of card.tees) { const y = at.map((k: number) => t.holes[k]); o += row(t.name, y.map(yd), `${y.reduce((s: number, h: any) => s + (h.yards || 0), 0)} | ${nines.length === 1 ? t.printed?.tot ?? t.twice?.printed?.tot ?? "-" : "-"} | ${rt(t)} |`); } }
    const say = [...lv.missing, ...(f.hold ? [`Held: ${f.hold}`] : []), ...(f.note ? [f.note] : [])]; if (say.length) o += "\n" + say.map((s) => `- ${s}`).join("\n") + "\n"; }
  return o; }
const D = R + "docs/review/p16/wisconsin/", days = (l: any[]) => [...new Set(l.map((c) => c.read))].sort().join(" and ");
for (const [n, of] of [[1, [1, 2]], [2, [3]], [3, [4, 5]]] as [number, number[]][]) { const l = all.filter((c: any) => of.includes(c.batch)); writeFileSync(D + `scorecards_batch_${n}.md`, sheet(l, `Scorecard batch ${n}: Wisconsin, ${l.length} facilities, for independent review`).replace("on 2026-12-30", `on ${days(l)}`)); }
const cs = all.flatMap((f: any) => clubCourses(f).map((c: any) => cardLevel((clubCard(c) as any).card).level)); console.log(`${all.length} facilities, ${cs.length} courses, ${cs.filter((x: string) => x === "complete" || x === "verified").length} whole`);
