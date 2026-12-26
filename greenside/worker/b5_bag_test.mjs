// Package B B-5 — My Bag merge + personalized club recommendation (pure logic). Storage CRUD (localStorage)
// and the UI are exercised in the browser suite; here we verify the deterministic core ChatGPT emphasized:
// concurrent-device merge (removals not resurrected), the recommendation at normal/extreme distances, and
// plays-like adjustments that are never fabricated.
import { mergeBags, validateClubDraft, parseDistanceToYards } from "../bag_bundle.mjs";
import { advise, caddieClubs, playsLike, ydsOf } from "../caddie_bundle.mjs"; // P13 I: the Smart Caddie replaced the nearest-number helper; same promises, plus p13_caddie_test
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
const alive = (c) => !c.removedAt || (c.updatedAt || 0) > c.removedAt;

const rec = (b, yds, lie = "fairway") => advise({ yds, clubs: caddieClubs(b), lie });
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

// 1) A 150-yd shot picks the 7 iron.
{ const r = rec(bag, 150); ok(r.state === "ok" && r.pick.club.id === "7i", "rec: 150 yds -> 7 iron"); }
// 2) Between clubs the caddie compares where each shot FINISHES (the old helper compared carries only): the 150 club
//    rolls to about 155 and the 180 club to about 189, so 165 is the shorter club and 175 the longer.
ok(rec(bag, 165).pick.club.id === "7i" && rec(bag, 175).pick.club.id === "5i", "rec: between two clubs -> the one that finishes nearer");
// 3) Beyond the longest club: it says it does not reach. The driver is for the tee only.
{ const r = rec(bag, 300, "tee"), f = rec(bag, 300); ok(r.pick.kind === "advance" && r.pick.club.id === "dr", "rec: 300 yds from the tee -> longest (driver), as an advance"); ok(f.pick.kind === "advance" && f.pick.club.id === "3w", "rec: 300 yds from the fairway -> 3 wood, never a driver off the ground"); }
// 4) Shorter than the shortest full swing -> partial.
{ const r = rec(bag, 60); ok(r.pick.kind === "partial" && r.pick.club.id === "sw", "rec: 60 yds -> partial shot (sand wedge)"); }
// 5) Putter is NEVER recommended from distance alone.
{ for (const d of [5, 10, 20, 60, 150, 300]) { const r = rec(bag, d); ok(!r.pick || r.pick.club.type !== "putter", `rec: putter not recommended at ${d} yds`); } }
// 6) Empty / no-carry bag -> guidance, not a crash.
ok(rec([], 150).state === "no-clubs" && !rec([], 150).pick, "rec: empty bag -> no club");
ok(rec([{ id: "x", type: "iron", name: "7i", carry: null, order: 1, updatedAt: 1 }], 150).state === "no-clubs", "rec: clubs without any carry -> no club, nothing invented");
// 7) Partial bag still works (only a few clubs).
{ const r = rec([{ id: "7i", type: "iron", name: "7 iron", carry: 150, order: 1, updatedAt: 1 }], 150); ok(r.pick && r.pick.club.id === "7i", "rec: a one-club bag still recommends"); }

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
{ const p = playsLike(150, {}); ok(p.yds === 150 && p.parts.length === 0, "playslike: no inputs -> raw unchanged"); }
// 12) Cold plays longer, hot plays shorter.
{ ok(playsLike(150, { tempF: 40 }).yds > 150, "playslike: 40F plays longer than 150"); ok(playsLike(150, { tempF: 95 }).yds < 150, "playslike: 95F plays shorter"); }
// 13) Headwind plays longer; tailwind shorter (shot bearing north=0; wind from north=headwind).
{ ok(playsLike(150, { wind: { mph: 20, from: 0 }, bearing: 0 }).yds > 150, "playslike: headwind plays longer"); ok(playsLike(150, { wind: { mph: 20, from: 180 }, bearing: 0 }).yds < 150, "playslike: tailwind plays shorter"); }
// 14) Shot displacement (measured, not carry).
{ const d = ydsOf([43.178, -88.145], [43.180, -88.145]); ok(d > 230 && d < 260, `displacement: ~0.002 deg lat ~= 243 yds (got ${d})`); }

// 15) My Bag drag/edit — ORDER has its own merge clock (orderAt); a reorder never touches the content clock.
{
  // A newer reorder on device A wins the order, while a newer CONTENT edit on device B wins the content.
  const a = [{ id: "7i", type: "iron", name: "7 iron", carry: 150, order: 1, orderAt: 500, updatedAt: 100 }];
  const b = [{ id: "7i", type: "iron", name: "7 iron (blade)", carry: 152, order: 6, updatedAt: 300 }];
  const m = mergeBags(a, b)[0], m2 = mergeBags(b, a)[0];
  ok(m.order === 1 && m.name === "7 iron (blade)" && m.carry === 152, `merge: newer reorder + newer edit both survive (${JSON.stringify(m)})`);
  ok(m2.order === 1 && m2.name === "7 iron (blade)", "merge: field-group result is order-independent");
}
{
  // A stale device that REORDERED a club after it was removed elsewhere must not resurrect it.
  const removed = [{ id: "sw", type: "wedge", name: "Sand wedge", order: 6, updatedAt: 100, removedAt: 300 }];
  const staleReorder = [{ id: "sw", type: "wedge", name: "Sand wedge", order: 2, orderAt: 400, updatedAt: 100 }];
  ok(!alive(mergeBags(removed, staleReorder)[0]) && !alive(mergeBags(staleReorder, removed)[0]), "merge: a stale reorder never resurrects a removed club");
  // ...but an EDIT made after the removal is a deliberate re-add and wins (unchanged semantics).
  const staleEdit = [{ id: "sw", type: "wedge", name: "Sand wedge", carry: 90, order: 6, updatedAt: 400 }];
  ok(alive(mergeBags(removed, staleEdit)[0]), "merge: an edit newer than the tombstone keeps the club");
}
{
  // Legacy records (no orderAt) fall back to updatedAt for the order clock.
  const old = [{ id: "x", type: "iron", name: "5i", order: 3, updatedAt: 200 }];
  const older = [{ id: "x", type: "iron", name: "5i", order: 9, updatedAt: 100 }];
  ok(mergeBags(older, old)[0].order === 3, "merge: legacy records without orderAt still converge on the newest order");
}
// 16) Shared add/edit form validation.
{
  const D = (o) => ({ name: "7 iron", type: "iron", brand: "", model: "", loft: "", carry: "", total: "", ...o });
  ok(validateClubDraft(D({}), "yd").ok, "validate: a name alone is enough");
  ok(!validateClubDraft(D({ name: "   " }), "yd").ok, "validate: name is required (whitespace-only rejected)");
  ok(validateClubDraft(D({ name: "  7   iron " }), "yd").value.name === "7 iron", "validate: name is trimmed + collapsed");
  ok(!validateClubDraft(D({ name: "x".repeat(41) }), "yd").ok, "validate: name length capped (40)");
  ok(!validateClubDraft(D({ loft: "91" }), "yd").ok && !validateClubDraft(D({ loft: "-1" }), "yd").ok && !validateClubDraft(D({ loft: "abc" }), "yd").ok, "validate: loft must be 0-90");
  ok(validateClubDraft(D({ loft: "0" }), "yd").ok && validateClubDraft(D({ loft: "90" }), "yd").ok && validateClubDraft(D({ loft: "10.5" }), "yd").value.loft === 10.5, "validate: loft bounds inclusive, decimals kept");
  ok(!validateClubDraft(D({ carry: "0" }), "yd").ok && !validateClubDraft(D({ carry: "-5" }), "yd").ok && !validateClubDraft(D({ carry: "12x" }), "yd").ok, "validate: carry must be a positive number");
  ok(!validateClubDraft(D({ carry: "401" }), "yd").ok && validateClubDraft(D({ carry: "400" }), "yd").ok, "validate: carry sanity cap 400 yds");
  ok(!validateClubDraft(D({ total: "451" }), "yd").ok, "validate: total sanity cap 450 yds");
  ok(validateClubDraft(D({ carry: "140" }), "m").value.carry === 153, "validate: meters converted to stored yards (140 m -> 153 yds)");
  ok(!validateClubDraft(D({ carry: "380" }), "m").ok, "validate: sanity cap applies after unit conversion (380 m > 400 yds)");
  ok(parseDistanceToYards("", "yd") === null && Number.isNaN(parseDistanceToYards("1e3", "yd")), "validate: blank -> null, exotic numerals rejected");
  const v = validateClubDraft(D({ brand: " Titleist ", model: "T100", total: "158" }), "yd").value;
  ok(v.brand === "Titleist" && v.model === "T100" && v.total === 158 && v.carry === null, "validate: brand/model trimmed; blank carry stays null");
}

console.log(`Package B B-5 my bag + club rec: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
