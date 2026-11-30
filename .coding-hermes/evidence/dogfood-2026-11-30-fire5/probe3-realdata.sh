#!/usr/bin/env bash
# Fire 5 — real-data scale arm: the documented `query` verb against the repo's OWN
# largest namespaces (read-only SELECTs; the shipped ./namespaces store, default config).
# No writes to the store.
set -u
REPO=/home/kara/duckbrain
OUT=/home/kara/.hermes/cache/scratch/duckbrain-dogfood-20261130-000045/fire5/out3
mkdir -p "$OUT"
cd "$REPO" || exit 1

run() { # run <name> <timeout> <args...>
  local name="$1"; local tmo="$2"; shift 2
  /usr/bin/time -f '%e real %U user %S sys %M maxrss' -o "$OUT/$name.time" \
    timeout "$tmo" node bin/duckbrain.js "$@" >"$OUT/$name.out" 2>"$OUT/$name.err"
  echo "$?" >"$OUT/$name.rc"
  printf '%-22s rc=%s %s | out=%sB\n' "$name" "$(cat "$OUT/$name.rc")" "$(cat "$OUT/$name.time" 2>/dev/null)" "$(wc -c <"$OUT/$name.out")"
}

echo "== real store, default shipped config (namespacesPath ./namespaces) =="
run sched-count-1 300 query "SELECT count(*) AS n FROM memories" --namespace=scheduler
run sched-count-2 300 query "SELECT count(*) AS n FROM memories" --namespace=scheduler
run sched-count-3 300 query "SELECT count(*) AS n FROM memories" --namespace=scheduler
run ch-count-1    300 query "SELECT count(*) AS n FROM memories" --namespace=coding-hermes
run ch-count-2    300 query "SELECT count(*) AS n FROM memories" --namespace=coding-hermes
run sched-topkeys 300 query "SELECT key, timestamp FROM memories ORDER BY timestamp DESC LIMIT 5" --namespace=scheduler
run sched-tpl-inc 300 query --template incidents-by-day --namespace=scheduler
run sched-tpl-cost 300 query --template cost-series --namespace=scheduler
run ch-tpl-proj   300 query --template per-project-status --namespace=coding-hermes
echo "--- manifests (row counts as recorded by the product):"
for ns in scheduler coding-hermes; do echo "[$ns]"; head -c 400 "namespaces/$ns/manifest.json"; echo; done
echo done
