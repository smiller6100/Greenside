// [INTEL-NAV] Navigation routing: the golfer menu contents, Course Management deep links and legacy redirects.
// PURE (no React); the running-app gate ux/intelnav_app_test.mjs asserts the same contract.
//
// The ordinary golfer menu is golf only. Facility dashboards (the old standalone "Outing dashboard" and
// "Clubhouse board") live inside Course Management, which only club members see in the menu; every dashboard data
// endpoint is authorized server-side regardless of what the menu shows. Old links keep working:
//   #/clubhouse            -> #/org/live          (the staff field board is Live Course)
//   #/clubhouse/tv         -> #/org/clubhouse     (the clubhouse TV board preview + display link)
//   #/outing               -> #/org/new-outing    (the outing builder, inside Course Management)
// Golfer-facing links are untouched: #/r/<code> scorecards, #/join/<code>, #/gci QR check-in, #/signup / #/manage /
// #/claim registration, #/watch/<id> spectator links, #/tv/<org>/<key> revocable clubhouse display links,
// #/pace-share/<org> and the organizer's in-round invite / QR sheets.

export type GolferNavId = "everyday" | "cup" | "tournaments" | "leagues" | "history" | "stats" | "bag" | "friends" | "settings";
export const GOLFER_NAV: { id: GolferNavId; label: string; hash: string; needsAccount?: boolean }[] = [
  { id: "everyday", label: "Everyday golf", hash: "" },
  { id: "cup", label: "Ryder Cup", hash: "#/cup", needsAccount: true },
  { id: "tournaments", label: "Tournaments", hash: "#/tournaments" },
  { id: "leagues", label: "Leagues", hash: "#/leagues", needsAccount: true },
  { id: "history", label: "History", hash: "#/history" },
  { id: "stats", label: "Stats", hash: "#/stats", needsAccount: true },
  { id: "bag", label: "My Bag", hash: "#/bag" },
  { id: "friends", label: "Friends", hash: "#/friends", needsAccount: true },
  { id: "settings", label: "Settings", hash: "#/profile" },
];

/** Legacy hash -> its home inside Course Management (null when the hash is not a legacy dashboard route). */
export function legacyRedirect(hash: string): string | null {
  const h = String(hash || "");
  if (/^#\/clubhouse\/tv\b/.test(h)) return "#/org/clubhouse";
  if (/^#\/clubhouse(\/|$|\?)/.test(h)) return "#/org/live";
  if (/^#\/outing(\/|$|\?)/.test(h)) return "#/org/new-outing";
  return null;
}

export const CM_DEEP = ["overview", "outings", "tournaments", "leagues", "cups", "live", "clubhouse", "reports", "staff", "settings"] as const; // + COURSE-COMP sections
export type CmDeep = (typeof CM_DEEP)[number];
/** Course Management section deep link: #/org/<section> (never the outing-detail route #/org/outing/<org>/<code>). */
export function cmSectionOf(hash: string): CmDeep | null {
  const m = String(hash || "").match(/^#\/org\/([a-z-]+)\/?$/);
  return m && (CM_DEEP as readonly string[]).includes(m[1]) ? (m[1] as CmDeep) : null;
}
export const isCmBuilder = (hash: string) => /^#\/org\/new-outing\/?$/.test(String(hash || ""));
