// Regenerates the PDF-derived corpus fixtures from worker/fixtures/corpus/src/*.txt (pdftotext -layout of the official
// PDFs; URLs + sha256 in src/SHA256SUMS.txt). Brandybrook is NOT generated: it was transcribed by hand from the owner's
// photo and is cross-checked against its PDF text by worker/p11_corpus_test.mjs.
// Run: node worker/fixtures/corpus/build_corpus.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { parseOfficialText } from "./officialText.mjs";
const DIR = dirname(fileURLToPath(import.meta.url));
const URL0 = "https://www.thelegendclubs.com/_filelib/FileCabinet/Scorecard/2026/";
const COMMON = "The card does not print which par/SI row a player of the other category uses on a tee (e.g. a woman on a men's-block tee); GS2 does not guess.";
const SPECS = [
  { src: "MerrillHills_2026", file: "legend_merrillhills_2026.json", course: "The Legend at Merrill Hills", where: "Waukesha, WI", year: 2026, extra: [] },
  { src: "Bristlecone_2026", file: "legend_bristlecone_2026.json", course: "The Legend at Bristlecone Pines", where: "Hartland, WI", year: 2026, extra: [] },
  { src: "Bergamont_Scorecards_2025", file: "legend_bergamont_2025.json", course: "The Legend at Bergamont", where: "Oregon, WI", year: 2025,
    extra: ["The most recent card published for Bergamont is the 2025 card (the 2026 folder holds Bergamont_Scorecards_2025.pdf).",
      "Gold is printed in the LOWER block (below the HOLE header) with Red and Green, so it uses the lower Par/Handicap rows, although the rating box also prints a men's rating for Gold.",
      "Black and Blue have a men's rating only; their ladies' rating is unknown.",
      "PRINTED-TOTAL ERROR on the official card (confirmed on the rendered PDF, not a text-extraction slip): Green's front-nine hole yardages add to 1512, but OUT is printed 1215 and TOT 2839 (= 1215 + 1624). The hole values are kept as printed; Green's course total is UNKNOWN until the course confirms which is right."],
    discrepancies: [{ tee: "Green", field: "out", printed: 1215, holeSum: 1512 }, { tee: "Green", field: "tot", printed: 2839, holeSum: 3136 }] },
];
const sums = Object.fromEntries(readFileSync(join(DIR, "src/SHA256SUMS.txt"), "utf8").trim().split("\n").map((l) => l.split(" ")));
for (const s of SPECS) {
  const p = parseOfficialText(readFileSync(join(DIR, "src", s.src + ".txt"), "utf8"));
  const out = {
    _source: `Official ${s.year} scorecard PDF, ${URL0}${s.src}.pdf (sha256 ${sums[s.src]}). Values from its text layer (src/${s.src}.txt) via officialText.mjs; every printed OUT/IN/TOT is kept and checked by the corpus test.`,
    facility: "The Legend Clubs", course: s.course, where: s.where, holesCount: 18,
    rows: Object.fromEntries(Object.entries(p.rows).map(([k, r]) => [k, { label: `${k} (text line ${r.line})`, holes: r.holes, ...(r.printed ? { printed: r.printed } : {}) }])),
    tees: p.tees.map((t) => ({ name: t.name, category: t.category, par: t.par, si: t.si, yards: t.yards, printed: t.printed, rating: t.rating })),
    ambiguities: [...p.ambiguities, ...s.extra, COMMON],
    ...(s.discrepancies ? { printedDiscrepancies: s.discrepancies } : {}),
  };
  writeFileSync(join(DIR, s.file), JSON.stringify(out, null, 1) + "\n");
  console.log("wrote", s.file, out.tees.map((t) => t.name).join(","));
}
