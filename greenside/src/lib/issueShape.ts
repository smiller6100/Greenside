// Package 16 — what an issue report may contain. Shared by the app (what it collects and shows before sending) and the
// Worker (what it accepts): anything not listed here is dropped on arrival, whoever sent it. Pure; unit-tested.
export const ISSUE_CATS = [["map", "Map"], ["card", "Scorecard"], ["scoring", "Scoring"], ["account", "Account"], ["event", "Event"], ["other", "Other"]] as const;
export type IssueCat = (typeof ISSUE_CATS)[number][0];
export const catLabel = (c: string) => ISSUE_CATS.find(([k]) => k === c)?.[1] || "Other";
/** Diagnostics. Every value is one the app itself can produce (SHAPE): a list, a fixed sentence or a version number. The
 *  only words from outside are the names of the course and its nines, and the server puts the catalog's own in their place
 *  when it knows the course. Never here: a round or event code, a person's name, an account, a location, an address. */
export type IssueDiag = { version?: string; build?: string; screen?: string; device?: string; browser?: string; installed?: boolean; online?: boolean; course?: string; courseId?: string; layout?: string; nines?: string[]; hole?: number; map?: string; sync?: string };
export const LAYOUT_NAME: Record<string, string> = { "18": "18 holes", front9: "Front nine", back9: "Back nine", "9": "Nine holes", nines: "Named nines" };
const SCREENS: Record<string, string> = { r: "Round", stats: "Stats", profile: "Settings", cup: "Ryder Cup", tournaments: "Tournaments", t: "Tournament", bag: "My Bag", friends: "Friends", play: "Schedule", import: "Add a round", join: "Join an event", signup: "Event sign-up", manage: "Event sign-up", claim: "Event sign-up", gci: "Check-in", i: "Invitation", watch: "Live scores", tv: "Clubhouse display", "pace-share": "Share pace", admin: "Platform administration" };
const SECTIONS = ["overview", "outings", "tournaments", "leagues", "cups", "live", "clubhouse", "reports", "course", "staff", "settings"];
const SCREEN = new Set([...Object.values(SCREENS), "History", "Round report", "League", "Leagues", "Home", "Other", "Course Management", ...SECTIONS.map((x) => "Course Management: " + x)]);
const DEVICE = new Set(["iPhone", "iPad", "Android phone", "Android tablet", "Windows computer", "Mac", "Chromebook", "Linux computer", "Other device"]);
const SYNC = /^(\d{1,4} scores? needs? a choice|\d{1,4} not sent yet|cannot be saved on this device|not connected|Up to date)$/;
const SHAPE: Partial<Record<keyof IssueDiag, (v: string) => boolean>> = {
  version: (v) => /^v\d{1,4}$/.test(v), build: (v) => /^(dev|\d{4}-\d{2}-\d{2}(\u00b7[0-9a-f]{4,12})?)$/.test(v), screen: (v) => SCREEN.has(v), device: (v) => DEVICE.has(v),
  browser: (v) => /^((Edge|Opera|Samsung Internet|Firefox|Chrome|Safari) \d{1,4}(\.\d{1,3})?|Other browser)(, iOS \d{1,3})?$/.test(v), layout: (v) => v in LAYOUT_NAME,
  map: (v) => /^(Loading|Hidden while it is checked|Loaded, \d{1,2} of \d{1,2} holes(, saved copy)?|The course has no location|Not available offline|Could not be loaded|No map)$/.test(v),
  sync: (v) => v.length < 160 && v.split(", ").every((x) => SYNC.test(x)), courseId: (v) => /^c_[A-Za-z0-9_-]{1,64}$/.test(v),
};
const clean = (v: unknown, n: number) => String(v ?? "").replace(/[\u0000-\u001f\u007f<>]+/g, " ").replace(/\s+/g, " ").trim().slice(0, n);
export function cleanDiag(raw: any): IssueDiag {
  const out: any = {}, r = raw && typeof raw === "object" ? raw : {};
  for (const [k, fits] of Object.entries(SHAPE)) if (typeof r[k] === "string" && fits!(r[k])) out[k] = r[k];
  const course = typeof r.course === "string" ? hide(clean(r.course, 90)) : ""; if (course) out.course = course;
  for (const k of ["installed", "online"]) if (typeof r[k] === "boolean") out[k] = r[k];
  const h = Number(r.hole); if (Number.isInteger(h) && h >= 1 && h <= 36) out.hole = h;
  const nines = (Array.isArray(r.nines) ? r.nines : []).filter((x: any) => typeof x === "string").map((x: string) => hide(clean(x, 20))).filter(Boolean).slice(0, 4); if (nines.length) out.nines = nines;
  return out;
}
/** The nine and the hole on it: hole 12 of Red and White is White 3. null when the round's nines are not named. */
export const onNine = (d: IssueDiag): { nine: string; at: number } | null => { const n = d.nines && d.hole ? d.nines[Math.floor((d.hole - 1) / 9)] : null; return n ? { nine: n, at: ((d.hole! - 1) % 9) + 1 } : null; };
/** Everything a report carries besides the words and the picture, in the words the person sees before sending. */
export function diagRows(d: IssueDiag): [string, string][] {
  const yes = (v?: boolean) => (v === true ? "Yes" : v === false ? "No" : undefined), on = onNine(d);
  const rows: [string, string | undefined][] = [["App version", d.version], ["Build", d.build], ["Screen", d.screen], ["Device", d.device], ["Browser", d.browser], ["Installed on the home screen", yes(d.installed)], ["Online", yes(d.online)], ["Course", d.course], ["Course record", d.courseId],
    ["Layout", d.nines?.join(" and ") || (d.layout ? LAYOUT_NAME[d.layout] : undefined)], ["Hole", d.hole ? `${d.hole}${on && d.nines!.length > 1 ? ` (${on.nine} ${on.at})` : ""}` : undefined], ["Map", d.map], ["Scoring", d.sync]];
  return rows.filter((x): x is [string, string] => !!x[1]);
}
/** Things people paste without meaning to: passwords, keys and links that carry them, e-mail addresses, phone numbers and
 *  exact positions. Replaced before anything is stored. */
export function hide(s: string): string {
  return s.replace(/\b(pass(?:word|code)?|pwd|pin|secret|token|api[ _-]?key)\b(\s*(?:is|was|=|:)\s*)\S+/gi, "$1$2[removed]")
    .replace(/https?:\/\/\S+/gi, (u) => { try { return new URL(u).hostname + " link"; } catch { return "link"; } })
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, "[e-mail]")
    .replace(/-?\d{1,3}\.\d{4,}/g, "[location]")
    .replace(/(?:\+?\d[\s().-]?){9,}\d/g, "[number]")
    .replace(/\b(?=[A-Za-z0-9_-]*\d)(?=[A-Za-z0-9_-]*[A-Za-z])[A-Za-z0-9_-]{20,}\b/g, "[removed]");
}
export const cleanText = (v: unknown, n = 1000) => hide(String(v ?? "").replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "").replace(/\n{3,}/g, "\n\n").trim()).slice(0, n);
/** The app's own errors. An error's message can quote anything that was on the screen, so it is NEVER sent: the phone sends
 *  what kind of error it was (a name from ERR and a category from WHAT) and where in the app's own files it happened. The
 *  server accepts nothing else. null = not a fault of the app (a dropped connection, a cancelled request, an extension). */
export type Fault = { name: string; what: string; file: string; spot: string };
const ERR = new Set(["Error", "TypeError", "ReferenceError", "RangeError", "SyntaxError", "URIError", "EvalError", "AggregateError", "InternalError", "InvalidStateError", "NotFoundError", "HierarchyRequestError", "DataCloneError", "QuotaExceededError", "SecurityError", "NotAllowedError", "NotSupportedError", "InvalidCharacterError", "IndexSizeError", "TransactionInactiveError"]);
const WHAT: [string, RegExp][] = [["storage was full", /quota/i], ["too many updates", /maximum call stack|too much recursion|too many re-?renders|maximum update depth|react error #(185|301)\b/i], ["a screen could not be drawn", /react error|hydrat|rendered (more|fewer) hooks/i], ["something called was not a function", /is not a (function|constructor)|is not callable/i],
  ["a value was missing", /undefined|null is not|of null|can't access|not an object/i], ["a name was not found", /is not defined|can't find variable|before initiali[sz]ation/i], ["the page changed unexpectedly", /removeChild|insertBefore|not a child|node/i], ["the data could not be read", /json|unexpected (token|end|identifier)|unterminated|parse/i], ["a value was out of range", /invalid (array|string|date|time|count)|out of range|precision|infinity/i], ["storage was not available", /storage|database|indexeddb|transaction|insecure/i]];
const KINDS = new Set([...WHAT.map(([k]) => k), "other"]);
export function faultOf(err: any): Fault | null {
  const name = String(err?.name || "Error").slice(0, 60), msg = String(err?.message ?? (typeof err === "string" ? err : "")).slice(0, 600), stack = String(err?.stack || "").slice(0, 4000);
  if (!msg || /^script error/i.test(msg) || /abort|cancel/i.test(name + " " + msg) || /failed to fetch|load failed|networkerror|network ?connection|timed? ?out|dynamically imported module|importing a module|preload css|resizeobserver|extension/i.test(msg)) return null;
  const at = /\/assets\/([A-Za-z][A-Za-z0-9]{0,30})-[A-Za-z0-9_-]{6,12}\.js:(\d{1,6}):(\d{1,7})/.exec(stack);
  return { name: ERR.has(name) ? name : "Error", what: WHAT.find(([, re]) => re.test(msg))?.[0] || "other", file: at ? at[1] : "", spot: at ? `${at[2]}:${at[3]}` : "" };
}
export function cleanFault(r: any): Fault | null {
  if (!r || typeof r !== "object" || !ERR.has(r.name) || !KINDS.has(r.what)) return null;
  const file = typeof r.file === "string" && /^[A-Za-z][A-Za-z0-9]{0,30}$/.test(r.file) ? r.file : "";
  return { name: r.name, what: r.what, file, spot: file && typeof r.spot === "string" && /^\d{1,6}:\d{1,7}$/.test(r.spot) ? r.spot : "" };
}
export const faultTitle = (f: Fault) => `${f.name}: ${f.what === "other" ? "not one of the known kinds" : f.what}${f.file ? `, in ${f.file}` : ""}`;
/** What the golfer or member of staff was looking at, by name. The address itself never travels: it can hold a code. */
export function screenOf(hash: string): string {
  const s = hash.replace(/^#\/?/, "").split("?")[0].split("/").filter(Boolean), a = s[0] || "";
  if (a === "org") return "Course Management" + (SECTIONS.includes(s[1]) ? ": " + s[1] : "");
  if (a === "history") return s[1] ? "Round report" : "History"; if (a === "leagues") return s[1] ? "League" : "Leagues";
  return a ? (Object.prototype.hasOwnProperty.call(SCREENS, a) ? SCREENS[a] : "Other") : "Home";
}
