// GAP-4a — what a golfer who is not one of the GS2 Test Golf Club's testers sees when a link or code leads to one of
// the test club's events (round, outing, tournament, league or Ryder Cup). The server has refused the read; this only
// explains it, calmly: nothing is wrong with the golfer's account or their golf, and there is nothing for them to fix.
import { FlaskConical } from "lucide-react";
import { getAccount } from "../lib/account";

export default function TestClubOnly({ what = "event", bare = false }: { what?: string; bare?: boolean }) {
  const signedIn = !!getAccount();
  const body = (
    <div className="tco" role="status" data-testid="test-club-only">
      <FlaskConical size={26} aria-hidden="true" />
      <h2>This is a GS2 test {what}</h2>
      <p>It belongs to the GS2 Test Golf Club, which GS2 uses to try things out. It is open to the club's testers only.</p>
      <p className="tco-sub">{signedIn
        ? "Nothing is wrong with your account, and your own rounds and competitions are not affected."
        : "If you are one of the testers, sign in with your GS2 account and open the link again. Otherwise there is nothing you need to do."}</p>
      <div className="tco-acts">
        {!signedIn && <button className="primary" data-testid="tco-signin" onClick={() => { location.hash = "#/profile"; }}>Sign in</button>}
        <button className={signedIn ? "primary" : "ghostbtn"} data-testid="tco-home" onClick={() => { location.hash = "#/"; }}>Back to Home</button>
      </div>
    </div>
  );
  return bare ? body : <div className="gs"><div className="frame home">{body}</div></div>;
}
