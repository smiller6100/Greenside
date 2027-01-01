import { UserRound } from "lucide-react";
import { signInThenReturn } from "../lib/account";

// P10-A — one shared prompt for features that need a GS2 account (owner decision: leagues and Ryder Cups).
// Signing in returns the golfer to the screen they came from. Casual rounds never show this.
export function AccountRequired({ title, body, returnTo, testId, action }: { title: string; body?: string; returnTo?: string; testId?: string; action?: string }) {
  return (
    <div className="acctreq" data-testid={testId || "account-required"}>
      <UserRound size={20} aria-hidden="true" />
      <div className="acctreq-t">
        <b>{title}</b>
        <span>{body || "Leagues and Ryder Cups use your GS2 account, so your scores, standings and history stay with you on every device."}</span>
      </div>
      <button type="button" className="acctreq-btn" onClick={() => signInThenReturn(returnTo)}>{action || "Sign in or create account"}</button>
    </div>
  );
}
