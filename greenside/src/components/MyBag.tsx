import { useState } from "react";
import { Plus, X, ChevronUp, ChevronDown, Check, ChevronLeft } from "lucide-react";
import { getBag, addClub, updateClub, removeClub, reorderClubs, type Club, type ClubType } from "../lib/bag";

// B5 — My Bag configuration. Identity-scoped (works for guests and signed-in golfers; syncs when signed in).
// Distances are ALWAYS golfer-entered — nothing here fabricates one. A golfer can play with no bag at all;
// this is never forced. Carry is stored canonically in yards; the unit toggle only changes display/entry.

const TYPES: { t: ClubType; label: string }[] = [
  { t: "driver", label: "Driver" }, { t: "wood", label: "Wood" }, { t: "hybrid", label: "Hybrid" },
  { t: "iron", label: "Iron" }, { t: "wedge", label: "Wedge" }, { t: "putter", label: "Putter" }, { t: "custom", label: "Custom" },
];
// A standard set with NO distances (names only — the golfer fills in their own carries). Never fabricates.
const STARTER: { type: ClubType; name: string; loft?: number }[] = [
  { type: "driver", name: "Driver" }, { type: "wood", name: "3 wood" }, { type: "hybrid", name: "4 hybrid" },
  { type: "iron", name: "5 iron" }, { type: "iron", name: "6 iron" }, { type: "iron", name: "7 iron" },
  { type: "iron", name: "8 iron" }, { type: "iron", name: "9 iron" },
  { type: "wedge", name: "Pitching wedge", loft: 46 }, { type: "wedge", name: "Gap wedge", loft: 50 },
  { type: "wedge", name: "Sand wedge", loft: 56 }, { type: "wedge", name: "Lob wedge", loft: 60 }, { type: "putter", name: "Putter" },
];

const Y2M = 0.9144, M2Y = 1 / Y2M;

export default function MyBag({ embedded }: { embedded?: boolean }) {
  const [bag, setBag] = useState<Club[]>(getBag());
  const [unit, setUnit] = useState<"yd" | "m">(() => { try { return (localStorage.getItem("gs:bagunit") as any) === "m" ? "m" : "yd"; } catch { return "yd"; } });
  const [adding, setAdding] = useState(false);
  const [more, setMore] = useState<Record<string, boolean>>({});
  const refresh = () => setBag(getBag());
  const setUnitPref = (u: "yd" | "m") => { setUnit(u); try { localStorage.setItem("gs:bagunit", u); } catch { /* */ } };

  // Display a stored-yards value in the chosen unit; parse an entered value back to yards.
  const showDist = (yd: number | null | undefined) => (yd == null ? "" : String(Math.round(unit === "m" ? yd * Y2M : yd)));
  const parseDist = (s: string): number | null => { const n = parseFloat(s); if (!Number.isFinite(n) || n <= 0) return null; return Math.round(unit === "m" ? n * M2Y : n); };

  // New-club form state
  const [nType, setNType] = useState<ClubType>("iron");
  const [nName, setNName] = useState("");
  const [nCarry, setNCarry] = useState("");
  const [nLoft, setNLoft] = useState("");
  const addNew = () => {
    const name = nName.trim(); if (!name) return;
    addClub({ type: nType, name, carry: parseDist(nCarry), loft: nLoft ? Number(nLoft) || null : null });
    setNName(""); setNCarry(""); setNLoft(""); setAdding(false); refresh();
  };
  const addStarter = () => { for (const c of STARTER) addClub({ type: c.type, name: c.name, loft: c.loft ?? null, carry: null }); refresh(); };

  const move = (id: string, dir: -1 | 1) => {
    const ids = bag.map((c) => c.id); const i = ids.indexOf(id); const j = i + dir;
    if (i < 0 || j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]]; reorderClubs(ids); refresh();
  };

  return (
    <div className={`mybag ${embedded ? "emb" : "scr"}`}>
      {!embedded && (
        <header className="dash-head">
          <button className="backbtn" onClick={() => { if (history.length > 1) history.back(); else location.hash = "#/"; }} aria-label="Back"><ChevronLeft size={20} /></button>
          <h2>My Bag</h2><span />
        </header>
      )}
      <div className="mybag-hd">
        {embedded && <h3>My Bag</h3>}
        <div className="mybag-unit">
          <button className={unit === "yd" ? "on" : ""} onClick={() => setUnitPref("yd")}>yds</button>
          <button className={unit === "m" ? "on" : ""} onClick={() => setUnitPref("m")}>m</button>
        </div>
      </div>
      <p className="mybag-sub">Add your clubs and your typical carry distance. Optional — you can play without setting up a bag, and you can add distances later.</p>

      {bag.length === 0 && !adding && (
        <div className="mybag-empty">
          <button className="mybag-starter" onClick={addStarter}>Add a standard set</button>
          <span>or add clubs one at a time below.</span>
        </div>
      )}

      {bag.length > 0 && (
        <div className="mybag-list">
          {bag.map((c, i) => (
            <div className="bagrow" key={c.id}>
              <div className="bagrow-ord">
                <button disabled={i === 0} onClick={() => move(c.id, -1)} aria-label="move up"><ChevronUp size={14} /></button>
                <button disabled={i === bag.length - 1} onClick={() => move(c.id, 1)} aria-label="move down"><ChevronDown size={14} /></button>
              </div>
              <div className="bagrow-main">
                <input className="bagrow-name" value={c.name} onChange={(e) => { updateClub(c.id, { name: e.target.value }); setBag((b) => b.map((x) => x.id === c.id ? { ...x, name: e.target.value } : x)); }} aria-label="club name" />
                <div className="bagrow-dist">
                  <input className="bagrow-carry" inputMode="numeric" placeholder="carry" defaultValue={showDist(c.carry)}
                    onBlur={(e) => { const v = parseDist(e.target.value); updateClub(c.id, { carry: v }); refresh(); }} aria-label={`${c.name} carry distance`} />
                  <span className="bagrow-u">{unit}</span>
                  <button className="bagrow-more" onClick={() => setMore((m) => ({ ...m, [c.id]: !m[c.id] }))}>{more[c.id] ? "Less" : "More"}</button>
                </div>
                {more[c.id] && (
                  <div className="bagrow-extra">
                    {(c.type === "wedge" || c.type === "custom") && (
                      <label>Loft<input inputMode="numeric" defaultValue={c.loft ?? ""} onBlur={(e) => updateClub(c.id, { loft: e.target.value ? Number(e.target.value) || null : null })} aria-label="loft" /><span>°</span></label>
                    )}
                    <label>Total<input inputMode="numeric" defaultValue={showDist(c.total)} onBlur={(e) => updateClub(c.id, { total: parseDist(e.target.value) })} aria-label="total distance" /><span>{unit}</span></label>
                    <label>Brand<input defaultValue={c.brand ?? ""} onBlur={(e) => updateClub(c.id, { brand: e.target.value })} aria-label="brand" /></label>
                  </div>
                )}
              </div>
              <button className="bagrow-x" onClick={() => { removeClub(c.id); refresh(); }} aria-label={`remove ${c.name}`}><X size={15} /></button>
            </div>
          ))}
        </div>
      )}

      {adding ? (
        <div className="bagadd">
          <select value={nType} onChange={(e) => setNType(e.target.value as ClubType)} aria-label="club type">
            {TYPES.map((t) => <option key={t.t} value={t.t}>{t.label}</option>)}
          </select>
          <input className="bagadd-name" placeholder="Name (e.g. 7 iron)" value={nName} onChange={(e) => setNName(e.target.value)} aria-label="new club name" />
          <input className="bagadd-carry" inputMode="numeric" placeholder={`carry ${unit}`} value={nCarry} onChange={(e) => setNCarry(e.target.value)} aria-label="new club carry" />
          {(nType === "wedge" || nType === "custom") && <input className="bagadd-loft" inputMode="numeric" placeholder="loft°" value={nLoft} onChange={(e) => setNLoft(e.target.value)} aria-label="new club loft" />}
          <button className="bagadd-ok" onClick={addNew} aria-label="save club"><Check size={16} /></button>
          <button className="bagadd-x" onClick={() => setAdding(false)} aria-label="cancel"><X size={16} /></button>
        </div>
      ) : (
        <button className="mybag-add" onClick={() => setAdding(true)}><Plus size={16} /> Add a club</button>
      )}
    </div>
  );
}
