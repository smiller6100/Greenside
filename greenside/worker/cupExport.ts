// WS-CUPSTATS — CupEvent's authenticated per-golfer export of played matches, for personal History / Stats.
//
// Reached ONLY through the Worker route POST /api/cup/<code>/history, which forwards to the DO's internal
// https://do/history-export with exactly one proof of identity:
//   • acctId — the Worker VERIFIED the account (x-account-id + x-account-secret); the seat is "acct_<acctId>".
//   • ptoken — the golfer's private seat credential (minted at join / account bind, never broadcast).
// The golfer is RESOLVED from that proof; no target id is ever accepted from the client, so another golfer
// (or a spectator holding only the public Cup code) can never fetch records attributed to someone else.
// Read-only: nothing is written. Records are built by the shared pure module src/lib/cupRecords.ts.
import { resolveActor } from "./competition";
import { cupRecordsFor } from "../src/lib/cupRecords";

const ACCT_RE = /^[A-Za-z0-9_]{1,19}$/;

export async function cupHistoryExport(storage: DurableObjectStorage, body: any, normalize: (s: any) => any): Promise<Response> {
  const headers = { "content-type": "application/json", "cache-control": "no-store" };
  const raw = await storage.get<any>("state");
  if (!raw) return new Response(JSON.stringify({ ok: false, error: "not-found" }), { status: 404, headers });
  const state = normalize(raw);
  let rosterId = "";
  if (body && typeof body.acctId === "string" && body.acctId) {
    if (!ACCT_RE.test(body.acctId)) return new Response(JSON.stringify({ ok: false, error: "bad-account" }), { status: 400, headers });
    rosterId = "acct_" + body.acctId;
  } else if (body && typeof body.ptoken === "string" && body.ptoken) {
    const tokens = (await storage.get<Record<string, string>>("playerTokens")) || {};
    rosterId = resolveActor(tokens, body.ptoken);
  }
  if (!rosterId) return new Response(JSON.stringify({ ok: false, error: "not-a-player" }), { status: 403, headers });
  if (!(state.roster || []).some((p: any) => p.id === rosterId)) return new Response(JSON.stringify({ ok: false, error: "not-on-roster" }), { status: 404, headers });
  // CUPSTATS2: each record carries a CONTENT-DERIVED revision (cupRecords.contentRev: the match's monotonic write
  // counter + a hash of the record), so an unchanged match exports byte-identical records and a correction always
  // exports the same id with a higher revision.
  return new Response(JSON.stringify({ ok: true, me: rosterId, code: state.code, finalized: !!state.finalizedAt, records: cupRecordsFor(state, rosterId) }), { status: 200, headers });
}
