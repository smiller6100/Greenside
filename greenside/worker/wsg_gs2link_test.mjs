// Workstream G — what the in-app scanner (and its manual entry) will open. Pure rules in src/lib/gs2Link.ts.
// Build + run from greenside/:
//   npx esbuild src/lib/gs2Link.ts --bundle --format=esm --outfile=gs2link_bundle.mjs && node worker/wsg_gs2link_test.mjs
import { parseGs2Link } from "../gs2link_bundle.mjs";
let PASS = 0, FAIL = 0; const ok = (c, m) => { if (c) PASS++; else { FAIL++; console.log("  FAIL:", m); } };
console.log("Workstream G: GS2 link rules");
const O = "https://app.example.test";
const good = [
  [`${O}/#/r/ABCD`, "#/r/ABCD", "round"], [`${O}/#/r/ABCD-2`, "#/r/ABCD-2", "round"], [`${O}/#/join/ABCD`, "#/join/ABCD", "outing"],
  [`${O}/#/gci/org_1/pub-2/3`, "#/gci/org_1/pub-2/3", "outing"], [`${O}/index.html#/signup/reg_AbC123`, "#/signup/reg_AbC123", "outing"],
  [`${O}/#/leagues/claim/LG123/ABCDEFGHJKLM`, "#/leagues/claim/LG123/ABCDEFGHJKLM", "league"], [`${O}/#/leagues/LG123`, "#/leagues/LG123", "league"],
  [`${O}/#/cup/CUP12?invite=abcdefgh12345678abcdefgh`, "#/cup/CUP12?invite=abcdefgh12345678abcdefgh", "cup"], [`${O}/#/cup/CUP12`, "#/cup/CUP12", "cup"],
  [`${O}/#/t/TRN1`, "#/t/TRN1", "tournament"], [`${O}/#/watch/org1/key_2`, "#/watch/org1/key_2", "watch"],
  ["#/t/TRN1", "#/t/TRN1", "tournament"], ["abcd", "#/join/ABCD", "outing"], ["  ABCD-1 ", "#/r/ABCD-1", "round"],
  // P13 — an invitation (link, or its 12-character code as people type it) and a planned round
  [`${O}/#/i/ABCDEFGHJKLM`, "#/i/ABCDEFGHJKLM", "invite"], ["ABCDEFGHJKLM", "#/i/ABCDEFGHJKLM", "invite"], ["abcd efgh jklm", "#/i/ABCDEFGHJKLM", "invite"], ["ABCD-EFGH-JKLM", "#/i/ABCDEFGHJKLM", "invite"],
  [`${O}/#/play/ABCDEFGHJK`, "#/play/ABCDEFGHJK", "play"],
  [`${O}/#/friends/add/a_ABCDEFGH12345`, "#/friends/add/a_ABCDEFGH12345", "friend"], // P14: a personal code; the page asks before sending
];
for (const [input, hash, kind] of good) { const r = parseGs2Link(input, O); ok(r.ok === true && r.hash === hash && r.kind === kind, `accepted: ${input} -> ${hash} (${JSON.stringify(r)})`); }
const notGs2 = [
  "https://evil.example/#/i/ABCDEFGHJKLM", "https://evil.example/#/play/ABCDEFGHJK", "https://evil.example/#/cup/CUP12?invite=abcdefgh12345678", "https://app.example.test.evil.example/#/r/ABCD", "https://app.example.test@evil.example/#/r/ABCD",
  "https://user:pw@app.example.test/#/r/ABCD", "http://app.example.test/#/r/ABCD", "https://app.example.test:8443/#/r/ABCD", "javascript:alert(1)",
  "data:text/html,<script>alert(1)</script>", "WIFI:S:FreeGolf;T:WPA;P:pw;;", "tel:+15551234567", "hello world", `${O}/#/r/ABCD<script>`, `${O}/#/r/AB%0aCD`,
  `${O}/`, `${O}/#/nothing/here`, "x".repeat(700), "//evil.example/#/r/ABCD",
];
for (const input of notGs2) { const r = parseGs2Link(input, O); ok(r.ok === false && r.reason === "not-gs2", `refused as not GS2: ${input.slice(0, 60)} (${JSON.stringify(r)})`); }
for (const input of [`${O}/#/admin`, `${O}/#/admin/courses`, `${O}/#/manage/org1/pub~secretsecret`, `${O}/#/claim/org1/pub/g1~secret`, `${O}/#/profile`, `${O}/#/tv/abc`, `${O}/#/org/abc`, `${O}/#/cup/CUP12?invite=short`, `${O}/#/cup/CUP12?invite=abcdefgh12345678&next=https://evil.example`]) {
  const r = parseGs2Link(input, O); ok(r.ok === false && r.reason === "not-supported", `a GS2 address a scan must not open: ${input} (${JSON.stringify(r)})`);
}
for (const input of ["", "   ", null, undefined]) { const r = parseGs2Link(input, O); ok(r.ok === false && r.reason === "empty", `empty input: ${JSON.stringify(input)}`); }
console.log(`\nWorkstream G link rules: ${PASS} passed, ${FAIL} failed`);
process.exit(FAIL ? 1 : 0);
