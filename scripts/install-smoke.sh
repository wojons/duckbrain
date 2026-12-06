#!/usr/bin/env bash
#
# install-smoke.sh — clean-machine install smoke test (DB-4).
#
# Proves the one-command install path end to end, hermetically:
#   1. clones THIS repository into a temp dir (fresh clone, no node_modules);
#   2. runs the install command (`./launch.sh install`) TWICE back-to-back —
#      both runs must succeed (idempotency);
#   3. configures an agent client (Claude Code hooks) into a SCRATCH settings
#      file via the install's DUCKBRAIN_AGENT_* env hooks and prints it;
#   4. starts the installed server with DUCKBRAIN_CONFIG_PATH and
#      DUCKBRAIN_NAMESPACES_PATH pointed at temp dirs (never the repo's real
#      config/namespaces — GAP-007/GAP-022 precedent) on a scratch port;
#   5. POSTs a memory and GETs it back, printing BOTH responses;
#   6. cleans up its temp dir unless DUCKBRAIN_SMOKE_KEEP=1.
#
# Env:
#   DUCKBRAIN_SMOKE_PORT   HTTP port for the scratch daemon (default 3997)
#   DUCKBRAIN_SMOKE_REF    git ref to clone (default HEAD)
#   DUCKBRAIN_SMOKE_KEEP   set to 1 to keep the temp dir for debugging
#
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
SMOKE_REF="${DUCKBRAIN_SMOKE_REF:-HEAD}"
PORT="${DUCKBRAIN_SMOKE_PORT:-3997}"
KEEP="${DUCKBRAIN_SMOKE_KEEP:-}"

for tool in git node curl pnpm; do
  command -v "$tool" >/dev/null 2>&1 || { echo "FATAL: '$tool' not on PATH" >&2; exit 1; }
done

TMP="$(mktemp -d "${TMPDIR:-/tmp}/duckbrain-install-smoke.XXXXXX")"
CLONE="$TMP/duckbrain"
SERVER_PID=""
SERVER_LOG="$TMP/server.log"

cleanup() {
  local rc=$?
  if [ -n "$SERVER_PID" ]; then
    kill "$SERVER_PID" 2>/dev/null || true
    wait "$SERVER_PID" 2>/dev/null || true
  fi
  if [ -z "$KEEP" ]; then
    rm -rf "$TMP"
  else
    echo "[smoke] DUCKBRAIN_SMOKE_KEEP=1 — temp dir kept: $TMP"
  fi
  exit $rc
}
trap cleanup EXIT INT TERM

# Fail loud if the scratch port is already owned by something else — a smoke
# run that answers against a foreign daemon proves nothing.
if curl -s -o /dev/null --max-time 2 "http://127.0.0.1:$PORT/health"; then
  echo "FATAL: port $PORT already has a listener — smoke would test a stranger" >&2
  exit 1
fi

echo "[smoke] clone $REPO_ROOT @ $SMOKE_REF -> $CLONE"
git clone --quiet "$REPO_ROOT" "$CLONE"
if [ "$SMOKE_REF" != "HEAD" ]; then
  git -C "$CLONE" checkout --quiet "$SMOKE_REF"
fi
echo "[smoke] cloned commit: $(git -C "$CLONE" rev-parse --short HEAD)"

cd "$CLONE"

echo "[smoke] === install run 1 ==="
./launch.sh install
echo "[smoke] === install run 2 (idempotency) ==="
./launch.sh install

echo "[smoke] === configure agent client into a scratch settings file ==="
SCRATCH_SETTINGS="$TMP/claude/settings.json"
SCRATCH_HOOKS="$TMP/claude/duckbrain-hooks"
DUCKBRAIN_AGENT_NAMESPACE=smoke \
DUCKBRAIN_AGENT_SETTINGS="$SCRATCH_SETTINGS" \
DUCKBRAIN_AGENT_INSTALL_DIR="$SCRATCH_HOOKS" \
  ./launch.sh install

echo "[smoke] configured agent client (scratch settings.json):"
cat "$SCRATCH_SETTINGS"
if ! grep -q 'duckbrain-session-start.mjs' "$SCRATCH_SETTINGS"; then
  echo "FATAL: configured agent client missing the DuckBrain SessionStart hook" >&2
  exit 1
fi
echo "[smoke] agent client configuration verified in scratch settings"

echo "[smoke] === start the installed server (hermetic env, port $PORT) ==="
export DUCKBRAIN_CONFIG_PATH="$TMP/config/duckbrain.config.json"
export DUCKBRAIN_NAMESPACES_PATH="$TMP/namespaces"
mkdir -p "$TMP/config" "$TMP/namespaces"

node "$CLONE/bin/duckbrain.js" http --port "$PORT" --auth=none >"$SERVER_LOG" 2>&1 &
SERVER_PID=$!

ready=""
for _ in $(seq 1 90); do
  code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 3 "http://127.0.0.1:$PORT/health" || true)"
  if [ -n "$code" ] && [ "$code" != "000" ]; then
    ready="$code"
    break
  fi
  if ! kill -0 "$SERVER_PID" 2>/dev/null; then
    echo "FATAL: server died during startup; log tail:" >&2
    tail -20 "$SERVER_LOG" >&2 || true
    exit 1
  fi
  sleep 1
done
if [ -z "$ready" ]; then
  echo "FATAL: /health never answered on port $PORT; log tail:" >&2
  tail -20 "$SERVER_LOG" >&2 || true
  exit 1
fi
echo "[smoke] server up on port $PORT (first /health answer: HTTP $ready)"
curl -s "http://127.0.0.1:$PORT/health"; echo

echo "[smoke] create scratch namespace"
curl -s -X POST "http://127.0.0.1:$PORT/api/namespaces" \
  -H 'Content-Type: application/json' -d '{"name":"smoke"}'; echo

echo "[smoke] REMEMBER (POST /api/memories):"
REMEMBER_BODY='{"key":"/smoke/hello","domain":"concept","content":"install smoke memory DB-4"}'
REMEMBER_RESP="$(curl -s -X POST "http://127.0.0.1:$PORT/api/memories?namespace=smoke" \
  -H 'Content-Type: application/json' -d "$REMEMBER_BODY")"
echo "$REMEMBER_RESP"
case "$REMEMBER_RESP" in
  *'"error"'*) echo "FATAL: remember response carries an error: $REMEMBER_RESP" >&2; exit 1 ;;
esac

echo "[smoke] RECALL (GET /api/memories/key/...):"
RECALL_RESP="$(curl -s "http://127.0.0.1:$PORT/api/memories/key/smoke/hello?namespace=smoke")"
echo "$RECALL_RESP"
case "$RECALL_RESP" in
  *"install smoke memory DB-4"*) : ;;
  *) echo "FATAL: recall did not return the stored content" >&2; exit 1 ;;
esac

kill "$SERVER_PID" 2>/dev/null || true
wait "$SERVER_PID" 2>/dev/null || true
SERVER_PID=""

echo "[smoke] SMOKE OK — install is idempotent, agent client configured, remember+recall verified"
