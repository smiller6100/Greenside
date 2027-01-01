// Organization (course-account) client. Every call carries the account id+secret headers; the server
// delegates to the authoritative Organization DO, which enforces the acting account's role. There is
// no client-side authority here — the UI only hides controls the server would refuse anyway.

import type { CourseIntel } from "./courseIntel";
import { learnArchived, listsVersion } from "./archive";
import { authHeaders } from "./account";

const hj = () => ({ ...authHeaders(), "content-type": "application/json" });

export type OrgRole = "owner" | "admin" | "manager" | "proshop" | "starter" | "ranger" | "superintendent" | "viewer";
export type OrgView = {
  org: { orgId: string; name: string; env: "test" | "prod"; plan: string; branding: any };
  members: Record<string, OrgRole>;
  events: { type: string; code: string; name: string; env: string; createdAt: number; startsAt?: number; tz?: string; series?: string; archivedAt?: number }[];
  role: OrgRole;
  offer?: { to?: string; mine?: boolean; accepted: boolean }; // ownership on offer: the owner sees to whom, that person sees that it is theirs, nobody else sees it
  readAt?: number; // set here: which version of the lists this answer knows (lib/archive sinceRead)
  pace?: any;                                            // P5 — org pace targets (normalized server-side)
  ranger?: Record<string, { at: number; by: string }>;   // P5 — ranger contact marks
  seen?: Record<string, { hole: number; at: number; by?: string }>; // WS-F — ranger sightings (observed)
  tvDisplay?: { enabled: boolean; at?: number };         // F-D — public clubhouse display link state (never the key)
  sim?: TestSim | null;                                  // P13 — test club only: simulated course activity
  testAudit?: TestAudit[];                               // P13 — test club only: who reset / simulated what, and when
  paceLinks?: { type: "round" | "cup"; code: string; at: number }[]; // F2 — rounds shared with the club for pace
  paceOpen?: boolean;                                    // F2 — whether the club accepts shared rounds
  staffRev?: { status: "complete" | "pending"; pending: { type: string; code: string; tries: number }[] }; // FACSEC8 — staff revocation clean-up
};

// Platform-owner only (server-enforced): provision/open the permanent GS2 Test Golf Club sandbox.
// P12 §4 — restore the test club's synthetic course (card + hole map) to its canonical state. Platform owner only,
// needs a reason, audited on the server. Touches the test course only.
export async function resetTestCourse(reason: string): Promise<{ ok: boolean; error?: string; course?: any }> {
  try { return await (await fetch("/api/org/test-club/course-reset", { method: "POST", headers: hj(), body: JSON.stringify({ reason }) })).json(); }
  catch { return { ok: false, error: "Couldn't reach the server." }; }
}
// P12R §3 — the sandbox dashboard: the test rounds played on the test course (testers only, server-checked).
export async function testClubActivity(): Promise<{ ok: boolean; rounds?: { code: string; at: number; course: string; tee: string | null; format: string; ended: boolean; holes?: number | null; players: { name: string; thru: number; total: number }[] }[] }> {
  try { return await (await fetch("/api/org/test-club/activity", { headers: hj() })).json(); } catch { return { ok: false }; }
}
export async function ensureTestClub(): Promise<{ ok: boolean; orgId?: string; created?: boolean; error?: string; course?: any }> {
  try { return await (await fetch("/api/org/test-club", { method: "POST", headers: hj() })).json(); }
  catch { return { ok: false, error: "Couldn't reach the server." }; }
}

export async function createOrg(name: string): Promise<{ ok: boolean; orgId?: string; error?: string }> {
  try { const r = await fetch("/api/org/create", { method: "POST", headers: hj(), body: JSON.stringify({ name }) }); return await r.json(); }
  catch { return { ok: false, error: "Couldn't reach the server." }; }
}
export async function getOrg(orgId: string): Promise<OrgView | null> {
  const readAt = listsVersion(); // see sinceRead (lib/archive)
  try { const r = await fetch(`/api/org/${encodeURIComponent(orgId)}/get`, { headers: authHeaders() }); if (!r.ok) return null; const d: any = await r.json(); if (d.ok) learnArchived(null, d.events || []); return d.ok ? { ...d, readAt } : null; }
  catch { return null; }
}
export async function inviteStaff(orgId: string, role: OrgRole): Promise<{ ok: boolean; code?: string; error?: string }> {
  try { const r = await fetch(`/api/org/${encodeURIComponent(orgId)}/invite`, { method: "POST", headers: hj(), body: JSON.stringify({ role }) }); return await r.json(); }
  catch { return { ok: false, error: "Couldn't reach the server." }; }
}
export async function acceptInvite(orgId: string, code: string): Promise<{ ok: boolean; role?: OrgRole; name?: string; error?: string }> {
  try { const r = await fetch(`/api/org/${encodeURIComponent(orgId)}/accept`, { method: "POST", headers: hj(), body: JSON.stringify({ code }) }); return await r.json(); }
  catch { return { ok: false, error: "Couldn't reach the server." }; }
}
export async function setRole(orgId: string, accountId: string, newRole: OrgRole): Promise<any> {
  try { return await (await fetch(`/api/org/${encodeURIComponent(orgId)}/setrole`, { method: "POST", headers: hj(), body: JSON.stringify({ accountId, newRole }) })).json(); }
  catch { return { ok: false }; }
}
export async function revokeStaff(orgId: string, accountId: string): Promise<any> {
  try { return await (await fetch(`/api/org/${encodeURIComponent(orgId)}/revoke`, { method: "POST", headers: hj(), body: JSON.stringify({ accountId }) })).json(); }
  catch { return { ok: false }; }
}
export async function setBranding(orgId: string, branding: { displayName?: string; colors?: string[] }): Promise<any> {
  try { return await (await fetch(`/api/org/${encodeURIComponent(orgId)}/branding`, { method: "POST", headers: hj(), body: JSON.stringify(branding) })).json(); }
  catch { return { ok: false }; }
}
/** null takes the offer back. */
export async function transferInitiate(orgId: string, toAccountId: string | null): Promise<any> {
  try { return await (await fetch(`/api/org/${encodeURIComponent(orgId)}/transfer-initiate`, { method: "POST", headers: hj(), body: JSON.stringify(toAccountId ? { toAccountId } : { withdraw: true }) })).json(); }
  catch { return { ok: false }; }
}
export async function transferAccept(orgId: string, decline = false): Promise<any> {
  try { return await (await fetch(`/api/org/${encodeURIComponent(orgId)}/transfer-accept`, { method: "POST", headers: hj(), body: JSON.stringify(decline ? { decline: true } : {}) })).json(); }
  catch { return { ok: false }; }
}
export async function transferApply(orgId: string): Promise<any> {
  try { return await (await fetch(`/api/org/${encodeURIComponent(orgId)}/transfer-apply`, { method: "POST", headers: hj(), body: JSON.stringify({}) })).json(); }
  catch { return { ok: false }; }
}
// P13 (workstream D) — simulated course activity on the GS2 Test Golf Club (server-authorised; test club only).
export type TestSim = { on: boolean; running: boolean; startedAt: number; by: string; groups: number; speed: number; stoppedAt?: number; stoppedBy?: string };
export type TestAudit = { at: number; by: string; action: "reset" | "sim-start" | "sim-stop" | string; detail: any };
export async function testSim(orgId: string, body: { action: "start"; groups: number; speed: number } | { action: "stop" }): Promise<{ ok: boolean; sim?: TestSim | null; error?: string }> {
  try { return await (await fetch(`/api/org/${encodeURIComponent(orgId)}/sim`, { method: "POST", headers: hj(), body: JSON.stringify(body) })).json(); }
  catch { return { ok: false, error: "offline" }; }
}
export async function resetTestOrg(orgId: string): Promise<any> {
  try { return await (await fetch(`/api/org/${encodeURIComponent(orgId)}/reset`, { method: "POST", headers: hj(), body: JSON.stringify({}) })).json(); }
  catch { return { ok: false }; }
}

// Stage A.1 — scoped outing detail (staff-visible fields + aggregate GPS counts; never coordinates).
export async function getOutingDetail(orgId: string, code: string): Promise<any> {
  try { const r = await fetch(`/api/org/${encodeURIComponent(orgId)}/outing/${encodeURIComponent(code)}/detail`, { headers: authHeaders(), cache: "no-store" }); const d: any = await r.json().catch(() => ({})); return { status: r.status, ...d }; }
  catch { return { ok: false, status: 0 }; }
}
// Stage A.1 — set/edit an outing's schedule (authorized: manageEvents). Pass startsAt=null to clear.
export async function setOutingSchedule(orgId: string, code: string, startsAt: number | null, tz: string): Promise<any> {
  try { const r = await fetch(`/api/org/${encodeURIComponent(orgId)}/outing/${encodeURIComponent(code)}/schedule`, { method: "POST", headers: hj(), body: JSON.stringify({ startsAt, tz }) }); const d: any = await r.json().catch(() => ({})); return { status: r.status, ...d }; }
  catch { return { ok: false, status: 0 }; }
}

/** What staff do for a group while it plays: spoken to, seen on a hole, sent off, finished (each can be taken back), a note. The server checks the role
 *  (`runField` in worker/org.ts) and keeps its own time and who it was. `groups`: a shotgun, sent off at once. */
export type FieldAct = "contacted" | "clear" | "seen" | "out" | "notout" | "in" | "notin" | "note";
export type FieldSeen = { hole: number; at: number; by: string; out?: number; in?: number; note?: { text: string; at: number; by: string } };
export async function markRanger(orgId: string, code: string, group: string, action: FieldAct, more: { hole?: number; text?: string; groups?: string[]; was?: number } = {}): Promise<{ ok: boolean; /** it was on record already: nothing was added */ already?: boolean; fresh?: string[]; key?: string; mark?: { at: number; by: string } | null; seen?: FieldSeen; all?: Record<string, FieldSeen>; error?: string; status?: number }> {
  try { const r = await fetch(`/api/org/${encodeURIComponent(orgId)}/ranger`, { method: "POST", headers: hj(), body: JSON.stringify({ code, group, action, ...more }) }); const d: any = await r.json().catch(() => ({})); return { ...d, ok: !!d.ok, status: r.status }; }
  catch { return { ok: false, error: "Couldn't reach the server." }; }
}
// P5 — org pace targets (manageEvents). Server clamps with the shared normalizer in src/lib/pace.ts.
export async function savePaceSettings(orgId: string, pace: any): Promise<{ ok: boolean; pace?: any; error?: string }> {
  try { const r = await fetch(`/api/org/${encodeURIComponent(orgId)}/pace-settings`, { method: "POST", headers: hj(), body: JSON.stringify(pace) }); const d: any = await r.json().catch(() => ({})); return { ...d, ok: !!d.ok }; }
  catch { return { ok: false, error: "Couldn't reach the server." }; }
}

// F-D — the public clubhouse TV payload (minimal by construction, built server-side). Staff preview passes
// their account headers; a clubhouse display passes its display key instead.
export async function fetchTv(orgId: string, key?: string): Promise<{ ok: boolean; data?: any; status?: number }> {
  try {
    const r = await fetch(`/api/org/${encodeURIComponent(orgId)}/tv`, { headers: key ? { "x-tv-key": key } : authHeaders(), cache: "no-store" });
    const d: any = await r.json().catch(() => ({}));
    return { ok: !!d.ok, data: d.ok ? d : undefined, status: r.status };
  } catch { return { ok: false }; }
}
// F-D — create/rotate (returns the key ONCE) or disable the display link (runBoard).
export async function setTvKey(orgId: string, action: "create" | "disable"): Promise<{ ok: boolean; key?: string; error?: string; status?: number }> {
  try { const r = await fetch(`/api/org/${encodeURIComponent(orgId)}/tv-key`, { method: "POST", headers: hj(), body: JSON.stringify({ action }) }); const d: any = await r.json().catch(() => ({})); return { ...d, ok: !!d.ok, status: r.status }; }
  catch { return { ok: false, error: "Couldn't reach the server." }; }
}
// F-E — historical pace report.
export async function fetchPaceReport(orgId: string, days: number, src?: string[]): Promise<{ ok: boolean; report?: any; scoring?: any; sources?: string[]; error?: string; status?: number }> {
  try { const q = src && src.length ? `&src=${encodeURIComponent(src.join(","))}` : ""; const r = await fetch(`/api/org/${encodeURIComponent(orgId)}/reports?days=${days}${q}`, { headers: authHeaders(), cache: "no-store" }); const d: any = await r.json().catch(() => ({})); return { ...d, ok: r.ok && !!d.ok, status: r.status }; }
  catch { return { ok: false, error: "Couldn't reach the server." }; }
}
/** The same report for named days (P18: a day, a week or a month on one page). */
export async function fetchOpsReport(orgId: string, from: number, to: number, was?: { from: number; to: number }): Promise<{ ok: boolean; report?: any; before?: any; from?: number; to?: number; capped?: { shown: number; of: number } | null; dedup?: { uncertain?: number; both?: boolean } | null; setup?: { course: string; log: [number, string][] }[] | null; error?: string; status?: number }> {
  const base = `/api/org/${encodeURIComponent(orgId)}`, get = async (u: string) => { const r = await fetch(u, { headers: authHeaders(), cache: "no-store" }); return { status: r.status, d: (await r.json().catch(() => ({}))) as any }; };
  // what was set on the course is for those who keep it; to anybody else the server says no, and the report leaves that part out
  const setup = async () => { try { const l = await get(base + "/course-data"); if (l.status === 403 || !l.d.ok) return null; const out = []; for (const c of l.d.courses as { id: string; name: string }[]) { const x = await get(`${base}/course-data/${encodeURIComponent(c.id)}/today?from=${from}&to=${to}`); if (!x.d.ok) return null; out.push({ course: c.name, log: x.d.log || [] }); } return out; } catch { return null; } };
  try { const [r, s] = await Promise.all([get(`${base}/reports?from=${from}&to=${to}${was ? `&was=${was.from}&wasTo=${was.to}` : ""}`), setup()]); return { ...r.d, ok: r.status === 200 && !!r.d.ok, status: r.status, setup: s }; }
  catch { return { ok: false, error: "Couldn't reach the server." }; }
}
// P16 — Course Intelligence: totals about the club's own course (lib/courseIntel). Dates are the phone's own days.
export type IntelAsk = { days?: number; from?: string; to?: string; course?: string; layout?: string; src?: string; event?: string; by?: string };
export async function fetchCourseIntel(orgId: string, ask: IntelAsk, home?: string | null): Promise<{ ok: boolean; intel?: CourseIntel; from?: number; to?: number; capped?: { shown: number; of: number } | null; error?: string; status?: number }> {
  let tz = home || ""; try { tz ||= Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch { /* the server falls back to UTC */ }
  const q = new URLSearchParams({ tz, off: String(new Date().getTimezoneOffset()) }); for (const [k, v] of Object.entries(ask)) if (v) q.set(k, String(v));
  try { const r = await fetch(`/api/org/${encodeURIComponent(orgId)}/intel?${q}`, { headers: authHeaders(), cache: "no-store" }); const d: any = await r.json().catch(() => ({})); return { ...d, ok: r.ok && !!d.ok && !!d.intel, status: r.status }; }
  catch { return { ok: false, error: "offline" }; }
}
// F2 — staff remove a shared round from the club's pace board (runBoard).
export async function removePaceLink(orgId: string, code: string): Promise<{ ok: boolean; error?: string; status?: number; paceLinks?: any[] }> {
  try { const r = await fetch(`/api/org/${encodeURIComponent(orgId)}/pace-links`, { method: "POST", headers: hj(), body: JSON.stringify({ code }) }); const d: any = await r.json().catch(() => ({})); return { ...d, ok: !!d.ok, status: r.status }; }
  catch { return { ok: false, error: "Couldn't reach the server." }; }
}
// F2 — golfer / commissioner side: does this club accept shared rounds (and its display name)?
export async function paceShareInfo(orgId: string): Promise<{ ok: boolean; open?: boolean; club?: string | null }> {
  try { const r = await fetch(`/api/org/${encodeURIComponent(orgId)}/pace-share-info`, { cache: "no-store" }); return await r.json(); }
  catch { return { ok: false }; }
}
// F2 — share (or stop sharing) a round's pace with a club. `token` is the round's host token or the Cup's
// commissioner token; it is verified at the round's / Cup's own server object, never trusted here.
export async function sharePace(kind: "round" | "cup", code: string, orgId: string, token: string, on: boolean): Promise<{ ok: boolean; error?: string; message?: string; club?: string | null; status?: number }> {
  // [INTEL-NAV] a signed-in sharer also proves their account and (when this device holds it) their player key, so the
  // club can count the group once when the same golfers are also in a Cup match / outing it already sees.
  let extra: any = {}, hdr: any = {};
  try { if (kind === "round") { const pid = localStorage.getItem(`gs:me:${code}`) || ""; const sk = pid ? localStorage.getItem(`gs:sk:${code}:${pid}`) || "" : ""; if (pid && sk) extra = { pid, sk }; } hdr = authHeaders(); } catch { /* */ }
  try { const r = await fetch(`/api/${kind}/${encodeURIComponent(code)}/pace-share`, { method: "POST", headers: { "content-type": "application/json", ...(on ? hdr : {}) }, body: JSON.stringify({ orgId, token, on, ...(on ? extra : {}) }) }); const d: any = await r.json().catch(() => ({})); return { ...d, ok: !!d.ok, status: r.status }; }
  catch { return { ok: false, error: "Couldn't reach the server." }; }
}
