import { useCallback, useEffect, useRef, useState } from "react";
import { useRefresh } from "../lib/refresh"; // [P15-REFRESH]
import { CalendarPlus, ChevronLeft, ChevronRight, MessageSquare, QrCode, Search, Settings, UserPlus, Users, X } from "lucide-react";
import { getAccount, syncDown, removeFriend } from "../lib/account";
import { fmtToPar, fmtIndex } from "../lib/golf";
import Scorecard from "../components/Scorecard";
import { Sheet } from "../components/ui/Sheet"; // MODAL9
import { askConfirm } from "../components/ui/ask9";
import { invitePlay } from "../lib/plays";
import { refreshGolf } from "../lib/golfFeed";
import { AccountRequired } from "../components/AccountRequired";
import { InviteActions, InviteQr } from "../components/invite/InvitePanel";
import Schedule from "../components/friends/Schedule";
import FriendSettings from "../components/friends/FriendSettings";
import { friendList, friendRequest, friendRespond, friendCancel, friendRemove, friendBlock, friendPrivacy, friendView, friendCard, friendFriends, friendErr, announceRequests, ALL_PRIVATE, type FriendList, type FriendRef, type FriendView, type FriendRound, type FriendCard, type Privacy, golferFind, type Found } from "../lib/friendsApi";

// Friends (My golf in the menu). A friend is someone who ACCEPTED your request, or whose request you accepted. What a
// friend can see of your golf, and whether anyone can find you, is yours to decide (the gear). Package 14 (B): the page is
// for playing golf with people, so it opens on Plan a Round, then the people; Schedule is the other half of it. Saved
// partners are names this golfer keeps for the Add Golfers picker: never shown as friends, never linked by name.
const EMPTY: FriendList = { friends: [], incoming: [], outgoing: [], blocked: [], privacy: { ...ALL_PRIVATE, find: true, chosen: true } };
const sub = (f: { username?: string | null }) => (f.username ? "@" + f.username : "GS2 golfer");
const Avatar = ({ name }: { name: string }) => <span className="pf-fav" aria-hidden="true">{(name || "?").slice(0, 1).toUpperCase()}</span>;
const SimTag = () => <i className="fr-sim">Simulator</i>;
const fmtDate = (t: number) => (t ? new Date(t).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : "");
const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const hits = (f: { name?: string; username?: string | null }, q: string) => { const t = plain(q).replace(/^@/, "").trim(); return !!t && (plain(f.name || "").includes(t) || plain(f.username || "").includes(t)); };
const inviteMsg = "Play golf with me on GS2. Scores, GPS and tee times with friends:";
const myLink = (id: string) => `${location.origin}/#/friends/add/${id}`;
const goBack = () => { if (history.length > 1) history.back(); else location.hash = "#/"; };

export default function Friends({ hash }: { hash: string }) {
  const [, bump] = useState(0);
  useEffect(() => { const f = () => bump((n) => n + 1); window.addEventListener("gs-account", f); return () => window.removeEventListener("gs-account", f); }, []);
  const add = (hash.match(/^#\/friends\/add\/(a_[A-Za-z0-9]{6,40})$/) || [])[1], sched = hash.startsWith("#/friends/schedule"), acc = getAccount();
  const Head = <header className="dash-head"><button className="backbtn" aria-label="Back" onClick={goBack}><ChevronLeft size={20} /></button><h2>Friends</h2><span /></header>;
  if (!acc) return (
    <div className="gs"><div className="frame home">{Head}<div className="panel">
      <AccountRequired title={add ? "Sign in to add this friend" : "Sign in to see your friends"} body="Plan rounds and see the golf your friends share." returnTo={add ? hash : sched ? "#/friends/schedule" : "#/friends"} />
    </div></div></div>
  );
  return add ? <AddByCode key={add + acc.id} code={add} /> : <Hub key={acc.id} sched={sched} />;
}

/** Someone's personal QR code or link. Opening it asks; nothing is sent until the golfer says so. */
function AddByCode({ code }: { code: string }) {
  const [g, setG] = useState<Found | null | undefined>(undefined), [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const load = useCallback(() => { setErr(""); void golferFind(code).then((r) => { if (r.ok) setG(r.golfers[0] || null); else setErr(friendErr(r.error)); }); }, [code]);
  useEffect(load, [load]);
  const send = async () => { setBusy(true); setErr(""); const r = await friendRequest({ code }); setBusy(false); if (r.ok) setG((x) => (x ? { ...x, state: r.state } : x)); else setErr(friendErr(r.error)); };
  const accept = async () => { setBusy(true); const r = await friendRespond(code, true); setBusy(false); if (r.ok) { setG((x) => (x ? { ...x, state: "friends" } : x)); void refreshGolf(true); } else setErr(friendErr(r.error)); };
  return (
    <div className="gs"><div className="frame home"><header className="dash-head"><button className="backbtn" aria-label="Back" onClick={goBack}><ChevronLeft size={20} /></button><h2>Add friend</h2><span /></header>
      <div className="panel fr-addcode" data-testid="fr-addcode">
        {g === undefined ? (err ? null : <p className="hint">Loading…</p>) : !g ? <p className="hint" role="status">{code === getAccount()?.id ? "This is your own code." : "This code doesn't lead to a golfer."}</p> : (<>
          <Avatar name={g.name} /><h1>{g.name}</h1>
          {g.state === "none" ? <button className="primary" disabled={busy} onClick={send} data-testid="fr-addcode-go">Send friend request</button>
            : g.state === "incoming" ? <button className="primary" disabled={busy} onClick={accept}>Accept request</button>
            : <p className="fr-ok" role="status">{g.state === "friends" ? "You are friends." : `Request sent. You'll hear when ${g.name} accepts.`}</p>}
        </>)}
        {err && <p className="err" role="alert">{err}</p>}
        <button className="ghostbtn" onClick={() => { location.hash = "#/friends"; }}>All friends</button>
      </div></div></div>
  );
}

function Hub({ sched }: { sched: boolean }) {
  const acc = getAccount()!;
  const [data, setData] = useState<FriendList>(EMPTY), [partners, setPartners] = useState<any[]>([]), [loaded, setLoaded] = useState(false);
  // The list could not be read (offline, or the server failed): say so and offer to try again, never "No friends yet".
  const [loadFail, setLoadFail] = useState<"" | "offline" | "failed">("");
  const [q, setQ] = useState(""), [found, setFound] = useState<{ q: string; list: Found[]; err?: string } | null>(null);
  const [busy, setBusy] = useState(""), [msg, setMsg] = useState<{ text: string; err?: boolean } | null>(null);
  const [gear, setGear] = useState(false), [qr, setQr] = useState(false);
  const [card, setCard] = useState<{ f: FriendRef; view: FriendView | null; err?: string } | null>(null);
  const [sc, setSc] = useState<{ row: FriendRound; card: FriendCard | null; err?: string } | null>(null);   // one of their scorecards, inside the same sheet
  const [theirs, setTheirs] = useState<string[] | null>(null);
  const live = useRef(true); useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);

  const load = useCallback(async () => {
    const r = await friendList(); if (!live.current) return;
    if (r.ok) { setLoadFail(""); announceRequests((r.incoming || []).length); setData({ friends: r.friends || [], incoming: r.incoming || [], outgoing: r.outgoing || [], blocked: r.blocked || [], privacy: { ...EMPTY.privacy, ...(r.privacy || {}) } }); }
    else { setLoadFail(r.error === "offline" ? "offline" : "failed"); if (r.error !== "offline") setMsg({ text: friendErr(r.error), err: true }); }
    const d = await syncDown(); if (!live.current) return; if (d) setPartners(d.friends || []);
    setLoaded(true); return r.ok;
  }, []);
  useEffect(() => { void load(); }, [load]);
  useRefresh(load);

  // Results follow the typing: this golfer's own people at once, then golfers who chose to be found.
  const term = q.trim(), wide = /^a_/.test(term) ? term.length >= 8 : term.replace(/^@/, "").length >= 3;
  useEffect(() => {
    if (!wide) { setFound(null); return; }
    let on = true; const t = setTimeout(() => { void golferFind(term).then((r) => { if (on) setFound(r.ok ? { q: term, list: r.golfers } : { q: term, list: [], err: friendErr(r.error) }); }); }, 250);
    return () => { on = false; clearTimeout(t); };
  }, [term, wide, data]);

  const run = async (key: string, f: () => Promise<{ ok: boolean; error?: string }>, done?: string) => {
    setBusy(key); setMsg(null);
    const r = await f();
    await load(); void refreshGolf(true); setBusy(""); // the list first, so the message never describes something the list does not show yet
    if (!r.ok) setMsg({ text: friendErr((r as any).error), err: true }); else if (done) setMsg({ text: done });
    return r.ok;
  };
  const add = async (g: { id: string; name: string; username?: string | null }) => {
    setBusy("add"); setMsg(null);
    const r = await friendRequest(g.username ? { username: g.username } : { code: g.id }); await load(); setBusy("");
    setMsg(r.ok ? { text: r.state === "sent" ? `Request sent to ${r.name}.` : r.state === "friends" ? `You and ${r.name} are already friends.` : `${r.name} already sent you a request.` } : { text: friendErr(r.error), err: true });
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

  const friends = [...data.friends].sort((a, b) => a.name.localeCompare(b.name)), friendIds = new Set(friends.map((f) => f.id));
  const saved = partners.filter((p) => p && p.id && !friendIds.has(p.id));
  const stateOf = (id: string): Found["state"] => (friendIds.has(id) ? "friends" : data.incoming.some((x) => x.id === id) ? "incoming" : data.outgoing.some((x) => x.id === id) ? "sent" : "none");
  const priv = data.privacy, v = card?.view;
  const nothing = !!v && !v.shares.rounds && !v.shares.stats && !v.shares.hcp && !v.shares.friends;
  const sFriends = term ? friends.filter((f) => hits(f, term)) : [], sSaved = term ? saved.filter((f) => hits(f, term)) : [];
  const others = found && found.q === term ? found.list.filter((g) => !friendIds.has(g.id)) : [], otherIds = new Set(others.map((g) => g.id));
  const smsHref = `sms:?&body=${encodeURIComponent(`${inviteMsg}\n${myLink(acc.id)}`)}`;

  const addBtn = (g: { id: string; name: string }) => { const s = stateOf(g.id); return s === "none" ? <button className="fr-btn go" disabled={!!busy} onClick={() => add(g)} aria-label={`Add ${g.name}`}><UserPlus size={16} aria-hidden="true" /> Add</button>
    : s === "incoming" ? <button className="fr-btn go" disabled={!!busy} onClick={() => run("acc:" + g.id, () => friendRespond(g.id, true), `You and ${g.name} are now friends.`)}>Accept</button> : <em className="fr-tag">{s === "sent" ? "Requested" : "Friends"}</em>; };
  const friendCardOf = (f: FriendRef) => (
    <div className="fc" key={f.id} data-fr={f.id}>
      <button className="fc-who" onClick={() => open(f)} aria-label={`${f.name}: view profile`}><Avatar name={f.name} /><span><b>{f.name}</b><small>{sub(f)}</small></span><ChevronRight size={18} aria-hidden="true" /></button>
      <div className="fc-acts"><button className="fr-btn" onClick={() => open(f)}>View profile</button><button className="fr-btn go" onClick={() => invitePlay({ people: [{ name: f.name, friend: f.id }] })} aria-label={`Invite ${f.name} to play`}>Invite to play</button></div>
    </div>
  );
  const savedRow = (f: any) => (
    <div className="fr-row" key={f.id} data-partner={f.id}><div className="fr-who"><Avatar name={f.name} /><span><b>{f.name || "Golfer"}</b></span></div>
      <div className="fr-acts">{addBtn({ id: f.id, name: f.name || "Golfer" })}<button className="rm" onClick={() => dropPartner(f.id)} aria-label={`Remove ${f.name || "partner"}`}><X size={16} /></button></div></div>
  );
  const tab = (to: string) => (e: React.MouseEvent) => { e.preventDefault(); location.replace(to); };
  return (
    <div className="gs"><div className="frame home">
      <header className="dash-head"><button className="backbtn" aria-label="Back" onClick={goBack}><ChevronLeft size={20} /></button><h2>Friends</h2><button className="backbtn fr-gear" aria-label="Friend settings" onClick={() => setGear(true)} disabled={!loaded || !!loadFail} data-testid="fr-gear"><Settings size={20} /></button></header>
      <div className="fr-hub" data-testid="friends">
        <button className="fr-plan" onClick={() => invitePlay()} data-testid="fr-plan"><CalendarPlus size={22} aria-hidden="true" /><span><b>Plan a Round</b><small>Pick a day and invite your group</small></span><ChevronRight size={20} aria-hidden="true" /></button>
        <nav className="fr-tabs" aria-label="Friends"><a href="#/friends" aria-current={sched ? undefined : "page"} onClick={tab("#/friends")}>Friends{data.incoming.length > 0 && <i>{data.incoming.length}</i>}</a><a href="#/friends/schedule" aria-current={sched ? "page" : undefined} onClick={tab("#/friends/schedule")} data-testid="fr-tab-schedule">Schedule</a></nav>
        {sched ? <Schedule /> : (<>
          <label className="fr-search"><Search size={18} aria-hidden="true" /><input type="search" value={q} onChange={(e) => { setQ(e.target.value); setMsg(null); }} placeholder="Name, username or friend code" autoCapitalize="none" autoCorrect="off" autoComplete="off" spellCheck={false} maxLength={60} aria-label="Search golfers" data-testid="fr-search" />{q && <button type="button" aria-label="Clear search" onClick={() => setQ("")}><X size={17} /></button>}</label>
          <div className="fr-inv"><a className="fr-btn" href={smsHref} data-testid="fr-text"><MessageSquare size={17} aria-hidden="true" /> Text an invite</a><button className="fr-btn" onClick={() => setQr(true)} data-testid="fr-qr"><QrCode size={17} aria-hidden="true" /> My QR code</button></div>
          {msg && <p className={`fr-msg${msg.err ? " err" : ""}`} role="status" aria-live="polite" data-testid="fr-msg">{msg.text}</p>}
          {!loaded ? <section className="fr-sec" data-testid="fr-friends" aria-busy="true"><p className="fr-empty" role="status">Loading…</p></section>
          : term ? (
            <div data-testid="fr-results">
              {sFriends.length > 0 && <section className="fr-sec"><h3>Friends</h3>{sFriends.map(friendCardOf)}</section>}
              {others.length > 0 && <section className="fr-sec" data-testid="fr-golfers"><h3>GS2 golfers</h3><div className="fc fc-list">{others.map((g) => <div className="fr-row" key={g.id} data-fr={g.id}><div className="fr-who"><Avatar name={g.name} /><span><b>{g.name}</b>{g.username && <small>@{g.username}</small>}</span></div><div className="fr-acts">{addBtn(g)}</div></div>)}</div></section>}
              {sSaved.some((p) => !otherIds.has(p.id)) && <section className="fr-sec"><h3>Saved partners</h3><div className="fc fc-list">{sSaved.filter((p) => !otherIds.has(p.id)).map(savedRow)}</div></section>}
              {found?.err && found.q === term ? <p className="fr-msg err" role="alert">{found.err}</p>
                : wide && (!found || found.q !== term) ? <p className="fr-empty" role="status">Searching…</p>
                : !sFriends.length && !others.length && !sSaved.length ? <p className="fr-empty" data-testid="fr-none">{wide ? "No golfer found. They may have name search off: ask for their username, or text them an invite." : "Keep typing."}</p> : null}
            </div>
          ) : (<>
            {data.incoming.length > 0 && <section className="fr-sec" data-testid="fr-incoming"><h3>Requests</h3>{data.incoming.map((f) => (
              <div className="fc fc-req" key={f.id} data-fr={f.id}><div className="fc-who"><Avatar name={f.name} /><span><b>{f.name}</b><small>{sub(f)}</small></span></div>
                <div className="fc-acts three"><button className="fr-btn go" disabled={!!busy} onClick={() => run("acc:" + f.id, () => friendRespond(f.id, true), `You and ${f.name} are now friends.`)}>Accept</button><button className="fr-btn" disabled={!!busy} onClick={() => run("dec:" + f.id, () => friendRespond(f.id, false))}>Decline</button><button className="fr-btn" disabled={!!busy} onClick={() => block(f)} aria-label={`Block ${f.name}`}>Block</button></div></div>))}</section>}
            {!loadFail && !priv.chosen && <section className="fc fr-ask" data-testid="fr-ask"><b>Let golfers find you by name?</b><p>Right now only your complete username or code finds you. You still accept every request.</p>
              <div className="fc-acts"><button className="fr-btn" onClick={() => setPriv({ name: false })}>Not now</button><button className="fr-btn go" onClick={() => setPriv({ name: true })}>Turn on</button></div></section>}
            <section className="fr-sec" data-testid="fr-friends">{(friends.length > 0 || loadFail) && <h3>Your friends{friends.length > 0 && <i>{friends.length}</i>}</h3>}
              {loadFail && !friends.length ? <div className="fr-fail" role="alert" data-testid="fr-load-failed"><p>{loadFail === "offline" ? "You're offline, so your friends could not be loaded." : "Your friends could not be loaded just now."}</p><button className="fr-btn" disabled={!!busy} onClick={() => run("reload", async () => ({ ok: true }))}>Try again</button></div>
                : !friends.length ? <div className="fr-blank"><Users size={26} aria-hidden="true" /><p>No friends yet. Search above, or text someone an invite.</p></div> : friends.map(friendCardOf)}</section>
            {data.outgoing.length > 0 && <section className="fr-sec" data-testid="fr-outgoing"><h3>Sent, waiting</h3><div className="fc fc-list">{data.outgoing.map((f) => <div className="fr-row" key={f.id} data-fr={f.id}><div className="fr-who"><Avatar name={f.name} /><span><b>{f.name}</b><small>{sub(f)}</small></span></div><div className="fr-acts"><button className="fr-btn" disabled={!!busy} onClick={() => run("can:" + f.id, () => friendCancel(f.id))}>Withdraw</button></div></div>)}</div></section>}
            {saved.length > 0 && <section className="fr-sec" data-testid="fr-partners"><h3>Saved partners</h3><div className="fc fc-list">{saved.map(savedRow)}</div><p className="hint left">Quick picks for a round. They can't see your golf.</p></section>}
          </>)}
        </>)}
      </div>

      {gear && <FriendSettings data={data} busy={!!busy} setPriv={setPriv} unblock={(f) => void run("unb:" + f.id, () => friendBlock(f.id, false))} onClose={() => setGear(false)} />}
      {qr && <Sheet title="My QR code" subtitle={acc.name} onClose={() => setQr(false)} testId="fr-qr-sheet"><InviteQr value={myLink(acc.id)} title="Add me on GS2" caption="Scan to send me a friend request" print={false} /><InviteActions url={myLink(acc.id)} title="Add me on GS2" text={inviteMsg} /></Sheet>}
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
                {(v.shares.hcp || v.stats) && <div className="fr-top" data-testid="fr-view-top">
                  {v.shares.hcp && <div data-testid="fr-view-hcp"><em>Handicap</em><b>{v.hcp ? fmtIndex(v.hcp.index) : "–"}</b>{v.hcp && <small>{v.hcp.basis === "estimate" ? "GS2 estimate, not official" : "Entered by the golfer"}</small>}</div>}
                  {v.stats && <div><em>Average</em><b>{v.stats.full18.avgGross == null ? "–" : v.stats.full18.avgGross.toFixed(1)}</b><small>18 holes</small></div>}
                  {v.stats && <div><em>Best round</em><b>{v.stats.full18.best ?? "–"}</b><small>18 holes</small></div>}
                </div>}
                {v.stats && (
                  <div className="fr-stats" data-testid="fr-view-stats">
                    <div className="fr-stat"><em>Rounds</em><b>{v.stats.rounds}</b></div>
                    <div className="fr-stat"><em>Putts per hole</em><b>{v.stats.puttsPerHole == null ? "–" : v.stats.puttsPerHole.toFixed(2)}</b></div>
                    {v.stats.fairways && <div className="fr-stat"><em>Fairways</em><b>{Math.round((v.stats.fairways.hit / v.stats.fairways.of) * 100)}%</b></div>}
                    {v.stats.greens && <div className="fr-stat"><em>Greens in regulation</em><b>{Math.round((v.stats.greens.hit / v.stats.greens.of) * 100)}%</b></div>}
                  </div>
                )}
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
            <div className="fr-end"><button className="linkbtn" onClick={() => remove(card.f)} data-testid="fr-remove">Remove friend</button><button className="linkbtn" onClick={() => block(card.f)} data-testid="fr-block">Block</button></div>
            </>)}
          </div>
        </Sheet>
      )}
    </div></div>
  );
}
