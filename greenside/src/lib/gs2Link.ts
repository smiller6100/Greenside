// Workstream G — what a scanned or pasted code may open. Pure (no DOM): unit-tested.
//
// Only a GS2 link is accepted: an address on THIS app's own origin whose route is one of the golfer-facing entry
// routes below, or a bare join code. Anything else (another site, a script or data address, an administration
// route, free text) is refused with a reason the scanner shows. The result is always a hash route inside this app;
// a scanned address is never navigated to as-is.
export type Gs2Link =
  | { ok: true; hash: string; kind: "round" | "outing" | "league" | "cup" | "tournament" | "watch" | "invite" | "play" | "friend"; label: string }
  | { ok: false; reason: "empty" | "not-gs2" | "not-supported" };

const C = "[A-Za-z0-9]";
// route pattern -> kind + label. Every pattern is anchored and bounded; query parts are matched explicitly.
const ROUTES: { re: RegExp; kind: Extract<Gs2Link, { ok: true }>["kind"]; label: string }[] = [
  { re: new RegExp(`^#/r/${C}{3,12}(?:-\\d{1,2})?$`), kind: "round", label: "Round scorecard" },
  { re: new RegExp(`^#/join/${C}{3,12}$`), kind: "outing", label: "Join a round or outing" },
  { re: /^#\/gci\/[A-Za-z0-9_-]{1,80}\/[A-Za-z0-9_-]{1,80}\/\d{1,3}$/, kind: "outing", label: "Outing group check-in" },
  { re: /^#\/signup\/[A-Za-z0-9_-]{4,80}$/, kind: "outing", label: "Outing registration" },
  { re: new RegExp(`^#/leagues/claim/${C}{3,12}/${C}{6,40}$`), kind: "league", label: "League invitation" },
  { re: new RegExp(`^#/leagues/${C}{3,12}$`), kind: "league", label: "League" },
  { re: new RegExp(`^#/cup/${C}{3,12}(?:\\?(?:invite=${C}{8,64}|seat=[A-Za-z0-9_-]{1,24}\\.${C}{16,64}))?$`), kind: "cup", label: "Ryder Cup" },
  { re: new RegExp(`^#/t/${C}{3,12}$`), kind: "tournament", label: "Tournament" },
  { re: /^#\/i\/[A-Za-z0-9]{12}$/, kind: "invite", label: "Invitation" },        // P13-H: a short code in front of one of these
  { re: /^#\/play\/[A-Z0-9]{10}$/, kind: "play", label: "Planned round" }, // P13-K
  { re: /^#\/friends\/add\/a_[A-Za-z0-9]{6,40}$/, kind: "friend", label: "Friend request" }, // P14-B: a golfer's personal code; it asks before sending
  { re: /^#\/watch\/[A-Za-z0-9_-]{3,80}(?:\/[A-Za-z0-9_-]{1,80})?$/, kind: "watch", label: "Tournament leaderboard" },
];
const GS2_ROUTE = /^#\/(?:r|i|play|join|gci|signup|leagues|cup|t|watch|manage|claim|tv|pace-share|admin|org|profile|friends|stats|history|import|bag|tournaments|cup-club)(?:[/?]|$)/;

export function parseGs2Link(raw: unknown, appOrigin: string): Gs2Link {
  const text = String(raw ?? "").trim();
  if (!text) return { ok: false, reason: "empty" };
  if (text.length > 600) return { ok: false, reason: "not-gs2" };
  // An invitation code, as printed under its QR code: ABCD EFGH JKLM (spaces or dashes optional). Join codes are 4 to 6 long.
  { const t = text.replace(/[\s-]/g, ""); if (/^[A-Za-z0-9]{12}$/.test(t) && /^[A-Za-z0-9]{4}[\s-]?[A-Za-z0-9]{4}[\s-]?[A-Za-z0-9]{4}$/.test(text)) return { ok: true, hash: `#/i/${t.toUpperCase()}`, kind: "invite", label: "Invitation" }; }
  // A bare join code typed by hand (ABCD or ABCD-1).
  if (/^[A-Za-z0-9]{3,12}$/.test(text)) return { ok: true, hash: `#/join/${text.toUpperCase()}`, kind: "outing", label: "Join a round or outing" };
  if (/^[A-Za-z0-9]{3,12}-\d{1,2}$/.test(text)) return { ok: true, hash: `#/r/${text.toUpperCase()}`, kind: "round", label: "Round scorecard" };
  let hash = "";
  if (text.startsWith("#/")) hash = text;
  else {
    let u: URL; try { u = new URL(text); } catch { return { ok: false, reason: "not-gs2" }; }
    let own: URL; try { own = new URL(appOrigin); } catch { return { ok: false, reason: "not-gs2" }; }
    if ((u.protocol !== "https:" && u.protocol !== "http:") || u.protocol !== own.protocol || u.host !== own.host || u.username || u.password) return { ok: false, reason: "not-gs2" };
    hash = u.hash;
  }
  if (/[\s<>"'`\\%]|javascript:/i.test(hash)) return { ok: false, reason: "not-gs2" };
  for (const r of ROUTES) if (r.re.test(hash)) return { ok: true, hash, kind: r.kind, label: r.label };
  // A real GS2 address that a scan must not open (administration, account pages, private recovery links).
  return { ok: false, reason: GS2_ROUTE.test(hash) ? "not-supported" : "not-gs2" };
}

export const GS2_LINK_REFUSAL: Record<Extract<Gs2Link, { ok: false }>["reason"], string> = {
  empty: "Enter the code or paste the link you were given.",
  "not-gs2": "That is not a GS2 link, so it was not opened. Scan the code your organizer shared from GS2, or enter the join code.",
  "not-supported": "That GS2 link cannot be opened by scanning. Ask your organizer for the invitation or registration code.",
};
