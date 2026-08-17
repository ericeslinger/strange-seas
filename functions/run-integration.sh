#!/usr/bin/env bash
# Invoked by `firebase emulators:exec`.
#
# Two things this works around. The Firebase CLI puts its own bundled Node on PATH, which is older
# than the project's and does not understand `--test` — it treats the flag as a file path and fails
# with "Cannot find module .../--test". So the caller passes NODE_BIN, resolved before the CLI
# rearranges PATH. And it is a script rather than an inline command because npm runs scripts
# through /bin/sh (dash here), which rejects a leading `--` outright.
set -euo pipefail
cd "$(dirname "$0")"
exec "${NODE_BIN:-node}" --test lib/test/integration.test.js
