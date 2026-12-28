// Package 16 — what an issue report may contain. Shared by the app (what it collects and shows before sending) and the
// Worker (what it accepts): anything not listed here is dropped on arrival, whoever sent it. Pure; unit-tested.
export const ISSUE_CATS = [["map", "Map"], ["card", "Scorecard"], ["scoring", "Scoring"], ["account", "Account"], ["event", "Event"], ["other", "Other"]] as const;
export type IssueCat = (typeof ISSUE_CATS)[number][0];
export const catLabel = (c: string) => ISSUE_CATS.find(([k]) => k === c)?.[1] || "Other";
/** Diagnostics. Never here: a round or event code, a name, an account, a location, an address with its parameters. */
export type IssueDiag = { version?: string; build?: string; screen?: string; device?: string; browser?: string; installed?: boolean; online?: boolean; course?: string; courseId?: string; layout?: string; hole?: number; map?: string; sync?: string };
export const DIAG_LABEL: [keyof IssueDiag, string][] = [["version", "App version"], ["build", "Build"], ["screen", "Screen"], ["device", "Device"], ["browser", "Browser"], ["installed", "Installed on the home screen"], ["online", "Online"], ["course", "Course"], ["layout", "Layout"], ["hole", "Hole"], ["map", "Map"], ["sync", "Scoring"]];
const TXT: [keyof IssueDiag, number][] = [["version", 20], ["build", 40], ["screen", 60], ["device", 30], ["browser", 40], ["course", 90], ["layout", 60], ["map", 60], ["sync", 90]];
const clean = (v: unknown, n: number) => String(v ?? "").replace(/[\u0000-\u001f\u007f<>]+/g, " ").replace(/\s+/g, " ").trim().slice(0, n);
export function cleanDiag(raw: any): IssueDiag {
  const out: any = {}, r = raw && typeof raw === "object" ? raw : {};
  for (const [k, n] of TXT) { const v = typeof r[k] === "string" ? hide(clean(r[k], n)) : ""; if (v) out[k] = v; }
  for (const k of ["installed", "online"]) if (typeof r[k] === "boolean") out[k] = r[k];
  if (typeof r.courseId === "string" && /^c_[A-Za-z0-9_-]{1,64}$/.test(r.courseId)) out.courseId = r.courseId;
  const h = Number(r.hole); if (Number.isInteger(h) && h >= 1 && h <= 36) out.hole = h;
  return out;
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
/** One line that is the same every time the same fault happens: no numbers, quoted values or addresses. "" = not a fault of
 *  the app (a dropped connection, a cancelled request, a browser extension). */
export function faultOf(err: any): string {
  const name = clean(err?.name || "Error", 40), msg = clean(err?.message ?? (typeof err === "string" ? err : ""), 300);
  if (!msg || /^script error/i.test(msg) || /abort|cancel/i.test(name + " " + msg) || /failed to fetch|load failed|networkerror|network ?connection|timed? ?out|dynamically imported module|importing a module|preload css|resizeobserver|extension/i.test(msg)) return "";
  return `${name}: ${msg.replace(/https?:\/\/\S+/g, "link").replace(/(["'`]).*?\1/g, "…").replace(/\d+/g, "#")}`.slice(0, 160);
}
/** What the golfer or member of staff was looking at, by name. The address itself never travels: it can hold a code. */
export function screenOf(hash: string): string {
  const s = hash.replace(/^#\/?/, "").split("?")[0].split("/").filter(Boolean), a = s[0] || "";
  const N: Record<string, string> = { r: "Round", history: s[1] ? "Round report" : "History", stats: "Stats", profile: "Settings", leagues: s[1] ? "League" : "Leagues", cup: "Ryder Cup", tournaments: "Tournaments", t: "Tournament", bag: "My Bag", friends: "Friends", play: "Schedule", import: "Add a round", join: "Join an event", signup: "Event sign-up", manage: "Event sign-up", claim: "Event sign-up", gci: "Check-in", i: "Invitation", watch: "Live scores", tv: "Clubhouse display", "pace-share": "Share pace", admin: "Platform administration" };
  if (a === "org") return "Course Management" + (/^[a-z-]{4,16}$/.test(s[1] || "") ? ": " + s[1].replace(/-/g, " ") : "");
  return a ? N[a] || "Other" : "Home";
}
