// PREM-COMPETE — the one way out of a public link that no longer works (a revoked spectator / display link, an
// invalid signup or check-in link). These pages are opened from a text, an email or a QR code, so there is no
// history to go Back to: without this the golfer is left on a dead end. One shared, 44px control.
import { Home } from "lucide-react";

export default function HomeLink({ label = "Open GS2" }: { label?: string }) {
  return <a className="gs-homelink" href="#/" data-testid="home-link"><Home size={16} aria-hidden="true" /> {label}</a>;
}
