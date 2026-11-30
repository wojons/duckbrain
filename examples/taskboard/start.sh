#!/usr/bin/env bash
# One command: a scratch DuckBrain daemon + the task-board UI on top of it.
#
#   examples/taskboard/start.sh            # first run bootstraps everything
#   examples/taskboard/start.sh --reset    # wipe the scratch namespace first
#
# Everything it creates lives under $TASKBOARD_STATE (default:
# ${TMPDIR:-/tmp}/duckbrain-taskboard). Nothing touches the production
# namespace directory, the production daemon on :3000, or ~/.duckbrain.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
STATE="${TASKBOARD_STATE:-${TMPDIR:-/tmp}/duckbrain-taskboard}"
NS="taskboard"
DAEMON_PORT="${DUCKBRAIN_PORT:-28777}"
UI_PORT="${TASKBOARD_PORT:-8787}"
AUTH_FILE="$STATE/auth.json"
KEYS_FILE="$STATE/demo-keys.env"
DAEMON="node $REPO/bin/duckbrain.js"

if [[ "${1:-}" == "--reset" ]]; then
  rm -rf "$STATE"
  echo "[taskboard] reset $STATE"
fi

mkdir -p "$STATE/namespaces"

export DUCKBRAIN_NAMESPACES_PATH="$STATE/namespaces"

# One JSON field off a mint reply (`duckbrain token ... --json` prints exactly
# one line; the daemon's mint reply is a JSON body).
json_field() {
  node -e '
    let raw = "";
    process.stdin.on("data", (chunk) => (raw += chunk));
    process.stdin.on("end", () => {
      const field = process.argv[1];
      const line = raw.trim().split("\n").pop();
      let parsed;
      try { parsed = JSON.parse(line); } catch { process.exit(3); }
      const value = parsed[field];
      if (typeof value !== "string" || value === "") process.exit(4);
      process.stdout.write(value);
    });
  ' "$1"
}

declare_table() {
  node "$REPO/bin/duckbrain.js" tables declare "$@" >/dev/null
}

# Idempotent: --force replaces this table's declaration, other tables in the
# namespace's schema.json are preserved (the CLI merges into the document).
declare_table taskboard boards \
  --column id=varchar --column name=varchar --column created_at=timestamp \
  --primary id --force
declare_table taskboard columns \
  --column id=varchar --column board_id=varchar --column name=varchar \
  --column position=integer --primary id --force
declare_table taskboard cards \
  --column id=varchar --column board_id=varchar --column column_id=varchar \
  --column title=varchar --column assignee=varchar --column position=integer \
  --column created_at=timestamp --primary id --force

echo "[taskboard] tables declared in $STATE/namespaces/$NS/schema.json"

# ---------------------------------------------------------------------------
# Credentials are MINTED, never hand-written (AUTH-TOKEN-MINT-001).
#
# This script used to write auth.json itself — which was the whole defect: the
# only way to get a least-privilege principal was to edit the credential store
# by hand. Both tokens now come from supported surfaces:
#
#   1. the bootstrap admin through the CLI (`duckbrain token create`), because
#      no daemon exists yet to authenticate a mint against;
#   2. the read-only reader through the ADMIN-ONLY HTTP surface
#      (`POST /api/admin/tokens`) once the daemon is up — the path a real
#      deployment uses, and a live proof that a minted grant takes effect with
#      no restart.
#
# The tables are declared BEFORE minting on purpose: every --table-grant target
# is validated against the namespace's declared tables, so a typo here fails the
# bootstrap instead of producing a token that 403s at runtime.
# ---------------------------------------------------------------------------
mint_admin() {
  $DAEMON token create \
    --name=taskboard-admin \
    --namespace="$NS" \
    --role=admin \
    --auth-file="$AUTH_FILE" \
    --replace \
    --json
}

ADMIN_KEY="$(mint_admin | json_field token)" || {
  echo "[taskboard] could not mint the admin token" >&2
  exit 1
}
echo "[taskboard] minted admin token taskboard-admin (CLI) -> $AUTH_FILE"

# A namespace's rows reach the change feed when its git commit lands, and the
# default commit debounce is 30s — correct for durability batching, but it makes
# a live demo look broken ("I moved a card and nothing arrived"). The scratch
# daemon therefore batches for 2s. This is the DEMO's config, not a product
# default: production keeps the 30s window.
cat > "$STATE/duckbrain.config.json" <<JSON
{
  "gitBatching": { "maxLines": 100, "maxSeconds": 2, "enabled": true }
}
JSON
export DUCKBRAIN_CONFIG_PATH="$STATE/duckbrain.config.json"

DUCKBRAIN_EMBEDDING_PROVIDER="${DUCKBRAIN_EMBEDDING_PROVIDER:-none}" \
DUCKBRAIN_NAMESPACES_PATH="$STATE/namespaces" \
  node "$REPO/bin/duckbrain.js" http \
    --port "$DAEMON_PORT" --auth=apikey --auth-file="$AUTH_FILE" \
    >"$STATE/daemon.log" 2>&1 &
DAEMON_PID=$!

cleanup() {
  kill "$DAEMON_PID" 2>/dev/null || true
  wait "$DAEMON_PID" 2>/dev/null || true
}
trap cleanup EXIT INT TERM

for _ in $(seq 1 60); do
  if curl -fsS "http://127.0.0.1:$DAEMON_PORT/health" >/dev/null 2>&1; then
    break
  fi
  if ! kill -0 "$DAEMON_PID" 2>/dev/null; then
    echo "[taskboard] daemon exited; see $STATE/daemon.log" >&2
    tail -20 "$STATE/daemon.log" >&2
    exit 1
  fi
  sleep 0.5
done

curl -fsS "http://127.0.0.1:$DAEMON_PORT/health" >/dev/null || {
  echo "[taskboard] daemon did not become healthy on :$DAEMON_PORT" >&2
  tail -20 "$STATE/daemon.log" >&2
  exit 1
}

echo "[taskboard] daemon healthy on :$DAEMON_PORT (ns=$NS, state=$STATE)"

# Headers the daemon needs are passed as files (`curl -H @file`) so a minted
# secret never appears on a command line (visible in `ps` to every local user).
ADMIN_HEADER="$STATE/admin.header"
umask 077
printf 'x-api-key: %s\n' "$ADMIN_KEY" > "$ADMIN_HEADER"

# ---------------------------------------------------------------------------
# The reader is minted over HTTP, as an admin, against the RUNNING daemon.
# `writer` role + read-only table grants is deliberate: its refusals then come
# from the TABLE grant (reason `table_grant`), not from the role — that is the
# denial the demo is about.
# ---------------------------------------------------------------------------
READER_REPLY="$(curl -fsS -X POST "http://127.0.0.1:$DAEMON_PORT/api/admin/tokens" \
  -H @"$ADMIN_HEADER" \
  -H "Content-Type: application/json" \
  -d "{\"name\":\"taskboard-reader\",\"namespaces\":[\"$NS\"],\"roles\":[\"writer\"],\"tableGrants\":{\"boards\":\"read\",\"columns\":\"read\",\"cards\":\"read\"},\"replace\":true}")" || {
  echo "[taskboard] could not mint the reader token over HTTP" >&2
  tail -20 "$STATE/daemon.log" >&2
  exit 1
}
READER_KEY="$(printf '%s' "$READER_REPLY" | json_field token)" || {
  echo "[taskboard] the reader mint reply carried no token" >&2
  exit 1
}
echo "[taskboard] minted reader token taskboard-reader (POST /api/admin/tokens)"

READER_HEADER="$STATE/reader.header"
printf 'x-api-key: %s\n' "$READER_KEY" > "$READER_HEADER"

# The mint is live on the NEXT request — no restart, no reload. Prove the
# read/write split here so the demo's central claim cannot silently rot.
READ_STATUS="$(curl -sS -o /dev/null -w '%{http_code}' \
  -H @"$READER_HEADER" \
  "http://127.0.0.1:$DAEMON_PORT/api/ns/$NS/tables/cards")"
DENIAL_BODY="$(curl -sS -X POST "http://127.0.0.1:$DAEMON_PORT/api/ns/$NS/tables/cards" \
  -H @"$READER_HEADER" \
  -H "Content-Type: application/json" \
  -d '{"id":"demo-denied-card","title":"the reader must not write this"}')"
DENIAL_REASON="$(printf '%s' "$DENIAL_BODY" | node -e '
  let raw = "";
  process.stdin.on("data", (chunk) => (raw += chunk));
  process.stdin.on("end", () => {
    try { process.stdout.write(JSON.parse(raw).reason ?? ""); } catch { process.exit(3); }
  });
')"
if [[ "$READ_STATUS" != "200" || "$DENIAL_REASON" != "table_grant" ]]; then
  echo "[taskboard] grant check FAILED: read=$READ_STATUS write-reason=${DENIAL_REASON:-<none>}" >&2
  echo "[taskboard] write reply: $DENIAL_BODY" >&2
  exit 1
fi
echo "[taskboard] grant check: reader read=$READ_STATUS, write=403 reason=$DENIAL_REASON"

# The demo keys live only in the scratch state dir (mode 600) and in the env of
# the servers below; they are never committed and never written to ~/.duckbrain.
umask 077
cat > "$KEYS_FILE" <<ENV
DUCKBRAIN_ADMIN_KEY=$ADMIN_KEY
DUCKBRAIN_READER_KEY=$READER_KEY
ENV
echo "[taskboard] minted keys -> $KEYS_FILE"

echo "[taskboard] open http://127.0.0.1:$UI_PORT"

DUCKBRAIN_URL="http://127.0.0.1:$DAEMON_PORT" \
DUCKBRAIN_NAMESPACE="$NS" \
DUCKBRAIN_ADMIN_KEY="$ADMIN_KEY" \
DUCKBRAIN_READER_KEY="$READER_KEY" \
TASKBOARD_PORT="$UI_PORT" \
  node "$HERE/serve.mjs"
