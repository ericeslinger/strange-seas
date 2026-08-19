#!/usr/bin/env bash
#
# One-command e2e journey suite for the admin console:
#   npm run e2e                     # everything
#   npm run e2e -- --grep intruder  # pass-through playwright args
#
# Owns the full stack because Playwright's webServer can't express the
# readiness/warmup logic: build → emulators → seed → ng serve → playwright.
#
# ISOLATED from the dev stack: its own emulator ports (firebase.e2e.json:
# auth 9199 / functions 5101 / firestore 8180 / hub 4602) and its own frontend
# build+port (ng serve -c e2e on :4300, pointing at those emulators via the
# emulator-ports.e2e.ts fileReplacement). A dev session on the default ports
# and this suite can run side by side.
set -euo pipefail
cd "$(dirname "$0")/.."

PROJECT="narrated-night-sky"

# --- preflight: only OUR ports matter — a dev stack on 9099/5001/8080/4200 is fine.
for port in 9199 5101 8180 9599 4602 4603 9319 9519 4300; do
  if lsof -iTCP:"$port" -sTCP:LISTEN -t >/dev/null 2>&1; then
    echo "✗ e2e port $port is already in use — another e2e run in flight?" >&2
    exit 1
  fi
done

# --- build what the emulators + dev server load ---------------------------------
npm run build -w @nightsky/schema
npm run build -w @nightsky/admin-functions
npm run build -w @nightsky/app-backend

# --- emulators ------------------------------------------------------------------
EMU_LOG="$(mktemp -t nightsky-e2e-emulators.XXXXXX.log)"
NG_LOG="$(mktemp -t nightsky-e2e-ng.XXXXXX.log)"
echo "→ starting emulators (log: $EMU_LOG)"
setsid npx firebase emulators:start --only auth,functions,firestore,storage \
  --config firebase.e2e.json \
  --project "$PROJECT" >"$EMU_LOG" 2>&1 &
EMU_PGID=$!
NG_PGID=""

stop_group() {
  local pgid="$1"
  [[ -z "$pgid" ]] && return 0
  kill -- -"$pgid" 2>/dev/null || true
  for i in $(seq 1 20); do
    kill -0 "$pgid" 2>/dev/null || return 0
    sleep 0.5
  done
  kill -9 -- -"$pgid" 2>/dev/null || true
}

cleanup() {
  echo
  echo "→ tearing down (emulators, ng serve)"
  stop_group "$NG_PGID"
  stop_group "$EMU_PGID"
}
trap cleanup EXIT

for i in $(seq 1 120); do
  grep -q "All emulators ready" "$EMU_LOG" 2>/dev/null && break
  if ! kill -0 "$EMU_PGID" 2>/dev/null; then
    echo "✗ emulators exited early — log tail:" >&2; tail -30 "$EMU_LOG" >&2; exit 1
  fi
  [[ "$i" == 120 ]] && { echo "✗ emulators not ready after 120s:" >&2; tail -30 "$EMU_LOG" >&2; exit 1; }
  sleep 1
done
echo "✓ emulators ready"

# --- seed -----------------------------------------------------------------------
echo "→ seeding personas + corpus"
FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9199 \
FIRESTORE_EMULATOR_HOST=127.0.0.1:8180 \
GCLOUD_PROJECT="$PROJECT" \
  npm run seed -w @nightsky/e2e

# --- frontend -------------------------------------------------------------------
echo "→ starting ng serve (log: $NG_LOG)"
setsid npm run start -w @nightsky/console -- --configuration e2e --port 4300 >"$NG_LOG" 2>&1 &
NG_PGID=$!
for i in $(seq 1 120); do
  curl -sf http://localhost:4300 >/dev/null 2>&1 && break
  if ! kill -0 "$NG_PGID" 2>/dev/null; then
    echo "✗ ng serve exited early — log tail:" >&2; tail -30 "$NG_LOG" >&2; exit 1
  fi
  [[ "$i" == 120 ]] && { echo "✗ ng serve not ready after 120s:" >&2; tail -30 "$NG_LOG" >&2; exit 1; }
  sleep 1
done
echo "✓ frontend ready on :4300"

# --- journeys -------------------------------------------------------------------
echo "→ running playwright"
npx playwright test -c packages/e2e "$@"
