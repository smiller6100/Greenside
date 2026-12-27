// Simulator golf (SIM) — how a simulator round is stored, and the one place that decides what is a simulator round.
//
// A simulator round is an ordinary account round record (same store, sync, dates, deletion and restore) with a `sim`
// object. Its card is SEALED inside `sim`: the record's own course / scores / stats are left empty.
//   Why: a phone still running an older build, or an older server after a rollback, knows nothing about `sim`. Several of
//   those readers take any stored round and work out a handicap or an average from course + scores without asking what
//   kind of round it is. With nothing there to read, they can only list the round (course, date, "Finished"); they cannot
//   count it in an outdoor handicap, a personal best or a friend's view. The full card travels untouched and is back as
//   soon as the current build opens it.
// Screens that show a simulator round open it with openSim(); everything else keeps ignoring it.
// Pure: no DOM, no storage, no imports from the history pipeline (which imports this file).

export type SimHole = { num: number; par: number | null; si: number | null; yards: number | null };
/** One hole's optional statistics, in the same shape a live round uses; `gir` only when the card printed it. */
export type SimStat = { putts?: number; fir?: boolean; fwMiss?: "L" | "R"; gir?: boolean };
export type SimInfo = {
  v: 1;
  holes: 9 | 18;
  course: SimHole[];                    // empty for a total-only round
  scores: Record<string, number>;       // by hole number; a blank hole is absent, never 0 or par
  stats: Record<string, SimStat>;
  totalOnly?: true;
  gross?: number;                       // total-only: the score the golfer entered
  par?: number;                         // total-only: the par the golfer entered, if any
  platform?: string;
  putting?: "auto" | "played";
  gimmies?: boolean;
  mulligans?: boolean;
  open?: true;                          // still being played (Package 14 started these from Home): resumed, never counted, no score needed yet
  at?: Record<string, number>;          // when each hole was last entered or cleared: a round carried on by two phones keeps both
};

export const SIM_NAME_MAX = 120, SIM_PLATFORM_MAX = 40;
export const isSimulator = (r: any): boolean => !!(r && r.sim && typeof r.sim === "object");
export const isSimOpen = (r: any): boolean => isSimulator(r) && r.sim.open === true;
export const isSimTotalOnly = (r: any): boolean => isSimulator(r) && r.sim.totalOnly === true;

const text = (v: unknown, max: number) => String(v ?? "").replace(/[\u0000-\u001f\u007f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
const int = (v: unknown, lo: number, hi: number): number | null => (typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi ? v : null);
/** What a total can be for a round of this length: wide enough for any golfer, tight enough to catch a typing slip. */
export const grossRange = (holes: number): [number, number] => [holes * 2, holes * 12];
export const parRange = (holes: number): [number, number] => [holes * 3, holes * 5];

/** A `sim` object as it may be stored: known fields only, every value in range. null when it holds no result at all. */
export function cleanSim(raw: any): SimInfo | null {
  if (!raw || typeof raw !== "object") return null;
  const holes = raw.holes === 9 ? 9 : raw.holes === 18 ? 18 : null;
  if (!holes) return null;
  const settings: Partial<SimInfo> = {};
  const platform = text(raw.platform, SIM_PLATFORM_MAX); if (platform) settings.platform = platform;
  if (raw.putting === "auto" || raw.putting === "played") settings.putting = raw.putting;
  if (typeof raw.gimmies === "boolean") settings.gimmies = raw.gimmies;
  if (typeof raw.mulligans === "boolean") settings.mulligans = raw.mulligans;
  if (raw.totalOnly === true) {
    const gross = int(raw.gross, ...grossRange(holes)); if (gross == null) return null;
    const par = int(raw.par, ...parRange(holes));
    return { v: 1, holes, course: [], scores: {}, stats: {}, totalOnly: true, gross, ...(par != null ? { par } : {}), ...settings };
  }
  const seen = new Set<number>(); const course: SimHole[] = [];
  for (const h of Array.isArray(raw.course) ? raw.course.slice(0, 18) : []) {
    const num = int(h?.num, 1, 18); if (num == null || seen.has(num)) return null;
    seen.add(num); course.push({ num, par: int(h.par, 2, 7), si: int(h.si, 1, 18), yards: int(h.yards, 1, 999) });
  }
  if (course.length !== holes) return null;
  const scores: Record<string, number> = {}, stats: Record<string, SimStat> = {};
  for (const h of course) {
    const s = int(raw.scores?.[h.num], 1, 20); if (s != null) scores[h.num] = s;
    const c = raw.stats?.[h.num]; if (!c || typeof c !== "object") continue;
    const out: SimStat = {};
    const putts = int(c.putts, 0, 20); if (putts != null) out.putts = putts;
    if (typeof c.fir === "boolean") { out.fir = c.fir; if (!c.fir && (c.fwMiss === "L" || c.fwMiss === "R")) out.fwMiss = c.fwMiss; }
    if (typeof c.gir === "boolean") out.gir = c.gir;
    if (Object.keys(out).length) stats[h.num] = out;
  }
  const open = raw.open === true;
  if (!open && !Object.keys(scores).length) return null;
  const at: Record<string, number> = {};
  if (raw.at && typeof raw.at === "object") for (const h of course) { const t = int(raw.at[h.num], 1, 9e15); if (t != null) at[h.num] = t; }
  return { v: 1, holes, course, scores, stats, ...settings, ...(open ? { open: true as const } : {}), ...(Object.keys(at).length ? { at } : {}) };
}

// ---- a round being played ------------------------------------------------------------------------------------------
// It is stored like every simulator round (sealed, so nothing that does not know `sim` can count it) with `open`, from
// the moment it is started: there is never an outdoor round behind it. A build that does not know `open` lists it as a
// simulator round and can still edit it.
const cellOf = (s: SimInfo, n: string | number) => JSON.stringify([s.scores[n] ?? null, s.stats[n] ?? null]);
const BLANK = "[null,null]";
/** When this copy's hole was last entered or cleared. A copy without hole times (an older app or server drops them)
 *  counts from when it was saved; 0 = not known. */
const timeOf = (s: SimInfo, savedAt: unknown, n: string | number): number => s.at?.[n] ?? (s.at || cellOf(s, n) === BLANK ? 0 : Number(savedAt) || 0);
/** The time of every hole that differs from the stored copy `prev`, saved at `prevAt`. A round entered after it was played keeps no times. */
export function stampSim(sim: SimInfo, prev: SimInfo | null, now: number, prevAt?: number): SimInfo {
  if (sim.totalOnly || (!sim.open && !prev?.open && !prev?.at)) return sim;
  const at: Record<string, number> = {};
  for (const { num: n } of sim.course) {
    const was = prev ? timeOf(prev, prevAt, n) : 0, t = cellOf(sim, n) !== (prev ? cellOf(prev, n) : BLANK) ? Math.max(now, was + 1) : was;
    if (t) at[n] = t;
  }
  return Object.keys(at).length ? { ...sim, at } : sim;
}
/** Two copies of one simulator round, `win` the later save. Hole by hole the later entry stands, and its TIME is kept even
 *  when both copies show the same score: 5, changed to 6 and back to 5, is a newer 5, and a 6 that arrives late must lose
 *  to it. The same instant on both phones is settled the same way whichever copy comes first. A finished round stays
 *  finished. Rounds without hole times (entered after they were played) are not mixed: the later save stands. */
export function mergeSim<T extends { savedAt?: number }>(win: T, lose: T): T {
  const a = (win as any).sim as SimInfo, b = (lose as any).sim as SimInfo;
  if (!a || !b || a.totalOnly || b.totalOnly || !(a.at || b.at)) return win;
  const scores = { ...a.scores }, stats = { ...a.stats }, at: Record<string, number> = {};
  let changed = false, ahead = !a.open && !!b.open;
  for (const { num: n } of a.course) {
    const ta = timeOf(a, win.savedAt, n), tb = timeOf(b, lose.savedAt, n), ca = cellOf(a, n), cb = cellOf(b, n);
    const theirs = tb > ta || (tb === ta && tb > 0 && ca !== cb && (ca === BLANK || (cb !== BLANK && cb > ca)));
    const t = theirs ? tb : ta; if (t) at[n] = t;
    if (ta > tb) ahead = true;
    if (!theirs) continue;
    changed = true;
    if (b.scores[n] == null) delete scores[n]; else scores[n] = b.scores[n];
    if (b.stats[n]) stats[n] = b.stats[n]; else delete stats[n];
  }
  const ended = !!a.open && !b.open;
  if (ahead && Number(win.savedAt) === Number(lose.savedAt)) changed = true;   // one save time, two contents: a new one, so every device sees there is something to fetch
  if (!(changed || ended) || !((a.open && !ended) || Object.keys(scores).length)) return win;
  const { open: _o, at: _t, ...rest } = a;
  return { ...win, sim: { ...rest, scores, stats, ...(a.open && !ended ? { open: true as const } : {}), ...(Object.keys(at).length ? { at } : {}) }, savedAt: Math.max(Number(win.savedAt) || 0, Number(lose.savedAt) || 0) + 1 };
}

/** The stored record: identity and dates from `base`, the card sealed inside `sim`, only the golfer's own row. */
export function sealSim(base: any, sim: SimInfo): any {
  const me = text(base.me, 20) || "ip1";
  const own = (Array.isArray(base.players) ? base.players : []).find((p: any) => p && p.id === me);
  const played = Number(base.playedAt) || Number(base.endedAt) || Number(base.savedAt) || Date.now();
  const courseName = text(base.courseName, SIM_NAME_MAX);
  const out: any = {
    code: String(base.code), savedAt: Number(base.savedAt) || Date.now(), playedAt: played, endedAt: Number(base.endedAt) || played, me,
    name: courseName || "Simulator round", courseName,
    players: [{ id: me, name: text(own?.name, 40) || "You" }], course: [], scores: {}, stats: {},
    formats: { gross: true }, handicapMode: "gross", teamMode: "individual", outing: false, eventId: "-", env: base.env === "test" ? "test" : "prod",
    source: base.source === "casual" ? "casual" : "import",
    imported: true,             // an older build then treats it as an entered past round: no live card to look for
    handicapExcluded: true,     // the flag older builds already honour (Ryder Cup matches use it)
    sim,
  };
  if (typeof base.courseId === "string" && base.courseId) out.courseId = base.courseId.slice(0, 200);
  if (typeof base.courseLayout === "string" && base.courseLayout) out.courseLayout = base.courseLayout.slice(0, 20);
  if (typeof base.teeName === "string" && base.teeName) out.teeName = text(base.teeName, 40);
  for (const k of ["acct", "restore", "restoreGen", "hidden", "editedAt"]) if (base[k] !== undefined) out[k] = base[k];
  return out;
}

/** The same round opened for display and simulator statistics. Never written back to storage. */
export function openSim<T = any>(r: T): T {
  if (!isSimulator(r)) return r;
  const s = (r as any).sim as SimInfo; const me = String((r as any).me);
  if (s.totalOnly) return { ...(r as any), course: [], scores: {}, stats: {} };
  return { ...(r as any), course: s.course || [], holeNums: (s.course || []).map((h) => h.num), scores: { [me]: s.scores || {} }, stats: { [me]: s.stats || {} } };
}

/** The settings the golfer recorded, in a few words. */
export function simSettings(s: Partial<SimInfo> | null | undefined): string[] {
  if (!s) return [];
  return [s.platform || "", s.putting === "auto" ? "Automatic putting" : s.putting === "played" ? "Putted out" : "", s.gimmies ? "Gimmies" : "", s.mulligans ? "Mulligans" : ""].filter(Boolean);
}
