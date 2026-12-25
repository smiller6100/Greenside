import { useEffect, useState } from "react";
import { ChevronLeft, Timer, Check, TimerOff } from "lucide-react";
import { paceShareInfo, sharePace } from "../lib/org";

// F2 — golfer / commissioner side of "share pace with this club" (#/pace-share/<orgId>, the link a club shows
// when it accepts shared rounds). Lists the rounds this device HOSTS (host token kept locally when the round
// was created) and the Cups it commissions, and shares or stops sharing one. The server verifies the token at
// the round's / Cup's own object; the club then sees that group's pace from score submission times only:
// never names, scores or locations. Stopping deletes every recorded time.
type Item = { kind: "round" | "cup"; code: string; token: string; title: string; sub: string };

function localItems(): Item[] {
  const out: Item[] = [];
  let cups: any[] = [];
  try { cups = JSON.parse(localStorage.getItem("gs:cups") || "[]"); } catch { /* */ }
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i) || "";
      let m = k.match(/^gs:admin:([A-Z0-9]{3,12})$/);
      if (m) { const t = localStorage.getItem(k) || ""; if (t) out.push({ kind: "round", code: m[1], token: t, title: "Round " + m[1], sub: "" }); continue; }
      m = k.match(/^gs:cup:([A-Z0-9]{3,12}):token$/);
      if (m) { const t = localStorage.getItem(k) || ""; const c = cups.find((x: any) => x && x.code === m![1]); if (t) out.push({ kind: "cup", code: m[1], token: t, title: c?.name || "Ryder Cup " + m[1], sub: "Ryder Cup" }); }
    }
  } catch { /* storage unavailable */ }
  return out;
}

export default function PaceShare() {
  const orgId = (location.hash.match(/^#\/pace-share\/([A-Za-z0-9_-]+)/) || [])[1] || "";
  const [info, setInfo] = useState<{ ok: boolean; open?: boolean; club?: string | null } | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [done, setDone] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");

  useEffect(() => {
    if (!orgId) { setInfo({ ok: false }); return; }
    paceShareInfo(orgId).then(setInfo);
    const its = localItems();
    // Recent rounds only (today's play); names come from the round's own public state.
    Promise.all(its.map(async (it) => {
      if (it.kind === "cup") return it;
      try {
        const st: any = await (await fetch(`/api/round/${it.code}`, { cache: "no-store" })).json();
        if (!st || st.retired || (st.outing && (st.orgId || st.tournament || st.tourParent))) return null; // [INTEL-NAV] private outings are eligible; club events are already the club's
        if (Date.now() - (Number(st.createdAt) || 0) > 36 * 3600 * 1000) return null;
        return { ...it, title: st.name || st.courseName || it.title, sub: `${st.outing ? "Private outing · " : ""}${st.courseName ? st.courseName + " · " : ""}${(st.players || []).length} golfer${(st.players || []).length === 1 ? "" : "s"}` };
      } catch { return null; }
    })).then((xs) => setItems(xs.filter(Boolean) as Item[]));
  }, [orgId]);

  const act = async (it: Item, on: boolean) => {
    setBusy(it.code); setMsg("");
    const r = await sharePace(it.kind, it.code, orgId, it.token, on);
    setBusy("");
    if (r.ok) setDone((d) => ({ ...d, [it.code]: on }));
    else setMsg(r.message || (r.error === "host-only" || r.error === "commissioner-only" ? "Only the person who set up this round (or the Cup commissioner) can share it." : r.error === "env" ? "This round can't be shared with this club." : r.error === "rate_limited" ? "Too many attempts. Try again in a few minutes." : "Couldn't update sharing. Try again."));
  };

  return (
    <div className="gs"><div className="frame home">
      <header className="dash-head dash-head-top"><button className="backbtn" aria-label="Back" onClick={() => { location.hash = ""; }}><ChevronLeft size={20} /></button><h2>Share pace</h2><span /></header>
      <div className="panel">
        {!info ? <p className="hint">Loading…</p> : !info.ok || !info.open ? (
          // PREMIUM (PA-11) — a closed link is a real state with a next action, not one stray line of text.
          <div className="pa-state" role="alert"><TimerOff size={30} aria-hidden="true" /><h3>Pace sharing is off</h3>
            <p>This club isn't accepting shared rounds right now. Your round is unaffected: keep scoring as usual.</p>
            <button className="primary" onClick={() => { location.hash = ""; }}>Back to GS2</button></div>
        ) : (
          <>
            <div style={{ display: "flex", gap: 10, alignItems: "flex-start" }}><Timer size={20} aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
              <p className="hint" style={{ margin: 0, textAlign: "left" }}>Share your group's pace of play with <b>{info.club}</b>. The club sees when each hole was finished (from score submissions) so it can keep the course moving. It never sees names, scores or locations. You can stop at any time; stopping deletes the recorded times.</p></div>
            {items.length === 0 ? <p className="hint" style={{ marginTop: 14 }}>No round you set up today on this device. Start a round (or open your Ryder Cup) first, then come back to this link.</p> : (
              <div style={{ marginTop: 14, display: "grid", gap: 8 }}>
                {items.map((it) => (
                  <div key={it.kind + it.code} className="ps-row" data-code={it.code} style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 12px", border: "1px solid var(--line, rgba(0,0,0,.12))", borderRadius: 12 }}>
                    <div style={{ flex: 1, minWidth: 0 }}><div style={{ fontWeight: 700 }}>{it.title}</div><div className="hint" style={{ margin: 0, textAlign: "left", fontSize: 12.5 }}>{it.sub || "Everyday round"}</div></div>
                    {done[it.code]
                      ? <><span style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 13 }}><Check size={14} /> Sharing</span><button className="ghost" disabled={busy === it.code} onClick={() => act(it, false)}>Stop</button></>
                      : <button className="primary" style={{ width: "auto", padding: "8px 14px" }} disabled={busy === it.code} onClick={() => act(it, true)}>Share</button>}
                  </div>
                ))}
              </div>
            )}
            {msg && <p className="hint" role="alert" style={{ marginTop: 10 }}>{msg}</p>}
          </>
        )}
      </div>
    </div></div>
  );
}
