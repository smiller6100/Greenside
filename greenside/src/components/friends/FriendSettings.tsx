// Package 14 (A, B) — behind the gear: who can find this golfer, what friends can see, their code and blocked accounts.
import { useState } from "react";
import { Check, Copy, Lock } from "lucide-react";
import { Sheet } from "../ui/Sheet";
import { getAccount } from "../../lib/account";
import { ALL_PRIVATE, type FriendList, type FriendRef, type Privacy } from "../../lib/friendsApi";

// What each switch opens, in the order a golfer meets it. Every one stands alone and is enforced by the server.
const SHARES: { key: "rounds" | "cards" | "stats" | "hcp" | "friends"; label: string; note?: string }[] = [
  { key: "rounds", label: "Recent rounds" },
  { key: "cards", label: "Individual scorecards", note: "Opened from your recent rounds" },
  { key: "stats", label: "Statistics", note: "Average, best round and more" },
  { key: "hcp", label: "Handicap" },
  { key: "friends", label: "Friends list", note: "Shows only friends who share theirs too" },
];
export default function FriendSettings({ data, busy, setPriv, unblock, onClose }: { data: FriendList; busy: boolean; setPriv: (p: Partial<Privacy>) => void; unblock: (f: FriendRef) => void; onClose: () => void }) {
  const acc = getAccount(), priv = data.privacy, [copied, setCopied] = useState(false);
  const allPrivate = !SHARES.some((x) => priv[x.key]) && !priv.find && !priv.name && !priv.list;
  const copyCode = async () => { try { await navigator.clipboard.writeText(acc?.id || ""); setCopied(true); setTimeout(() => setCopied(false), 1400); } catch { /* */ } };
  const Toggle = ({ k, label, note, on, set, off }: { k: string; label: string; note?: string; on: boolean; set: (v: boolean) => void; off?: boolean }) => (
    <label className="fr-toggle"><span>{label}{note && <small>{note}</small>}</span><input type="checkbox" role="switch" className="gs-switch" checked={on} disabled={off} onChange={(e) => set(e.target.checked)} data-testid={"fr-share-" + k} /></label>
  );
  return (
    <Sheet title="Friend settings" onClose={onClose} testId="fr-settings">
      <div className="fr-set" data-testid="fr-privacy">
        <h3 className="fr-sub">Who can find you</h3>
        {Toggle({ k: "name", label: "Find me by name", note: "Off: only your username or friend code finds you", on: priv.name, set: (v) => setPriv({ name: v }) })}
        {Toggle({ k: "find", label: "Find me by username", note: acc?.username ? "@" + acc.username : undefined, on: priv.find, set: (v) => setPriv(v ? { find: true } : { find: false, list: false }) })}
        {Toggle({ k: "list", label: "Show me while a username is typed", note: "Off: only your complete username finds you", on: priv.list, off: !priv.find, set: (v) => setPriv({ list: v }) })}
        <p className="hint left">Being found only lets someone send you a request.</p>
        <h3 className="fr-sub">What friends can see</h3>
        {SHARES.map((x) => <span key={x.key}>{Toggle({ k: x.key, label: x.label, note: x.note, on: priv[x.key], set: (v) => setPriv({ [x.key]: v }) })}</span>)}
        <p className="hint left">Only friends you accepted, and only your own scores.</p>
        {allPrivate ? <p className="fr-allpriv" role="status" data-testid="fr-all-private"><Lock size={16} aria-hidden="true" /> Everything is private</p>
          : <button className="ghostbtn" onClick={() => setPriv(ALL_PRIVATE)} data-testid="fr-make-private">Make everything private</button>}
        <h3 className="fr-sub">Your friend code</h3>
        <button className="pf-link" onClick={copyCode} aria-label="Copy your friend code"><code style={{ flex: 1, textAlign: "left", fontSize: 13 }}>{acc?.id}</code>{copied ? <Check size={16} /> : <Copy size={16} />}</button>
        {data.blocked.length > 0 && <section data-testid="fr-blocked"><h3 className="fr-sub">Blocked</h3>{data.blocked.map((f) => (
          <div className="fr-row" key={f.id} data-fr={f.id}><div className="fr-who"><span><b>{f.name}</b></span></div><div className="fr-acts"><button className="fr-btn" disabled={busy} onClick={() => unblock(f)}>Unblock</button></div></div>))}</section>}
      </div>
    </Sheet>
  );
}
