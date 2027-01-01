// SPECT — the board's connection state. `inline` (the only use on the event and spectator pages) folds it into the
// existing status chip / Live pill, so each page has ONE live indicator: a pulsing dot while updates stream, the
// words "Reconnecting" / "Paused" only when something is off. The state is also text for screen readers
// (role=status); the dot itself is decorative.
import type { LiveStatus } from "../../lib/useSpectLive";

const LABEL: Record<LiveStatus, string | null> = { off: null, connecting: "Connecting", live: "Live updates", reconnecting: "Reconnecting", paused: "Paused", polling: "Auto-refresh", revoked: null };
// inline: what is SHOWN next to the chip's own word ("In progress" / "Live"); the rest is screen-reader text
const SHOWN: Record<LiveStatus, boolean> = { off: false, connecting: false, live: false, reconnecting: true, paused: true, polling: false, revoked: false };
const SR: Record<LiveStatus, string> = { off: "", connecting: "connecting", live: "scores update as they are entered", reconnecting: "", paused: "", polling: "refreshing every few seconds", revoked: "" };

export function LiveDot({ status, inline }: { status: LiveStatus; inline?: boolean }) {
  const label = LABEL[status];
  if (!label) return null;
  if (inline) return (
    <span className={"spect-live spect-in spect-s-" + status} role="status" aria-live="polite">
      <span className="spect-dot" aria-hidden="true" />
      {SHOWN[status] ? <span className="spect-in-t">{label}</span> : <span className="sr-only">{label}: {SR[status]}</span>}
    </span>
  );
  return (
    <span className={"spect-live spect-s-" + status} role="status" aria-live="polite" title={status === "live" ? "Scores update as they are entered" : undefined}>
      <span className="spect-dot" aria-hidden="true" />{label}
    </span>
  );
}
