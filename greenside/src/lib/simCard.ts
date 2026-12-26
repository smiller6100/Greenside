// Simulator golf — turning what the vision model COPIED off a simulator's scorecard into scores, deterministically.
//
// Simulator systems print very different cards: one wide row of eighteen, two nines one above the other, a tall phone
// list (hole / par / score / putts), several golfers with their own putts rows, or only a results list of totals. So the
// model is asked for one thing only: copy the table, cell by cell (worker/simScan.ts). Everything that needs judgement
// is done here, where it can be tested: which column is which hole, which row is par, whose putts these are.
//
// Rules, in order of importance:
//   - Nothing is invented. A blank cell stays blank, an unreadable one is marked, a total is never spread over holes.
//   - A model sometimes drops or adds a column, which slides every later score to the wrong hole. A row is accepted as
//     read only when its columns match the header, or when the card's own OUT / IN / TOTAL prove one alignment and no
//     other. Otherwise its values are offered as "check this", never as fact.
//   - The card's totals are compared with the sum of its holes; a difference is reported, not hidden.
// Pure (no DOM, no network); the layouts it is tested on are in worker/fixtures/sim_cards.mjs.

export type SimFir = "hit" | "left" | "right" | "miss" | null;
export type SimScanPlayer = {
  name: string;
  scores: (number | null)[]; unsure: boolean[];       // aligned to holeNums
  putts: (number | null)[]; fir: SimFir[]; gir: (boolean | null)[];
  total: number | null; toPar: number | null;         // as printed on the card
  notes: { part: "out" | "in" | "total"; printed: number; sum: number }[];   // printed totals the holes do not add up to
};
export type SimScan = {
  kind: "sim"; course: string; platform: string; date: string | null; holes: 9 | 18 | null; holeNums: number[];
  par: (number | null)[]; si: (number | null)[]; yards: (number | null)[]; parTotal: number | null; parUnsure: boolean;
  players: SimScanPlayer[];
};

type Col = number | "out" | "in" | "tot" | null;
type RowKind = "par" | "si" | "yards" | "score" | "putts" | "fir" | "gir" | "ignore";
type Cell = { v: number | null; blank: boolean };     // v null + blank = nothing printed; v null + !blank = unreadable

const str = (v: unknown) => (v == null ? "" : String(v)).replace(/[\u0000-\u001f\u007f<>]/g, " ").replace(/\s+/g, " ").trim();
const isDash = (t: string) => /^[-–—_.·]*$/.test(t);
const bare = (t: string) => t.replace(/[()[\]{}*°○●◯□■◻◼△▲]/g, "").trim();
const asInt = (t: string): number | null => (/^\d{1,4}$/.test(bare(t)) ? Number(bare(t)) : null);

// ---- rows -------------------------------------------------------------------------------------------------------------
/** Plain text (a model that ignored the JSON request, or lines copied from a results screen) as rows of cells. */
export function textRows(text: string): string[][] {
  const rows: string[][] = [];
  for (const raw of String(text || "").split(/\r?\n/)) {
    const line = raw.replace(/\u00a0/g, " ").trim();
    if (!line || /^[\s|:+=–—-]+$/.test(line) || /^```/.test(line)) continue;
    if (line.includes("|")) { rows.push(line.replace(/^\|/, "").replace(/\|$/, "").split("|").map(str)); continue; }
    if (line.includes("\t")) { rows.push(line.split("\t").map(str)); continue; }
    const wide = line.split(/\s{2,}/).map(str); if (wide.length >= 5) { rows.push(wide); continue; }
    // single spaces: words before the first number are the row's label, then one cell per token
    const tok = line.split(/\s+/); const first = tok.findIndex((t) => /^[([]?[+-]?\d/.test(t) || /^(E|[-–—])$/.test(t));
    if (first >= 0 && tok.length - first >= 5) { rows.push([tok.slice(0, first).join(" "), ...tok.slice(first)]); continue; }
    rows.push([str(line)]);
  }
  return rows;
}
function rowsOf(reply: any): string[][] {
  if (typeof reply === "string") return textRows(reply);
  const out: string[][] = [];
  const cells = (r: any): string[] => (Array.isArray(r) ? r.slice(0, 40).map(str) : r && typeof r === "object" ? [str(r.label), ...(Array.isArray(r.cells) ? r.cells : Array.isArray(r.values) ? r.values : []).slice(0, 40).map(str)] : textRows(String(r ?? ""))[0] || []);
  for (const t of Array.isArray(reply?.tables) ? reply.tables.slice(0, 8) : []) {
    if (typeof t === "string") { out.push(...textRows(t)); continue; }
    if (t?.title) out.push([str(t.title)]);
    if (t?.header) out.push(cells(t.header));
    for (const r of Array.isArray(t?.rows) ? t.rows.slice(0, 60) : Array.isArray(t) ? t.slice(0, 60) : []) out.push(cells(r));
  }
  for (const l of Array.isArray(reply?.lines) ? reply.lines.slice(0, 60) : []) out.push(...textRows(String(l ?? "")));
  return out.filter((r) => r.some((c) => c !== ""));
}

// ---- labels -----------------------------------------------------------------------------------------------------------
const colOf = (t: string): Col => {
  const n = asInt(t.replace(/^(hole|h|#)\s*/i, "")); if (n != null && n >= 1 && n <= 18) return n;
  if (/^(out|front( nine| 9)?|f9)$/i.test(t)) return "out";
  if (/^(in|back( nine| 9)?|b9)$/i.test(t)) return "in";
  if (/^(tot(al)?|gross|score|sum|18)$/i.test(t)) return "tot";
  return null;
};
const LABEL: [RegExp, RowKind][] = [
  [/^pars?$/i, "par"],
  [/^(hole )?(h\/?d?cp|hdc|handicap|index|s\.? ?i\.?|stroke( index)?)$/i, "si"],
  [/^(yards?|yds|yardage|dist(ance)?|met(er|re)s?|length)$/i, "yards"],
  [/^((total )?putts?|putting)$/i, "putts"],
  [/^(fir|f\.i\.r\.?|fwy?s?|f\/w|fairways?( hit)?)$/i, "fir"],
  [/^(gir|g\.i\.r\.?|greens?( in reg(ulation)?| hit)?)$/i, "gir"],
  [/^(score|scores|gross( score)?|strokes?|your score|result)$/i, "score"],
  [/^(net( score)?|stableford|points?|pts|skins?|(score )?to par|\+\s*\/\s*-|±|vs\.? par|match|status|thru|pos(ition)?|rank|drives?|longest.*|carry|penalt.*|sand.*|up ?& ?downs?|chips?|date|time|tees?|course|players?|name|golfer|hole|holes)$/i, "ignore"],
];
const kindOfLabel = (t: string): RowKind | null => { const b = t.replace(/[:.]+$/, "").trim(); for (const [re, k] of LABEL) if (re.test(b)) return k; return null; };
/** "Sam putts", "Putts (Sam)", "Sam - GIR": a golfer's own statistics row. */
function ownStat(label: string): { name: string; kind: RowKind } | null {
  const m = label.match(/^(.{1,40}?)[\s:(–-]+(putts?|fir|fairways?|gir|greens?)\)?$/i) || null;
  if (m && !kindOfLabel(label)) { const k = kindOfLabel(m[2]); if (k) return { name: m[1].replace(/[\s:(–'-]+$/, "").replace(/'s$/i, "").trim(), kind: k }; }
  const p = label.match(/^(putts?|fir|fairways?|gir|greens?)[\s:(–-]+(.{1,40}?)\)?$/i);
  if (p && !kindOfLabel(label)) { const k = kindOfLabel(p[1]); if (k) return { name: p[2].trim(), kind: k }; }
  return null;
}

// ---- headers ----------------------------------------------------------------------------------------------------------
type Header = { cols: Col[]; labelled: boolean; shift: number; sure: boolean };
function headerOf(cells: string[]): Header | null {
  const try1 = (from: number): Col[] | null => {
    const cols = cells.slice(from).map(colOf); const nums = cols.filter((c): c is number => typeof c === "number");
    if (nums.length < 8) return null;
    for (let i = 1; i < nums.length; i++) if (nums[i] !== nums[i - 1] + 1) return null;      // hole numbers run on: 1, 2, 3 ...
    return nums[0] === 1 || nums[0] === 10 ? cols : null;
  };
  // "HOLE 1 2 3", an empty corner, or no label cell at all
  if (typeof colOf(cells[0]) === "number" && !/hole/i.test(cells[0])) { const c = try1(0); if (c) return { cols: c, labelled: false, shift: 0, sure: true }; }
  const c = try1(1); return c ? { cols: c, labelled: true, shift: 0, sure: true } : null;
}
type Vertical = { at: { col: number; kind: RowKind | "hole" | "player"; name: string }[]; hole: number };
/** A phone list: one line per hole, the columns are Hole, Par, Score, Putts ... or one column per golfer. */
function verticalOf(cells: string[]): Vertical | null {
  const hole = cells.findIndex((c) => /^(hole|holes|#|no\.?)$/i.test(c)); if (hole < 0 || headerOf(cells)) return null;
  const at = cells.map((c, col) => ({ col, name: c, kind: col === hole ? ("hole" as const) : (kindOfLabel(c) ?? (c && asInt(c) == null ? ("player" as const) : ("ignore" as const))) }));
  return at.some((a) => a.kind === "score" || a.kind === "player") ? { at, hole } : null;
}
type Summary = { name: number; total: number; toPar: number; out: number; in_: number };
/** A results list: Player / Total / To par, with no hole columns. */
function summaryOf(cells: string[]): Summary | null {
  if (headerOf(cells) || cells.length < 2) return null;
  const f = (re: RegExp) => cells.findIndex((c) => re.test(c));
  const total = f(/^(total|gross|score|strokes|tot)$/i); const name = f(/^(players?|names?|golfers?)$/i);
  if (total < 0 || (name < 0 && f(/^(pos|rank|#)$/i) < 0)) return null;
  return { name: name < 0 ? (total === 0 ? 1 : 0) : name, total, toPar: f(/^((score )?to par|\+\s*\/\s*-|±|vs\.? par|par)$/i), out: f(/^(out|front.*)$/i), in_: f(/^(in|back.*)$/i) };
}

// ---- lining a row up with the header ----------------------------------------------------------------------------------
const holeCount = (cols: Col[]) => cols.filter((c) => typeof c === "number").length;
type Lined = { byHole: Map<number, string>; out: string; in_: string; tot: string; sure: boolean; doubt?: Set<number> };
const placed = (cols: Col[], vals: string[], sure: boolean): Lined => {
  const l: Lined = { byHole: new Map(), out: "", in_: "", tot: "", sure };
  cols.forEach((c, i) => { const v = vals[i] ?? ""; if (typeof c === "number") l.byHole.set(c, v); else if (c === "out") l.out = v; else if (c === "in") l.in_ = v; else if (c === "tot") l.tot = v; });
  return l;
};
/** How a candidate alignment stands against the card's own arithmetic: impossible, unproven, or proven. */
function judge(l: Lined, lo: number, hi: number): "no" | "maybe" | "proven" {
  let out = 0, inn = 0, fullOut = true, fullIn = true, hasIn = false;
  for (const [h, t] of l.byHole) {
    const n = asInt(t);
    if (n == null) { if (!isDash(t) && t !== "?") { /* unreadable mark: no evidence either way */ } if (h <= 9) fullOut = false; else fullIn = false; continue; }
    if (n < lo || n > hi) return "no";
    if (h <= 9) out += n; else { inn += n; hasIn = true; }
  }
  let proven = false;
  const same = (t: string, sum: number, full: boolean) => { const n = asInt(t); if (n == null || !full) return true; if (n !== sum) return false; proven = true; return true; };
  const hasOut = [...l.byHole.keys()].some((h) => h <= 9);
  if (hasOut && !same(l.out, out, fullOut)) return "no";
  if ((hasIn || !fullIn) && !same(l.in_, inn, fullIn)) return "no";
  if (!same(l.tot, out + inn, fullOut && fullIn)) return "no";
  return proven ? "proven" : "maybe";
}
function choose<T>(a: T[], k: number): T[][] { if (k === 0) return [[]]; if (a.length < k) return []; const [h, ...t] = a; return [...choose(t, k - 1).map((x) => [h, ...x]), ...choose(t, k)]; }
function lineUp(cols: Col[], valsIn: string[], lo: number, hi: number, additive: boolean): Lined {
  let vals = valsIn.slice(); while (vals.length > cols.length && vals[vals.length - 1] === "") vals.pop();
  const totCells = (l: Lined) => [l.out, l.in_, l.tot].map(asInt).filter((n): n is number => n != null);
  const inRange = (l: Lined) => [...l.byHole.values()].every((t) => { const n = asInt(t); return n == null || (n >= lo && n <= hi); });
  // A total standing where a single hole's value belongs (or the other way round) means the row slid.
  const slid = (l: Lined) => additive && (!inRange(l) || totCells(l).some((n) => n < 2 * lo + 7));
  const distinct = (ls: Lined[]) => { const m = new Map<string, Lined>(); for (const l of ls) m.set(JSON.stringify([...l.byHole]), l); return [...m.values()]; };
  const settle = (cands: Lined[], fallback: Lined | null): Lined => {
    const ok = distinct(cands.filter((l) => judge(l, lo, hi) === "proven" && !slid(l)));
    if (additive && ok.length === 1) return { ...ok[0], sure: true };
    if (additive && ok.length > 1) {
      // Several alignments fit the totals (a hole is missing from the row). What they all agree on is proven; the holes
      // they disagree on are left empty and marked, because nothing says which one went missing.
      const l: Lined = { ...ok[0], byHole: new Map(ok[0].byHole), sure: true, doubt: new Set() };
      for (const h of l.byHole.keys()) if (new Set(ok.map((o) => o.byHole.get(h) ?? "")).size > 1) { l.byHole.set(h, "?"); l.doubt!.add(h); }
      const agree = (k: "out" | "in_" | "tot") => new Set(ok.map((o) => o[k])).size === 1; if (!agree("out")) l.out = ""; if (!agree("in_")) l.in_ = ""; if (!agree("tot")) l.tot = "";
      return l;
    }
    return fallback ? { ...fallback, sure: false } : { ...placed(cols, [], false), sure: false };
  };
  const diff = cols.length - vals.length;
  if (diff === 0) {
    const l = placed(cols, vals, true);
    if (!slid(l)) return l;
    // Same number of cells, yet the totals sit under holes: a blank was dropped in one place and added in another.
    const cands: Lined[] = [];
    vals.forEach((v, i) => { if (v !== "" && !isDash(v)) return; const cut = vals.filter((_, k) => k !== i); for (let g = 0; g <= cut.length; g++) cands.push(placed(cols, [...cut.slice(0, g), "", ...cut.slice(g)], true)); });
    return settle(cands, null);
  }
  if (diff > 0) {
    const totals = cols.map((c, i) => (typeof c === "number" ? -1 : i)).filter((i) => i >= 0);
    if (totals.length === diff && vals.length === holeCount(cols)) { // the row carries the holes only
      const l = placed(cols.filter((c) => typeof c === "number"), vals, true); if (inRange(l)) return l;
    }
    if (diff > 2) return settle([], null);
    const cands = choose(cols.map((_, i) => i), diff).map((skip) => { const s = new Set(skip); const keep = cols.filter((_, i) => !s.has(i)); return placed(keep, vals, true); });
    const full = (l: Lined) => { const m = new Map<number, string>(); for (const c of cols) if (typeof c === "number") m.set(c, l.byHole.get(c) ?? ""); return { ...l, byHole: m }; };
    const lastOff = full(placed(cols, vals, false));
    return settle(cands.map(full), slid(lastOff) ? null : lastOff);
  }
  // More cells than columns: a course handicap after the name, a net score at the end, or a cell read twice. Every way of
  // leaving the extra cells out is tried, so a doubled score is not mistaken for an extra column.
  const x = -diff; if (x > 2) return settle([], null);
  const a = placed(cols, vals.slice(0, cols.length), true);
  return settle(choose(vals.map((_, i) => i), x).map((cut) => { const c = new Set(cut); return placed(cols, vals.filter((_, i) => !c.has(i)), true); }), slid(a) ? null : a);
}

// ---- cells ------------------------------------------------------------------------------------------------------------
const NOT_PLAYED = /^(x|nr|n\/r|dnf|pu|p\/u)$/i;
const scoreCell = (t: string): Cell => { const b = bare(t); if (b === "" && !/[^\s()[\]]/.test(t) || isDash(b) && b !== "" || t === "" || NOT_PLAYED.test(b)) return { v: null, blank: true }; const n = asInt(t); return n != null && n >= 1 && n <= 20 ? { v: n, blank: false } : { v: null, blank: false }; };
const relOf = (t: string): number | null => { const b = bare(t).replace(/−/g, "-"); if (/^(E|0)$/i.test(b)) return 0; return /^[+-]\d{1,2}$/.test(b) ? Number(b) : null; };
const firCell = (t: string): SimFir => { const b = bare(t).toLowerCase(); return /^(y|yes|h|hit|✓|✔|1)$/.test(b) || t === "●" ? "hit" : /^(l|left|←)$/.test(b) ? "left" : /^(r|right|→)$/.test(b) ? "right" : /^(n|no|m|miss(ed)?|✗|✘|0)$/.test(b) || t === "○" ? "miss" : null; };
const girCell = (t: string): boolean | null => { const f = firCell(t); return f === "hit" ? true : f === "miss" ? false : null; };
const bound = (n: number | null, lo: number, hi: number) => (n != null && n >= lo && n <= hi ? n : null);

/** "2026-12-14", "Dec 14, 2026", "14 December 2026". A purely numeric day/month order is ambiguous and is not guessed. */
export function printedDate(t: string): string | null {
  const iso = /\b(20\d\d)-(\d{2})-(\d{2})\b/.exec(t); const M = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");
  let y = 0, m = 0, d = 0;
  if (iso) { y = +iso[1]; m = +iso[2]; d = +iso[3]; }
  else {
    const a = /\b([A-Za-z]{3,9})\.? (\d{1,2})(?:st|nd|rd|th)?,? (20\d\d)\b/.exec(t), b = /\b(\d{1,2})(?:st|nd|rd|th)? ([A-Za-z]{3,9})\.?,? (20\d\d)\b/.exec(t);
    const x = a ? [a[1], a[2], a[3]] : b ? [b[2], b[1], b[3]] : null; if (!x) return null;
    m = M.indexOf(x[0].slice(0, 3).toLowerCase()) + 1; d = +x[1]; y = +x[2];
  }
  const dt = new Date(Date.UTC(y, m - 1, d)); if (!m || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

// ---- the parser -------------------------------------------------------------------------------------------------------
type Build = { name: string; score: Map<number, Cell & { sure: boolean }>; rel: Map<number, string>; putts: Map<number, number>; fir: Map<number, SimFir>; gir: Map<number, boolean>; out: number | null; in_: number | null; tot: number | null; toPar: number | null };

export function parseSimCard(reply: any): SimScan | null {
  const rows = rowsOf(reply);
  const players: Build[] = []; const par = new Map<number, number>(), si = new Map<number, number>(), yards = new Map<number, number>();
  const parOf: { out: number | null; in_: number | null; tot: number | null } = { out: null, in_: null, tot: null }; let parUnsure = false;
  const texts: string[] = [str(reply?.course), str(reply?.date)];
  const holesSeen = new Set<number>();
  const byKey = new Map<string, Build>();
  const player = (name: string, occ: number): Build => {
    const key = name.toLowerCase().replace(/[^a-z0-9]/g, "") + "#" + occ; let p = byKey.get(key);
    if (!p) { p = { name, score: new Map(), rel: new Map(), putts: new Map(), fir: new Map(), gir: new Map(), out: null, in_: null, tot: null, toPar: null }; byKey.set(key, p); players.push(p); }
    return p;
  };
  let head: Header | null = null, vert: Vertical | null = null, sum: Summary | null = null;
  let occ = new Map<string, number>(), cur: Build | null = null, title = "", lastTitle = "";
  const orphan: { kind: RowKind; l: Lined }[] = [];
  const stat = (p: Build, kind: RowKind, l: Lined) => {
    if (!l.sure) return;                                   // a statistics row that cannot be lined up is left out
    for (const [h, t] of l.byHole) {
      if (kind === "putts") { const n = bound(asInt(t), 0, 10); if (n != null) p.putts.set(h, n); }
      else if (kind === "fir") { const f = firCell(t); if (f) p.fir.set(h, f); }
      else { const g = girCell(t); if (g != null) p.gir.set(h, g); }
    }
  };
  const totals = (p: Build, l: { out: string; in_: string; tot: string }) => {
    const o = bound(asInt(l.out), 9, 180), i = bound(asInt(l.in_), 9, 180), t = bound(asInt(l.tot), 9, 360);
    if (o != null) p.out = o; if (i != null) p.in_ = i; if (t != null) p.tot = t;
  };
  const nextOf = (name: string): Build => { const k = name.toLowerCase(); const n = (occ.get(k) || 0) + 1; occ.set(k, n); return player(name, n); };

  for (const cells of rows) {
    const h = headerOf(cells);
    if (h) {
      const nums = h.cols.filter((c): c is number => typeof c === "number");
      // A back nine printed as 1-9 again: its holes are 10-18 when the columns end in IN; otherwise that is unproven.
      if (nums[0] === 1 && nums.length === 9 && holesSeen.has(9)) { h.shift = 9; h.sure = h.cols.includes("in"); h.cols = h.cols.map((c) => (typeof c === "number" ? c + 9 : c)); }
      for (const c of h.cols) if (typeof c === "number") holesSeen.add(c);
      head = h; vert = null; sum = null; occ = new Map(); cur = null; lastTitle = title; title = "";
      continue;
    }
    const v = verticalOf(cells);
    if (v) { vert = v; head = null; sum = null; occ = new Map(); lastTitle = title; title = ""; continue; }
    const s = summaryOf(cells);
    if (s && !holesSeen.size) { sum = s; head = null; vert = null; continue; }

    if (sum) {
      const name = str(cells[sum.name]); const tot = bound(asInt(str(cells[sum.total])), 18, 250);
      if (tot != null && name && !kindOfLabel(name)) {
        const p = nextOf(name); p.tot = tot; p.toPar = sum.toPar >= 0 ? relOf(str(cells[sum.toPar])) : null;
        p.out = sum.out >= 0 ? bound(asInt(str(cells[sum.out])), 9, 180) : null; p.in_ = sum.in_ >= 0 ? bound(asInt(str(cells[sum.in_])), 9, 180) : null;
        continue;
      }
      if (/^par$/i.test(name) && tot != null) { parOf.tot = tot; continue; }
    }
    if (vert) {
      const hole = bound(asInt(str(cells[vert.hole]).replace(/^(hole|h|#)\s*/i, "")), 1, 18); const c = colOf(str(cells[vert.hole]));
      if (hole != null && !(cells.length < vert.at.length)) {
        holesSeen.add(hole); let last: Build | null = null; const o = new Map<string, number>();
        for (const a of vert.at) {
          const t = str(cells[a.col]);
          if (a.kind === "par") { const n = bound(asInt(t), 3, 6); if (n != null) par.set(hole, n); }
          else if (a.kind === "si") { const n = bound(asInt(t), 1, 18); if (n != null) si.set(hole, n); }
          else if (a.kind === "yards") { const n = bound(asInt(t.replace(/\s*(y|yds?|yards?|m)$/i, "")), 40, 999); if (n != null) yards.set(hole, n); }
          else if (a.kind === "score" || a.kind === "player") { const nm = a.kind === "player" ? a.name : lastTitle; const k = nm.toLowerCase(); const n = (o.get(k) || 0) + 1; o.set(k, n); last = player(nm, n); if (relOf(t) != null && /^[+-]|^E$/i.test(bare(t))) last.rel.set(hole, t); else last.score.set(hole, { ...scoreCell(t), sure: true }); }
          else if (last && (a.kind === "putts" || a.kind === "fir" || a.kind === "gir")) stat(last, a.kind, { byHole: new Map([[hole, t]]), out: "", in_: "", tot: "", sure: true });
        }
        continue;
      }
      if (hole != null) { holesSeen.add(hole); continue; }     // a short line: which cell is missing cannot be known
      if (c === "out" || c === "in" || c === "tot") {
        const o = new Map<string, number>();
        for (const a of vert.at) {
          const n = asInt(str(cells[a.col])); if (n == null) continue;
          if (a.kind === "par") { if (c === "out") parOf.out = n; else if (c === "in") parOf.in_ = n; else parOf.tot = n; }
          else if (a.kind === "score" || a.kind === "player") { const nm = a.kind === "player" ? a.name : lastTitle; const k = nm.toLowerCase(); const i = (o.get(k) || 0) + 1; o.set(k, i); totals(player(nm, i), { out: c === "out" ? String(n) : "", in_: c === "in" ? String(n) : "", tot: c === "tot" ? String(n) : "" }); }
        }
        continue;
      }
    }
    if (head && cells.length > 6) {
      // The label is the first cell unless it is itself a value (the model dropped the label column).
      let label = cells[0], vals = cells.slice(1);
      if (label !== "" && (asInt(label) != null || relOf(label) != null) && cells.length <= head.cols.length) { label = ""; vals = cells; }
      while (vals.length > head.cols.length && vals[0] && /[A-Za-z]{2,}/.test(vals[0]) && !NOT_PLAYED.test(vals[0])) { label = `${label} ${vals[0]}`.trim(); vals = vals.slice(1); }
      const own = ownStat(label); let kind = own ? own.kind : kindOfLabel(label);
      const nums = vals.map(asInt).filter((n): n is number => n != null);
      if (!kind && nums.length >= 6 && nums.filter((n) => n > 60).length > nums.length / 2) kind = "yards";   // a tee's yardage row, named by its colour
      if (!kind) kind = "score";
      if (kind === "ignore") continue;
      const sureHead = head.sure;
      const line = (lo: number, hi: number, additive: boolean) => { const l = lineUp(head!.cols, vals, lo, hi, additive); return { ...l, sure: l.sure && sureHead }; };
      if (kind === "par") {
        const l = line(3, 6, true); if (!l.sure) parUnsure = true;
        for (const [n, t] of l.byHole) { const p = bound(asInt(t), 3, 6); if (p != null) par.set(n, p); }
        if (asInt(l.out) != null) parOf.out = asInt(l.out); if (asInt(l.in_) != null) parOf.in_ = asInt(l.in_); if (asInt(l.tot) != null) parOf.tot = asInt(l.tot);
        continue;
      }
      if (kind === "si") { const l = line(1, 18, false); if (l.sure) for (const [n, t] of l.byHole) { const x = bound(asInt(t), 1, 18); if (x != null) si.set(n, x); } continue; }
      if (kind === "yards") { const l = line(40, 999, true); if (l.sure && !yards.has([...l.byHole.keys()][0])) for (const [n, t] of l.byHole) { const x = bound(asInt(t), 40, 999); if (x != null) yards.set(n, x); } continue; }
      if (kind === "putts" || kind === "fir" || kind === "gir") {
        const l = kind === "putts" ? line(0, 10, true) : line(0, 1, false);
        const p = own ? players.find((x) => x.name.toLowerCase() === own.name.toLowerCase()) || null : cur;
        if (p) stat(p, kind, l); else orphan.push({ kind, l });
        continue;
      }
      const isScoreLabel = label === "" || kindOfLabel(label) === "score";
      const name = isScoreLabel ? (title || lastTitle) : label.replace(/\s*\([^)]*\)\s*$/, "").trim() || label;
      const rel = vals.filter((t) => relOf(t) != null).length, signed = vals.filter((t) => /^[+-]\d|^E$/i.test(bare(t).replace(/−/g, "-"))).length;
      if (signed >= 2 && rel >= vals.filter((t) => t !== "").length / 2) {           // a row of -1 / E / +1 against par
        const l = placed(head.cols, vals.length === head.cols.length ? vals : [], sureHead); cur = nextOf(name); for (const [n, t] of l.byHole) if (t) cur.rel.set(n, t); totals(cur, l); title = "";
        continue;
      }
      const l = line(1, 20, true);
      cur = nextOf(name); totals(cur, l); title = "";
      for (const [n, t] of l.byHole) { const c = scoreCell(t); cur.score.set(n, { ...c, sure: l.sure }); }
      continue;
    }
    const one = cells.filter((c) => c !== "").join(" "); texts.push(one);
    if (one && !kindOfLabel(one) && one.length <= 40 && /[A-Za-z]/.test(one) && !/\d{2}/.test(one)) title = one;
  }
  // Statistics printed above the only golfer's scores, or beside a card with one golfer, are that golfer's.
  if (players.length === 1) for (const o of orphan) stat(players[0], o.kind, o.l);

  // ---- a card with no hole table: totals from its text
  const flat = texts.join("\n");
  if (!players.length) {
    for (const t of texts) {
      const m = /^([A-Za-z][A-Za-z .'’-]{0,30}?)[\s:]+(\d{2,3})\s*(?:\(?\s*([+−-]\d{1,2}|E)\s*\)?)?$/.exec(t); if (!m) continue;
      const tot = bound(Number(m[2]), 18, 250); if (tot == null) continue;
      const k = kindOfLabel(m[1]); const anon = k === "score" || /^(total|gross|final|18 holes?|round)( score| total)?$/i.test(m[1]);
      if (k && !anon || /^(par|front|back|out|in|yards|rating|slope|age|net)\b/i.test(m[1])) continue;
      if (anon && players.length) continue;
      const p = nextOf(anon ? "" : m[1].trim()); p.tot = tot; p.toPar = m[3] ? relOf(m[3]) : null;
    }
  }
  // Printed to-par rows become strokes only when par is known and the golfer's printed total proves the reading.
  for (const p of players) if (p.rel.size && !p.score.size) {
    const cellsOk = [...p.rel].map(([h, t]) => { const r = relOf(t), q = par.get(h); return [h, r != null && q != null && q + r >= 1 ? q + r : null] as const; });
    const all = cellsOk.every(([, n]) => n != null), total = cellsOk.reduce((a, [, n]) => a + (n || 0), 0); const proven = all && p.tot != null && p.tot === total;
    for (const [h, n] of cellsOk) p.score.set(h, { v: proven ? n : null, blank: false, sure: proven });
  }

  const real = players.filter((p) => p.score.size ? [...p.score.values()].some((c) => c.v != null || !c.blank) || p.tot != null : p.tot != null).slice(0, 8);
  if (!real.length) return null;
  const anyHole = real.some((p) => [...p.score.values()].some((c) => c.v != null || !c.blank));
  let holeNums = anyHole ? [...holesSeen].sort((a, b) => a - b) : [];
  // Nobody has anything on a printed back nine: a nine-hole round on an eighteen-hole card.
  const used = (lo: number, hi: number) => real.some((p) => [...p.score].some(([h, c]) => h >= lo && h <= hi && (c.v != null || !c.blank)));
  if (holeNums.length > 9 && !used(10, 18)) holeNums = holeNums.filter((h) => h <= 9); else if (holeNums.length > 9 && !used(1, 9)) holeNums = holeNums.filter((h) => h >= 10);
  if (anyHole) { const lo = holeNums[0] >= 10 ? 10 : 1, n = holeNums.length > 9 || holeNums[holeNums.length - 1] > 9 && lo === 1 ? 18 : 9; holeNums = Array.from({ length: n }, (_, i) => lo + i); }
  const said = /\b(18|9|eighteen|nine)[ -]?holes?\b/i.exec(flat);
  const holes: 9 | 18 | null = anyHole ? (holeNums.length as 9 | 18) : said ? (/^(9|nine)$/i.test(said[1]) ? 9 : 18) : real.some((p) => p.out != null && p.in_ != null) ? 18 : null;
  const parRow = holeNums.map((h) => par.get(h) ?? null);
  const sumOf = (a: (number | null)[]) => (a.length && a.every((x) => x != null) ? a.reduce((t: number, x) => t + (x as number), 0) : null);
  if (anyHole && sumOf(parRow) != null) {
    const front = holeNums.map((h, i) => (h <= 9 ? parRow[i] : null)).filter((x) => x != null) as number[], back = holeNums.map((h, i) => (h > 9 ? parRow[i] : null)).filter((x) => x != null) as number[];
    const add = (a: number[]) => a.reduce((t, x) => t + x, 0);
    if (front.length && parOf.out != null && parOf.out !== add(front) || back.length && parOf.in_ != null && parOf.in_ !== add(back) || holes === 18 && parOf.tot != null && parOf.tot !== add([...front, ...back])) parUnsure = true;
  }
  const parText = /\bpar[\s:]*(\d{2})\b/i.exec(flat);
  const out: SimScanPlayer[] = real.map((p) => {
    const cells = holeNums.map((h) => p.score.get(h) || { v: null, blank: true, sure: true });
    const scores = cells.map((c) => c.v), unsure = cells.map((c) => (c.v != null ? !c.sure : !c.blank || !c.sure));
    // A blank hole in a nine whose printed total is MORE than the holes shown: the total counts a score the row does not
    // show, so the row may have slid by a hole. Every hole of that nine needs a look.
    const visible = (lo: number, hi: number) => holeNums.reduce((t, h, i) => t + (h >= lo && h <= hi ? scores[i] || 0 : 0), 0);
    for (const [lo, hi, own, other] of [[1, 9, p.out, p.in_], [10, 18, p.in_, p.out]] as const) {
      const at = holeNums.map((h, i) => (h >= lo && h <= hi ? i : -1)).filter((i) => i >= 0); if (!at.length || !at.some((i) => scores[i] != null)) continue;
      const printed = own ?? (p.tot != null && other != null ? p.tot - other : holes === 9 ? p.tot : null);
      if (printed != null && at.some((i) => scores[i] == null && !unsure[i]) && !at.some((i) => scores[i] == null && unsure[i]) && printed !== visible(lo, hi)) for (const i of at) unsure[i] = true;
    }
    const notes: SimScanPlayer["notes"] = [];
    const part = (lo: number, hi: number, printed: number | null, name: "out" | "in" | "total") => {
      const v = holeNums.map((h, i) => (h >= lo && h <= hi ? scores[i] : undefined)).filter((x) => x !== undefined) as (number | null)[];
      const s = sumOf(v); if (s != null && printed != null && s !== printed) notes.push({ part: name, printed, sum: s });
    };
    part(1, 9, p.out, "out"); part(10, 18, p.in_, "in"); if (holes === 18 || p.out == null && p.in_ == null) part(1, 18, p.tot, "total");
    const total = p.tot ?? (p.out != null && p.in_ != null ? p.out + p.in_ : holes === 9 ? p.out ?? p.in_ : null);
    return { name: p.name.slice(0, 40), scores, unsure, putts: holeNums.map((h) => p.putts.get(h) ?? null), fir: holeNums.map((h) => ((par.get(h) ?? 4) > 3 ? p.fir.get(h) ?? null : null)), gir: holeNums.map((h) => p.gir.get(h) ?? null), total, toPar: p.toPar, notes };
  });
  const course = str(reply?.course) || (/^course[\s:]+(.{3,80})$/im.exec(flat)?.[1] ?? "");
  return {
    kind: "sim", course: course.slice(0, 120), platform: str(reply?.system).slice(0, 40), date: printedDate(flat), holes, holeNums,
    par: parRow, si: holeNums.map((h) => si.get(h) ?? null), yards: holeNums.map((h) => yards.get(h) ?? null),
    parTotal: anyHole ? null : bound(parOf.tot ?? (parText ? Number(parText[1]) : null), 27, 90), parUnsure, players: out,
  };
}
/** How much of a card was read: what the server compares models by. */
export const simScanScore = (s: SimScan | null): number => (!s ? 0 : Math.max(...s.players.map((p) => p.scores.filter((v, i) => v != null && !p.unsure[i]).length * 2 + (p.total != null ? 1 : 0))));
