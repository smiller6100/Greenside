import { useEffect, useState } from "react";
import { ChevronLeft, UserPlus, X, Users, Copy, Check } from "lucide-react";
import { getAccount, syncDown, addFriend, removeFriend, friendCard } from "../lib/account";
import { fmtPlayedDate } from "../lib/history";

// Dedicated Friends destination (its own main-menu entry) — add by friend code, see a friend's recent
// rounds, remove a friend, and share your own code. Uses the existing account friend architecture.
export default function Friends() {
  const acc = getAccount();
  const [friends, setFriends] = useState<any[]>([]);
  const [addCode, setAddCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [copied, setCopied] = useState(false);
  const [card, setCard] = useState<{ id: string; name: string; rounds: any[] } | null>(null);
  const goBack = () => { if (history.length > 1) history.back(); else location.hash = "#/"; };

  useEffect(() => { if (getAccount()) syncDown().then((d) => { if (d) setFriends(d.friends || []); }); }, []);

  const doAdd = async () => {
    const id = addCode.trim(); if (!id) return;
    setBusy(true); setMsg("");
    const fc = await friendCard(id);
    if (fc) { const next = await addFriend(id, fc.name); setFriends(next); setAddCode(""); }
    else setMsg("No golfer found for that code.");
    setBusy(false);
  };
  const open = async (f: any) => { const fc = await friendCard(f.id); if (fc) setCard({ id: f.id, name: fc.name || f.name, rounds: fc.rounds }); };
  const drop = async (id: string) => { const next = await removeFriend(id); setFriends(next); if (card?.id === id) setCard(null); };
  const copyCode = async () => { try { await navigator.clipboard.writeText(acc?.id || ""); setCopied(true); setTimeout(() => setCopied(false), 1400); } catch { /* */ } };

  if (!acc) {
    return (
      <div className="gs"><div className="frame home">
        <header className="dash-head"><button className="backbtn" aria-label="Back" onClick={goBack}><ChevronLeft size={20} /></button><h2>Friends</h2><span /></header>
        <div className="panel"><div className="pf-hero"><Users size={26} /><p>Sign in to add friends and see their recent rounds.</p></div>
          <button className="primary" onClick={() => { location.hash = "#/profile"; }}>Go to your account</button>
        </div>
      </div></div>
    );
  }

  return (
    <div className="gs"><div className="frame home">
      <header className="dash-head"><button className="backbtn" aria-label="Back" onClick={goBack}><ChevronLeft size={20} /></button><h2>Friends</h2><span /></header>
      <div className="panel">
        <div className="field"><span>Add a friend</span>
          <div className="pf-coderow">
            <input className="dash-pw" style={{ margin: 0 }} value={addCode} onChange={(e) => setAddCode(e.target.value.trim())} placeholder="Paste a friend code" />
            <button className="primary pf-codebtn" disabled={busy || !addCode} onClick={doAdd}><UserPlus size={15} /></button>
          </div>
          {msg && <p className="hint" style={{ margin: "6px 0 0" }}>{msg}</p>}
        </div>

        <div className="field"><span>Your friend code</span>
          <button className="pf-link" onClick={copyCode}><code style={{ flex: 1, textAlign: "left", fontSize: 13 }}>{acc.id}</code>{copied ? <Check size={16} /> : <Copy size={16} />}</button>
          <p className="hint" style={{ margin: "6px 0 0" }}>Share this so another golfer can add you.</p>
        </div>

        <div className="field"><span>Your friends</span>
          {friends.length === 0 ? (
            <div className="hist-empty"><Users size={24} /><p>No friends yet — add one with their code above.</p></div>
          ) : (
            <div className="pf-friends">
              {friends.map((f) => (
                <div className="pf-friend" key={f.id}>
                  <button className="pf-friend-main" onClick={() => open(f)}><span className="pf-fav">{(f.name || "?").slice(0, 1).toUpperCase()}</span><b>{f.name || "Golfer"}</b></button>
                  <button className="pf-friend-x" onClick={() => drop(f.id)} aria-label={`remove ${f.name || "friend"}`}><X size={15} /></button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {card && (
        <div className="modal" onClick={() => setCard(null)}><div className="sheet" onClick={(e) => e.stopPropagation()}>
          <h3>{card.name}</h3>
          {card.rounds.length === 0 ? <p className="hint">No rounds yet.</p> : (
            <div className="pf-cardrounds">
              {card.rounds.map((r: any, i: number) => (
                <div className="pf-cr" key={i}><span>{r.courseName || r.name || "Round"}</span><em>{fmtPlayedDate(r, "short")}</em></div>
              ))}
            </div>
          )}
          <button className="ghostbtn" onClick={() => setCard(null)}>Close</button>
        </div></div>
      )}
    </div></div>
  );
}
