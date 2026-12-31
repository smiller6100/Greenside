// What the club says about the course today, in the golfer's round: one line, put away with one tap and back when the words change or from the menu.
import { useEffect, useState } from "react";
import { CloudSun, X } from "lucide-react";

const KEY = "gs:today:seen";
const read = () => { try { return sessionStorage.getItem(KEY) || ""; } catch { return ""; } };
export function useTodayNote(said: string[]) {
  const sig = said.join(" · "), [seen, setSeen] = useState(read);
  useEffect(() => { setSeen(read()); }, [sig]);
  const put = (v: string) => { try { sessionStorage.setItem(KEY, v); } catch { /* it is only shown again */ } setSeen(v); };
  return { text: sig, open: !!sig && seen !== sig, close: () => put(sig), show: () => put("") };
}
export default function TodayNote({ text, closed, hole, onClose }: { text?: string; closed?: boolean; hole?: number; onClose?: () => void }) {
  return <>
    {closed && <div className="oc-note today-note" role="status" data-testid="hole-closed"><b>Hole {hole} is closed today</b></div>}
    {text && <div className="oc-note today-note" role="status" data-testid="course-today"><CloudSun size={15} aria-hidden="true" /><span>{text}</span>{onClose && <button type="button" aria-label="Dismiss" onClick={onClose}><X size={15} /></button>}</div>}
  </>;
}
