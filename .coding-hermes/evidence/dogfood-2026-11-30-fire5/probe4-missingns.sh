#!/usr/bin/env bash
# Fire 5 — is "missing namespace" handled consistently across CLI read verbs?
# HTTP read endpoints 404 on unknown namespaces (docs/api/http-api.md, GAP-025).
set -u
ROOT=/home/kara/.hermes/cache/scratch/duckbrain-dogfood-20261130-000045/fire5
OUT="$ROOT/out4"
mkdir -p "$OUT"
export DUCKBRAIN_CONFIG_PATH="$ROOT/config2.json"
cd /home/kara/duckbrain || exit 1

r() { local n="$1"; shift; "$@" >"$OUT/$n.out" 2>"$OUT/$n.err"; echo "$?" >"$OUT/$n.rc"; \
  printf '%-16s rc=%s out=%sB err_nonnoise=%sB\n' "$n" "$(cat "$OUT/$n.rc")" \
  "$(wc -c <"$OUT/$n.out")" "$(grep -vc 'ExperimentalWarning\|trace-warnings\|Cleared stale' "$OUT/$n.err")"; }

r query   node bin/duckbrain.js query "SELECT count(*) FROM memories" --namespace=ns-typo-typo
r recall  node bin/duckbrain.js recall --namespace=ns-typo-typo
r search  node bin/duckbrain.js search hello --namespace=ns-typo-typo
r listkey node bin/duckbrain.js list-keys --namespace=ns-typo-typo
r status  node bin/duckbrain.js status --namespace=ns-typo-typo
echo "--- bodies:"
for n in query recall search listkey status; do echo "[$n]"; cat "$OUT/$n.out"; grep -v 'ExperimentalWarning\|trace-warnings\|Cleared stale' "$OUT/$n.err" | head -3; done
echo "--- did any of those create a namespace dir?"
ls "$ROOT/namespaces"
echo done
