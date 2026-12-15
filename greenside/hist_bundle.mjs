// src/lib/history.ts
function sourceOf(r) {
  if (r.source) return r.source;
  return r.outing ? "outing" : "casual";
}
function envOf(r) {
  return r.env === "test" ? "test" : "prod";
}
function playedAtOf(r) {
  const cand = [r.playedAt, r.startedAt, r.datePlayed, r.date, r.endedAt, r.savedAt];
  for (const c of cand) {
    const n = typeof c === "string" ? Date.parse(c) : Number(c);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return void 0;
}
function fmtPlayedDate(r, style = "short") {
  const when = playedAtOf(r);
  if (!when) return "";
  return new Date(when).toLocaleDateString(void 0, style === "long" ? { month: "long", day: "numeric", year: "numeric" } : { month: "short", day: "numeric" });
}
function participantOf(r) {
  return String(r.me || "-");
}
function recordId(r) {
  return `${envOf(r)}:${String(r.code || "-")}:${participantOf(r)}`;
}
function associationsOf(r) {
  if (Array.isArray(r.associations)) return r.associations.map(String);
  return r.eventId && r.eventId !== "-" ? [String(r.eventId)] : [];
}
function authorityTier(r) {
  return typeof r.rev === "number" ? 1 : 0;
}
function revisionOf(r) {
  return typeof r.rev === "number" ? r.rev : typeof r.savedAt === "number" ? r.savedAt : 0;
}
var OWN_BALL = /* @__PURE__ */ new Set(["", "individual", "singles", "stroke", "bestball", "best-ball", "best2"]);
var SHARED_BALL = /* @__PURE__ */ new Set(["scramble", "altshot", "alternate", "alternateshot", "foursomes"]);
function isIndividualEligible(r) {
  const tm = String(r.teamMode || "").toLowerCase();
  if (SHARED_BALL.has(tm)) return false;
  if (OWN_BALL.has(tm)) return true;
  return false;
}
function hasUsablePar(r) {
  const course = r.course || [];
  if (!course.length) return true;
  const sc = (r.scores || {})[String(r.me)] || {};
  let anyPar = false, anyScored = false;
  for (const h of course) {
    const par = Number(h.par);
    const scored = sc[h.num] != null;
    if (scored) anyScored = true;
    if (par >= 3 && par <= 6) anyPar = true;
    else if (scored) return false;
  }
  return anyScored ? anyPar : true;
}
function isCompleteRound(r) {
  if (!isFinalized(r)) return false;
  try {
    const sc = (r.scores || {})[String(r.me)] || {};
    const played = Object.values(sc).filter((v) => v != null && v !== "").length;
    return played >= 9;
  } catch {
    return false;
  }
}
function eligibleForHandicap(r) {
  return !r.hidden && !isProvisional(r) && isActive(r) && isIndividualEligible(r) && isCompleteRound(r) && hasUsablePar(r);
}
function isFinalized(r) {
  const managed = sourceOf(r) !== "casual";
  if (managed) return r.lifecycle === "finalized" || r.lifecycle === "corrected";
  return !!r.endedAt || r.lifecycle === "finalized" || r.lifecycle === "corrected";
}
function isActive(r) {
  return !r.cancelled && r.lifecycle !== "cancelled" && r.lifecycle !== "superseded";
}
function mergeRecords(a, b, cap = 200) {
  const map = /* @__PURE__ */ new Map();
  for (const r of [...a || [], ...b || []]) {
    if (!r || !r.code) continue;
    const id = recordId(r);
    const cur = map.get(id);
    if (!cur) {
      map.set(id, r);
      continue;
    }
    const rt = authorityTier(r), ct = authorityTier(cur);
    if (rt > ct) {
      map.set(id, r);
      continue;
    }
    if (rt < ct) {
      continue;
    }
    if (rt === 1) {
      if (r.rev > cur.rev) map.set(id, r);
    } else {
      if ((r.savedAt || 0) > (cur.savedAt || 0) || (r.savedAt || 0) === (cur.savedAt || 0) && (r.endedAt || 0) > (cur.endedAt || 0)) map.set(id, r);
    }
  }
  return Array.from(map.values()).sort((x, y) => revisionOf(y) - revisionOf(x)).slice(0, cap);
}
function isProvisional(r) {
  return r.provisional === true;
}
function eligibleForIndividualStats(rounds, env = "prod") {
  return (rounds || []).filter((r) => !r.hidden && !isProvisional(r) && isActive(r) && envOf(r) === env && isIndividualEligible(r) && isFinalized(r) && hasUsablePar(r));
}
function eligibleForGrossStats(rounds, env = "prod") {
  return (rounds || []).filter((r) => !r.hidden && !isProvisional(r) && isActive(r) && envOf(r) === env && isIndividualEligible(r) && isFinalized(r));
}
function eligibleForHandicapInput(rounds, env = "prod") {
  return (rounds || []).filter((r) => envOf(r) === env && eligibleForHandicap(r));
}
function historyForDisplay(rounds, env = "prod") {
  return (rounds || []).filter((r) => !r.hidden && isActive(r) && envOf(r) === env).sort((x, y) => revisionOf(y) - revisionOf(x));
}
function isCasual(r) {
  return sourceOf(r) === "casual";
}
function unassociatedGuestCasual(rounds) {
  return (rounds || []).filter((r) => r && r.code && !r.acct && isCasual(r));
}
function isolateForAccount(rounds, acctId) {
  return (rounds || []).filter((r) => !r.acct || r.acct === acctId);
}
function guestRoundsOnly(rounds) {
  return (rounds || []).filter((r) => !r.acct);
}
export {
  associationsOf,
  authorityTier,
  eligibleForGrossStats,
  eligibleForHandicap,
  eligibleForHandicapInput,
  eligibleForIndividualStats,
  envOf,
  fmtPlayedDate,
  guestRoundsOnly,
  hasUsablePar,
  historyForDisplay,
  isActive,
  isCasual,
  isCompleteRound,
  isFinalized,
  isIndividualEligible,
  isProvisional,
  isolateForAccount,
  mergeRecords,
  participantOf,
  playedAtOf,
  recordId,
  revisionOf,
  sourceOf,
  unassociatedGuestCasual
};
