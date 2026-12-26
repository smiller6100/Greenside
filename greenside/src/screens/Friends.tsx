import { useCallback, useEffect, useState } from "react";
import { ChevronLeft, UserPlus, X, Users, Copy, Check, ChevronRight, Lock } from "lucide-react";
import { getAccount, syncDown, removeFriend } from "../lib/account";
import { fmtToPar, fmtIndex } from "../lib/golf";
import Scorecard from "../components/Scorecard";
import { Sheet } from "../components/ui/Sheet"; // MODAL9
import { askConfirm } from "../components/ui/ask9";
import { invitePlay } from "../lib/plays";
import { friendList, friendRequest, friendRespond, friendCancel, friendRemove, friendBlock, friendPrivacy, friendView, friendCard, friendFriends, friendErr, announceRequests, ALL_PRIVATE, type FriendList, type FriendRef, type FriendView, type FriendRound, type FriendCard, type Privacy } from "../lib/friendsApi";

// Friends (My golf in the menu). Workstream G: a friend is someone who ACCEPTED your request (or whose request you
// accepted), found by their exact @username or the code they gave you. What a friend can see of your golf is yours to
// decide and is off until you switch it on. Accepted friends also appear in the Add Golfers picker; golfers you only
// added as playing partners stay in that picker and can see nothing.
const EMPTY: FriendList = { friends: [], incoming: [], outgoing: [], blocked: [], privacy: { ...ALL_PRIVATE, find: true } };
// What each switch opens, in the order a golfer meets it. Every one stands alone and is enforced by the server.
const SHARES: { key: Exclude<keyof Privacy, "find">; label: string; note?: string }[] = [
  { key: "rounds", label: "Recent rounds" },
  { key: "cards", label: "Individual scorecards", note: "Opened from your recent rounds" },
  { key: "stats", label: "Statistics" },
  { key: "hcp", label: "Handicap" },
  { key: "friends", label: "Friends list", note: "Shows only friends who share theirs too" },
];
const sub = (f: FriendRef) => (f.username ? "@" + f.username : "GS2 golfer");
const Avatar = ({ name }: { name: string }) => <span className="pf-fav" aria-hidden="true">{(name || "?").slice(0, 1).toUpperCase()}</span>;
const SimTag = () => <i className="fr-sim">Simulator</i>;
const fmtDate = (t: number) => (t ? new Date(t).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : "");

export default function Friends() {
  const acc = getAccount();
  const [data, setData] = useState<FriendList>(EMPTY);
  const [partners, setPartners] = useState<any[]>([]);
  const [loaded, setLoaded] = useState(false);
  // PREMIUM — the list could not be read (offline, or the server failed). The screen used to say "No friends yet",
  // which is untrue for a golfer who has some: it now says what happened and offers to try again.
  const [loadFail, setLoadFail] = useState<"" | "offline" | "failed">("");
  const [who, setWho] = useState("");
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState<{ text: string; err?: boolean } | null>(null);
  const [copied, setCopied] = useState(false);
  const [card, setCard] = useState<{ f: FriendRef; view: FriendView | null; err?: string } | null>(null);
  const [sc, setSc] = useState<{ row: FriendRound; card: FriendCard | null; err?: string } | null>(null);   // one of their scorecards, inside the same sheet
  const [theirs, setTheirs] = useState<string[] | null>(null);
  const goBack = () => { if (history.length > 1) history.back(); else location.hash = "#/"; };

  const load = useCallback(async () => {
    const r = await friendList();
    if (r.ok) { setLoadFail(""); announceRequests((r.incoming || []).length); setData({ friends: r.friends || [], incoming: r.incoming || [], outgoing: r.outgoing || [], blocked: r.blocked || [], privacy: { ...EMPTY.privacy, ...(r.privacy || {}) } }); }
    else { setLoadFail(r.error === "offline" ? "offline" : "failed"); if (r.error !== "offline") setMsg({ text: friendErr(r.error), err: true }); }
    const d = await syncDown(); if (d) setPartners(d.friends || []);
    setLoaded(true);
  }, []);
  useEffect(() => { if (getAccount()) void load(); }, [load]);

  const run = async (key: string, f: () => Promise<{ ok: boolean; error?: string }>, done?: string) => {
    setBusy(key); setMsg(null);
    const r = await f();
    await load(); setBusy(""); // the list first, so the message never describes something the list does not show yet
    if (!r.ok) setMsg({ text: friendErr((r as any).error), err: true }); else if (done) setMsg({ text: done });
    return r.ok;
  };
  const doAdd = async () => {
    const v = who.trim(); if (!v) return;
    setBusy("add"); setMsg(null);
    // An account id (the friend code) starts "a_"; anything else is a username.
    const r = await friendRequest(/^a_[A-Za-z0-9]{6,}$/.test(v) ? { code: v } : { username: v });
    await load(); setBusy("");
    if (r.ok) { setWho(""); setMsg({ text: r.state === "friends" ? `You and ${r.name} are already friends.` : r.state === "incoming" ? `${r.name} has already sent you a request. Accept or decline it below.` : `Request sent to ${r.name}. They will appear here once they accept.` }); }
    else setMsg({ text: friendErr(r.error), err: true });
  };
  const open = async (f: FriendRef) => {
    setCard({ f, view: null }); setSc(null); setTheirs(null);
    const r = await friendView(f.id);
    setCard((c) => (c && c.f.id === f.id ? (r.ok ? { f, view: r } : { f, view: null, err: friendErr(r.error) }) : c));
    if (!r.ok && r.error === "not-friends") void load();
    if (r.ok && r.shares.friends) { const l = await friendFriends(f.id); if (l.ok) setCard((c) => { if (c && c.f.id === f.id) setTheirs(l.friends); return c; }); }
  };
  const openCard = async (row: FriendRound) => {
    const f = card?.f; if (!f || !row.key) return;
    setSc({ row, card: null });
    const r = await friendCard(f.id, row.key);
    setSc((c) => (c && c.row.key === row.key ? (r.ok ? { row, card: r.card } : { row, card: null, err: friendErr(r.error) }) : c));
  };
  const remove = async (f: FriendRef) => {
    if (!(await askConfirm(`${f.name} will no longer see anything you share with friends, and you will no longer see theirs.`, { title: `Remove ${f.name}?`, confirmLabel: "Remove friend", danger: true }))) return;
    setCard(null); await run("rm:" + f.id, () => friendRemove(f.id), `${f.name} is no longer a friend.`);
  };
  const block = async (f: FriendRef) => {
    if (!(await askConfirm(`${f.name} will not be able to send you friend requests or see anything of yours. They are not told.`, { title: `Block ${f.name}?`, confirmLabel: "Block", danger: true }))) return;
    setCard(null); await run("blk:" + f.id, () => friendBlock(f.id, true, f.name), `${f.name} is blocked.`);
  };
  const setPriv = async (p: Partial<Privacy>) => {
    setData((d) => ({ ...d, privacy: { ...d.privacy, ...p } }));           // the switch answers at once; the server confirms
    const r = await friendPrivacy(p);
    if (r.ok) setData((d) => ({ ...d, privacy: { ...d.privacy, ...r.privacy } })); else { setMsg({ text: friendErr(r.error), err: true }); void load(); }
  };
  const dropPartner = async (id: string) => { setPartners(await removeFriend(id)); };
  const copyCode = async () => { try { await navigator.clipboard.writeText(acc?.id || ""); setCopied(true); setTimeout(() => setCopied(false), 1400); } catch { /* */ } };

  if (!acc) {
    return (
      <div className="gs"><div className="frame home">
        <header className="dash-head"><button className="backbtn" aria-label="Back" onClick={goBack}><ChevronLeft size={20} /></button><h2>Friends</h2><span /></header>
        <div className="panel"><div className="pf-hero"><Users size={26} /><p>Sign in to add friends and see the golf they share with you.</p></div>
          <button className="primary" onClick={() => { location.hash = "#/profile"; }}>Go to your account</button>
        </div>
      </div></div>
    );
  }

  const friendIds = new Set(data.friends.map((f) => f.id));
  const onlyPartners = partners.filter((p) => p && p.id && !friendIds.has(p.id));
  const v = card?.view;
  const priv = data.privacy, allPrivate = !Object.values(priv).some(Boolean);
  const nothing = !!v && !v.shares.rounds && !v.shares.stats && !v.shares.hcp && !v.shares.friends;
  return (
    <div className="gs"><div className="frame home">
      <header className="dash-head"><button className="backbtn" aria-label="Back" onClick={goBack}><ChevronLeft size={20} /></button><h2>Friends</h2><span /></header>
      <div className="panel pf-panel" data-testid="friends">
        <div className="field"><span>Add a friend</span>
          <div className="pf-coderow">
            <input className="dash-pw" style={{ margin: 0 }} value={who} onChange={(e) => setWho(e.target.value.trim())} onKeyDown={(e) => { if (e.key === "Enter") void doAdd(); }} placeholder="@username or friend code" autoCapitalize="none" autoCorrect="off" spellCheck={false} aria-label="Username or friend code" data-testid="fr-add-in" />
            <button className="primary pf-codebtn" disabled={busy === "add" || !who} onClick={doAdd} aria-label="Send friend request" data-testid="fr-add-go"><UserPlus size={15} /></button>
          </div>
          <p className={`fr-msg${msg?.err ? " err" : ""}`} role="status" aria-live="polite" data-testid="fr-msg">{msg?.text || "Enter their exact username. They choose whether to accept."}</p>
        </div>

        {/* PREMIUM — every section below is laid out only once the first answer is in: requests and friends used to
            arrive a moment after the page and push the privacy switches and the friend code down (CLS 0.15). */}
        {!loaded ? <section className="fr-sec" data-testid="fr-friends" aria-busy="true"><h3>Your friends</h3><p className="fr-empty" role="status">Loading…</p></section> : <>
        {data.incoming.length > 0 && (
          <section className="fr-sec" data-testid="fr-incoming"><h3>Requests</h3>
            {data.incoming.map((f) => (
              <div className="fr-row fr-row-stack" key={f.id} data-fr={f.id}>
                <div className="fr-who"><Avatar name={f.name} /><span><b>{f.name}</b><small>{sub(f)}</small></span></div>
                <div className="fr-acts">
                  <button className="fr-btn go" disabled={!!busy} onClick={() => run("acc:" + f.id, () => friendRespond(f.id, true), `You and ${f.name} are now friends.`)}>Accept</button>
                  <button className="fr-btn" disabled={!!busy} onClick={() => run("dec:" + f.id, () => friendRespond(f.id, false))}>Decline</button>
                  <button className="fr-btn" disabled={!!busy} onClick={() => block(f)} aria-label={`Block ${f.name}`}>Block</button>
                </div>
              </div>
            ))}
          </section>
        )}

        <section className="fr-sec" data-testid="fr-friends"><h3>Your friends</h3>
          {loadFail && data.friends.length === 0
            ? <div className="fr-fail" role="alert" data-testid="fr-load-failed"><p>{loadFail === "offline" ? "You're offline, so your friends could not be loaded." : "Your friends could not be loaded just now."}</p><button className="fr-btn" disabled={!!busy} onClick={() => run("reload", async () => ({ ok: true }))}>Try again</button></div>
            : data.friends.length === 0
            ? <p className="fr-empty">No friends yet. Send a request with their username above.</p>
            : data.friends.map((f) => (
              <div className="fr-row" key={f.id} data-fr={f.id}>
                <button className="fr-who" onClick={() => open(f)} aria-label={`${f.name}: view shared golf`}><Avatar name={f.name} /><span><b>{f.name}</b><small>{sub(f)}</small></span></button>
                <ChevronRight size={18} aria-hidden="true" style={{ color: "var(--mut)" }} />
              </div>
            ))}
        </section>

        {data.outgoing.length > 0 && (
          <section className="fr-sec" data-testid="fr-outgoing"><h3>Sent, waiting</h3>
            {data.outgoing.map((f) => (
              <div className="fr-row" key={f.id} data-fr={f.id}>
                <div className="fr-who"><Avatar name={f.name} /><span><b>{f.name}</b><small>{sub(f)}</small></span></div>
                <div className="fr-acts"><button className="fr-btn" disabled={!!busy} onClick={() => run("can:" + f.id, () => friendCancel(f.id))}>Withdraw</button></div>
              </div>
            ))}
          </section>
        )}

        {/* PREMIUM — with the list unread the switches would show "off" whatever they really are, so they wait. */}
        {!loadFail && <section className="fr-sec" data-testid="fr-privacy"><h3>What friends can see</h3>
          {SHARES.map((x) => (
            <label className="fr-toggle" key={x.key}><span>{x.label}{x.note && <small>{x.note}</small>}</span><input type="checkbox" role="switch" className="gs-switch" checked={priv[x.key]} onChange={(e) => setPriv({ [x.key]: e.target.checked })} data-testid={"fr-share-" + x.key} /></label>
          ))}
          <p className="hint" style={{ margin: "6px 0 0" }}>Private until you switch these on. Only friends you have accepted, and only your own scores.</p>
          <h3 className="fr-sub">Who can find you</h3>
          <label className="fr-toggle"><span>Find me by username<small>They can only send you a request</small></span><input type="checkbox" role="switch" className="gs-switch" checked={priv.find} onChange={(e) => setPriv({ find: e.target.checked })} data-testid="fr-share-find" /></label>
          {allPrivate ? <p className="fr-allpriv" role="status" data-testid="fr-all-private"><Lock size={16} aria-hidden="true" /> Everything is private</p>
            : <button className="ghostbtn" onClick={() => setPriv(ALL_PRIVATE)} data-testid="fr-make-private">Make everything private</button>}
        </section>}

        <div className="field fr-sec"><span>Your friend code</span>
          <button className="pf-link" onClick={copyCode}><code style={{ flex: 1, textAlign: "left", fontSize: 13 }}>{acc.id}</code>{copied ? <Check size={16} /> : <Copy size={16} />}</button>
          <p className="hint" style={{ margin: "6px 0 0" }}>{acc.username && priv.find ? <>Golfers can also find you as <b>@{acc.username}</b>. </> : null}It only lets someone send you a request.</p>
        </div>

        {onlyPartners.length > 0 && (
          <section className="fr-sec" data-testid="fr-partners"><h3>Playing partners</h3>
            <div className="pf-friends">
              {onlyPartners.map((f) => (
                <div className="pf-friend" key={f.id}>
                  <div className="pf-friend-main"><span className="pf-fav">{(f.name || "?").slice(0, 1).toUpperCase()}</span><b>{f.name || "Golfer"}</b></div>
                  <button className="pf-friend-x" onClick={() => dropPartner(f.id)} aria-label={`remove ${f.name || "partner"}`}><X size={15} /></button>
                </div>
              ))}
            </div>
            <p className="hint" style={{ margin: "6px 0 0" }}>Quick picks when you add golfers to a round. They cannot see your golf.</p>
          </section>
        )}

        {data.blocked.length > 0 && (
          <section className="fr-sec" data-testid="fr-blocked"><h3>Blocked</h3>
            {data.blocked.map((f) => (
              <div className="fr-row" key={f.id} data-fr={f.id}>
                <div className="fr-who"><Avatar name={f.name} /><span><b>{f.name}</b><small>{sub(f)}</small></span></div>
                <div className="fr-acts"><button className="fr-btn" disabled={!!busy} onClick={() => run("unb:" + f.id, () => friendBlock(f.id, false))}>Unblock</button></div>
              </div>
            ))}
          </section>
        )}
        </>}
      </div>

      {card && (
        <Sheet title={sc ? sc.row.courseName : card.f.name} subtitle={sc ? card.f.name : sub(card.f)} testId="fr-view"
          onClose={(why) => { if (sc && why !== "x") { setSc(null); return false; } setSc(null); setCard(null); }}
          headLeading={sc ? <button type="button" className="m9-x gs-sheet-x fr-cardback" aria-label={`Back to ${card.f.name}`} onClick={() => setSc(null)}><ChevronLeft size={22} aria-hidden="true" /></button> : undefined}>{/* MODAL9; Back from a scorecard returns to the golfer */}
          <div className="fr-view">
            {sc ? (sc.err ? <p className="fr-msg err" role="alert">{sc.err}</p> : !sc.card ? <p className="hint">Loading…</p> : (
              <div data-testid="fr-view-card">
                <p className="fr-cardline">{fmtDate(sc.card.playedAt)}{sc.card.sim && <SimTag />}<b>{sc.card.gross}{sc.card.toPar == null ? "" : ` (${fmtToPar(sc.card.toPar)})`}</b></p>
                <Scorecard holeNums={sc.card.holes.map((h) => h.num)} pars={sc.card.holes.map((h) => h.par)} yards={sc.card.holes.some((h) => h.yards) ? sc.card.holes.map((h) => h.yards) : undefined} sis={sc.card.holes.some((h) => h.si) ? sc.card.holes.map((h) => h.si) : undefined}
                  players={[{ key: "f", name: v?.name || card.f.name, scores: sc.card.holes.map((h) => h.score) }]} />
              </div>)) : (<>
            {card.err ? <p className="fr-msg err" role="alert">{card.err}</p>
              : !v ? <p className="hint">Loading…</p>
              : nothing ? <p className="hint" data-testid="fr-view-private">{v.name || card.f.name} has not shared rounds or statistics with friends.</p>
              : (<>
                {v.shares.hcp && <p className="fr-hcp" data-testid="fr-view-hcp"><span>Handicap</span><b>{v.hcp ? fmtIndex(v.hcp.index) : "–"}</b>{v.hcp && <em>{v.hcp.basis === "estimate" ? "GS2 estimate, not official" : "Entered by the golfer"}</em>}</p>}
                {v.stats && (<>
                  <h4>Statistics</h4>
                  <div className="fr-stats" data-testid="fr-view-stats">
                    <div className="fr-stat"><em>Rounds</em><b>{v.stats.rounds}</b></div>
                    <div className="fr-stat"><em>Average (18 holes)</em><b>{v.stats.full18.avgGross == null ? "–" : v.stats.full18.avgGross.toFixed(1)}</b></div>
                    <div className="fr-stat"><em>Best 18</em><b>{v.stats.full18.best ?? "–"}</b></div>
                    <div className="fr-stat"><em>Putts per hole</em><b>{v.stats.puttsPerHole == null ? "–" : v.stats.puttsPerHole.toFixed(2)}</b></div>
                    {v.stats.fairways && <div className="fr-stat"><em>Fairways</em><b>{Math.round((v.stats.fairways.hit / v.stats.fairways.of) * 100)}%</b></div>}
                    {v.stats.greens && <div className="fr-stat"><em>Greens in regulation</em><b>{Math.round((v.stats.greens.hit / v.stats.greens.of) * 100)}%</b></div>}
                  </div>
                </>)}
                {v.rounds && (<>
                  <h4>Recent rounds</h4>
                  {v.rounds.length === 0 ? <p className="hint">No completed rounds yet.</p> : (
                    <div className="pf-cardrounds fr-rounds" data-testid="fr-view-rounds">
                      {v.rounds.map((r, i) => {
                        const inner = <><span className="fr-rd"><span>{r.courseName}</span><em>{[fmtDate(r.playedAt), r.kind === "full18" || r.holesPlayed == null ? "" : `${r.holesPlayed} holes`].filter(Boolean).join(" · ")}{r.sim && <SimTag />}</em></span><b>{r.gross == null ? "Team round" : <>{r.gross}{r.toPar == null ? "" : ` (${fmtToPar(r.toPar)})`}</>}</b></>;
                        return r.key ? <button type="button" className="pf-cr fr-open" key={i} onClick={() => openCard(r)} aria-label={`${r.courseName}, ${fmtDate(r.playedAt)}, ${r.gross}: open the scorecard`}>{inner}<ChevronRight size={16} aria-hidden="true" /></button> : <div className="pf-cr" key={i}>{inner}</div>;
                      })}
                    </div>
                  )}
                </>)}
                {v.shares.friends && theirs && (<>
                  <h4>Friends</h4>
                  <p className="fr-names" data-testid="fr-view-friends">{theirs.length ? theirs.join(", ") : "No friends to show."}</p>
                </>)}
              </>)}
            <button className="primary" onClick={() => invitePlay({ people: [{ name: card.f.name, friend: card.f.id }] })} data-testid="fr-invite">Invite to play</button>{/* P13-K */}
            <button className="ghostbtn" onClick={() => remove(card.f)} data-testid="fr-remove">Remove friend</button>
            <button className="ghostbtn" onClick={() => block(card.f)} data-testid="fr-block">Block</button>
            </>)}
          </div>
        </Sheet>
      )}
    </div></div>
  );
}
