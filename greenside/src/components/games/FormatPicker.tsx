// GAMES9 — the searchable, organised format picker (one component for everyday round setup, Edit round, outings and
// league seasons). Families, search over names / rules / keywords, a one-line rule for every game, the golfers it
// needs, and only games that are genuinely playable in the given context. Tapping a game picks it and closes (one tap);
// its rules and variant settings open from the setup row ("Rules & settings", GameSettings below).
import { useMemo, useState } from "react";
import { Search, Check, Users } from "lucide-react";
import GameSheet from "./GameSheet";
import { gamesFor, FAMILY_LABEL, playersProblem, type GameDef, type Context, type Family } from "../../lib/games/catalog";

const FAMILIES: Family[] = ["individual", "match", "team", "side"];
const SHORT: Record<Family, string> = { individual: "Individual", match: "Match", team: "Team", side: "Side" };

export default function FormatPicker({ open, onClose, onPick, context, title = "Choose a format", selected = [], exclude = [], allowed, family, players }: {
  open: boolean; onClose: () => void; onPick: (id: string) => void; context: Context; title?: string;
  selected?: string[]; exclude?: string[]; allowed?: string[]; family?: Family | "all"; players?: number;
}) {
  const [q, setQ] = useState("");
  const [fam, setFam] = useState<Family | "all">(family || "all");
  const all = useMemo(() => gamesFor(context).filter((g) => !exclude.includes(g.id) && (!allowed || allowed.includes(g.id))), [context, exclude.join(), allowed?.join()]);
  const fams = FAMILIES.filter((f) => all.some((g) => g.family === f));
  const needle = q.trim().toLowerCase();
  const hit = (g: GameDef) => !needle || `${g.name} ${g.short} ${g.rules.join(" ")} ${g.keywords || ""} ${FAMILY_LABEL[g.family]}`.toLowerCase().includes(needle);
  const shown = all.filter((g) => (fam === "all" || needle ? true : g.family === fam) && hit(g));
  const close = () => { setQ(""); onClose(); };
  return (
    <GameSheet open={open} title={title} onClose={close}>
      {all.length > 6 && (
        <div className="gp-search">
          <Search size={17} />
          <input data-autofocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search formats" aria-label="Search formats" enterKeyHint="search" />
        </div>
      )}
      {fams.length > 1 && !needle && (
        <div className="gp-fams" role="radiogroup" aria-label="Format family">
          <button role="radio" aria-checked={fam === "all"} className={fam === "all" ? "on" : ""} onClick={() => setFam("all")}>All</button>
          {fams.map((f) => <button key={f} role="radio" aria-checked={fam === f} aria-label={FAMILY_LABEL[f]} className={fam === f ? "on" : ""} onClick={() => setFam(f)}>{SHORT[f]}</button>)}
        </div>
      )}
      <div className="gp-list">
        {fams.filter((f) => shown.some((g) => g.family === f)).map((f) => (
          <section key={f} aria-label={FAMILY_LABEL[f]}>
            {(fam === "all" || needle) && <h4 className="gp-fam">{FAMILY_LABEL[f]}</h4>}
            {shown.filter((g) => g.family === f).map((g) => {
              const on = selected.includes(g.id);
              const warn = players != null ? playersProblem(g, players) : null;
              return (
                <button key={g.id} className={`gp-row${on ? " on" : ""}`} data-game={g.id} aria-pressed={on} onClick={() => { setQ(""); onPick(g.id); }}>
                  <span className="gp-row-t">
                    <b>{g.name}</b>
                    <span>{g.short}</span>
                    {(warn || g.players.min > 1) && <em className={warn ? "warn" : ""}><Users size={12} aria-hidden="true" /> {warn ? `Needs ${g.players.label.toLowerCase()}` : g.players.label}</em>}
                  </span>
                  {on && <Check size={20} strokeWidth={3} className="gp-ck" aria-hidden="true" />}
                </button>
              );
            })}
          </section>
        ))}
        {!shown.length && <p className="gp-empty">No format matches “{q.trim()}”.</p>}
      </div>
    </GameSheet>
  );
}
