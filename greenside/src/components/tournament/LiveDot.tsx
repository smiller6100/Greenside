// SPECT — the board's connection state, shown next to the event status: a quiet "Live" dot when the socket is up,
// "Reconnecting" while it recovers, "Paused" while the page is hidden, "Auto-refresh" when polling. Status text is
// in the DOM (screen readers get it via role=status), the dot is decorative.
import type { LiveStatus } from "../../lib/useSpectLive";

const LABEL: Record<LiveStatus, string | null> = { off: null, connecting: "Connecting", live: "Live updates", reconnecting: "Reconnecting", paused: "Paused", polling: "Auto-refresh", revoked: null };
export function LiveDot({ status }: { status: LiveStatus }) {
  const label = LABEL[status];
  if (!label) return null;
  return (
    <span className={"spect-live spect-s-" + status} role="status" aria-live="polite" title={status === "live" ? "Scores update as they are entered" : undefined}>
      <span className="spect-dot" aria-hidden="true" />{label}
    </span>
  );
}
