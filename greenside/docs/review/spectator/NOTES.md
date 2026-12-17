# SPECT — spectator boards without polling

Status: **committed in worktree 58f38cd, merged with dev 1541aaa in d49ebc6 (this status line in the follow-up commit); not merged to dev, not deployed.** No new Durable Object classes, no migrations, no
new services or paid infrastructure. Spectator sockets live on the existing tournament `GolfRound` object (WebSocket
Hibernation API). No storage keys, identifiers or the `gss-` SW cache were renamed.

## The finding
The STORE cost model assumed one DO request per spectator poll. The new request meter (`worker/doMeter.ts`, test-only)
shows that one event-page poll on the base build cost **about 4.1 DO requests** (measured):

| Reader | DO requests per poll (base build, measured) |
|---|---|
| event page, signed in | 5: `RATE_LIMIT /hit`, `GOLF_ROUND /`, `USER_PROFILE /auth`, `ORG /meta`, `GOLF_ROUND /tour/view` |
| event page, anonymous | 3: `RATE_LIMIT /hit`, `GOLF_ROUND /`, `GOLF_ROUND /tour/view` |
| spectator link (`#/watch/…`) | 3: `RATE_LIMIT /peek`, `ORG /tour-spec-get`, `GOLF_ROUND /tour/x/spectate` (plus a `/hit` per wrong key) |

So the "~44k DO requests per round" figure is about 4x low: 40 event viewers at 15 s for a 4.5 h round is 43,200 polls,
about **189,000 DO requests** with 10 link viewers (estimated from the measured per-poll cost). Polling also continued
at 45 s after an event finished, and hidden tabs kept polling.

## Design
**Wire protocol `gs2-spect.1`** (`src/lib/spectDelta.ts`, shared by worker and client, pure):
server sends `{t:"snap",v,d}` (whole projection), `{t:"d",f,v,o}` (ops taking version f to v), `{t:"bye",why}`
(`revoked` / `reauth` / `ended` / `off` / `busy`), and `"pong"`. Client sends `"ping"` and `{t:"snap"}` (resync).
Deltas are JSON path ops; arrays of rows keyed by `pid` that re-sort are sent as an order list plus only the changed
rows. A frame larger than 70% of the snapshot is sent as a snapshot instead. `SpectTracker` applies frames, detects a
version gap and asks for one resync (at most every 3 s).

**DO side** (`worker/spectHub.ts`, new; GolfRound gets 6 one-line hooks labelled SPECT):
- `state.acceptWebSocket(ws, ["spect"])`; each socket's attachment holds only its class, identity, last version and
  content hash, and a message budget. `setWebSocketAutoResponse("ping"→"pong")` answers heartbeats without waking the
  object.
- **Spectator sockets are invisible to the round's own broadcasts**: `spectCtx` wraps `ctx` so the untagged
  `getWebSockets()` that WS-DELTA and the golfer paths use never returns a spectator socket. Spectators can never
  receive golfer frames, and their inbound messages are routed to the hub before any round handler runs.
- **Projection by class, not by socket**: `watch` (the existing `publicPayload` used by the spectator link, which
  honours each golfer's name setting) and `event:<pid>:<staff>:<role>` (the existing `eng.view(t, {me, staff})` that
  the HTTP event page returns, plus exactly the fields the route adds: role, Manage flags, COURSE-COMP owner and
  private-organizer flag). A socket gets exactly what the same reader gets over HTTP; there is no second projection.
- **Privacy source of truth after the TOUR7 merge.** TOUR7's `tourLive.ts` projects the ROUND state (round socket,
  GET /api/round) per audience. Spectator sockets never carry round state: they carry the tournament event view
  (`eng.view`, whose name policy is T6 `redactView` + `shareOf`) or the link payload (`publicPayload`), the same
  functions TOUR7's own spectator assertions (J1/J2) and the HTTP routes use, and they pass through no other
  projection. A spectator socket is identified before any frame (ticket or link key checked by the Worker at the
  upgrade), mirroring TOUR7's "nothing before identify". Section P of `spect_test` asserts TOUR7's visitor
  exclusions on the raw spectator wire: no registration or account ids, no statistics (putts just recorded), no chat,
  names per the organizer setting and per-golfer consent, and setting/consent changes re-project OPEN sockets.
- **Versioned updates**: any tournament state change marks the hub dirty; flushes are leading/trailing coalesced to
  `SPECT_GAP_MS` (2 s), immediate for organiser actions. Nothing is sent when the projection hash is unchanged.
  **Adaptive gap**: a fan-out that took d ms waits at least 4d before the next (capped at 10 s), and the send loop
  yields to queued scoring every 25 sockets, so spectators never take more than about 20% of the object.
- **Hibernation**: after wake the hub has no memory; it rebuilds each class projection and adopts the version a socket
  already holds when the content hash matches (measured: 0 snapshots resent after a simulated wake).
- **Access**: every flush re-checks each socket. A rotated or revoked link (hash mismatch) gets `bye revoked` and is
  closed (4403); a draft/retired event `bye ended`; an event ticket past its expiry `bye reauth` (4401) so a role
  change or removal takes effect within 10 min (staff) / 30 min (others). Cap `SPECT_MAX` (1000) sockets per object.
  Inbound budget 12 messages/min, 200 chars; over it → `bye busy` (4429) and close.
- Multi-round events: a child round bumps its parent at most every 5 s, and only while the parent has told it
  (at most every 5 min) that someone is watching.

**Worker front** (`worker/spectRoutes.ts`, new; one wrapper line in `tournamentRoutes.ts`):
- `GET /api/tournament/:code/live` (Upgrade): the event view returns `live: {t, exp}`, an HMAC-SHA256 ticket
  (key derived from `ADMIN_KEY`) binding code, pid, staff and role. The ticket travels as a subprotocol
  (`t.<ticket>`), never in the URL. Per-IP limits: 20 upgrades/min in-isolate, then 120/10 min in the RateLimit DO.
- `GET /api/tournament/watch/:org/live`: key as subprotocol `k.<key>`, checked against the club pointer, wrong keys
  spend the existing bad-key budget.
- **Legacy HTTP readers** (old cached SPA, ClubTv display): `ETag`/`If-None-Match` → 304 on the event view, the
  spectator link and the keyed display board (build stamps such as `updated` and the per-request `live` ticket are
  outside the tag). The link and display key is checked on every read, and concurrent identical link/display reads
  are coalesced into one build (single flight; a follower only shares a 200).
- **No shared response cache, by decision.** A first version served the anonymous event view, the link board and the
  display board from an isolate cache + the Cache API (5–10 s). Three existing gates caught what that means: a
  golfer's name-consent change, a DQ/penalty and "take it off the display" did not show on the next read, and a
  revoked link kept serving for up to 5 s. The Cache API cannot be purged across colos and there is no cheap revision
  to key on without a DO request, so the cache was removed: privacy and organiser actions apply on the next read. The
  request savings come from the socket clients, which are every client on this build. `cachedPublic` keeps a ttl
  parameter (0 at every call site) so a revision-keyed cache can be added later.

**Client** (`src/lib/useSpectLive.ts`, `src/components/tournament/LiveDot.tsx`):
- `Tournament.tsx` (event page) and `TourWatch.tsx` (spectator link) use the socket while the event is live or in
  registration; nothing at all once it is final or cancelled.
- Page Visibility: a hidden page closes its socket after 15 s and reconnects (with a snapshot) when shown.
- Heartbeat 25 s, pong wait 10 s; reconnect with equal-jitter backoff (1 s → 30 s cap); `busy` waits at least 30 s;
  offline/online events; three failures before ever opening → falls back to HTTP polling (with ETag) and retries
  the socket every 60 s. `reauth` → refresh the view (new ticket) then reconnect; `revoked`/`ended`/`off` → stop.
- `ClubTv.tsx` no longer polls while the page is hidden. The display stays HTTP (ETag + key check per read).
- **One live indicator per page.** The connection state is folded into the existing status chip on the event page
  ("In progress" + a pulsing dot; "· Reconnecting" / "Paused" words only when something is off) and into the board's
  "Live" pill on the spectator link (`StatusChip`/`PublicBoard` take an optional `conn`). The board band now reads
  "Unofficial — provisional until the committee finalizes" without its own LIVE badge (kept only for Suspended).
  The state is also screen-reader text (`role=status`, `aria-live=polite`). Styles in one `/* SPECT */` block;
  contrast ≥ 4.5:1 in all three appearances (measured).
- A visitor during play no longer gets the closed "Registration" card; narrow phones (≤ 420 px) wrap long golfer
  names onto two lines instead of truncating them (tighter numeric columns).

## Benchmark (worker/spect_bench.mjs; 144 golfers / 36 groups, same field as the delta bench)
Phases: sustained (864 scores in 37 s), burst (1,718 ops), paced (10 single changes 2.5 s apart), idle 20 s, then
(live only) a reconnect storm and a simulated hibernation wake. 50% of event viewers signed in, plus 10 link viewers.
Before = base build 3c3fbb2 + meter only, polling at 15 s (event) / 30 s (link). Legacy = this build, old polling
clients. JSON in `bench/`. Reproduce: `SPECT_MODE=live|poll SPECT_N=40|200 SPECT_WATCH=10 node worker/spect_bench.mjs`; the
"before" run sets `BENCH_BUNDLE=before_spect_bundle.mjs`, an esbuild of 3c3fbb2 plus `worker/doMeter.ts` and its one
`index.ts` line (not committed, like every bundle). The host was heavily loaded (load average 9–13), so latency numbers are noisy; request and
byte counts are exact. **All figures in this table are measured in miniflare/workerd.**

| 40 spectators + 10 link | before (poll) | after (live) | after, legacy clients |
|---|---|---|---|
| ack sustained p50 / p95 / p99 | 11 / 24 / 40 ms | 11 / 33 / 92 ms | 8 / 17 / 26 ms |
| ack burst p50 / p95 / p99 | 716 / 1138 / 1306 ms | 769 / 1234 / 1413 ms | 460 / 681 / 790 ms |
| ack paced p50 / p95 | 20 / 48 ms | 32 / 49 ms | — |
| freshness sustained p50 / p95 | 7.7 s / 14.5 s | **1.05 s / 1.93 s** | 7.8 s / 14.4 s |
| freshness paced p50 / p95 | 7.4 s / 14.0 s | **12 ms / 33 ms** | 7.7 s / 14.4 s |
| DO requests sustained / burst / paced / idle | 457 / 351 / 505 / 246 | **0 / 0 / 0 / 0** | 485 / 290 / 529 / 259 |
| DO requests join / 40 reconnects / wake | — | 228 (4.6 per viewer) / 80 (2 each) / 4 | — |
| bytes per viewer, paced phase (10 changes) | 234 KB | 30 KB | 233 KB (304s are not modelled by the bench client) |
| round-DO storage reads, idle 20 s | 60 keys | 2 keys | 61 keys |
| reconnect after server drop p50 / p95 | — | 810 / 1066 ms | — |

| 200 spectators + 10 link | before (poll) | after (live) | after, legacy clients |
|---|---|---|---|
| ack sustained p50 / p95 / p99 | 12 / 36 / 56 ms | 11 / 99 / 185 ms | 13 / 43 / 71 ms |
| ack burst p50 / p95 / p99 | 642 / 1163 / 1372 ms | 460 / 771 / 921 ms | 618 / 1010 / 1170 ms |
| freshness sustained p50 / p95 | 7.6 s / 14.5 s | **1.13 s / 1.97 s** | 7.7 s / 14.5 s |
| freshness burst p50 / p95 | 7.7 s / 14.5 s | 6.7 s / 9.8 s (adaptive gap) | 7.0 s / 14.4 s |
| freshness paced p50 / p95 | 7.4 s / 14.6 s | **42 ms / 444 ms** | 7.5 s / 14.3 s |
| DO requests sustained / burst / paced / idle | 2052 / 1441 / 2292 / 1142 | **0 / 0 / 0 / 0** | 2019 / 1463 / 2302 / 1141 |
| DO requests join / 200 reconnects / wake | — | 951 / 400 / 4 | — |
| bytes per viewer, paced phase | 278 KB | 120 KB (includes the burst's trailing delta) | 277 KB |
| reconnect after server drop p50 / p95 | — | 1.74 / 1.99 s | — |

Reading the numbers honestly:
- **Ack latency.** At 200 viewers in the compressed sustained phase (864 scores in 37 s, about 70x a real round's
  rate) the p95 ack rose from 36 to 99 ms and p99 from 56 to 185 ms, because each 2 s flush pushes ~60 KB deltas to
  200 sockets from the same single-threaded object. Before the adaptive gap and send yielding it was 290 / 467 ms;
  that fix is in this commit. At real pacing (paced phase, one change at a time) ack stays at 27–37 ms p50, against
  12–20 ms before. Burst ack is not worse (it is dominated by scoring itself). Old polling clients on the new build
  cost the same as before (plus one key check per link poll) and see the same latency.
- **Freshness** goes from a 15 s poll lottery (p50 ~7.5 s) to ≤ 2 s under load and tens of ms at real pace. Under a
  200-viewer burst the adaptive gap stretches flushes to protect scoring (6.7 s p50, still better than polling).
- **Execution.** Projection cost is about 4–10 ms per class per flush (hub `projMs`), one projection per class not
  per viewer; before, every poll built a view.
- **Storage.** Score writes are unchanged (3,032 puts sustained in every run). Reads from polling disappear (idle:
  60 → 2 keys at 40 viewers; 282 → 2 at 200).
- **Cold starts** cannot be measured in miniflare. A hibernation wake is simulated (`__wake` discards the hub): the
  woken object adopted the versions sockets held and resent 0 snapshots; the wake phase cost 4 DO requests, all from
  the golfer's own request.

## Cloudflare translation (per 4.5 h round)
DO request billing (from Cloudflare docs, checked): HTTP requests, RPC sessions, alarms and **incoming** WebSocket
messages (billed 20:1) count; outgoing WebSocket messages are free; auto-responses (our heartbeat) do not wake the
object and are not charged. Free plan: 100,000 DO requests/day, 13,000 GB-s/day. Paid: 1M requests/month included
then $0.15/M; 400,000 GB-s/month included then $12.50/M GB-s. Hibernation-eligible objects are not billed duration.

| Per round, 40 event viewers + 10 link viewers | before | after | basis |
|---|---|---|---|
| Event-page polls | 43,200 × ~4 = ~172,800 | 0 | estimated from measured per-poll cost |
| Link polls | 5,400 × 3 = ~16,200 | 0 | estimated from measured per-poll cost |
| Joins | — | 50 × 4.6 = ~230 | measured per join |
| Ticket refresh (30 min; staff 10 min) | — | 40 × 8 × ~6 = ~1,900 | estimated (view ≈ 4 + connect 2, measured parts) |
| Network/phone-lock reconnects (assume 1 per 15 min) | — | 50 × 18 × 2 = ~1,800 | estimated (2 per reconnect measured) |
| Heartbeats (auto-response) | — | 0 (worst case if billed: 32,400 msgs / 20 = ~1,600) | docs; worst case estimated |
| Score changes fanned out | — | 0 (outgoing is free) | measured: 0 DO requests during play |
| **Total DO requests** | **~189,000** | **~4,000 (≤ ~5,600 worst case)** | estimated |
| Free-plan share of one day | 189% (one round exceeds the daily allowance) | 4–6% | estimated |
| Paid: rounds per month inside the included 1M | ~5 | ~180–250 | estimated |
| After the event is final | polls continue at 45 s per open tab | **0** | measured (app test S5) |

At 200 event viewers: before ≈ 864,000 + 16,200 ≈ **880,000** DO requests per round (8.8 days of the Free allowance;
$0.13 over the Paid inclusion), after ≈ 950 joins + ~7,700 ticket refreshes + ~7,600 reconnects ≈ **16,000** (≤ ~23,000
if heartbeats were billed). Estimated.

Storage rows (estimated): each poll's `RATE_LIMIT /hit` writes 2 keys (`ratelimit.ts`), so 40 pollers wrote
~86,000 rows per round to RateLimit objects (the Free plan allows 100,000 rows written per day). After: one hit per
connect, ~2,000–4,000 rows.

Duration (estimated, GB-s at 128 MB): before, ~189,000 short requests across four DO classes at an assumed ~10 ms
each ≈ 1,900 s ≈ **240 GB-s**; the round object itself is active for scoring either way. After: ~2,700 flushes per
round at real pace × ~10 ms ≈ 3–4 GB-s of execution, but a trailing flush holds a `setTimeout` for up to 2 s, which
keeps the object non-hibernatable while it waits (the existing WS-DELTA broadcaster does the same): worst case
2,700 × 2 s ≈ **675 GB-s**, realistically a third of that because a quiet object flushes on the leading edge with no
timer. Both are a small share of 13,000 GB-s/day (Free) or 400,000 GB-s/month (Paid).

## Tests and failure injection
- `worker/spect_unit_test.mjs` (pure, 31): diff/apply round trips incl. a keyed-array fuzz; tracker gaps and resync
  throttle; backoff bounds; ticket sign/verify/tamper/expiry; isolate limiter; spectCtx hides tagged sockets.
- `worker/spect_test.mjs` (miniflare + workerd, 78; sections P and Q are described under the merge): A versioned updates (ticket per viewer class; first frame a
  snapshot equal to the same reader's HTTP view, anonymous, staff and entrant; idle board sends nothing; deltas from
  the held version, small, converging on the server projection; five quick scores in ≤ 5 frames); B privacy
  (spectator sockets never receive round state/delta/chat/position frames; no scoring credential in a projection;
  anonymous names masked by default); C resync and hibernation wake (snapshot on request; lost delta detected and
  repaired; after a simulated wake nothing re-sent, held versions adopted, next change continues the version chain
  as a delta); D revocation (rotate and revoke disconnect at once with a `revoked` notice and the object holds no
  watch socket; old key refused; event sockets unaffected; public payload has no event code or golfer ids);
  E tickets (forged, other-code, missing subprotocol refused; expired ticket told to re-authenticate, closed, and
  cannot reconnect); F limits (per-IP connect flood, inbound message budget closes the socket, ping/pong, socket cap);
  G legacy readers (ETag + 304; tag changes after a score; an anonymous reader sees an organiser penalty on the very
  next read and gets the anonymous projection; a signed-in reader gets their own view; link 304; wrong key refused;
  revoked link refused at once). DO-request counts come from the meter.
- `ux/spect_app_test.mjs` (running app, Playwright, 67; also one live indicator per page, no visitor registration
  card during play, names not truncated at 320/375): watch board live at 390 and 1280, updates without reload,
  no polling while live; hidden page pauses (socket closed, no requests) and catches up when shown; server-side drop
  and offline/online → "Reconnecting" then fresh data; event page live; revoke → "no longer active" and no data;
  finalised event → no socket and no requests; 320/375/390 and 1.25x zoom in all three appearances (chip whole, no
  sideways scroll, contrast ≥ 4.5).
- Failure injection covered: server drop, offline, hidden tab, hibernation wake, revoked/rotated key, expired ticket,
  forged ticket, socket cap, connect flood, inbound flood, lost delta (version gap).

Corrected assertions (my own, this workstream): an early `A15 … || true` and `S5.4 … || true` were always-true and were
replaced with real checks. G4/G7/G9 originally asserted the shared cache (an anonymous hit with no DO request, a
link 304 from the cache, and a revoked link refused "within the cache TTL"). The T0, T5 and T6 suites showed those
were defects (stale organiser and consent changes, 5 s revocation lag), so the cache was removed and G4/G7/G9 now
require the change and the 403 on the very next read. No pre-existing assertion was changed.

Gates (merged build, all 0 failed): tournament_test 186, tournament_t5 120, tournament_t6 169, tour7_shots 119,
coursecomp_app 174, cup_hub 101, p5_pace 105, cupstats_app 151, spect_app 67, premium audit `--gate` 1775,
a2f_a11y 111 (0 material violations). Full suite `bash run_all_tests.sh`: **5713 passed, 0 failed, 135 suites**.
Worker suites: `spect_unit_test` 31, `spect_test` 78 (adds P: TOUR7 parity on raw frames, Q: COURSE-COMP private
tournament). A14's expected projection gained COURSE-COMP's `owner`/`organizer` fields (the route adds them to every
view since the merge); the socket must match it.

## Merge with dev (COURSE-COMP, STORE2, TOUR7, PREMIUM, STATS-CI)
- Merged `claude/cool-gates-flb7v7` at 1541aaa. Conflicts were additive (imports, the GolfRound constructor now
  STORE2's options + the SPECT ctx wrapper, the event-view route now COURSE-COMP's fields + the SPECT ticket, CSS
  blocks, runner lines).
- COURSE-COMP: the ticket carries `o` (private organizer, from the hashed organizer key the route already checks), so
  the organizer's socket shows Manage and a visitor's never does; section Q covers it (no organizer account id on
  the visitor wire).
- 40-spectator bench re-run on the merged build (host less loaded than before, so latencies are lower across the
  board): ack sustained p50/p95/p99 8/13/22 ms, burst 459/689/743 ms, paced 19/26 ms; freshness sustained
  1.01 s / 1.90 s, paced 7 ms / 733 ms; 0 DO requests during play and idle; 40 reconnects 80 DO requests (p50 737 ms);
  wake 4; paced wire 21 KB per viewer. Join cost rose from 4.6 to 5.9 DO requests per viewer because the first HTTP
  view is no longer served from the removed anonymous cache. Legacy polling clients: 465/308/520/261 DO requests
  (sustained/burst/paced/idle), same as the base build. The tables above keep the pre-merge runs; JSON in `bench/`
  holds the merged 40-viewer runs.

## Limitations
- Real hibernation and cold starts cannot be exercised in miniflare; the wake is simulated by discarding the hub.
- No edge cache for public boards (see Design). Old clients still pay about the old per-poll DO cost; they get 304s
  (bandwidth) and the per-IP limits, and move to sockets when the service worker updates the SPA.
- Under a compressed load at 200 viewers the ack tail rises (p95 99 ms, p99 185 ms). Real-paced ack is within ~15 ms
  of before. Deltas during a whole-field burst are large (30–70 KB) because many rows change at once.
- A trailing-flush timer keeps the round object non-hibernatable for up to 2 s per flush (estimate above).
- Ticket expiry is enforced at the next flush, not on a timer: a quiet event keeps an expired socket until something
  changes (it receives nothing new meanwhile).
- The multi-round child→parent bump is unit-covered only; no end-to-end test of a two-round event with spectators.
- The clubhouse display stays on HTTP (ETag/304) rather than a socket.
- Each socket connect spends one RateLimit DO request (abuse protection was kept over saving it).

## For review
(a) Redundancies: the four live signals on the event page and the two on the spectator link are now one each;
the visitor "Registration" card during play is gone; names no longer truncate at 320/375 (all fixed in the merge
commit, asserted in `spect_app_test` S1.7b, S4.4b, S4.4c, S4.7b). Still seen: the event page's tabs and the
"You're in" card are TOUR7's follow-up and were left alone.
(b) Render times (DOMContentLoaded to first board, measured in the app test, loaded host): watch 390 156–392 ms,
watch 1280 141–249 ms, event 390 162–516 ms (162–197 ms after the merge on a quieter host). The event page
exceeded ~300 ms on some loaded runs.

## Screenshots
390x844: `spect_watch_live_390_{signature,daylight,battery}.png`, `spect_watch_paused_390_signature.png`,
`spect_watch_reconnecting_390_signature.png`, `spect_watch_revoked_390_signature.png`,
`spect_event_live_390_signature.png`, `spect_event_final_390_signature.png`; 1280: `spect_watch_live_1280_{signature,
daylight}.png`, `spect_event_live_1280_daylight.png`; narrow and larger text: `spect_event_live_320_battery.png`,
`spect_watch_live_320_signature.png`, `spect_watch_live_375_daylight.png`, `spect_event_live_375_signature.png`,
`spect_watch_live_390_signature_largetext.png`, `spect_event_live_390_daylight_largetext.png`.
