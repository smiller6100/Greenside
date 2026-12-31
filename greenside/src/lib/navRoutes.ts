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

export const CM_DEEP = ["overview", "outings", "tournaments", "leagues", "cups", "live", "clubhouse", "reports", "course", "staff", "settings"] as const; // + COURSE-COMP sections
export type CmDeep = (typeof CM_DEEP)[number];
/** Course Management section deep link: #/org/<section> (never the outing-detail route #/org/outing/<org>/<code>). */
export function cmSectionOf(hash: string): CmDeep | null {
  const m = String(hash || "").match(/^#\/org\/([a-z-]+)\/?$/);
  return m && (CM_DEEP as readonly string[]).includes(m[1]) ? (m[1] as CmDeep) : null;
}
export const isCmBuilder = (hash: string) => /^#\/org\/new-outing\/?$/.test(String(hash || ""));

// [P13-NAV] The ADDRESS says whether an event is opened as a golfer or run from Course Management.
//   #/t/CODE  #/leagues/CODE  #/cup/CODE              the golfer page, for everyone, club owners and staff included
//   the same with ?cm=<club>                          the same screen run from Course Management
//   #/tournaments/new/<club>  #/cup-club/<club>       creating a club event: always Course Management
// It used to be a marker kept beside the address (leagues, Cups) or nothing at all (tournaments), so a refresh, Back, a
// link or the menu could show one context's address with the other context's screen. The address grants nothing: the
// server checks the role on every request (lib/compContext, worker/facsec8.ts).
export type EventKind = "tournament" | "league" | "cup";
const EVENT_PATH: Record<EventKind, string> = { tournament: "#/t/", league: "#/leagues/", cup: "#/cup/" };
/** The club an address is being run for in Course Management ("" = a personal golf address). */
export function cmOrgOf(hash: string): string {
  const h = String(hash || "");
  const make = h.match(/^#\/(?:tournaments\/new|cup-club)\/([A-Za-z0-9_-]{1,64})/);
  if (make) return make[1] === "private" ? "" : make[1];
  if (!/^#\/(?:t|leagues|cup)\/[A-Za-z0-9]+\/?\?/.test(h)) return ""; // invite links (#/leagues/claim/..) are golfer links
  const m = h.match(/[?&]cm=([A-Za-z0-9_-]{1,64})(?:&|$)/);
  return m ? m[1] : "";
}
/** Is this address Course Management at all (its own screens, or a club event run from it)? */
export const isCmAddress = (hash: string) => /^#\/org(\/|$|\?)/.test(String(hash || "")) || !!cmOrgOf(hash);
export const eventHash = (kind: EventKind, code: string, orgId = "") => EVENT_PATH[kind] + code + (orgId ? `?cm=${orgId}` : "");
/** Where Back goes from an event run in Course Management: its own section there (null = a personal golf address). */
export function cmBackOf(hash: string): string | null {
  if (!cmOrgOf(hash)) return null;
  const h = String(hash);
  return h.startsWith("#/cup") ? "#/org/cups" : h.startsWith("#/leagues") ? "#/org/leagues" : "#/org/tournaments";
}
