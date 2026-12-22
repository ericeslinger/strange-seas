#!/usr/bin/env bash
# Builds and deploys all Firebase targets for Strange Seas in safe order:
#   1. firestore:rules and storage rules
#   2. both Cloud Functions codebases (app-backend + admin-functions), with
#      isolated packaging dry-run and Artifact Registry 7-day cleanup policy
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

# 2. Both Functions codebases (default + admin), preceded by isolated dry-run.
bash scripts/deploy-functions.sh --project "$project"

# 3. Hosting (Angular admin console + OAuth/MCP rewrites pointing at mcpServer).
npx firebase deploy --project "$project" --non-interactive \
  --only hosting

# 4. Non-fatal check for ANTHROPIC_API_KEY in Secret Manager (never prints value).
if ! npx firebase functions:secrets:access ANTHROPIC_API_KEY \
  --project "$project" --non-interactive >/dev/null 2>&1; then
  msg="ANTHROPIC_API_KEY secret could not be verified in project '$project'. Anthropic-backed scriptwriting runs will fail until it is set via: npx firebase functions:secrets:set ANTHROPIC_API_KEY --project $project"
  if [ -n "${GITHUB_ACTIONS:-}" ]; then
    echo "::warning::$msg"
  else
    echo "warning: $msg" >&2
  fi
fi

echo "✓ deployed strange-seas ($sha) to $project"
