// CUP9 — keeps one clubhouse tournament board live over the tournament's spectator socket (worker/spectRoutes.ts
// /api/org/<org>/tv-live, kind "tv" in worker/spectHub.ts). Renders nothing: it only feeds updates to ClubTv.
// The socket sends a snapshot, then deltas only when the public board changes, so an idle board costs no requests.
// A revoked or disabled display key closes the socket ("revoked"); the board then drops off the screen.
import { useSpectLive } from "../../lib/useSpectLive";
import type { PublicPayload } from "../tournament/PublicBoard";

export default function TvTourLive({ orgId, dkey, sid, stop, onData, onGone, refresh }: {
  orgId: string; dkey: string; sid: string; stop: boolean;
  onData: (sid: string, d: PublicPayload) => void; onGone: (sid: string, why: string) => void; refresh: () => Promise<unknown>;
}) {
  useSpectLive<PublicPayload>({
    path: `/api/org/${encodeURIComponent(orgId)}/tv-live`,
    protocols: () => ["gs2-spect.1", "k." + dkey, "s." + sid],
    onData: (d) => onData(sid, d),
    refresh, pollMs: 0, stop,
    onBye: (why) => onGone(sid, why),
  });
  return null;
}
