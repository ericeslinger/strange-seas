#!/usr/bin/env bash
# Builds both Firebase Functions codebases (app-backend and admin-functions),
# proves their production bundles load in isolation, and optionally deploys them.
#
#   bash scripts/deploy-functions.sh --dry-run            (part of npm run gate)
#   bash scripts/deploy-functions.sh --project <id>       (real deploy)
#
# The dry run reproduces what Cloud Build does with the uploaded source for
# BOTH codebases: stage lib/ + package.json into a clean temp dir outside the
# workspace, run `npm install --omit=dev`, then import the entry point under a
# placeholder FIREBASE_CONFIG and assert that functions are exported. That proves
# workspace packages (@nightsky/schema) were inlined and every runtime dependency
# is declared, catching packaging regressions at commit time instead of deploy time.
set -euo pipefail
cd "$(dirname "$0")/.."

dry_run=false
project=""
only_target="functions"
while [ $# -gt 0 ]; do
  case "$1" in
    --dry-run) dry_run=true ;;
    --project) project="${2:?--project needs a value}"; shift ;;
    --only) only_target="${2:?--only needs a value}"; shift ;;
    *) echo "error: unknown argument: $1" >&2; exit 2 ;;
  esac
  shift
done
if ! $dry_run && [ -z "$project" ]; then
  echo "error: a real deploy needs --project <id> (or use --dry-run)" >&2
  exit 2
fi

# Cloud Build runs `npm install --omit=dev` against each functions manifest; npm
# still resolves devDependency peer trees and can fail ("reading 'edgesOut'").
# Build/test tools belong in the root package.json.
for manifest in packages/admin-functions/package.json packages/app-backend/package.json; do
  if node -e "const p = JSON.parse(require('node:fs').readFileSync(process.argv[1], 'utf8')); process.exit(p.devDependencies ? 0 : 1)" "$manifest"; then
    echo "error: $manifest must not declare devDependencies (move them to root package.json)" >&2
    exit 1
  fi
done

npm run build -w @nightsky/schema
npm run build -w @nightsky/admin-functions
npm run build -w @nightsky/app-backend

stage_root="$(mktemp -d)"
log=""
trap 'rm -rf "$stage_root" "$log"' EXIT

verify_codebase() {
  local name="$1"
  local pkg_dir="$2"
  local loader="$3"
  local stage="$stage_root/$name"

  mkdir -p "$stage"
  cp -R "$pkg_dir/lib" "$stage/lib"
  cp "$pkg_dir/package.json" "$stage/package.json"
  (cd "$stage" && npm install --omit=dev --no-audit --no-fund --loglevel=error >/dev/null)
  (cd "$stage" && FIREBASE_CONFIG='{"projectId":"demo-dry-run","storageBucket":"demo-dry-run.appspot.com"}' node -e "$loader")
}

verify_codebase "admin-functions" "packages/admin-functions" "
  import('./lib/index.js').then((fns) => {
    const names = Object.keys(fns);
    if (names.length === 0) { console.error('error: admin-functions exports nothing'); process.exit(1); }
    for (const required of ['mcpServer', 'cacheScriptAudio', 'startRenderJob', 'createScript', 'publishScript']) {
      if (!names.includes(required)) {
        console.error('error: admin-functions missing expected export: ' + required);
        process.exit(1);
      }
    }
    console.log('admin-functions bundle ok (' + names.length + ' exports): ' + names.join(', '));
  }).catch((err) => { console.error(err); process.exit(1); });
"

verify_codebase "app-backend" "packages/app-backend" "
  const fns = require('./lib/index.js');
  const names = Object.keys(fns);
  if (names.length === 0) { console.error('error: app-backend exports nothing'); process.exit(1); }
  for (const required of ['synthesize', 'listScripts', 'listClusters', 'listVoices', 'listStyles']) {
    if (!names.includes(required)) {
      console.error('error: app-backend missing expected export: ' + required);
      process.exit(1);
    }
  }
  console.log('app-backend bundle ok (' + names.length + ' exports): ' + names.join(', '));
"

if $dry_run; then
  exit 0
fi

# Keep 7 days of function container images in Artifact Registry. Without a
# cleanup policy, a non-interactive deploy deploys functions and then exits 1
# asking for one. setpolicy --force only creates/updates the policy; it does
# not delete removed functions.
region="us-central1"
setpolicy() {
  npx firebase functions:artifacts:setpolicy --project "$project" --location "$region" \
    --days 7 --force
}
# The region's repository exists only after its first deploy; do not block the
# deploy that would create it, but enforce it strictly if the deploy triggers the
# cleanup-policy prompt.
setpolicy || echo "note: Artifact Registry cleanup policy could not be set yet; will retry if needed"

log="$(mktemp)"
if ! npx firebase deploy --only "$only_target" --non-interactive --project "$project" 2>&1 | tee "$log"; then
  if grep -q "Functions successfully deployed but could not set up cleanup policy" "$log"; then
    setpolicy
  else
    exit 1
  fi
fi
