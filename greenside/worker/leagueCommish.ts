// [COMMISH] League commissioner management. Same rules as the Ryder Cup (commissioners.ts); the League DO keeps
// them in its own storage key "commish" = { commissioners, audit } (additive, no migration) and runs every POST
// through its single mutex, so concurrent appointments/removals apply one at a time.
//
// The caller's account arrives ONLY as x-league-acct, which the Worker sets after verifying the account secret.
// Account ids are never returned to other members: the view exposes a random cid, the display name, the role and
// the member position the account is linked to (for roster badges).
import {
  accountsGovern, entryOf, seedLead, appoint, remove, leave, transferLead, recoverLead, newCommishInvite, inviteCheck,
  sameSecret, pushAudit, COMMISH_INVITE_TTL, listOf, type Outcome, type CommishInvite,
} from "./commissioners";
import { ownerOf } from "./facilityAuth.ts"; // [COMMISH x COURSE-COMP]

type Lg = { ctx: DurableObjectState; members(): Promise<any[]>; leagueAudit(e: any): Promise<void> };
// [COMMISH x COURSE-COMP] A club league is run by its facility's staff (meta.adminSecret, issued by the re-authorizing
// console and rotated on role loss); it never moves onto commissioner accounts, so it can't be left without an organizer.
const CLUB = { error: "club-event", message: "This league is run by the club's staff from Course management." };
const isClub = (meta: any) => ownerOf("league", meta).kind === "facility";
const J = (d: any, status = 200) => Response.json(d, { status, headers: { "cache-control": "no-store" } });

export function leagueCommishView(cm: any, members: any[], acct: string, admin: boolean, meta?: any) {
  const list = listOf(cm);
  return {
    commishMode: meta && isClub(meta) ? "club" : accountsGovern(cm) ? "accounts" : "legacy",
    commissioners: list.map((c) => ({ cid: c.cid, name: c.name, role: c.role, since: c.since, memberId: members.find((m) => m.accountId && m.accountId === c.acct && !m.removedAt)?.id || null, you: !!acct && c.acct === acct })),
    ...(admin ? { roleAudit: (cm?.audit || []).slice(-50) } : {}),
  };
}

async function commit(lg: Lg, cm: any, out: Outcome & { ok: true }) {
  cm.commissioners = out.list; cm.audit = pushAudit(cm.audit, out.audit);
  await lg.ctx.storage.put("commish", cm);
  // Also in the league-level history the commissioners already read (Integrity 3).
  await lg.leagueAudit({ at: out.audit.ts, by: "admin", op: out.audit.op, detail: `${out.audit.byName} → ${out.audit.name || ""}`.trim() });
}

export async function leagueCommishAction(lg: Lg, request: Request, meta: any): Promise<Response> {
  const acct = request.headers.get("x-league-acct") || "";
  if (!acct) return J({ ok: false, error: "account-required", message: "Sign in to your GS2 account to do that." }, 401);
  const b = await request.json<any>().catch(() => ({}));
  const cm: any = (await lg.ctx.storage.get<any>("commish")) || { commissioners: [], audit: [] };
  const now = Date.now(); const action = String(b?.action || "");
  const fail = (o: { error: string; message: string }, status = 403) => J({ ok: false, ...o }, status);
  const members = await lg.members();
  const myName = () => members.find((m) => m.accountId === acct && !m.removedAt)?.name || String(b?.name || "");

  if (action === "claim") {
    if (accountsGovern(cm)) {
      const e = entryOf(cm, acct);
      return e ? J({ ok: true, cid: e.cid, role: e.role }) : fail({ error: "not-commissioner", message: "You're not a commissioner of this league." });
    }
    if (isClub(meta)) return fail(CLUB, 409);
    // Legacy league: the current admin-secret holder signs in — that account becomes the sole (lead) commissioner.
    if (!meta.adminSecret || !sameSecret(request.headers.get("x-league-admin") || "", meta.adminSecret)) return fail({ error: "not-commissioner", message: "You're not a commissioner of this league." });
    const out = seedLead(acct, myName(), now, "migrate") as Outcome & { ok: true };
    await commit(lg, cm, out);
    return J({ ok: true, cid: out.entry!.cid, role: "lead", migrated: true });
  }
  if (action === "accept") {
    const inv = cm.invite as CommishInvite | undefined;
    const chk = inviteCheck(inv, b?.invite, now);
    if (!accountsGovern(cm) || chk !== "ok") return fail({ error: chk === "expired" ? "invite-expired" : "invite-invalid", message: chk === "expired" ? "This commissioner link has expired. Ask for a new one." : "This commissioner link is no longer valid. Ask for a new one." });
    const ex = entryOf(cm, acct); if (ex) return J({ ok: true, cid: ex.cid, role: ex.role, already: true, league: meta.name });
    const inviter = listOf(cm).find((c) => c.cid === inv!.by);
    if (!inviter) return fail({ error: "invite-invalid", message: "This commissioner link is no longer valid. Ask for a new one." });
    const out = appoint(cm, inviter.acct, { acct, name: myName() }, now, "invite");
    if (!out.ok) return fail(out, 409);
    delete cm.invite; // single use
    await commit(lg, cm, out);
    return J({ ok: true, cid: out.entry!.cid, role: "co", league: meta.name });
  }

  if (!accountsGovern(cm) || !entryOf(cm, acct)) return fail({ error: "not-commissioner", message: "Only a commissioner can do that." });
  const me = entryOf(cm, acct)!;
  if (action === "invite" || action === "inviteGet") {
    let inv = cm.invite as CommishInvite | undefined;
    const live = !!inv && inviteCheck(inv, inv.token, now) === "ok";
    if (action === "inviteGet" && !live) return J({ ok: true, invite: null });
    if (action === "invite" || !live) {
      inv = newCommishInvite(me.cid, now); cm.invite = inv;
      cm.audit = pushAudit(cm.audit, { ts: now, op: "commish.invite", by: me.cid, byName: me.name });
      await lg.ctx.storage.put("commish", cm);
    }
    return J({ ok: true, invite: inv!.token, expiresAt: inv!.createdAt + COMMISH_INVITE_TTL });
  }
  if (action === "inviteRevoke") { delete cm.invite; await lg.ctx.storage.put("commish", cm); return J({ ok: true }); }

  let out: Outcome;
  if (action === "appoint") {
    const m = members.find((x) => x.id === String(b?.memberId || "") && !x.removedAt);
    if (!m) return fail({ error: "not-member", message: "That golfer isn't on the roster." }, 404);
    if (!m.accountId) return fail({ error: "no-account", message: `${m.name} hasn't linked a GS2 account yet. Send them a commissioner link instead — they sign in to accept.` }, 409);
    out = appoint(cm, acct, { acct: m.accountId, name: m.name }, now);
  } else if (action === "remove") out = remove(cm, acct, String(b?.cid || ""), now);
  else if (action === "leave") out = leave(cm, acct, now);
  else if (action === "transfer") out = transferLead(cm, acct, String(b?.cid || ""), now);
  else return fail({ error: "bad-action", message: "Unknown action." }, 400);
  if (!out.ok) return fail(out, out.error === "not-commissioner" || out.error === "lead-only" ? 403 : 409);
  if ((action === "remove" || action === "leave") && cm.invite && cm.invite.by === out.entry!.cid) delete cm.invite;
  await commit(lg, cm, out);
  return J({ ok: true, cid: out.entry!.cid, ...leagueCommishView(cm, members, acct, true, meta) });
}

export async function leagueCommishRecover(lg: Lg, b: any, meta?: any): Promise<Response> {
  if (meta && isClub(meta)) return J({ ok: false, ...CLUB }, 409);
  const cm: any = (await lg.ctx.storage.get<any>("commish")) || { commissioners: [], audit: [] };
  const out = recoverLead(cm, String(b?.acct || ""), String(b?.name || ""), Date.now(), String(b?.reason || ""));
  if (!out.ok) return J(out, 400);
  await commit(lg, cm, out);
  return J({ ok: true });
}
