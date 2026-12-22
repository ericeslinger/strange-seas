#!/usr/bin/env bash
# Builds and deploys all Firebase targets for Strange Seas in safe order:
#   1. firestore:rules and storage rules
#   2. both Cloud Functions codebases (app-backend + admin-functions), with
#      isolated packaging dry-run and Artifact Registry 7-day cleanup policy
#      (if ANTHROPIC_API_KEY has no ENABLED version in Secret Manager, warns
#      and deploys functions:default + hosting instead of aborting the whole deploy)
#   3. Firebase Hosting (Angular admin console + /mcp and /.well-known rewrites)
#
#   FIREBASE_PROJECT_ID=narrated-night-sky bash scripts/deploy.sh
#   bash scripts/deploy.sh --project narrated-night-sky
set -euo pipefail
cd "$(dirname "$0")/.."

project="${FIREBASE_PROJECT_ID:-}"
while [ $# -gt 0 ]; do
  case "$1" in
    --project) project="${2:?--project needs a value}"; shift ;;
    *) echo "error: unknown argument: $1" >&2; exit 2 ;;
  esac
  shift
done

if [ -z "$project" ]; then
  echo "error: set FIREBASE_PROJECT_ID or pass --project <id>" >&2
  exit 2
fi

sha="$(git rev-parse --short HEAD)"
echo "→ deploying strange-seas ($sha) to $project"

# Build the shared schema and Angular console bundle for Hosting.
npm run build -w @nightsky/schema
npm run build -w @nightsky/console

# 1. Rules first so newly deployed functions/UI never hit stale rules.
npx firebase deploy --project "$project" --non-interactive \
  --only firestore:rules,storage

# 2. Check ANTHROPIC_API_KEY metadata (never accesses secret plaintext) before
#    deploying admin-functions, whose agentRunWorker/listLlmModels bind it via
#    defineSecret(). If missing, warn and still ship rules, functions:default
#    (TTS), and hosting instead of failing in firebase-tools' prepare phase.
has_anthropic_secret=false
if secret_meta="$(npx firebase functions:secrets:get ANTHROPIC_API_KEY \
  --project "$project" --non-interactive 2>/dev/null)"; then
  if grep -q "ENABLED" <<<"$secret_meta"; then
    has_anthropic_secret=true
  fi
fi

if $has_anthropic_secret; then
  bash scripts/deploy-functions.sh --project "$project" --only functions
else
  msg="ANTHROPIC_API_KEY has no ENABLED version in Secret Manager (or metadata could not be read) for project '$project'. Skipping functions:admin deploy and still shipping rules, functions:default, and hosting. Set the secret via: npx firebase functions:secrets:set ANTHROPIC_API_KEY --project $project"
  if [ -n "${GITHUB_ACTIONS:-}" ]; then
    echo "::warning::$msg"
  else
    echo "warning: $msg" >&2
  fi
  bash scripts/deploy-functions.sh --project "$project" --only functions:default
fi

# 3. Hosting (Angular admin console + OAuth/MCP rewrites pointing at mcpServer).
npx firebase deploy --project "$project" --non-interactive \
  --only hosting

echo "✓ deployed strange-seas ($sha) to $project"
