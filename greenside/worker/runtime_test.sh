#!/usr/bin/env bash
# Real-runtime validation on actual workerd + Durable Objects + SQLite (wrangler dev --local).
# Validates the items the in-memory harness could not: device-link purge (needs CourseCatalog SQLite),
# device-claim throttling, and login throttling. Run from repo root: bash worker/runtime_test.sh
set -u
PORT=8793
B="http://127.0.0.1:$PORT"
C() { curl -s --noproxy '*' "$@"; }
pass=0; fail=0
ok() { if [ "$1" = "1" ]; then pass=$((pass+1)); else fail=$((fail+1)); echo "FAIL: $2"; fi; }

npx --no-install wrangler dev --port $PORT --ip 127.0.0.1 --local \
  --var ADMIN_KEY:rtkey --var COURSE_MGMT:ga >/tmp/rtdev.log 2>&1 &
WPID=$!
trap 'kill $WPID 2>/dev/null' EXIT
for i in $(seq 1 45); do sleep 2; grep -q "Ready on" /tmp/rtdev.log && break; done
grep -q "Ready on" /tmp/rtdev.log || { echo "wrangler dev did not boot"; cat /tmp/rtdev.log; exit 2; }
sleep 1

# ---- Device-link purge: a link code minted before recovery must be dead after recovery ----
A=$(C -X POST $B/api/account/signup -H 'content-type: application/json' --data '{"username":"rtpurge","password":"hunter2","name":"RT"}')
ID=$(printf '%s' "$A" | sed -n 's/.*"accountId":"\([^"]*\)".*/\1/p')
SEC=$(printf '%s' "$A" | sed -n 's/.*"secret":"\([^"]*\)".*/\1/p')
LINK=$(C -X POST $B/api/account/link -H "x-account-id: $ID" -H "x-account-secret: $SEC")
CODE=$(printf '%s' "$LINK" | sed -n 's/.*"code":"\([^"]*\)".*/\1/p')
[ -n "$CODE" ] && ok 1 "mint link code" || ok 0 "mint link code (got: $LINK)"
GEN=$(C -X POST $B/api/account/recovery/generate -H "x-account-id: $ID" -H "x-account-secret: $SEC")
RCODE=$(printf '%s' "$GEN" | sed -n 's/.*"codes":\["\([^"]*\)".*/\1/p')
[ -n "$RCODE" ] && ok 1 "generate recovery codes" || ok 0 "generate recovery codes (got: $GEN)"
RED=$(C -X POST $B/api/account/recovery/redeem -H 'content-type: application/json' --data "{\"username\":\"rtpurge\",\"code\":\"$RCODE\",\"newPassword\":\"newpass1\",\"opId\":\"rt-1\"}")
printf '%s' "$RED" | grep -q '"ok":true' && ok 1 "recovery redeem succeeds" || ok 0 "recovery redeem (got: $RED)"
CLAIM=$(C -X POST $B/api/account/claim -H 'content-type: application/json' --data "{\"code\":\"$CODE\"}")
printf '%s' "$CLAIM" | grep -q '"ok":false' && ok 1 "link code is PURGED after recovery (claim fails)" || ok 0 "link purge (claim got: $CLAIM)"

# Control: a link code claimed WITHOUT an intervening recovery still works (proves claim itself is fine).
A2=$(C -X POST $B/api/account/signup -H 'content-type: application/json' --data '{"username":"rtctrl","password":"hunter2"}')
ID2=$(printf '%s' "$A2" | sed -n 's/.*"accountId":"\([^"]*\)".*/\1/p')
SEC2=$(printf '%s' "$A2" | sed -n 's/.*"secret":"\([^"]*\)".*/\1/p')
LINK2=$(C -X POST $B/api/account/link -H "x-account-id: $ID2" -H "x-account-secret: $SEC2")
CODE2=$(printf '%s' "$LINK2" | sed -n 's/.*"code":"\([^"]*\)".*/\1/p')
CLAIM2=$(C -X POST $B/api/account/claim -H 'content-type: application/json' --data "{\"code\":\"$CODE2\"}")
printf '%s' "$CLAIM2" | grep -q '"ok":true' && ok 1 "control: an un-purged link code still claims" || ok 0 "control claim (got: $CLAIM2)"

# ---- Device-claim throttling: repeated claims from one IP eventually hit 429 ----
HIT429=0
for i in $(seq 1 35); do
  S=$(C -o /dev/null -w '%{http_code}' -X POST $B/api/account/claim -H 'content-type: application/json' --data '{"code":"ZZZZZZ"}')
  [ "$S" = "429" ] && { HIT429=1; break; }
done
ok $HIT429 "device-claim throttling returns 429 under repeated attempts"

# ---- Login throttling: repeated bad logins for one username hit 429 ----
C -X POST $B/api/account/signup -H 'content-type: application/json' --data '{"username":"rtlogin","password":"hunter2"}' >/dev/null
LHIT=0
for i in $(seq 1 25); do
  S=$(C -o /dev/null -w '%{http_code}' -X POST $B/api/account/login -H 'content-type: application/json' --data '{"username":"rtlogin","password":"wrong"}')
  [ "$S" = "429" ] && { LHIT=1; break; }
done
ok $LHIT "login throttling returns 429 under repeated bad attempts"

echo "Runtime: $pass passed, $fail failed"
[ $fail -eq 0 ]
