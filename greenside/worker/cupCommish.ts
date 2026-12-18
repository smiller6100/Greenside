// [COMMISH] Ryder Cup commissioner management (appoint / remove / step down / hand over / invite / accept / claim).
// Reached only through CupEvent's internal https://do/commish route, which the Worker calls AFTER verifying the
// caller's GS2 account (x-account-id + x-account-secret). `acctId` is therefore the verified account — never a
// client-chosen id. Permission rules live in commissioners.ts; this file only loads, applies and persists.
//
// Every handler awaits storage only (no network), so Durable Object input gates make each read-modify-write
// atomic with respect to every other message: two concurrent appointments both land, and two concurrent removals
// can never both pass the last-commissioner check.
import {
  accountsGovern, entryOf, seedLead, appoint, remove, leave, transferLead, recoverLead, newCommishInvite, inviteCheck,
  mintCommishToken, sameSecret, pushAudit, ACCT_ID_RE, COMMISH_INVITE_TTL, type Outcome, type CommishInvite,
} from "./commissioners";
import { ownerOf } from "./facilityAuth.ts"; // [COMMISH x COURSE-COMP]

type Dob = { ctx: DurableObjectState; broadcast(obj: any): void };
const J = (d: any, status = 200) => Response.json(d, { status, headers: { "cache-control": "no-store" } });
// [COMMISH x COURSE-COMP] A club Cup is run by its facility's staff (credential issued by the re-authorizing Course
// Management console, rotated on role loss). It is never moved onto commissioner accounts, so no claim can retire the
// staff credential and the Cup can never be left without an organizer.
const CLUB = { error: "club-event", message: "This Cup is run by the club's staff from Course management." };
const isClub = async (dob: Dob) => ownerOf("cup", { owner: await dob.ctx.storage.get("owner") }).kind === "facility";
const FINAL_MSG = "The Cup is final. Commissioners can't be changed until it is reopened.";

async function load(dob: Dob) {
  const state = await dob.ctx.storage.get<any>("state");
  const tokens = (await dob.ctx.storage.get<Record<string, string>>("commishTok")) || {};
  return { state, tokens };
}
async function commit(dob: Dob, state: any, tokens: Record<string, string>, extra: Record<string, unknown> = {}) {
  await dob.ctx.storage.put({ state, commishTok: tokens, ...extra }); // one atomic batch: role list + credentials
  dob.broadcast({ type: "state", state });
  dob.broadcast({ type: "commishChanged" }); // no data: open screens re-check their own standing
}
function apply(state: any, out: Outcome & { ok: true }) {
  state.commissioners = out.list;
  state.roleAudit = pushAudit(state.roleAudit, out.audit);
}

export async function cupCommishAction(dob: Dob, b: any): Promise<Response> {
  const acct = String(b?.acctId || "");
  if (!ACCT_ID_RE.test(acct)) return J({ ok: false, error: "bad-account" }, 400);
  const { state, tokens } = await load(dob);
  if (!state) return J({ ok: false, error: "not-found", message: "Cup not found" }, 404);
  const now = Date.now();
  const action = String(b?.action || "");
  const fail = (o: { error: string; message: string }, status = 403) => J({ ok: false, ...o }, status);
  const issue = (a: string) => { if (!tokens[a]) tokens[a] = mintCommishToken(); return tokens[a]; };

  // ---- claim: fetch this account's credential (any device), or migrate a legacy Cup (current admin token) ----
  if (action === "claim") {
    if (accountsGovern(state)) {
      const e = entryOf(state, acct);
      if (!e) return fail({ error: "not-commissioner", message: "You're not a commissioner of this Cup." });
      const had = !!tokens[acct]; const token = issue(acct);
      if (!had) await dob.ctx.storage.put("commishTok", tokens);
      return J({ ok: true, token, cid: e.cid, role: e.role });
    }
    if (await isClub(dob)) return fail(CLUB, 409);
    const legacy = await dob.ctx.storage.get<string>("adminToken");
    if (!legacy || !sameSecret(b?.token, legacy)) return fail({ error: "not-commissioner", message: "You're not a commissioner of this Cup." });
    const out = seedLead(acct, String(b?.name || ""), now, "migrate") as Outcome & { ok: true };
    apply(state, out);
    const fresh: Record<string, string> = { [acct]: mintCommishToken() };
    await commit(dob, state, fresh);
    return J({ ok: true, token: fresh[acct], cid: out.entry!.cid, role: "lead", migrated: true });
  }

  // ---- accept a co-commissioner invite link (signed-in account) ----
  if (action === "accept") {
    if (!accountsGovern(state)) return fail({ error: "invite-invalid", message: "This commissioner link is no longer valid." });
    if (state.finalizedAt) return fail({ error: "finalized", message: FINAL_MSG }, 409);
    const inv = await dob.ctx.storage.get<CommishInvite>("commishInv");
    const chk = inviteCheck(inv, b?.invite, now);
    if (chk !== "ok") return fail({ error: chk === "expired" ? "invite-expired" : "invite-invalid", message: chk === "expired" ? "This commissioner link has expired. Ask for a new one." : "This commissioner link is no longer valid. Ask for a new one." });
    const existing = entryOf(state, acct);
    if (existing) { const token = issue(acct); await dob.ctx.storage.put("commishTok", tokens); return J({ ok: true, token, cid: existing.cid, role: existing.role, already: true }); }
    const inviter = (state.commissioners || []).find((c: any) => c.cid === inv!.by);
    if (!inviter) return fail({ error: "invite-invalid", message: "This commissioner link is no longer valid. Ask for a new one." });
    const out = appoint(state, inviter.acct, { acct, name: String(b?.name || "") }, now, "invite");
    if (!out.ok) return fail(out, 409);
    apply(state, out); const token = issue(acct);
    await dob.ctx.storage.delete("commishInv"); // single use
    await commit(dob, state, tokens);
    return J({ ok: true, token, cid: out.entry!.cid, role: "co" });
  }

  // ---- everything else needs the caller to be a commissioner already ----
  if (!accountsGovern(state) || !entryOf(state, acct)) return fail({ error: "not-commissioner", message: "Only a commissioner can do that." });
  const finalLocked = ["appoint", "remove", "leave", "transfer", "invite"].includes(action) && !!state.finalizedAt;
  if (finalLocked) return fail({ error: "finalized", message: FINAL_MSG }, 409);

  if (action === "invite" || action === "inviteGet") {
    let inv = await dob.ctx.storage.get<CommishInvite>("commishInv");
    if (action === "invite" || !inv || inviteCheck(inv, inv.token, now) !== "ok") {
      if (action === "inviteGet" && (!inv || inviteCheck(inv, inv.token, now) !== "ok")) return J({ ok: true, invite: null });
      inv = newCommishInvite(entryOf(state, acct)!.cid, now);
      state.roleAudit = pushAudit(state.roleAudit, { ts: now, op: "commish.invite", by: entryOf(state, acct)!.cid, byName: entryOf(state, acct)!.name });
      await dob.ctx.storage.put({ commishInv: inv, state });
      dob.broadcast({ type: "state", state });
    }
    return J({ ok: true, invite: inv.token, expiresAt: inv.createdAt + COMMISH_INVITE_TTL });
  }
  if (action === "inviteRevoke") {
    await dob.ctx.storage.delete("commishInv");
    return J({ ok: true });
  }

  let out: Outcome;
  if (action === "appoint") {
    const seat = String(b?.seat || "");
    const p = (state.roster || []).find((r: any) => r.id === seat);
    if (!p) return fail({ error: "not-on-roster", message: "That golfer isn't on the roster." }, 404);
    if (!seat.startsWith("acct_")) return fail({ error: "guest-seat", message: `${p.name} plays as a guest. Send them a commissioner link instead — they sign in to accept.` }, 409);
    out = appoint(state, acct, { acct: seat.slice(5), name: p.name }, now);
  } else if (action === "remove") out = remove(state, acct, String(b?.cid || ""), now);
  else if (action === "leave") out = leave(state, acct, now);
  else if (action === "transfer") out = transferLead(state, acct, String(b?.cid || ""), now);
  else return fail({ error: "bad-action", message: "Unknown action." }, 400);
  if (!out.ok) return fail(out, out.error === "not-commissioner" || out.error === "lead-only" ? 403 : 409);

  apply(state, out);
  const extra: Record<string, unknown> = {};
  if (action === "remove" || action === "leave") {
    delete tokens[out.entry!.acct]; // revoked NOW: every open socket / queued op holding it is refused from the next message
    const inv = await dob.ctx.storage.get<CommishInvite>("commishInv");
    if (inv && inv.by === out.entry!.cid) await dob.ctx.storage.delete("commishInv"); // their outstanding link dies too
  } else if (action === "appoint") issue(out.entry!.acct);
  await commit(dob, state, tokens, extra);
  return J({ ok: true, cid: out.entry!.cid, commissioners: state.commissioners });
}

// Documented recovery (site operator; the Worker checks ADMIN_KEY and requires a reason). See NOTES.md.
export async function cupCommishRecover(dob: Dob, b: any): Promise<Response> {
  const { state, tokens } = await load(dob);
  if (!state) return J({ ok: false, error: "not-found" }, 404);
  if (await isClub(dob)) return J({ ok: false, ...CLUB }, 409);
  const out = recoverLead(state, String(b?.acct || ""), String(b?.name || ""), Date.now(), String(b?.reason || ""));
  if (!out.ok) return J(out, 400);
  apply(state, out);
  await commit(dob, state, tokens);
  return J({ ok: true, commissioners: state.commissioners });
}
