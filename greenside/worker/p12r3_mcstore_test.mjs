// P12R3 (review) — the Mapping Center's storage rules, run directly against the module (worker/mapCenter.ts) on an
// in-memory SQLite database with a controlled clock. No worker, no network.
//   A. the list orders by priority BEFORE it cuts, and `total` is the real number of tasks (a large queue)
//   B. a task the SYSTEM dismissed (course left golfer search) re-opens when the problem is met again; one an
//      administrator dismissed does not
//   C. the bounded automatic outage re-check also advances on a golfer's later encounter of the same course: only when
//      the next check is due, only within the budget, never for another course, and never by an administrator's report
//   D. `location-missing`: filed with golfer demand while the catalog record has no location, closed when it has one
//   E. retention: a task an administrator dismissed is kept while golfers still meet it (never deleted and re-filed);
//      over the count limit, undecided closed tasks go before a person's dismissal
// Build + run from greenside/:
//   npx esbuild worker/mapCenter.ts --bundle --format=esm --outfile=mapcenter_bundle.mjs --log-level=error && node worker/p12r3_mcstore_test.mjs
import { join } from "node:path";
const emit = process.emitWarning; process.emitWarning = (w, ...a) => (String(w).includes("SQLite") ? undefined : emit.call(process, w, ...a));
const { DatabaseSync } = await import("node:sqlite");
const MC = await import(join(process.cwd(), "mapcenter_bundle.mjs"));
const { mcInit, mcApply, mapCenterDO, MC_CODES, MC_DIRECT } = MC;
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
console.log("P12R3 Mapping Center storage rules (module-level, in-memory SQLite)");

const mk = (env = {}) => { const db = new DatabaseSync(":memory:");
  const sql = { exec: (q, ...a) => { const st = db.prepare(q); const rows = /^\s*(SELECT|WITH)/i.test(q) ? st.all(...a) : (st.run(...a), []); return { toArray: () => rows.map((r) => ({ ...r })) }; } };
  const courses = new Map(); const located = new Set();
  const host = { env, course: (cid) => courses.get(cid) || null, located: (cid) => located.has(cid) };
  mcInit(sql);
  const add = (id, o = {}) => { courses.set(id, { id, name: `Course ${id}`, where: "x", ok: true, ...o }); return id; };
  const audits = []; const DOc = async (b) => (await mapCenterDO(sql, host, b, (op, key, by, detail) => audits.push({ op, key, by, detail }))).json();
  return { sql, host, add, courses, located, DOc, audits }; };
const basis = (o = {}) => ({ map: true, outage: false, none: false, card: true, cardState: "authoritative", verified: false, refs: [], ...o });
const rep = (cid, issues, o = {}) => ({ cid, layout: null, src: "golfer", basis: basis(o.basis), issues, ...(o.src ? { src: o.src } : {}) });
const flat = (l) => (l.courses || []).flatMap((c) => c.layouts.flatMap((x) => x.holes.flatMap((h) => h.tasks)));
const T0 = Date.UTC(2026, 5, 1, 12, 0, 0);

// ------------------------------------------------------------------ A. priority before the cut; a real total
console.log("A. a large queue");
{ const S = mk({ MC_MAX_ACTIVE: "50000", MC_MAX_PER_COURSE: "500", MC_NEW_PER_HOUR: "20000" });
  const old = S.add("c_oldblock0001");
  // one BLOCKING task, met long ago ...
  mcApply(S.sql, S.host, rep(old, [{ code: "course-mismatch", severity: "block", hole: 0, detail: "the map is another course" }]), T0);
  // ... then 1,700 newer minor ones on other courses
  const codes = ["hole-unnumbered", "routing-break", "swap-suspect", "tee-missing"]; let made = 0;
  for (let c = 0; c < 5; c++) { const id = S.add(`c_many${String(c).padStart(8, "0")}`); const issues = [];
    for (const code of codes) for (let h = 1; h <= 85; h++) issues.push({ code, severity: code === "hole-unnumbered" ? "info" : "review", hole: h, detail: "minor" });
    made += mcApply(S.sql, S.host, rep(id, issues), T0 + 3600000 * (c + 1) + 1).created; }
  const l = await S.DOc({ op: "list", limit: 400 }); const ts = flat(l);
  ok(made === 1700 && l.counts.outstanding === 1701, `(setup) 1,701 open tasks (${made} minor + 1 blocking)`);
  ok(l.total === 1701 && l.shown === 400, `the list reports the real number of tasks in the view, not the page it read (total ${l.total}, shown ${l.shown})`);
  ok(ts.length === 400 && ts.some((t) => t.cid === old && t.code === "course-mismatch") && l.courses[0].cid === old, "the old blocking task is listed, first: priority is decided before the list is cut");
  ok(ts.every((t) => t.severity !== "info"), "the 400 shown are the highest-priority ones (no 'for information' task displaces a 'needs review' one)");
  // demand is part of the priority key in the same query
  const hot = "c_many00000004"; S.sql.exec("UPDATE mc_demand SET n = 500 WHERE cid = ?", hot);
  const l2 = await S.DOc({ op: "list", limit: 50 }); const t2 = flat(l2);
  ok(t2[0].cid === old && t2.slice(1).every((t) => t.cid === hot) && l2.total === 1701, "after severity, the course golfers met most comes first");
  const l3 = await S.DOc({ op: "list", limit: 10, cid: old }); ok(l3.total === 1 && flat(l3).length === 1, "a single course's list counts only that course"); }

// ------------------------------------------------------------------ B. met again
console.log("B. a system-dismissed task met again");
{ const S = mk(); const c = S.add("c_metagain0001");
  const is = [{ code: "hole-missing", severity: "review", hole: 7, detail: "no mapped hole" }, { code: "green-missing", severity: "review", hole: 3, detail: "no green" }];
  mcApply(S.sql, S.host, rep(c, is, { basis: { refs: [1, 2, 3] } }), T0);
  const [t7, t3] = [7, 3].map((h) => S.sql.exec("SELECT * FROM mc_task WHERE cid = ? AND hole = ?", c, h).toArray()[0]);
  // the system closes one (the course left golfer search); an administrator dismisses the other
  S.sql.exec("UPDATE mc_task SET status = 'dismissed', resolved_at = ?, resolved_by = 'system', resolution = 'left search' WHERE id = ?", T0 + 1000, t7.id);
  const dm = await S.DOc({ op: "act", id: t3.id, action: "dismiss", by: "acct:admin1", reason: "known, being rebuilt" });
  const r = mcApply(S.sql, S.host, rep(c, is, { basis: { refs: [1, 2, 3] } }), T0 + 5000);
  const a7 = S.sql.exec("SELECT * FROM mc_task WHERE id = ?", t7.id).toArray()[0], a3 = S.sql.exec("SELECT * FROM mc_task WHERE id = ?", t3.id).toArray()[0];
  ok(dm.ok && r.reopened === 1 && a7.status === "open" && a7.resolved_by == null && a7.resolved_at == null && Number(a7.reopened) === 1 && Number(a7.n) === 2, `met again: the task the system had closed is open again, same task, counted (status ${a7.status}, n ${a7.n})`);
  ok(S.sql.exec("SELECT op, by_txt FROM mc_log WHERE task = ? ORDER BY id DESC LIMIT 1", t7.id).toArray()[0].op === "reopened", "its history records the re-opening");
  ok(a3.status === "dismissed" && a3.resolved_by === "acct:admin1" && Number(a3.n) === 2, "the task an administrator dismissed stays dismissed (and is still counted)"); }

// ------------------------------------------------------------------ C. outage re-checks on a golfer's encounter
console.log("C. bounded outage re-check advanced by a golfer's encounter");
{ const S = mk({ MC_RETRY_BASE_S: "60", MC_MAX_RETRY: "2" }); const c = S.add("c_outage000001"), other = S.add("c_outage000002");
  const out = (cid, src = "golfer") => ({ cid, layout: null, src, basis: basis({ map: false, outage: true, card: false }), issues: [{ code: "provider-outage", severity: "info", hole: 0, detail: "unreachable" }] });
  const row = (cid = c) => S.sql.exec("SELECT * FROM mc_task WHERE cid = ? AND code = 'provider-outage'", cid).toArray()[0];
  const retries = (id) => S.sql.exec("SELECT * FROM mc_log WHERE task = ? AND op = 'retry' ORDER BY id", id).toArray();
  mcApply(S.sql, S.host, out(c), T0); mcApply(S.sql, S.host, out(other), T0);
  const r0 = row(); ok(Number(r0.retry_n) === 0 && Number(r0.retry_at) === T0 + 60000, "(setup) an outage is filed with its first automatic check one wait away");
  const a1 = mcApply(S.sql, S.host, out(c), T0 + 30000); const r1 = row();
  ok(!a1.advanced && Number(r1.retry_n) === 0 && Number(r1.retry_at) === T0 + 60000 && Number(r1.n) === 2 && retries(r0.id).length === 0, "a golfer meets it again INSIDE the wait: counted as met, but no check is counted and the schedule does not move");
  const a2 = mcApply(S.sql, S.host, out(c), T0 + 61000); const r2 = row();
  ok(a2.advanced === 1 && Number(r2.retry_n) === 1 && Number(r2.retry_at) === T0 + 61000 + 120000 && retries(r0.id).length === 1 && /golfer opened the course/.test(retries(r0.id)[0].reason) && /attempt 1 of 2/.test(retries(r0.id)[0].reason), `after the wait, the golfer's own request IS the check: attempt 1, the wait doubles (${retries(r0.id)[0]?.reason})`);
  ok(Number(row(other).retry_n) === 0 && Number(row(other).retry_at) === T0 + 60000, "only the course the golfer opened advances: another course's outage is untouched");
  const adm = mcApply(S.sql, S.host, out(c, "admin"), T0 + 61000 + 130000); ok(!adm.advanced && Number(row().retry_n) === 1, "a report that is not a golfer's (an administrator's check) does not use the automatic budget");
  const a3 = mcApply(S.sql, S.host, out(c), T0 + 61000 + 130000); const r3 = row();
  ok(a3.advanced === 1 && Number(r3.retry_n) === 2 && Number(r3.retry_at) === T0 + 61000 + 130000 + 240000, "the second due encounter is attempt 2");
  const a4 = mcApply(S.sql, S.host, out(c), T0 + 86400000); const r4 = row();
  ok(!a4.advanced && Number(r4.retry_n) === 2 && Number(r4.retry_at) === Number(r3.retry_at) && retries(r0.id).length === 2 && r4.status === "open", "with the budget spent nothing more is counted, however many golfers come: the bound holds");
  // the two drivers share ONE budget: the list-driven `due` hands nothing out for the spent task, and one check for the other
  const realNow = Date.now(); S.sql.exec("UPDATE mc_task SET retry_at = ? WHERE code = 'provider-outage'", realNow - 1000);
  const due = await S.DOc({ op: "due", limit: 5 });
  ok(due.due.length === 1 && due.due[0].cid === other && Number(row(other).retry_n) === 1, "the administrator-driven re-check and the golfer-driven one draw on the same budget");
  // an answer still clears it at any time
  const fine = mcApply(S.sql, S.host, { cid: c, layout: null, src: "golfer", basis: basis(), issues: [] }, T0 + 86400000 + 1);
  ok(fine.resolved === 1 && row().status === "resolved" && row().resolved_by === "system", "a golfer's later request that gets an answer closes the outage, budget spent or not");
  // met again after that: a fresh outage with a fresh budget
  const again = mcApply(S.sql, S.host, out(c), T0 + 2 * 86400000); ok(again.reopened === 1 && Number(row().retry_n) === 0 && row().status === "open", "a new outage later starts a new, equally bounded count"); }

// ------------------------------------------------------------------ D. location-missing
console.log("D. a catalog course with no saved location");
{ const S = mk(); const c = S.add("c_noloc0000001");
  ok(MC_CODES.has("location-missing") && MC_DIRECT.has("location-missing"), "location-missing is a task code kept from the catalog's own record");
  const a = await S.DOc({ op: "nolocation", cid: c }); const b = await S.DOc({ op: "nolocation", cid: c });
  const l = await S.DOc({ op: "list" }); const t = flat(l)[0];
  ok(a.created === 1 && a.located === false && b.created === 0 && flat(l).length === 1 && t.code === "location-missing" && t.severity === "block" && t.n === 2 && l.courses[0].demand === 2, `two rounds at a course with no location: ONE blocking task, met twice, counted as golfer demand (n ${t?.n}, demand ${l.courses[0]?.demand})`);
  // a map report neither files nor resolves it
  const viaReport = mcApply(S.sql, S.host, rep(c, [{ code: "location-missing", severity: "block", hole: 0, detail: "x" }]), T0);
  const viaClean = mcApply(S.sql, S.host, rep(c, []), T0);
  ok(viaReport.created === 0 && viaReport.updated === 0 && viaClean.resolved === 0 && flat(await S.DOc({ op: "list" })).length === 1, "a map report can neither file nor close it");
  S.located.add(c); const d = await S.DOc({ op: "nolocation", cid: c });
  ok(d.located === true && d.resolved === 1 && flat(await S.DOc({ op: "list" })).length === 0 && flat(await S.DOc({ op: "list", status: "resolved" }))[0].resolvedBy === "system", "once the catalog record has a location the task closes itself");
  const none = await S.DOc({ op: "nolocation", cid: "c_unknown000001" }); S.add("c_sandbox00001", { ok: false }); const sb = await S.DOc({ op: "nolocation", cid: "c_sandbox00001" });
  ok(none.ok === false && sb.ok === false, "an unknown, archived, merged or sandbox course files nothing"); }

// ------------------------------------------------------------------ E. an administrator's dismissal is kept while the problem is still met
console.log("E. retention: a dismissed task that is still met is not deleted and re-filed");
{ const S = mk(); const c = S.add("c_dismiss00001"), other = S.add("c_dismiss00002"); const DAYMS = 86400000;
  const is = [{ code: "routing-break", severity: "review", hole: 4, detail: "green of 4 far from tee of 5" }];
  mcApply(S.sql, S.host, rep(c, is), T0);
  const id = S.sql.exec("SELECT id FROM mc_task").toArray()[0].id;
  const realNow = Date.now; Date.now = () => T0 + 1000;
  const d = await S.DOc({ op: "act", id, action: "dismiss", reason: "that is the real routing: a long walk", by: "acct:owner" }); Date.now = realNow;
  ok(d.ok && S.sql.exec("SELECT status FROM mc_task WHERE id = ?", id).toArray()[0].status === "dismissed", "(setup) an administrator dismisses a structural suspicion with a reason");
  let created = 0, reopened = 0; for (let day = 1; day <= 200; day++) { const r = mcApply(S.sql, S.host, rep(c, is), T0 + day * DAYMS); created += r.created; reopened += r.reopened; }
  const rows = S.sql.exec("SELECT id,status,n,first_at,reopened FROM mc_task WHERE cid = ?", c).toArray();
  ok(created === 0 && reopened === 0 && rows.length === 1 && rows[0].id === id && rows[0].status === "dismissed", `met every day for 200 days (past the 90-day window): still the one dismissed task, never re-filed (created ${created}, rows ${JSON.stringify(rows)})`);
  ok(Number(rows[0].first_at) === T0 && Number(rows[0].n) === 201, `first seen and the count of encounters are intact (n ${rows[0].n})`);
  const hist = S.sql.exec("SELECT op,by_txt,reason FROM mc_log WHERE task = ? ORDER BY id", id).toArray();
  ok(hist.some((h) => h.op === "detected") && hist.some((h) => /dismiss/.test(h.op) && /real routing/.test(h.reason) && h.by_txt === "acct:owner"), `the administrator's reason and the history are still there (${hist.map((h) => h.op).join(",")})`);
  // retention still ends: nothing meets it for the whole window
  mcApply(S.sql, S.host, rep(other, is), T0 + 200 * DAYMS + 89 * DAYMS);
  ok(S.sql.exec("SELECT 1 FROM mc_task WHERE id = ?", id).toArray().length === 1, "89 days after it was last met it is still kept");
  mcApply(S.sql, S.host, rep(other, is), T0 + 200 * DAYMS + 91 * DAYMS);
  ok(S.sql.exec("SELECT 1 FROM mc_task WHERE id = ?", id).toArray().length === 0 && S.sql.exec("SELECT 1 FROM mc_log WHERE task = ?", id).toArray().length === 0, "91 days after it was last met it is removed with its history (retention is still bounded)"); }
{ // a catalog-held task (a golfer's pin waiting) that an administrator dismissed, still wanted on every check
  const S = mk(); const c = S.add("c_dismiss00003"), other = S.add("c_dismiss00004"); const DAYMS = 86400000;
  const want = [{ layout: null, hole: 6, severity: "review", detail: "a golfer's pin is waiting for review on this hole" }];
  MC.mcDirect(S.sql, S.host, c, "pin-suggestion", want, "none waiting", T0);
  const id = S.sql.exec("SELECT id FROM mc_task WHERE cid = ?", c).toArray()[0].id;
  S.sql.exec("UPDATE mc_task SET status = 'dismissed', resolved_at = ?, resolved_by = 'acct:owner', resolution = 'left for the course to decide' WHERE id = ?", T0 + 1000, id);
  let made = 0; for (let day = 1; day <= 120; day++) { made += MC.mcDirect(S.sql, S.host, c, "pin-suggestion", want, "none waiting", T0 + day * DAYMS).created; mcApply(S.sql, S.host, rep(other, []), T0 + day * DAYMS + 1); }
  const rows = S.sql.exec("SELECT id,status FROM mc_task WHERE cid = ?", c).toArray();
  ok(made === 0 && rows.length === 1 && rows[0].id === id && rows[0].status === "dismissed", `a dismissed catalog-held task still wanted after 120 days is the same dismissed task (${JSON.stringify(rows)})`); }
{ // the count limit: tasks nobody decided go first
  const S = mk({ MC_KEEP_RESOLVED: "2" }); const cs = [1, 2, 3, 4].map((i) => S.add(`c_keepcap0000${i}`));
  const is = [{ code: "routing-break", severity: "review", hole: 4, detail: "x" }];
  cs.forEach((c, i) => mcApply(S.sql, S.host, rep(c, is), T0 + i));
  const ids = cs.map((c) => S.sql.exec("SELECT id FROM mc_task WHERE cid = ?", c).toArray()[0].id);
  const realNow = Date.now; Date.now = () => T0 + 1000; await S.DOc({ op: "act", id: ids[0], action: "dismiss", reason: "the real routing", by: "acct:owner" }); Date.now = realNow; // the OLDEST closed task
  cs.slice(1).forEach((c, i) => mcApply(S.sql, S.host, rep(c, []), T0 + 3600000 * (i + 1))); // the other three are resolved by the system, later
  mcApply(S.sql, S.host, rep(cs[3], []), T0 + 3600000 * 5);
  const left = S.sql.exec("SELECT id,status FROM mc_task ORDER BY id").toArray();
  ok(left.length === 2 && left.some((r) => r.id === ids[0] && r.status === "dismissed") && left.some((r) => r.id === ids[3]), `over the count limit the administrator's dismissal is kept and the oldest undecided closed tasks go (${JSON.stringify(left)})`); }

console.log(`P12R3 Mapping Center storage rules: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
