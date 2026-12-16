// P3 — automated course-data QA/QC (pure, unit-tested; shared by the worker's course QA route, the Cup
// commissioner course picker and the scorecard-import contribution gate). It never corrects anything: it
// reports issues with a severity and a plain reason, so a person decides. Three separate provenances are kept
// apart throughout: SCORECARD yardage (per tee), MAPPED distance (straight line from the mapped tee point to the
// green centre) and live GPS distance (not used here).
//
//   validateCard(card)            structural QA: hole composition (9/18/27/36), numbering, par range + sums,
//                                 stroke-index permutation, per-tee yardage sanity, tee ordering ("monotonic by
//                                 tee"), yardage rows that look SCALED from another tee (fabrication pattern),
//                                 rating/slope plausibility.
//   geometryVsCard(card, map, o)  card-vs-map per hole with tolerance + likely causes (wrong tee, back-tee
//                                 mapping, missing tee point, wrong hole line/number, different course at a
//                                 multi-course facility) and a facility-level boundary summary.

export type Severity = "error" | "warn" | "info";
export type QAIssue = { code: string; severity: Severity; msg: string; hole?: number; tee?: string; nine?: string };

export type CardHole = { num: number; par?: number | null; si?: number | null; yards?: number | null; nine?: string | null };
export type CardTee = { name: string; rating?: number | null; slope?: number | null; total?: number | null; holes?: CardHole[] };
export type CardInput = { holes: CardHole[]; tees?: CardTee[] | null; defaultTee?: string | null };

export type CardReport = {
  ok: boolean;                      // no error-severity issues
  holes: number;
  composition: "9" | "18" | "27" | "36" | "other";
  nines: string[];                  // labels for a multi-nine course (empty otherwise)
  parTotal: number | null;          // null when any par is missing
  teesByLength: string[];           // tee names, longest first
  issues: QAIssue[];
};

const isInt = (v: any) => typeof v === "number" && Number.isInteger(v);
const num = (v: any): number | null => (typeof v === "number" && Number.isFinite(v) ? v : v != null && v !== "" && Number.isFinite(Number(v)) ? Number(v) : null);
const sum = (a: (number | null | undefined)[]) => a.reduce((s: number, v) => s + (Number(v) || 0), 0);

// Plausible single-hole yardage for a par (generous: covers forward/junior tees and championship tees).
const YD_RANGE: Record<number, [number, number]> = { 3: [60, 300], 4: [180, 540], 5: [330, 740], 6: [480, 900] };

function teeHoleYards(t: CardTee): Map<string, number | null> {
  const m = new Map<string, number | null>();
  for (const h of t.holes || []) m.set(`${h.nine || ""}#${Number(h.num)}`, num(h.yards));
  return m;
}
const hk = (h: CardHole) => `${h.nine || ""}#${Number(h.num)}`;

// Is `b` (per hole) a constant-ratio scaling of `a`, rounded? That is how a missing per-hole tee row gets
// FABRICATED from a published total (e.g. yards_i = round(longest_i * total_b / total_a)). Real cards are not
// proportional hole by hole, so an exact fit on every hole is a strong red flag.
export function looksScaled(a: (number | null)[], b: (number | null)[]): boolean {
  const pairs: [number, number][] = [];
  for (let i = 0; i < Math.min(a.length, b.length); i++) { const x = a[i], y = b[i]; if (x && y && x > 0 && y > 0) pairs.push([x, y]); }
  if (pairs.length < 9) return false;
  const f = sum(pairs.map((p) => p[1])) / sum(pairs.map((p) => p[0]));
  if (Math.abs(f - 1) < 0.01) return false;                     // identical rows are reported separately
  return pairs.every(([x, y]) => Math.abs(Math.round(x * f) - y) <= 1);
}

export function validateCard(card: CardInput): CardReport {
  const issues: QAIssue[] = [];
  const add = (severity: Severity, code: string, msg: string, extra: Partial<QAIssue> = {}) => issues.push({ code, severity, msg, ...extra });
  const holes = (card?.holes || []).filter((h) => h && Number.isFinite(Number(h.num)));
  const nineLabels = [...new Set(holes.map((h) => h.nine).filter(Boolean) as string[])];
  const multiNine = nineLabels.length >= 2;
  const n = holes.length;
  const composition: CardReport["composition"] = n === 9 ? "9" : n === 18 ? "18" : n === 27 ? "27" : n === 36 ? "36" : "other";

  if (!n) add("error", "no-holes", "The card has no holes.");
  else if (composition === "other") add("warn", "hole-count", `Unusual hole count (${n}). Expected 9, 18, 27 or 36.`);
  if (multiNine && n % 9 !== 0) add("error", "nine-size", "A multi-nine course must be made of complete nines of 9 holes.");
  if ((composition === "27" || composition === "36") && !multiNine) add("warn", "nines-unlabeled", `${n} holes but no nine labels — cannot tell which holes form each nine.`);

  // Numbering: 1..N contiguous and unique (per nine on a multi-nine course).
  const groups: { label: string; holes: CardHole[] }[] = multiNine
    ? nineLabels.map((l) => ({ label: l, holes: holes.filter((h) => h.nine === l) }))
    : [{ label: "", holes }];
  for (const g of groups) {
    const nums = g.holes.map((h) => Number(h.num));
    const set = new Set(nums);
    if (set.size !== nums.length) add("error", "dup-hole", `Duplicate hole numbers${g.label ? ` in ${g.label}` : ""}.`, g.label ? { nine: g.label } : {});
    const exp = multiNine ? 9 : nums.length;
    const missing: number[] = []; for (let i = 1; i <= exp; i++) if (!set.has(i)) missing.push(i);
    if (missing.length && set.size === nums.length) add("error", "hole-numbering", `Hole numbers are not 1–${exp}${g.label ? ` in ${g.label}` : ""} (missing ${missing.slice(0, 6).join(", ")}).`, g.label ? { nine: g.label } : {});
  }

  // Par per hole + sums.
  let parMissing = 0;
  for (const h of holes) {
    const p = h.par;
    if (p == null) { parMissing++; continue; }
    if (!isInt(p) || p < 3 || p > 6) add("error", "par-range", `Hole ${h.num}${h.nine ? ` (${h.nine})` : ""}: par ${p} is not 3–6.`, { hole: Number(h.num), ...(h.nine ? { nine: h.nine } : {}) });
    else if (p === 6) add("warn", "par-6", `Hole ${h.num}: par 6 is rare — confirm it.`, { hole: Number(h.num) });
  }
  if (parMissing) add("error", "par-missing", `${parMissing} hole${parMissing > 1 ? "s are" : " is"} missing par.`);
  const parTotal = parMissing ? null : sum(holes.map((h) => h.par));
  const nineSums = multiNine ? groups.map((g) => ({ label: g.label, s: sum(g.holes.map((h) => h.par)) }))
    : n === 18 ? [{ label: "Front", s: sum(holes.filter((h) => h.num <= 9).map((h) => h.par)) }, { label: "Back", s: sum(holes.filter((h) => h.num > 9).map((h) => h.par)) }]
    : n === 9 ? [{ label: "", s: sum(holes.map((h) => h.par)) }] : [];
  if (!parMissing) for (const ns of nineSums) if (ns.s < 27 || ns.s > 40) add("warn", "par-nine-sum", `${ns.label ? ns.label + " nine" : "Nine"} par totals ${ns.s} — unusual (expected 27–40).`);
  if (parTotal != null && n === 18 && (parTotal < 54 || parTotal > 76)) add("warn", "par-total", `Total par ${parTotal} is unusual for 18 holes.`);

  // Stroke index: a permutation per rated layout. 18 → 1..18 (or per-nine 1..9 / odd-even split);
  // 9 → 1..9 or the odd/even half of an 18-hole allocation; multi-nine → 1..9 per nine.
  const siCheck = (hs: CardHole[], label: string) => {
    const si = hs.map((h) => h.si);
    if (si.every((s) => s == null || s === 0)) { add("warn", "si-missing", `Stroke index missing${label ? ` for ${label}` : ""} — handicap strokes cannot be allocated reliably.`); return; }
    const vals = si.map((s) => Number(s));
    if (vals.some((s) => !Number.isInteger(s) || s < 1)) { add("error", "si-invalid", `Stroke index has blank or invalid values${label ? ` in ${label}` : ""}.`); return; }
    const k = hs.length;
    const sorted = [...vals].sort((a, b) => a - b);
    const isPerm = (m: number[]) => sorted.length === m.length && sorted.every((v, i) => v === m[i]);
    const range = (a: number, b: number, step = 1) => { const o: number[] = []; for (let i = a; i <= b; i += step) o.push(i); return o; };
    const ok = isPerm(range(1, k)) || (k === 9 && (isPerm(range(1, 17, 2)) || isPerm(range(2, 18, 2))));
    if (!ok) {
      const dups = [...new Set(vals.filter((v, i) => vals.indexOf(v) !== i))];
      add("error", "si-permutation", `Stroke index${label ? ` for ${label}` : ""} is not a 1–${k} set${dups.length ? ` (repeats ${dups.join(", ")})` : ""}.`);
    }
  };
  if (multiNine) groups.forEach((g) => siCheck(g.holes, g.label));
  else if (n === 18) {
    const vals = holes.map((h) => Number(h.si));
    const perNine = [holes.filter((h) => h.num <= 9), holes.filter((h) => h.num > 9)];
    const nineOk = perNine.every((g) => [...g.map((h) => Number(h.si))].sort((a, b) => a - b).every((v, i) => v === i + 1));
    if (!nineOk || vals.some((v) => v > 9)) siCheck(holes, "");
    else add("info", "si-per-nine", "Stroke index is ranked per nine (1–9 on each side).");
  } else if (n) siCheck(holes, "");

  // Tees: per-hole sanity, totals, ordering, scaled/identical rows, rating/slope.
  const tees = (card?.tees || []).filter((t) => t && Array.isArray(t.holes) && t.holes.length);
  const parOf = new Map(holes.map((h) => [hk(h), h.par ?? null]));
  const totals = tees.map((t) => ({ t, total: sum((t.holes || []).map((h) => num(h.yards))) }));
  const byLen = [...totals].sort((a, b) => b.total - a.total);
  const names = tees.map((t) => t.name);
  if (new Set(names).size !== names.length) add("warn", "tee-dup-name", "Two tee sets share a name.");
  for (const { t, total } of totals) {
    const ys = (t.holes || []);
    const zero = ys.filter((h) => !(num(h.yards)! > 0)).length;
    if (zero === ys.length) { add("warn", "tee-no-yards", `${t.name} tee has no yardages.`, { tee: t.name }); continue; }
    if (zero) add("warn", "tee-missing-yards", `${t.name} tee is missing yardage on ${zero} hole${zero > 1 ? "s" : ""}.`, { tee: t.name });
    if (ys.length !== n) add("warn", "tee-hole-count", `${t.name} tee lists ${ys.length} holes; the card has ${n}.`, { tee: t.name });
    if (t.total != null && Number(t.total) > 0 && Math.abs(Number(t.total) - total) > 2) add("warn", "tee-total", `${t.name} tee: listed total ${t.total} ≠ hole sum ${total}.`, { tee: t.name });
    for (const h of ys) {
      const y = num(h.yards); const p = parOf.get(hk(h)) ?? (h.par ?? null);
      if (!y || !p || !YD_RANGE[p]) continue;
      const [lo, hi] = YD_RANGE[p];
      // Very short tees (junior/family) are legitimate; only flag implausible LONG holes and clearly-broken short ones.
      if (y > hi || y < lo * 0.5) add("warn", "yards-par", `${t.name} hole ${h.num}: ${y} yds is implausible for a par ${p}.`, { tee: t.name, hole: Number(h.num) });
    }
    const rating = num(t.rating), slope = num(t.slope);
    const nineRated = n === 9 || (multiNine && ys.length === 9);
    if (rating != null && (nineRated ? rating < 25 || rating > 42 : rating < 50 || rating > 82)) add("warn", "rating-range", `${t.name} tee: course rating ${rating} is outside the plausible range.`, { tee: t.name });
    if (slope != null && (!Number.isInteger(slope) || slope < 55 || slope > 155)) add("error", "slope-range", `${t.name} tee: slope ${slope} must be a whole number 55–155.`, { tee: t.name });
    if (rating != null && parTotal != null && n === 18 && Math.abs(rating - parTotal) > 12) add("warn", "rating-par", `${t.name} tee: rating ${rating} is far from par ${parTotal}.`, { tee: t.name });
  }
  // Monotonic by tee: a tee that is longer overall should not be meaningfully shorter on individual holes.
  // Occasional exceptions exist (a forward tee on a different angle), so this is a warning, not an error.
  for (let i = 0; i + 1 < byLen.length; i++) {
    const long = byLen[i], short = byLen[i + 1];
    if (!long.total || !short.total) continue;
    const ly = teeHoleYards(long.t), sy = teeHoleYards(short.t);
    const inv: number[] = [];
    for (const [k, y] of sy) { const l = ly.get(k); if (y && l && y - l > 15) inv.push(Number(k.split("#")[1])); }
    if (inv.length) add("warn", "tee-order", `${short.t.name} tee is longer than ${long.t.name} on hole${inv.length > 1 ? "s" : ""} ${inv.slice(0, 6).join(", ")} — check the tee rows were read in the right order.`, { tee: short.t.name });
  }
  for (let i = 0; i < byLen.length; i++) for (let j = i + 1; j < byLen.length; j++) {
    const a = byLen[i].t, b = byLen[j].t;
    const keys = (a.holes || []).map(hk);
    const ay = keys.map((k) => teeHoleYards(a).get(k) ?? null), by = keys.map((k) => teeHoleYards(b).get(k) ?? null);
    if (ay.length >= 9 && ay.every((y, k) => y != null && y === by[k]) && ay.some((y) => y)) add("warn", "tee-identical", `${a.name} and ${b.name} tees have identical yardage on every hole.`, { tee: b.name });
    else if (looksScaled(ay, by)) add("warn", "tee-scaled", `${b.name} yardages are an exact proportional scaling of ${a.name} — likely derived from a total, not published per hole.`, { tee: b.name });
  }

  return {
    ok: !issues.some((x) => x.severity === "error"), holes: n, composition, nines: multiNine ? nineLabels : [],
    parTotal, teesByLength: byLen.map((x) => x.t.name), issues,
  };
}

// ---------------------------------------------------------------------------------------------------------
// Card vs map (per hole). `map` is the /api/holemap shape: holes[{ ref, par, tee:[lat,lng], greenC:[lat,lng],
// line, tees:[ring...], teeToGreenYds }], counts{ courses, holes, found }.

export type GeoHoleResult = {
  num: number; par: number | null; cardYds: number | null; mapYds: number | null; delta: number | null;
  status: "ok" | "flag" | "nomap" | "notee" | "nocard";
  matchedTee: string | null;         // card tee whose yardage matches the mapped distance, if any
  causes: string[];
};
export type GeoReport = {
  tee: string | null; holes: GeoHoleResult[]; flagged: number; compared: number;
  facility: QAIssue[];               // boundary / multi-course / numbering findings
  summary: string;
};

const R = 6371000, D = Math.PI / 180;
export function havM(a: number[], b: number[]): number {
  const dLa = (b[0] - a[0]) * D, dLn = (b[1] - a[1]) * D;
  const x = Math.sin(dLa / 2) ** 2 + Math.cos(a[0] * D) * Math.cos(b[0] * D) * Math.sin(dLn / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}
const yds = (m: number) => Math.round(m * 1.09361);
const ringC = (ring: number[][]) => { let la = 0, ln = 0; for (const p of ring) { la += p[0]; ln += p[1]; } return [la / ring.length, ln / ring.length]; };
const isPt = (p: any) => Array.isArray(p) && p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]);

// Tolerance: a straight line is never longer than the playing line, so the map may legitimately read SHORTER
// on a dogleg (up to ~15%), but should not read longer than the card tee by more than measurement slack.
export function withinTolerance(card: number, map: number): boolean {
  const over = map - card;
  return over <= Math.max(15, card * 0.05) && -over <= Math.max(25, card * 0.15);
}
const close = (a: number, b: number) => Math.abs(a - b) <= Math.max(10, a * 0.03);

export function geometryVsCard(card: CardInput, map: any, opts: { tee?: string | null; courseLat?: number | null; courseLng?: number | null } = {}): GeoReport {
  const tees = (card.tees || []).filter((t) => t && Array.isArray(t.holes) && t.holes.length);
  const teeSel = tees.find((t) => t.name === (opts.tee ?? card.defaultTee)) || null;
  const yardOf = (t: CardTee | null, numb: number): number | null => { if (!t) return null; const h = (t.holes || []).find((x) => Number(x.num) === numb && !x.nine); return h ? num(h.yards) : null; };
  const mapHoles: any[] = Array.isArray(map?.holes) ? map.holes : [];
  const byRef = new Map<number, any>();
  for (const h of mapHoles) if (Number.isFinite(h?.ref) && !byRef.has(h.ref)) byRef.set(h.ref, h);
  const cardHoles = (card.holes || []).filter((h) => !h.nine).sort((a, b) => a.num - b.num);
  const center = isPt([opts.courseLat, opts.courseLng]) ? [Number(opts.courseLat), Number(opts.courseLng)] : null;

  const results: GeoHoleResult[] = cardHoles.map((ch) => {
    const n = Number(ch.num);
    const cardYds = teeSel ? yardOf(teeSel, n) : num(ch.yards);
    const mh = byRef.get(n);
    const base = { num: n, par: ch.par ?? null, cardYds, matchedTee: null as string | null };
    if (!mh) return { ...base, mapYds: null, delta: null, status: "nomap" as const, causes: ["Hole not in the map (unmapped or unnumbered)."] };
    const green = isPt(mh.greenC) ? mh.greenC : null;
    const teePt = isPt(mh.tee) ? mh.tee : null;
    if (!green || !teePt || mh.teeMissing) return { ...base, mapYds: null, delta: null, status: "notee" as const, causes: [!green ? "Missing green location." : "Missing tee point — the map has a green but no tee to measure from."] };
    const mapYds = Number.isFinite(mh.teeToGreenYds) && mh.teeToGreenYds > 0 ? Math.round(mh.teeToGreenYds) : yds(havM(teePt, green));
    if (!cardYds) return { ...base, mapYds, delta: null, status: "nocard" as const, causes: ["No card yardage for this tee."] };
    const delta = mapYds - cardYds;
    const causes: string[] = [];
    // Which card tee does the mapped distance match? (Back-tee / forward-tee mapping.)
    let matchedTee: string | null = null, bestD = Infinity;
    for (const t of tees) { const y = yardOf(t, n); if (y && close(y, mapYds) && Math.abs(y - mapYds) < bestD) { bestD = Math.abs(y - mapYds); matchedTee = t.name; } }
    const ok = withinTolerance(cardYds, mapYds);
    if (ok) return { ...base, mapYds, delta, status: "ok" as const, matchedTee, causes };
    const allY = tees.map((t) => yardOf(t, n)).filter((y): y is number => !!y);
    const maxY = allY.length ? Math.max(...allY) : cardYds, minY = allY.length ? Math.min(...allY) : cardYds;
    if (matchedTee && teeSel && matchedTee !== teeSel.name) {
      const my = yardOf(tees.find((t) => t.name === matchedTee)!, n)!;
      causes.push(my > cardYds
        ? `Back-tee mapping: the mapped line starts near the ${matchedTee} tee (${my} yds); the card shows the ${teeSel.name} tee (${cardYds} yds).`
        : `Forward-tee mapping: the mapped line starts near the ${matchedTee} tee (${my} yds); the card shows the ${teeSel.name} tee (${cardYds} yds).`);
    }
    // Mapped tee boxes (golf=tee polygons attached to this hole): if one sits at the card distance, the
    // selected tee exists on the map and only the line's start point differs.
    const boxes: number[] = (Array.isArray(mh.tees) ? mh.tees : []).filter((r: any) => Array.isArray(r) && r.length >= 3).map((r: number[][]) => yds(havM(ringC(r), green)));
    if (boxes.length && boxes.some((b) => close(cardYds, b))) causes.push(`A mapped tee box sits ≈${boxes.find((b) => close(cardYds, b))} yds out — the card tee is mapped, but the hole line starts at a different box.`);
    else if (boxes.length > 0 && boxes.length < Math.max(1, tees.length) && delta > 0) causes.push(`Only ${boxes.length} tee box${boxes.length > 1 ? "es are" : " is"} mapped for this hole; the ${teeSel?.name || "card"} tee box may be missing.`);
    if (mh.par && ch.par && Number(mh.par) !== Number(ch.par)) causes.push(`Mapped hole is tagged par ${mh.par}; the card says par ${ch.par} — likely a different hole or course.`);
    if (mapYds > maxY + Math.max(15, maxY * 0.05)) causes.push(`Map (${mapYds}) is longer than every tee on the card (longest ${maxY}) — wrong hole line, wrong hole number, or another course's geometry.`);
    if (!matchedTee && mapYds < minY - Math.max(25, minY * 0.15)) causes.push(`Map (${mapYds}) is shorter than every tee on the card (shortest ${minY}) — tee point misplaced or wrong hole line.`);
    // Numbering: does the mapped distance match a DIFFERENT card hole of the same par on the selected tee?
    const other = cardHoles.find((o) => o.num !== n && o.par === ch.par && (() => { const y = teeSel ? yardOf(teeSel, o.num) : num(o.yards); return !!y && close(y, mapYds); })());
    if (other && !matchedTee) causes.push(`The mapped distance matches card hole ${other.num} — possible hole-numbering mix-up.`);
    if (center && havM(center, green) > 3000) causes.push("This hole's green is more than 3 km from the course location — likely another course's geometry.");
    if (!causes.length) causes.push("Unexplained difference — needs an on-site check of where the tee marker is.");
    return { ...base, mapYds, delta, status: "flag" as const, matchedTee, causes };
  });

  // Facility-level (multi-course boundary) findings.
  const facility: QAIssue[] = [];
  const nCourses = Number(map?.counts?.courses) || 0;
  if (nCourses > 1) facility.push({ code: "multi-course", severity: "info", msg: `${nCourses} golf-course boundaries are mapped within range — a multi-course facility; check the map belongs to this course.` });
  const parMis = results.filter((r) => { const mh = byRef.get(r.num); return mh && mh.par && r.par && Number(mh.par) !== Number(r.par); }).length;
  if (parMis >= 3) facility.push({ code: "boundary-par", severity: "error", msg: `Mapped par differs from the card on ${parMis} holes — the geometry probably belongs to another course or layout at this facility.` });
  else if (parMis) facility.push({ code: "par-mismatch", severity: "warn", msg: `Mapped par differs from the card on ${parMis} hole${parMis > 1 ? "s" : ""}.` });
  const far = center ? mapHoles.filter((h) => isPt(h?.greenC) && havM(center, h.greenC) > 3000).length : 0;
  if (far) facility.push({ code: "boundary-far", severity: "warn", msg: `${far} mapped hole${far > 1 ? "s lie" : " lies"} more than 3 km from the course location.` });
  if (mapHoles.length > cardHoles.length) facility.push({ code: "extra-holes", severity: "warn", msg: `The map has ${mapHoles.length} holes for a ${cardHoles.length}-hole card — holes from a neighbouring course may be included.` });
  const unnumbered = mapHoles.filter((h) => !Number.isFinite(h?.ref)).length;
  if (unnumbered) facility.push({ code: "unnumbered", severity: "warn", msg: `${unnumbered} mapped hole${unnumbered > 1 ? "s have" : " has"} no hole number.` });
  const flagged = results.filter((r) => r.status === "flag");
  // Systematic: most flagged holes follow one other tee.
  const tally: Record<string, number> = {};
  for (const r of flagged) if (r.matchedTee) tally[r.matchedTee] = (tally[r.matchedTee] || 0) + 1;
  const top = Object.entries(tally).sort((a, b) => b[1] - a[1])[0];
  if (top && top[1] >= 2 && top[1] >= flagged.length / 2) facility.push({ code: "systematic-tee", severity: "info", msg: `The map's hole lines consistently start near the ${top[0]} tee (${top[1]} of ${flagged.length} flagged holes).` });
  const compared = results.filter((r) => r.status === "ok" || r.status === "flag").length;
  const summary = !compared ? "No holes could be compared (no mapped tee/green or no card yardage)."
    : flagged.length ? `${flagged.length} of ${compared} compared holes differ from the ${teeSel?.name || "card"} yardage beyond tolerance (${flagged.map((r) => r.num).join(", ")}).`
    : `All ${compared} compared holes agree with the ${teeSel?.name || "card"} yardage within tolerance.`;
  return { tee: teeSel?.name || null, holes: results, flagged: flagged.length, compared, facility, summary };
}
