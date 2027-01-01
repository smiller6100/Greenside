// Package 16 — what the app knows about itself when somebody reports an issue, and the count of its own errors.
// Screens only NOTE a few facts here (course, map state, what is not sent yet); nothing is stored and nothing is sent until
// the person presses Send, and the sheet shows exactly this list first. No account, name, code, address or position.
import { APP_VERSION, buildId } from "./appVersion";
import { cleanDiag, faultOf, screenOf, type IssueCat, type IssueDiag } from "./issueShape";
import { authHeaders } from "./account";

type Noted = Pick<IssueDiag, "course" | "courseId" | "layout" | "nines" | "hole" | "map" | "sync">;
let noted: Noted = {};
export const noteDiag = (d: { [K in keyof Noted]: Noted[K] | null }) => { noted = { ...noted, ...(d as Noted) }; };
/** A screen that closes takes its own facts with it. */
export const forgetDiag = (...k: (keyof Noted)[]) => { const n = { ...noted }; for (const x of k) delete n[x]; noted = n; };

export function deviceOf(ua: string, touch = 0): { device: string; browser: string } {
  const ipad = /iPad/.test(ua) || (/Macintosh/.test(ua) && touch > 1), device = /iPhone/.test(ua) ? "iPhone" : ipad ? "iPad" : /Android/.test(ua) ? (/Mobile/.test(ua) ? "Android phone" : "Android tablet") : /Windows/.test(ua) ? "Windows computer" : /Macintosh/.test(ua) ? "Mac" : /CrOS/.test(ua) ? "Chromebook" : /Linux/.test(ua) ? "Linux computer" : "Other device";
  const m = /(Edg(?:A|iOS)?|OPR|SamsungBrowser|FxiOS|Firefox|CriOS|Chrome)\/(\d+)/.exec(ua), s = /Version\/(\d+(?:\.\d+)?).*Safari/.exec(ua), os = /(?:iPhone )?OS (\d+)_/.exec(ua);
  const N: Record<string, string> = { Edg: "Edge", EdgA: "Edge", EdgiOS: "Edge", OPR: "Opera", SamsungBrowser: "Samsung Internet", FxiOS: "Firefox", Firefox: "Firefox", CriOS: "Chrome", Chrome: "Chrome" };
  const edge = /(Edg(?:A|iOS)?|OPR|SamsungBrowser)\/(\d+)/.exec(ua) || m;
  return { device, browser: (edge ? `${N[edge[1]]} ${edge[2]}` : s ? `Safari ${s[1]}` : "Other browser") + (os && /iPhone|iPad/.test(ua) ? `, iOS ${os[1]}` : "") };
}
const installed = () => { try { return matchMedia("(display-mode: standalone)").matches || (navigator as any).standalone === true; } catch { return false; } };
export const readDiag = (): IssueDiag => cleanDiag({ version: APP_VERSION, build: buildId(), screen: screenOf(location.hash), ...deviceOf(navigator.userAgent, navigator.maxTouchPoints), installed: installed(), online: navigator.onLine, ...noted });
/** The likely kind of problem, only where the screen makes it plain. */
export const guessCat = (d: IssueDiag): IssueCat | "" => d.map && !/^Loaded/.test(d.map) ? "map" : d.sync && !/^Up to date/.test(d.sync) ? "scoring" : /Management|Tournament|League|Cup|Check-in|sign-up/.test(d.screen || "") ? "event" : "";

const EV = "gs2:report-issue";
export const openReport = () => { window.dispatchEvent(new Event(EV)); };
export const onOpenReport = (f: () => void) => { window.addEventListener(EV, f); return () => window.removeEventListener(EV, f); };

export async function sendReport(b: { cat: string; text: string; diag: IssueDiag; shot?: string | null }): Promise<{ ok: boolean; ref?: string; message?: string }> {
  try {
    const r = await fetch("/api/issues", { method: "POST", headers: { ...authHeaders(), "content-type": "application/json" }, body: JSON.stringify(b) }), d: any = await r.json().catch(() => null);
    return d && d.ok ? { ok: true, ref: d.ref } : { ok: false, message: (d && d.message) || "That could not be sent. Try again." };
  } catch { return { ok: false, message: "You are offline. Send it when you have a signal." }; }
}

/** The app's own errors: the same one once per session, three at most, never while offline. The error's own message stays
 *  on the phone (issueShape faultOf); the server only counts what kind it was and where in the app. */
export function installFaults() {
  const seen = new Set<string>();
  const note = (e: any) => { try { const f = faultOf(e), sig = JSON.stringify(f); if (!f || seen.has(sig) || seen.size >= 3 || !navigator.onLine) return; seen.add(sig); const { version, build, screen, device, browser } = readDiag(); void fetch("/api/issues/fault", { method: "POST", keepalive: true, headers: { "content-type": "application/json" }, body: JSON.stringify({ fault: f, diag: { version, build, screen, device, browser } }) }).catch(() => {}); } catch { /* */ } };
  window.addEventListener("error", (e) => { if (e.error) note(e.error); });
  window.addEventListener("unhandledrejection", (e) => { if (e.reason instanceof Error) note(e.reason); });
}
