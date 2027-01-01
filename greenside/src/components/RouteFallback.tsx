// PERF8 — the lightweight frame shown while a route's code chunk arrives, and the boundary that catches a
// chunk that cannot load.
//
// No layout shift and no spinner flash: the fallback is the same shell + centred frame every screen uses
// (so nothing jumps when the screen replaces it), and its loader only fades in after ~150 ms — on a
// warm or fast load it is never seen at all.
import { Component, Suspense, type ReactNode } from "react";
import { RefreshCw } from "lucide-react";
import { LogoMark } from "./Logo";
import { isChunkError } from "../lib/lazyScreen";
import GsLoading from "./GsLoading"; // LOAD9

export function RouteFallback() {
  // LOAD9 — the shared branded GS2 loader (GsLoading) replaces PERF8's grey skeleton: same shell and frame (no shift),
  // still invisible for the first 150 ms, plus an honest slow/offline state with Retry and Home after 12 s.
  return (
    <div className="gs perf8-fb" aria-busy="true">
      <div className="frame">
        <div className="perf8-fb-top"><LogoMark size={22} /><span>GS2</span></div>
        <GsLoading label="Opening" home />
      </div>
    </div>
  );
}

type BState = { err: unknown };
class ChunkBoundary extends Component<{ children: ReactNode; resetKey: string }, BState> {
  state: BState = { err: null };
  static getDerivedStateFromError(err: unknown): BState { return { err }; }
  componentDidUpdate(prev: { resetKey: string }) { if (prev.resetKey !== this.props.resetKey && this.state.err) this.setState({ err: null }); }
  render() {
    if (!this.state.err) return this.props.children;
    if (!isChunkError(this.state.err)) throw this.state.err;   // not ours: keep React's normal behaviour
    // An already-open page asked for a chunk that this connection or this deploy can't provide. Nothing is
    // lost (scores and queued operations live in device storage); the golfer chooses when to reload.
    return (
      <div className="gs perf8-fb">
        <div className="frame">
          <div className="perf8-fb-top"><LogoMark size={22} /><span>GS2</span></div>
          <div className="perf8-chunkerr" role="alert">
            <h2>This screen didn't load</h2>
            <p>{navigator.onLine ? "GS2 was updated since this page opened. Reload to continue — your scores stay on this device." : "You're offline and this screen isn't saved on this device yet. It opens as soon as you're back online."}</p>
            <div className="perf8-chunkerr-acts">
              <button className="primary" onClick={() => location.reload()}><RefreshCw size={16} /> Reload</button>
              <button className="ghostbtn" onClick={() => { location.hash = "#/"; this.setState({ err: null }); }}>Home</button>
            </div>
          </div>
        </div>
      </div>
    );
  }
}

export function RouteBoundary({ children, routeKey }: { children: ReactNode; routeKey: string }) {
  return <ChunkBoundary resetKey={routeKey}><Suspense fallback={<RouteFallback />}>{children}</Suspense></ChunkBoundary>;
}
