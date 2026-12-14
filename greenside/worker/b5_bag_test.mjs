// Package B B-5 — My Bag merge + personalized club recommendation (pure logic). Storage CRUD (localStorage)
// and the UI are exercised in the browser suite; here we verify the deterministic core ChatGPT emphasized:
// concurrent-device merge (removals not resurrected), the recommendation at normal/extreme distances, and
// plays-like adjustments that are never fabricated.
import { mergeBags } from "../bag_bundle.mjs";
import { recommendClub, playsLikeYds, shotDisplacementYds } from "../clubrec_bundle.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const alive = (c) => !c.removedAt || (c.updatedAt || 0) > c.removedAt;

// A representative bag.
const bag = [
  { id: "dr", type: "driver", name: "Driver", carry: 250, order: 1, updatedAt: 100 },
  { id: "3w", type: "wood", name: "3 wood", carry: 225, order: 2, updatedAt: 100 },
  { id: "5i", type: "iron", name: "5 iron", carry: 180, order: 3, updatedAt: 100 },
  { id: "7i", type: "iron", name: "7 iron", carry: 150, order: 4, updatedAt: 100 },
  { id: "pw", type: "wedge", name: "Pitching wedge", carry: 115, order: 5, updatedAt: 100 },
  { id: "sw", type: "wedge", name: "Sand wedge", loft: 56, carry: 85, order: 6, updatedAt: 100 },
  { id: "pt", type: "putter", name: "Putter", order: 7, updatedAt: 100 },
];

// 1) Recommend — a 150-yd shot picks the 7 iron, with an alternative.
{ const r = recommendClub(bag, 150); ok(r.kind === "club" && r.club.id === "7i", "rec: 150 yds -> 7 iron"); ok(!!r.alt, "rec: an alternative club is offered"); }
// 2) In-between distance picks the nearest carry (165 -> 5 iron is 180, 7 iron 150; |180-165|=15 < |150-165|=15 tie -> longer 5i).
{ const r = recommendClub(bag, 165); ok(r.club.id === "5i", "rec: 165 yds ties to the LONGER club (5 iron)"); }
// 3) Beyond the longest club.
{ const r = recommendClub(bag, 300); ok(r.kind === "beyond" && r.club.id === "dr", "rec: 300 yds -> beyond longest (driver)"); }
// 4) Shorter than the shortest full swing -> partial.
{ const r = recommendClub(bag, 60); ok(r.kind === "partial" && r.club.id === "sw", "rec: 60 yds -> partial shot (sand wedge)"); }
// 5) Putter is NEVER recommended from distance alone.
{ for (const d of [5, 10, 20, 60, 150, 300]) { const r = recommendClub(bag, d); ok(!r.club || r.club.type !== "putter", `rec: putter not recommended at ${d} yds`); } }
// 6) Empty / no-carry bag -> guidance, not a crash.
ok(recommendClub([], 150).kind === "none", "rec: empty bag -> none with guidance");
ok(recommendClub([{ id: "x", type: "iron", name: "7i", carry: null, order: 1, updatedAt: 1 }], 150).kind === "none", "rec: clubs without carry -> none");
// 7) Partial bag still works (only a few clubs).
{ const r = recommendClub([{ id: "7i", type: "iron", name: "7 iron", carry: 150, order: 1, updatedAt: 1 }], 150); ok(r.kind === "club" && r.club.id === "7i", "rec: a one-club bag still recommends"); }

// 8) Concurrent merge — a newer carry edit on one device wins over a stale copy.
{
  const a = [{ id: "7i", type: "iron", name: "7 iron", carry: 155, order: 4, updatedAt: 200 }];
  const b = [{ id: "7i", type: "iron", name: "7 iron", carry: 150, order: 4, updatedAt: 100 }];
  const m = mergeBags(a, b); ok(m.length === 1 && m[0].carry === 155, "merge: the more-recent carry edit wins");
}
// 9) Removal is NOT resurrected by a stale device that still has the club.
{
  const removedDevice = [{ id: "sw", type: "wedge", name: "Sand wedge", carry: 85, order: 6, updatedAt: 100, removedAt: 300 }];
  const staleDevice = [{ id: "sw", type: "wedge", name: "Sand wedge", carry: 85, order: 6, updatedAt: 100 }];
  const m = mergeBags(staleDevice, removedDevice).find((c) => c.id === "sw");
  ok(m && !alive(m), "merge: a club removed on a newer device is NOT resurrected by a stale device");
}
// 10) A genuine re-add after a removal (updatedAt newer than the tombstone) comes back.
{
  const removed = [{ id: "sw", type: "wedge", name: "Sand wedge", carry: 85, order: 6, updatedAt: 100, removedAt: 300 }];
  const readd = [{ id: "sw", type: "wedge", name: "Sand wedge", carry: 88, order: 6, updatedAt: 400 }];
  const m = mergeBags(removed, readd).find((c) => c.id === "sw");
  ok(m && alive(m) && m.carry === 88, "merge: a genuine re-add after removal is kept");
}

// 11) Plays-like — never fabricated: no inputs leaves raw unchanged.
{ const p = playsLikeYds(150, {}); ok(p.yds === 150 && p.applied.length === 0, "playslike: no inputs -> raw unchanged"); }
// 12) Cold plays longer, hot plays shorter.
{ ok(playsLikeYds(150, { tempF: 40 }).yds > 150, "playslike: 40F plays longer than 150"); ok(playsLikeYds(150, { tempF: 95 }).yds < 150, "playslike: 95F plays shorter"); }
// 13) Headwind plays longer; tailwind shorter (shot bearing north=0; wind from north=headwind).
{ ok(playsLikeYds(150, { windMph: 20, windDeg: 0, shotBearing: 0 }).yds > 150, "playslike: headwind plays longer"); ok(playsLikeYds(150, { windMph: 20, windDeg: 180, shotBearing: 0 }).yds < 150, "playslike: tailwind plays shorter"); }
// 14) Shot displacement (measured, not carry).
{ const d = shotDisplacementYds([43.178, -88.145], [43.180, -88.145]); ok(d > 230 && d < 260, `displacement: ~0.002 deg lat ~= 243 yds (got ${d})`); }

console.log(`Package B B-5 my bag + club rec: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
