#!/usr/bin/env bash
# Fire 5, probe 2 — same documented surface (`query` / `search-index` / `list-keys` /
# `forget`), corrected domain enum from the CLI's own error message
# (person|event|concept|message|config|raw_note; the README example uses person).
# Fresh scratch namespace `probe5b`. No repo writes.
set -u
ROOT=/home/kara/.hermes/cache/scratch/duckbrain-dogfood-20261130-000045/fire5
REPO=/home/kara/duckbrain
OUT="$ROOT/out2"
mkdir -p "$OUT"
export DUCKBRAIN_CONFIG_PATH="$ROOT/config2.json"
cd "$REPO" || exit 1

step() {
  local name="$1"; shift
  "$@" >"$OUT/$name.out" 2>"$OUT/$name.err"
  echo "$?" >"$OUT/$name.rc"
  printf '%-26s rc=%s out=%sB\n' "$name" "$(cat "$OUT/$name.rc")" "$(wc -c <"$OUT/$name.out")"
}

echo "== writes: documented CLI verb, valid domains =="
step w-alpha  node bin/duckbrain.js remember /projects/alpha --namespace=probe5b --domain=concept --content='Alpha project kickoff notes'
step w-beta   node bin/duckbrain.js remember /projects/beta  --namespace=probe5b --domain=concept --content='Beta project retro notes'
step w-alice  node bin/duckbrain.js remember /contacts/alice --namespace=probe5b --domain=person  --content='Met at conference'
step w-misc   node bin/duckbrain.js remember /notes/misc    --namespace=probe5b --domain=raw_note --content='Scratch note about shipping'
step w-status node bin/duckbrain.js remember /fleet/projects/alpha/status --namespace=probe5b --domain=config --content='{"state":"green","owner":"dogfood"}'

echo "== headline op timing: README query example, warm x3 + a fresh-process cold =="
for i in 1 2 3; do
  /usr/bin/time -f '%e real %U user %S sys %M maxrss' -o "$ROOT/timing/p2-query-warm-$i.time" \
    node bin/duckbrain.js query "SELECT key, timestamp FROM memories WHERE key LIKE '/projects/%'" \
    --namespace=probe5b >"$OUT/q-example-$i.out" 2>"$OUT/q-example-$i.err"
  echo "q-example-$i rc=$? $(cat "$ROOT/timing/p2-query-warm-$i.time")"
done

echo "== query contract =="
step q-count   node bin/duckbrain.js query "SELECT count(*) AS n FROM memories" --namespace=probe5b
step q-like    node bin/duckbrain.js query "SELECT key, timestamp FROM memories WHERE key LIKE '/projects/%'" --namespace=probe5b
step q-limit2  node bin/duckbrain.js query "SELECT key FROM memories ORDER BY key" --namespace=probe5b --limit=2
step q-limit5k node bin/duckbrain.js query "SELECT key FROM memories" --namespace=probe5b --limit=5000
step q-nonsense node bin/duckbrain.js query "SELEC key FROM memories" --namespace=probe5b
step q-missing-ns node bin/duckbrain.js query "SELECT count(*) AS n FROM memories" --namespace=ns-typo-typo

echo "== read-only negatives =="
step q-insert node bin/duckbrain.js query "INSERT INTO memories (id, key) VALUES ('x','/evil')" --namespace=probe5b
step q-delete node bin/duckbrain.js query "DELETE FROM memories" --namespace=probe5b

echo "== templates on real-shaped keys =="
step tpl-status    node bin/duckbrain.js query --template per-project-status --namespace=probe5b
step tpl-incidents node bin/duckbrain.js query --template incidents-by-day --namespace=probe5b
step tpl-cost      node bin/duckbrain.js query --template cost-series --namespace=probe5b

echo "== search-index lifecycle =="
step si-status-1 node bin/duckbrain.js search-index status --namespace=probe5b
step si-rebuild  node bin/duckbrain.js search-index rebuild --namespace=probe5b
step si-status-2 node bin/duckbrain.js search-index status --namespace=probe5b
step search-beta node bin/duckbrain.js search beta --namespace=probe5b
step search-zzz  node bin/duckbrain.js search zzznotpresent --namespace=probe5b

echo "== browse, then documented forget <id> flow =="
step list-keys node bin/duckbrain.js list-keys --namespace=probe5b
step recall-all node bin/duckbrain.js recall --namespace=probe5b
ID=$(node bin/duckbrain.js recall --namespace=probe5b --key=/notes/misc 2>/dev/null | grep -o '"id": *"[0-9a-f-]\{36\}"' | head -1 | sed 's/.*"\([0-9a-f-]\{36\}\)"/\1/')
echo "recovered id for /notes/misc: ${ID:-<none>}"
if [ -n "${ID:-}" ]; then
  step forget-byid node bin/duckbrain.js forget "$ID" --namespace=probe5b
fi
step q-after-forget node bin/duckbrain.js query "SELECT key FROM memories ORDER BY key" --namespace=probe5b

echo "== trust: did the namespace git-commit the writes? =="
git -C "$ROOT/namespaces/probe5b" log --oneline 2>&1 | head -10
echo "--- tracked files:"
git -C "$ROOT/namespaces/probe5b" ls-files 2>&1 | head -10
echo "--- git status --porcelain:"
git -C "$ROOT/namespaces/probe5b" status --porcelain 2>&1 | head -10
echo done
