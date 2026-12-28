# GS2 — Consolidated iPhone acceptance package (OWNER-4 H0a–H0e · Journey M · Journey N)

**Build under test:** production `0866fa9` (Cloudflare version `074a9e36…`), which is dev `ec5c581`.
All items below are live on greensidestrokes.com.

Do this on your own iPhone, from the Home Screen icon (PWA), outdoors if you can.
- Mark each item **P** (pass), **F** (fail, with one line on what you saw) or **S** (skipped).
- Automated tests never mark these; only you can.

Item IDs match `docs/GS2_OWNER_ACCEPTANCE_CHECKLIST.md`. They are grouped so you can do them in one sitting, in this order.

## 0. Before you start (2 min)
- [ ] Settings → Appearance: try **Signature**, **Daylight**, **Battery Saver** on the Home screen. Text is readable in all three. You'll repeat this check on the hole view in step 1.
- [ ] You need a second phone (or a friend's) for N3, N9, N10 and M6.

## 1. Everyday round — the reference experience (10 min)
The everyday hole view is the standard every other format must match.
- [ ] **Header:** compact and organized; the hole number, par, yardage and SI are prominent and readable in sun (**H0c**).
- [ ] **Map:** fills the screen, nothing below it, no disclaimer text, no clipped white rings (**H0a**, OWNER-4).
- [ ] **Totals card:** top right; tapping the score on the dock records it (par by default) and **never opens the editor**.
- [ ] **Editor:** tap a Scorecard cell → strokes, putts, fairway (no fairway on par 3) → Save & next works (**H0e**).
- [ ] **N4:** enter 4 putts, then set strokes to 3 → you're offered "Set putts to 3 / Clear putts / Keep strokes", and nothing invalid is saved.
- [ ] **N5:** a hole left unresolved (dashed red cell) doesn't count in GIR/putting; Stats says how many holes were left out.
- [ ] **M3:** putts higher than strokes → same fix options; nothing lost.
- [ ] **M4:** fairway has "Missed (side unknown)"; Stats → Off the tee shows hit / left / right / unknown with n.
- [ ] **M5:** rotate the phone; pull the Safari toolbar; open the keyboard: no dead band, nothing clipped, the home bar doesn't cover the dock.
- [ ] **Appearance pass:** switch Signature → Daylight → Battery on the hole view; all readable, with no layout change.
- [ ] **N11:** two courses with the same name at one club each show their own map.

## 2. Ryder Cup (15 min, two phones)
- [ ] **H0a / H0b:** the Cup hole view looks like the everyday one: one compact header, a labelled Cup score, and nothing below the map.
- [ ] **H0d:** Cup Scorecard tab → tap a cell → the same editor; the value shows on the hole view and card.
- [ ] **M1:** four-ball top-right card is a 2×2 grid; every name is easy to tap; the dock says whose score you're entering.
- [ ] **M2 / N1:** airplane mode → enter scores → Home shows "changes not sent" → reconnect from Home without opening the Cup → the line clears, and scores show "Saved" once.
- [ ] **N2:** queue a Cup score offline → sign out and sign in as someone else → reconnect: the score is held (listed, not sent) and never appears as the other person's.
- [ ] **N3:** both phones edit the same hole → the later phone shows "changed on another device" with Try again / Discard; nothing is silently overwritten.
- [ ] **M6:** Commissioner → Seats & devices → reset a guest's link → the new QR works on phone 2; the old phone is cut off.
- [ ] **M7:** create a Cup on one screen with "I'm playing too" → Balance by handicap → Pair the rest → finalize → setup locks.

## 3. Leagues (5 min)
- [ ] **N6:** submit a card with a hole missing → the refusal names the golfer and hole; a commissioner can "File anyway" only with a reason.
- [ ] **M10:** deleting a week or replacing a card asks for a reason; it shows in Week history.
- [ ] **M13:** History: a league-linked everyday round appears once; tournament titles are readable.

## 4. Tournaments (GSS Test Golf Club only; 10 min)
- [ ] **M8:** template → shotgun start → each group opens on its own starting hole; waitlist; substitution asks for a reason.
- [ ] **N8:** pairing board swap/move/lock; shotgun Next wraps 18 → 1; match play bracket records a 5&4 result.
- [ ] **M9:** withdraw a golfer in round 2 → "change pending" → "confirmed at …"; that golfer can't post.
- [ ] **N7:** close the app mid-correction → "Correction not finished … Finish now" → finishing makes exactly one correction.
- [ ] **N9:** spectator link on phone 2 shows initials; revoke it → the page shows "no longer available".
- [ ] **N10:** with several phones scoring, the leaderboard and the other phones update within about a second.

## 5. Course staff (5 min)
- [ ] **M11:** Ranger list "Seen here"; tags and legend clear; Reports never call estimates "measured".
- [ ] **M12:** Tee boxes → confirm the White tee on Legends hole 8 → the golfer view shows "From White tee". This also resolves the open Legends hole 8 item.

## 6. Review package 7 — OWNER-5 (DEPLOYED `921e9b8`; 15 min, two phones)
These items are live in production `921e9b8`. Use Journey O (O1–O12) in `docs/GS2_OWNER_ACCEPTANCE_CHECKLIST.md`.
- [ ] **O1** Cup banner: no overlap, including landscape and Larger Text.
- [ ] **O2** Every hole: tee at bottom, green at top, full height.
- [ ] **O3 / O4** Co-commissioners: add, remove (instant), last one protected, no stat edits during play.
- [ ] **O5 / O6** Course Management Events sections; private events stay private but feed pace anonymously.
- [ ] **O7** Golfer menu has exactly the eight items.
- [ ] **O8** Stats: fairway hit / left / right / unknown with filters.
- [ ] **O9 / O10** Round resumes on your next hole; tournament link offers "I'm playing" or "Watch".
- [ ] **O11** Spectator link live, revocable.
- [ ] **O12** Premium feel: note anything slow, cluttered, repeated or unpolished.

## 7. Package 16, Phase A (NOT deployed yet; 15 min)
After its release, use `docs/review/p16/IPHONE_CHECKLIST.md`. Package 15, live now: `docs/review/p15/IPHONE_CHECKLIST.md`.

## Not in this build (don't test)
- **N12** Ryder Cup in personal Stats: built but switched off (`CUP_HISTORY`) until you ask for it.
- Items in progress for review package 6 (Cup account-switch rebind, admin map claim screen, storage speed-ups).

## Reporting
Send a photo of this list with P/F/S marks, plus a screenshot for any F. Each F becomes a tracked defect against its ID.
