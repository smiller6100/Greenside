// GAP-4g — Settings > Privacy & data: download everything GS2 holds for this account, and ask for the account to be
// deleted. The request is only RECORDED for GS2 to review: nothing is removed by sending it, the golfer keeps signing in
// and playing, and they can withdraw it. Any actual deletion is a separate decision by the platform owner.
import { useEffect, useState } from "react";
import { Download, Trash2, Check } from "lucide-react";
import { authHeaders } from "../lib/account";
import { askConfirm } from "./ui/ask9";

type Req = { id: string; at: number; status: string; reason?: string } | null;
const day = (t: number) => new Date(t).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });

export default function AccountData() {
  const [req, setReq] = useState<Req | undefined>(undefined);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  const load = async () => { try { const d: any = await (await fetch("/api/account/deletion-request", { headers: authHeaders(), cache: "no-store" })).json(); setReq(d && d.ok ? d.request || null : null); } catch { setReq(null); } };
  useEffect(() => { void load(); }, []);

  const download = async () => {
    setBusy("export"); setMsg("");
    try {
      const r = await fetch("/api/account/export", { headers: authHeaders(), cache: "no-store" });
      if (r.status === 429) { setMsg("You have downloaded your data several times in the last hour. Try again later."); return; }
      if (!r.ok) { setMsg("Your data could not be prepared just now. Try again in a moment."); return; }
      const url = URL.createObjectURL(await r.blob());
      const a = document.createElement("a"); a.href = url; a.download = "gs2-account-export.json"; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      setMsg("Your data was downloaded as gs2-account-export.json.");
    } catch { setMsg("You appear to be offline. Try again when you have a connection."); }
    finally { setBusy(""); }
  };
  const ask = async () => {
    if (!(await askConfirm("GS2 will review your request and contact you. Nothing is deleted when you send it: you can keep playing, and you can withdraw the request at any time.", { title: "Ask GS2 to delete your account?", confirmLabel: "Send request", danger: true }))) return;
    setBusy("ask"); setMsg("");
    try {
      const r = await fetch("/api/account/deletion-request", { method: "POST", headers: { ...authHeaders(), "content-type": "application/json" }, body: JSON.stringify({ confirm: true }) });
      const d: any = await r.json().catch(() => null);
      if (r.ok && d && d.ok) setReq(d.request); else setMsg(r.status === 429 ? "Too many changes in the last hour. Try again later." : "Your request could not be recorded just now. Nothing has changed.");
    } catch { setMsg("You appear to be offline. Nothing has changed."); }
    finally { setBusy(""); }
  };
  const withdraw = async () => {
    setBusy("withdraw"); setMsg("");
    try { const r = await fetch("/api/account/deletion-request", { method: "DELETE", headers: authHeaders() }); if (r.ok) { setReq(null); setMsg("Your request was withdrawn."); } else setMsg("That could not be done just now. Try again in a moment."); }
    catch { setMsg("You appear to be offline. Try again when you have a connection."); }
    finally { setBusy(""); }
  };
  const open = req && req.status === "requested";
  return (
    <div className="acd" data-testid="acct-data">
      <div className="field"><span>Your data</span>
        <p className="hint" style={{ margin: "0 0 8px" }}>A copy of everything GS2 keeps for your account: rounds, handicap, friends, preferences and memberships.</p>
        <button className="addp acd-btn" data-testid="acct-export" disabled={busy === "export"} onClick={download}><Download size={16} /> {busy === "export" ? "Preparing" : "Download my data"}</button>
      </div>
      <div className="field"><span>Delete my account</span>
        {req === undefined ? <p className="hint" style={{ margin: 0 }}>Checking</p>
          : req ? (
            <div className="acd-req" data-testid="acct-delete-status" data-status={req.status}>
              <p className="acd-line"><Check size={16} aria-hidden="true" /> {req.status === "requested" ? `Requested on ${day(req.at)}.` : req.status === "acknowledged" ? `Requested on ${day(req.at)}. GS2 has seen your request and will contact you.` : req.status === "declined" ? `Requested on ${day(req.at)}. GS2 has answered this request; nothing was deleted.` : `Requested on ${day(req.at)}.`}</p>
              <p className="hint" style={{ margin: "0 0 8px" }}>Nothing has been deleted. Your account, rounds and competitions are exactly as they were.</p>
              <button className="ghostbtn acd-btn" data-testid="acct-delete-withdraw" disabled={busy === "withdraw"} onClick={withdraw}>{open ? "Withdraw request" : "Clear this request"}</button>
            </div>
          ) : (<>
            <p className="hint" style={{ margin: "0 0 8px" }}>Ask GS2 to delete your account and its data. Your request is reviewed by a person first, and nothing is removed until then.</p>
            <button className="ghostbtn acd-btn acd-del" data-testid="acct-delete-ask" disabled={busy === "ask"} onClick={ask}><Trash2 size={16} /> Ask to delete my account</button>
          </>)}
      </div>
      {msg && <p className="hint acd-msg" role="status" data-testid="acct-data-msg">{msg}</p>}
    </div>
  );
}
