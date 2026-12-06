#!/usr/bin/env bash
# restore-proof.sh — BACKUP-RESTORE-PROOF-001
#
# Proves the RESTORE half of the durability story end to end, on real data,
# without touching production objects:
#
#   1. copy N real namespaces into a scratch root (source is read-only)
#   2. hash every syncable file (sha256, sorted) — the baseline
#   3. push them to a THROWAWAY S3 prefix (restore-proof/<utc-stamp>/)
#   4. delete the local tree entirely
#   5. pull with `duckbrain s3 sync all pull` into an EMPTY root — the
#      namespace list is enumerated from the REMOTE prefix, so nothing local
#      can help
#   6. prove equivalence: same namespace list, same file count, and the same
#      sha256 for EVERY synced file (not a sample)
#   7. read a known key through a scratch daemon pointed at the restored tree
#   8. measure restore time/size, print the measured RTO plus a LABELLED
#      projection for namespaces too large to exercise in one run
#   9. delete the throwaway prefix (trap — runs even when the proof fails)
#
# FALSIFIER: `--fault corrupt-one` overwrites one remote object with
# same-length garbage before the pull; `--fault delete-one` removes an object.
# Either way the proof MUST exit 1 and name the divergent/missing file — a
# proof whose control still passes is not a proof.
#
# S3-PULL-INTEGRITY-001: with `--fault corrupt-one` the failure must now be
# raised BY THE ENGINE — `pull` exits nonzero and names the object key in its
# own output — not merely discovered afterwards by the sha256 comparison. The
# script asserts that attribution explicitly (step 5) and reports "NEGATIVE
# CONTROL: PASS — the ENGINE refused ..." when it holds.
#
# S3-PULL-COMPLETENESS-001: the same assertion applies to `--fault delete-one`.
# A deleted object produces no download, so before that fix the ENGINE reported
# success and only this script's own file-count/sha256 comparison noticed. The
# pull now compares the published checksum ledger against the remote listing and
# reports the absent path as a `missing` failure (exit nonzero); step 5 asserts
# that attribution for both faults.
#
# S3-DR-HISTORY-001 (`--with-history`): the git-history mode. The scratch
# copy keeps each namespace's .git, bundles its current branch exactly like
# the production push path does, uploads the bundle to a SECOND throwaway
# prefix (restore-proof/<utc-stamp>-git/, wired via the config's
# gitHistoryPrefix — the production current/git layer is never touched), and
# restores with `sync all pull --with-history`. The proof then asserts, per
# namespace, that the restored HEAD sha and commit count EQUAL the source.
# `--fault delete-history` removes the history bundles before the pull and
# the proof must FAIL: the engine refuses loudly, naming the absent prefix
# (exit nonzero) — never a silent history-less restore.
#
# EXIT: 0 = PASS, 1 = FAIL (mismatch / incomplete restore), 2 = usage or
#       precondition error.
#
# USAGE
#   AWS_PROFILE=duckbrain scripts/restore-proof.sh --namespaces "hermes chat-archive"
#   AWS_PROFILE=duckbrain scripts/restore-proof.sh --namespaces hermes --fault corrupt-one
#   AWS_PROFILE=duckbrain scripts/restore-proof.sh --namespaces hermes --with-history
#   AWS_PROFILE=duckbrain scripts/restore-proof.sh --namespaces hermes --with-history --fault delete-history
#
# OPTIONS
#   --namespaces "a b"   namespaces to restore (default: hermes chat-archive)
#   --source-root DIR    namespaces root to copy from (default: $HOME/duckbrain/namespaces)
#   --bucket B           S3 bucket (default: duckbrain)
#   --endpoint URL       S3 endpoint (default: $AWS_ENDPOINT_URL, else Hetzner hel1)
#   --prefix P           remote prefix; MUST start with restore-proof/ (default: restore-proof/<utc>)
#   --work-dir DIR       scratch dir (default: mktemp -d)
#   --port N             scratch daemon port, 28700-28999 (default: random free port)
#   --fault MODE         corrupt-one | delete-one | delete-history — negative control
#                        (delete-history requires --with-history)
#   --with-history       history mode: restore git history with --with-history
#                        and assert restored HEAD sha + commit count == source
#   --keep               keep the work dir AND the remote prefix (debugging only)
set -Eeuo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
HELPER="$REPO_ROOT/scripts/proofs/restore-proof-s3.mjs"

NAMESPACES="${RESTORE_PROOF_NAMESPACES:-hermes chat-archive}"
SOURCE_ROOT="${RESTORE_PROOF_SOURCE_ROOT:-$HOME/duckbrain/namespaces}"
BUCKET="${RESTORE_PROOF_BUCKET:-duckbrain}"
ENDPOINT="${RESTORE_PROOF_ENDPOINT:-${AWS_ENDPOINT_URL:-https://hel1.your-objectstorage.com}}"
REGION="${RESTORE_PROOF_REGION:-${AWS_DEFAULT_REGION:-us-east-1}}"
PREFIX="restore-proof/$(date -u +%Y%m%dT%H%M%SZ)"
WORK_DIR=""
PORT=""
FAULT=""
HISTORY=0
KEEP=0

say()  { printf '[restore-proof] %s\n' "$*"; }
step() { printf '\n[restore-proof] === %s ===\n' "$*"; }
die()  { printf '[restore-proof] FAIL: %s\n' "$*" >&2; exit "${2:-1}"; }

while [ $# -gt 0 ]; do
  case "$1" in
    --namespaces)  NAMESPACES="${2:?}"; shift 2 ;;
    --source-root) SOURCE_ROOT="${2:?}"; shift 2 ;;
    --bucket)      BUCKET="${2:?}"; shift 2 ;;
    --endpoint)    ENDPOINT="${2:?}"; shift 2 ;;
    --prefix)      PREFIX="${2:?}"; shift 2 ;;
    --work-dir)    WORK_DIR="${2:?}"; shift 2 ;;
    --port)        PORT="${2:?}"; shift 2 ;;
    --fault)       FAULT="${2:?}"; shift 2 ;;
    --with-history) HISTORY=1; shift ;;
    --keep)        KEEP=1; shift ;;
    -h|--help)     sed -n '2,71p' "${BASH_SOURCE[0]}"; exit 0 ;;
    *)             die "unknown argument: $1" 2 ;;
  esac
done

PREFIX="${PREFIX%/}"
[ -n "$PREFIX" ] || die "empty --prefix" 2
case "$PREFIX" in
  restore-proof/*) : ;;
  *) die "refusing prefix '$PREFIX' — this proof only writes/deletes under restore-proof/ (production prefixes are off-limits)" 2 ;;
esac
case "$FAULT" in
  ""|corrupt-one|delete-one|delete-history) : ;;
  *) die "--fault must be corrupt-one, delete-one or delete-history" 2 ;;
esac
if [ "$FAULT" = "delete-history" ] && [ "$HISTORY" -ne 1 ]; then
  die "--fault delete-history needs --with-history: without the flag the pull never reads the history layer, so the control could not fire" 2
fi
# S3-DR-HISTORY-001: the history layer is a SECOND throwaway prefix, OUTSIDE
# the data prefix — otherwise `sync all pull` would enumerate it as a
# namespace called "current-git" and try to restore the bundles as data. The
# production current/git layer is never read or written by this proof.
HISTORY_PREFIX=""
if [ "$HISTORY" -eq 1 ]; then
  HISTORY_PREFIX="${PREFIX}-git"
fi

NS_LIST=($NAMESPACES)
[ "${#NS_LIST[@]}" -gt 0 ] || die "no namespaces given" 2

for bin in node sha256sum curl jq rsync; do
  command -v "$bin" >/dev/null || die "missing required tool: $bin" 2
done
[ -d "$SOURCE_ROOT" ] || die "source root not found: $SOURCE_ROOT" 2
for ns in "${NS_LIST[@]}"; do
  [ -d "$SOURCE_ROOT/$ns" ] || die "namespace not found in source root: $SOURCE_ROOT/$ns" 2
done
[ -f "$REPO_ROOT/bin/duckbrain.js" ] || die "bin/duckbrain.js missing (run from a DuckBrain checkout)" 2

if [ -z "$WORK_DIR" ]; then
  WORK_DIR="$(mktemp -d "${TMPDIR:-/tmp}/restore-proof.XXXXXX")"
else
  mkdir -p "$WORK_DIR"
  WORK_DIR="$(cd "$WORK_DIR" && pwd)"
fi

if [ -z "$PORT" ]; then
  for _ in $(seq 1 40); do
    cand=$((28700 + RANDOM % 300))
    if ! (exec 3<>"/dev/tcp/127.0.0.1/$cand") 2>/dev/null; then PORT="$cand"; break; fi
  done
  [ -n "$PORT" ] || die "no free scratch port in 28700-28999" 2
fi

SRC_NS="$WORK_DIR/source/namespaces"
RESTORE_NS="$WORK_DIR/restore/namespaces"
CFG_DIR="$WORK_DIR/config"
CFG="$CFG_DIR/duckbrain.config.json"
LOGS="$WORK_DIR/logs"
mkdir -p "$SRC_NS" "$RESTORE_NS" "$CFG_DIR" "$LOGS"
: > "$WORK_DIR/ns-stats.tsv"
: > "$WORK_DIR/push-times.tsv"

DAEMON_PID=""
cleanup() {
  local rc=$?
  if [ -n "$DAEMON_PID" ] && kill -0 "$DAEMON_PID" 2>/dev/null; then
    kill "$DAEMON_PID" 2>/dev/null || true
    wait "$DAEMON_PID" 2>/dev/null || true
  fi
  if [ "$KEEP" -eq 0 ]; then
    if ! node "$HELPER" delete-prefix --bucket "$BUCKET" --prefix "$PREFIX" >"$LOGS/cleanup.json" 2>"$LOGS/cleanup.err"; then
      printf '[restore-proof] WARNING: prefix cleanup failed — see %s\n' "$LOGS/cleanup.err" >&2
    fi
    if [ -n "$HISTORY_PREFIX" ]; then
      if ! node "$HELPER" delete-prefix --bucket "$BUCKET" --prefix "$HISTORY_PREFIX" >"$LOGS/cleanup-history.json" 2>>"$LOGS/cleanup.err"; then
        printf '[restore-proof] WARNING: history prefix cleanup failed — see %s\n' "$LOGS/cleanup.err" >&2
      fi
    fi
    if [ -s "$LOGS/cleanup.json" ]; then
      printf '[restore-proof] cleanup: %s\n' "$(cat "$LOGS/cleanup.json")"
    fi
    if [ -s "$LOGS/cleanup-history.json" ]; then
      printf '[restore-proof] cleanup(history): %s\n' "$(cat "$LOGS/cleanup-history.json")"
    fi
    case "$WORK_DIR" in
      */restore-proof.*) rm -rf "$WORK_DIR" ;;
      *) printf '[restore-proof] keeping non-temporary work dir %s\n' "$WORK_DIR" ;;
    esac
  else
    printf '[restore-proof] --keep: work dir %s and prefix(es) s3://%s/%s%s retained\n' "$WORK_DIR" "$BUCKET" "$PREFIX" "${HISTORY_PREFIX:+ $HISTORY_PREFIX}"
  fi
  exit $rc
}
trap cleanup EXIT

cli() { ( cd "$REPO_ROOT" && node bin/duckbrain.js "$@" ); }

printf '{"s3": {"enabled": true, "endpoint": "%s", "region": "%s", "bucket": "%s", "prefix": "%s"%s, "forcePathStyle": true}}\n' \
  "$ENDPOINT" "$REGION" "$BUCKET" "$PREFIX" \
  "${HISTORY_PREFIX:+, \"gitHistoryPrefix\": \"$HISTORY_PREFIX\"}" > "$CFG"

export DUCKBRAIN_CONFIG_PATH="$CFG"
export AWS_ENDPOINT_URL="$ENDPOINT"
export AWS_DEFAULT_REGION="$REGION"
# NO DEADLINE OVERRIDE HERE. This proof used to export
# S3_SYNC_NAMESPACE_DEADLINE_S=1800 because the shipped 300s cap aborted
# chat-archive (617 objects) at 570 — the workaround hid the defect it had
# just found (S3-DEADLINE-001). The deadline is now derived from the object
# count and enforced as a no-progress window, so the proof must exercise the
# SHIPPED default: an override set by the operator is passed through, never
# invented by this script.
if [ -n "${S3_SYNC_NAMESPACE_DEADLINE_S:-}" ]; then
  say "NOTE: operator override S3_SYNC_NAMESPACE_DEADLINE_S=${S3_SYNC_NAMESPACE_DEADLINE_S}s (shipped default: work-derived)"
fi

# The same exclusion rules src/s3/sync.ts walkLocal() applies. Keeping them in
# lockstep is what makes "file count" comparable between source and restore.
copy_namespace() { # $1 = ns
  rsync -a \
    --exclude '.git/' --exclude '.s3state/' --exclude '.embeddings/' --exclude 'node_modules/' \
    --exclude '*.db' --exclude '*.parquet' --exclude '*.db.wal' --exclude '*.tmp' --exclude '*.bak' \
    --exclude '.DS_Store' \
    "$SOURCE_ROOT/$1/" "$SRC_NS/$1/"
  # S3-DR-HISTORY-001: history mode also carries the repo itself into the
  # scratch root — the bundle upload and the source HEAD/count assertions both
  # need it. hash_manifest() prunes .git, so the data comparison is unchanged.
  if [ "$HISTORY" -eq 1 ] && [ -d "$SOURCE_ROOT/$1/.git" ]; then
    rsync -a "$SOURCE_ROOT/$1/.git/" "$SRC_NS/$1/.git/"
  fi
}

hash_manifest() { # $1 = root, $2 = out
  ( cd "$1" \
    && find . \( -name .git -o -name .s3state -o -name .embeddings -o -name node_modules \) -prune -o \
         -type f ! -name '*.db' ! -name '*.parquet' ! -name '*.db.wal' ! -name '*.tmp' ! -name '*.bak' ! -name '.DS_Store' -print0 \
    | sort -z | xargs -0 -r sha256sum ) > "$2"
}

dir_list() { ( cd "$1" && find . -mindepth 1 -maxdepth 1 -type d ! -name '.*' -printf '%f\n' | sort ); }

step "plan"
say "source root : $SOURCE_ROOT"
say "namespaces  : ${NS_LIST[*]}"
say "remote      : s3://$BUCKET/$PREFIX  (throwaway — deleted on exit)"
say "work dir    : $WORK_DIR"
say "fault       : ${FAULT:-none}"
say "history mode: $([ "$HISTORY" -eq 1 ] && echo "ON (--with-history; layer prefix ${HISTORY_PREFIX})" || echo off)"
say "sync deadline: ${S3_SYNC_NAMESPACE_DEADLINE_S:-shipped default (work-derived)}s per namespace"

step "1/8 copy the real namespaces into a scratch root (source is read-only)"
for ns in "${NS_LIST[@]}"; do
  copy_namespace "$ns"
  files=$(find "$SRC_NS/$ns" -type f | wc -l)
  bytes=$(find "$SRC_NS/$ns" -type f -printf '%s\n' | awk '{s+=$1} END {printf "%d", s+0}')
  printf '%s\t%s\t%s\n' "$ns" "$files" "$bytes" >> "$WORK_DIR/ns-stats.tsv"
  say "copied $ns: $files files, $bytes bytes"
done

# S3-DR-HISTORY-001: history.tsv is ns<TAB>ref<TAB>tip<TAB>commit_count<TAB>bundle_path
HISTORY_BUNDLES=0
: > "$WORK_DIR/history.tsv"
if [ "$HISTORY" -eq 1 ]; then
  step "1b/8 git history — bundle every namespace's current branch (S3-DR-HISTORY-001)"
  for ns in "${NS_LIST[@]}"; do
    if [ ! -d "$SRC_NS/$ns/.git" ]; then
      die "history mode needs a git repo in the source of '$ns' ($SOURCE_ROOT/$ns/.git missing) — there is no history to restore" 2
    fi
    REF=$(git -C "$SRC_NS/$ns" rev-parse --symbolic-full-name HEAD)
    if [ "$REF" = "HEAD" ] || [ -z "$REF" ]; then
      die "namespace $ns is on a detached/unnamed HEAD — this proof asserts a named branch tip" 2
    fi
    TIP=$(git -C "$SRC_NS/$ns" rev-parse HEAD)
    COUNT=$(git -C "$SRC_NS/$ns" rev-list --count HEAD)
    BUNDLE="$WORK_DIR/history-$ns.bundle"
    git -C "$SRC_NS/$ns" bundle create "$BUNDLE" "$REF" >/dev/null 2>&1
    printf '%s\t%s\t%s\t%s\t%s\n' "$ns" "$REF" "$TIP" "$COUNT" "$BUNDLE" >> "$WORK_DIR/history.tsv"
    HISTORY_BUNDLES=$((HISTORY_BUNDLES + 1))
    say "bundled $ns: $REF at ${TIP:0:12} ($COUNT commit(s)) -> $(basename "$BUNDLE")"
  done
fi

step "2/8 baseline — sha256 of EVERY syncable file before anything moves"
hash_manifest "$SRC_NS" "$WORK_DIR/baseline.sha256"
BASE_COUNT=$(wc -l < "$WORK_DIR/baseline.sha256")
BASE_BYTES=$(awk -F'\t' '{s+=$3} END {printf "%d", s+0}' "$WORK_DIR/ns-stats.tsv")
say "baseline manifest: $BASE_COUNT files, $BASE_BYTES bytes hashed (sha256sum, sorted by path)"

step "3/8 push to the throwaway prefix (pre-restore remote census must be 0)"
PRE_CENSUS=$(node "$HELPER" census --bucket "$BUCKET" --prefix "$PREFIX")
say "remote before push: $PRE_CENSUS"
[ "$(echo "$PRE_CENSUS" | jq -r .objects)" = "0" ] || die "prefix $PREFIX is not empty — refusing to test against stale objects"
PUSH_START=$(date +%s)
for ns in "${NS_LIST[@]}"; do
  ns_start=$(date +%s)
  DUCKBRAIN_NAMESPACES_PATH="$SRC_NS" cli s3 sync "$ns" push 2>&1 | tee "$LOGS/push-$ns.log"
  ns_s=$(( $(date +%s) - ns_start ))
  printf '%s\t%s\n' "$ns" "$ns_s" >> "$WORK_DIR/push-times.tsv"
  say "pushed $ns in ${ns_s}s"
done
PUSH_TOTAL_S=$(( $(date +%s) - PUSH_START ))
POST_PUSH_CENSUS=$(node "$HELPER" census --bucket "$BUCKET" --prefix "$PREFIX")
say "remote after push: $POST_PUSH_CENSUS"
REMOTE_OBJECTS=$(echo "$POST_PUSH_CENSUS" | jq -r .objects)
# S3-PULL-INTEGRITY-001: every push also publishes one checksum ledger object
# per namespace (<ns>/.s3state/checksums.json) — metadata, never restored as a
# file. Data objects still have to account for every baseline file.
EXPECTED_OBJECTS=$(( BASE_COUNT + ${#NS_LIST[@]} ))
[ "$REMOTE_OBJECTS" = "$EXPECTED_OBJECTS" ] || die "remote holds $REMOTE_OBJECTS objects but $EXPECTED_OBJECTS were expected ($BASE_COUNT data files + ${#NS_LIST[@]} checksum ledgers) — the push is not complete"
say "remote object count == baseline files + one checksum ledger per namespace ($REMOTE_OBJECTS) — PASS"

# S3-DR-HISTORY-001: land the history bundles in their OWN throwaway prefix
# (the config's gitHistoryPrefix). The production current/git layer is never
# touched, and the data-prefix census above cannot see these objects.
if [ "$HISTORY" -eq 1 ]; then
  step "3a/8 upload git-history bundles to s3://$BUCKET/$HISTORY_PREFIX"
  while IFS=$'\t' read -r ns ref tip count bundle; do
    KEY="$HISTORY_PREFIX/$ns/$ref/$tip.bundle"
    node "$HELPER" put-object --bucket "$BUCKET" --key "$KEY" --file "$bundle" >> "$LOGS/history-upload.jsonl"
    say "uploaded s3://$BUCKET/$KEY ($(wc -c < "$bundle") bytes)"
  done < "$WORK_DIR/history.tsv"
  HISTORY_CENSUS=$(node "$HELPER" census --bucket "$BUCKET" --prefix "$HISTORY_PREFIX")
  HISTORY_OBJECTS=$(echo "$HISTORY_CENSUS" | jq -r .objects)
  [ "$HISTORY_OBJECTS" = "$HISTORY_BUNDLES" ] || die "history layer holds $HISTORY_OBJECTS objects but $HISTORY_BUNDLES bundles were uploaded"
  say "history layer census: $HISTORY_OBJECTS bundle(s) — PASS"
fi

if [ -n "$FAULT" ]; then
  step "3b/8 INJECT FAULT ($FAULT) — the negative control"
  if [ "$FAULT" = "delete-history" ]; then
    # S3-DR-HISTORY-001: wipe the history layer — --with-history must then
    # REFUSE loudly (naming the absent prefix) instead of restoring a
    # history-less tree.
    node "$HELPER" delete-prefix --bucket "$BUCKET" --prefix "$HISTORY_PREFIX" | tee "$LOGS/fault.json"
  else
    node "$HELPER" "$FAULT" --bucket "$BUCKET" --prefix "$PREFIX" --ext .jsonl | tee "$LOGS/fault.json"
  fi
  say "fault injected; the restore below MUST now fail loudly"
fi

step "4/8 DELETE the local tree"
rm -rf "$SRC_NS"
[ ! -e "$SRC_NS" ] || die "local tree still present after delete"
say "local source tree removed: $SRC_NS does not exist"

step "5/8 restore with 'sync all pull' into an EMPTY root (namespace list comes from the remote)"
PULL_START=$(date +%s)
# S3-PULL-INTEGRITY-001: the pull's EXIT CODE is a first-class result. Capture
# it (the pipe through tee would otherwise lose it behind `set -e`) so the
# negative control can assert that the ENGINE caught the fault, not that the
# hash comparison below noticed afterwards.
PULL_RC=0
set +e
# S3-DR-HISTORY-001: history mode restores through the same aggregate, with
# the --with-history flag riding the real CLI parse path.
PULL_CMD=(cli s3 sync all pull)
if [ "$HISTORY" -eq 1 ]; then PULL_CMD+=(--with-history); fi
DUCKBRAIN_NAMESPACES_PATH="$RESTORE_NS" "${PULL_CMD[@]}" 2>&1 | tee "$LOGS/pull.log"
PULL_RC=${PIPESTATUS[0]}
set -e
PULL_TOTAL_S=$(( $(date +%s) - PULL_START ))
say "restore wall clock: ${PULL_TOTAL_S}s (engine exit ${PULL_RC})"
grep -E '^\[S3\] pull complete' "$LOGS/pull.log" | sed 's/^/[restore-proof] remote-enumerated: /' || true

ENGINE_CAUGHT_FAULT=0
if [ -n "$FAULT" ]; then
  if [ "$FAULT" = "delete-history" ]; then
    # The engine's refusal message names the absent history-layer prefix —
    # that string is what must appear in the pull log.
    FAULT_KEY="$HISTORY_PREFIX"
  else
    FAULT_KEY=$(jq -r '.corrupted // .deleted // empty' "$LOGS/fault.json" 2>/dev/null || true)
  fi
  # The engine must REJECT the faulted object: nonzero exit AND the key named
  # in its own output. A hash mismatch found by step 6 alone means the engine
  # accepted corrupt bytes — the defect this control exists to catch.
  FAULT_VERB="refused"
  if [ "$FAULT" = "delete-one" ]; then FAULT_VERB="reported as missing from the remote listing"; fi
  if [ "$FAULT" = "delete-history" ]; then FAULT_VERB="refused to restore a history-less tree, naming the absent prefix"; fi
  if [ "$PULL_RC" -ne 0 ] && [ -n "$FAULT_KEY" ] && grep -qF "$FAULT_KEY" "$LOGS/pull.log"; then
    ENGINE_CAUGHT_FAULT=1
    say "NEGATIVE CONTROL: PASS — the ENGINE ${FAULT_VERB} (pull exit ${PULL_RC}) and named $FAULT_KEY in its own output"
    grep -E 'FAILED \((integrity|transfer|missing)\)' "$LOGS/pull.log" | head -3 | sed 's/^/[restore-proof]   engine: /' || true
    if [ "$FAULT" = "delete-history" ]; then
      grep -F "REFUSED" "$LOGS/pull.log" | head -2 | sed 's/^/[restore-proof]   engine: /' || true
    fi
  else
    printf '[restore-proof] NEGATIVE CONTROL DID NOT FIRE AT THE ENGINE: pull exit=%s, faulted key=%s, key named in pull log=%s\n' \
      "$PULL_RC" "${FAULT_KEY:-<unknown>}" "$(grep -qF "${FAULT_KEY:-@@none@@}" "$LOGS/pull.log" && echo yes || echo no)"
    if [ "$FAULT" = "delete-one" ]; then
      printf '[restore-proof] That is the S3-PULL-COMPLETENESS-001 defect: an object the ledger lists was ABSENT from the remote listing and the engine reported success.\n'
    elif [ "$FAULT" = "delete-history" ]; then
      printf '[restore-proof] That is the S3-DR-HISTORY-001 defect: a --with-history restore over an ABSENT history layer completed silently instead of refusing.\n'
    else
      printf '[restore-proof] That is the S3-PULL-INTEGRITY-001 defect: bytes the engine cannot verify were accepted silently.\n'
    fi
  fi
fi

step "6/8 prove equivalence — namespace list, file count, per-file sha256"
FAILURES=0
EXPECTED_NS=$(printf '%s\n' "${NS_LIST[@]}" | sort)
RESTORED_NS=$(dir_list "$RESTORE_NS" || true)
if [ "$EXPECTED_NS" = "$RESTORED_NS" ]; then
  say "namespace list: PASS ($(echo "$RESTORED_NS" | tr '\n' ' '))"
else
  printf '[restore-proof] namespace list MISMATCH\nexpected: %s\nrestored: %s\n' "$EXPECTED_NS" "$RESTORED_NS"
  FAILURES=$((FAILURES + 1))
fi

hash_manifest "$RESTORE_NS" "$WORK_DIR/restored.sha256"
REST_COUNT=$(wc -l < "$WORK_DIR/restored.sha256")
if [ "$REST_COUNT" = "$BASE_COUNT" ]; then
  say "file count: PASS ($REST_COUNT files)"
else
  printf '[restore-proof] file count MISMATCH: baseline=%s restored=%s\n' "$BASE_COUNT" "$REST_COUNT"
  FAILURES=$((FAILURES + 1))
fi

if diff -u "$WORK_DIR/baseline.sha256" "$WORK_DIR/restored.sha256" > "$WORK_DIR/hash-diff.txt"; then
  say "per-file sha256 (ALL $BASE_COUNT files): PASS — no differences"
else
  printf '[restore-proof] per-file sha256 MISMATCH — the restore is NOT byte-identical:\n'
  grep -E '^[-+][^-+]' "$WORK_DIR/hash-diff.txt" | head -20
  MISSING=$(grep -cE '^-[^-]' "$WORK_DIR/hash-diff.txt" || true)
  EXTRA=$(grep -cE '^\+[^+]' "$WORK_DIR/hash-diff.txt" || true)
  printf '[restore-proof] divergent manifest lines: baseline-only=%s restored-only=%s\n' "${MISSING:-0}" "${EXTRA:-0}"
  FAILURES=$((FAILURES + 1))
fi
say "(engine state — namespaces/.s3state manifest, *.db/*.parquet caches — is not part of the comparison; walkLocal() never syncs it)"

# S3-DR-HISTORY-001: restored git history must equal the source, per
# namespace — HEAD sha AND commit count (the AC's `git log --oneline | wc -l`
# equivalence). Runs only in --with-history mode.
if [ "$HISTORY" -eq 1 ]; then
  step "6b/8 prove history — restored HEAD sha + commit count equal the source"
  while IFS=$'\t' read -r ns ref tip count bundle; do
    RNS="$RESTORE_NS/$ns"
    if [ ! -d "$RNS/.git" ]; then
      printf '[restore-proof] history MISMATCH [%s]: no .git after a --with-history restore\n' "$ns"
      FAILURES=$((FAILURES + 1))
      continue
    fi
    R_HEAD=$(git -C "$RNS" rev-parse HEAD)
    R_COUNT=$(git -C "$RNS" rev-list --count HEAD)
    if [ "$R_HEAD" = "$tip" ]; then
      say "HEAD sha   [$ns]: PASS ($R_HEAD)"
    else
      printf '[restore-proof] HEAD sha MISMATCH [%s]: source=%s restored=%s\n' "$ns" "$tip" "$R_HEAD"
      FAILURES=$((FAILURES + 1))
    fi
    if [ "$R_COUNT" = "$count" ]; then
      say "commit count [$ns]: PASS ($R_COUNT)"
    else
      printf '[restore-proof] commit count MISMATCH [%s]: source=%s restored=%s\n' "$ns" "$count" "$R_COUNT"
      FAILURES=$((FAILURES + 1))
    fi
  done < "$WORK_DIR/history.tsv"
fi

step "7/8 read a known key through a scratch daemon on port $PORT"
DAEMON_LOG="$LOGS/daemon.log"
(
  cd "$REPO_ROOT" && \
  DUCKBRAIN_NAMESPACES_PATH="$RESTORE_NS" \
  DUCKBRAIN_DATA_DIR="$WORK_DIR/daemon-data" \
  DUCKBRAIN_EMBEDDING_PROVIDER="openai" \
  DUCKBRAIN_EMBEDDING_API_KEY="" \
  NO_COLOR=1 \
  exec node bin/duckbrain.js http --port "$PORT" --auth=none
) >"$DAEMON_LOG" 2>&1 &
DAEMON_PID=$!

# The scratch daemon runs with NO embedding provider (deliberate: the data
# plane must be provable without a paid API), so /health answers 503
# "degraded". Readiness here means the HTTP surface ANSWERS, not that
# embeddings are up — the read below is the actual proof.
UP=0
CODE="000"
for _ in $(seq 1 60); do
  CODE=$(curl -s -o "$LOGS/health.json" -w '%{http_code}' --max-time 3 "http://127.0.0.1:$PORT/health" || true)
  if [ -n "$CODE" ] && [ "$CODE" != "000" ]; then UP=1; break; fi
  kill -0 "$DAEMON_PID" 2>/dev/null || break
  sleep 1
done
if [ "$UP" = "1" ]; then
  say "health: HTTP $CODE $(head -c 220 "$LOGS/health.json")"
else
  printf '[restore-proof] scratch daemon did not answer on port %s — see %s\n' "$PORT" "$DAEMON_LOG"
  FAILURES=$((FAILURES + 1))
fi

if [ "$UP" = "1" ]; then
  curl -s --max-time 20 "http://127.0.0.1:$PORT/api/namespaces" > "$LOGS/namespaces.json"
  DAEMON_NS=$(jq -r '[.namespaces[].name] | sort | join(" ")' "$LOGS/namespaces.json")
  say "daemon namespace census: $DAEMON_NS"
  if [ "$(echo "$DAEMON_NS" | tr ' ' '\n' | sort | tr '\n' ' ')" = "$(echo "$EXPECTED_NS" | tr '\n' ' ')" ]; then
    say "daemon namespace list == restored namespaces: PASS"
  else
    printf '[restore-proof] daemon namespace list differs from the restored set: %s\n' "$DAEMON_NS"
  fi

  READ_NS="${NS_LIST[0]}"
  curl -s --max-time 30 "http://127.0.0.1:$PORT/api/memories?namespace=$READ_NS&limit=5" > "$LOGS/list.json"
  KNOWN_KEY=$(jq -r '[.. | objects | select(has("key")) | .key] | first // empty' "$LOGS/list.json")
  if [ -n "$KNOWN_KEY" ]; then
    READ_CODE=$(curl -s -o "$LOGS/key.json" -w '%{http_code}' --max-time 30 \
      "http://127.0.0.1:$PORT/api/memories/key$KNOWN_KEY?namespace=$READ_NS")
    say "known-key read: GET /api/memories/key$KNOWN_KEY?namespace=$READ_NS -> HTTP $READ_CODE"
    if [ "$READ_CODE" = "200" ] && [ "$(jq -r '.key // empty' "$LOGS/key.json")" = "$KNOWN_KEY" ]; then
      say "known-key read: PASS ($(wc -c < "$LOGS/key.json") bytes served from the restored tree)"
    else
      printf '[restore-proof] known-key read FAILED: HTTP %s body=%s\n' "$READ_CODE" "$(head -c 300 "$LOGS/key.json")"
      FAILURES=$((FAILURES + 1))
    fi
  else
    printf '[restore-proof] could not pick a known key from %s (list response: %s)\n' "$READ_NS" "$(head -c 300 "$LOGS/list.json")"
    FAILURES=$((FAILURES + 1))
  fi
fi
if [ -n "$DAEMON_PID" ] && kill -0 "$DAEMON_PID" 2>/dev/null; then
  kill "$DAEMON_PID" 2>/dev/null || true
  wait "$DAEMON_PID" 2>/dev/null || true
fi
DAEMON_PID=""

step "8/8 RTO — measured, plus a LABELLED projection for namespaces too large for one run"
# Per-namespace restore time as the ENGINE reported it (the wall clock above
# also carries CLI startup + remote enumeration).
pull_ms_for() { # $1 = ns → milliseconds, empty when the engine did not report it
  grep -F "[S3] pull $1: " "$LOGS/pull.log" | tail -1 | sed -nE 's/.* in ([0-9]+)ms$/\1/p' || true
}
printf '%-24s %8s %12s %8s %9s %11s\n' namespace files bytes push_s pull_s files_per_s
SLOWEST_NS=""; SLOWEST_FILES=0; SLOWEST_BYTES=0; SLOWEST_MS=0
while IFS=$'\t' read -r ns files bytes; do
  push_s=$(awk -v n="$ns" '$1==n{print $2}' "$WORK_DIR/push-times.tsv" | head -1)
  pull_ms=$(pull_ms_for "$ns")
  case "$pull_ms" in ''|*[!0-9]*) pull_ms=0 ;; esac
  printf '%-24s %8s %12s %8s %9s %11s\n' "$ns" "$files" "$bytes" "${push_s:-?}" \
    "$(awk -v ms="$pull_ms" 'BEGIN{printf "%.1f", ms/1000}')" \
    "$(awk -v f="$files" -v ms="$pull_ms" 'BEGIN{ if (ms>0 && f>0) printf "%.2f", f/(ms/1000); else print "?" }')"
  if [ "$files" -gt "$SLOWEST_FILES" ]; then
    SLOWEST_NS="$ns"; SLOWEST_FILES="$files"; SLOWEST_BYTES="$bytes"; SLOWEST_MS="$pull_ms"
  fi
done < "$WORK_DIR/ns-stats.tsv"
say "MEASURED restore: $BASE_COUNT files, $BASE_BYTES bytes, ${#NS_LIST[@]} namespace(s); wall clock ${PULL_TOTAL_S}s (push ${PUSH_TOTAL_S}s); $FAILURES failing criterion(a)"
if [ "$SLOWEST_MS" -gt 0 ]; then
  say "MEASURED RTO (largest namespace exercised): $SLOWEST_NS — $SLOWEST_BYTES bytes / $SLOWEST_FILES files restored in $(awk -v ms="$SLOWEST_MS" 'BEGIN{printf "%.1f", ms/1000}')s"
fi
PER_OBJ=$(awk -v ms="$SLOWEST_MS" -v f="$SLOWEST_FILES" 'BEGIN{ if (f>0) printf "%.4f", (ms/1000)/f; else printf "0" }')
say "Largest production namespaces under $SOURCE_ROOT (syncable files only):"
PROJ_INPUT=$( cd "$SOURCE_ROOT" \
  && find . \( -name .git -o -name .s3state -o -name .embeddings -o -name node_modules \) -prune -o \
       -type f ! -name '*.db' ! -name '*.parquet' ! -name '*.db.wal' ! -name '*.tmp' ! -name '*.bak' ! -name '.DS_Store' -printf '%s %p\n' \
  | awk '{ n=split($2, a, "/"); ns=a[2]; f[ns]++; b[ns]+=$1 } END { for (k in f) printf "%d %d %s\n", f[k], b[k], k }' \
  | sort -rn | head -3 )
echo "$PROJ_INPUT" | while read -r f b ns; do
  projected=$(awk -v f="$f" -v po="$PER_OBJ" 'BEGIN{ printf "%d", f*po }')
  printf '  PROJECTION (not measured): %-24s %8s files %12s bytes -> ~%ss (~%.1fh) at the measured sequential rate\n' \
    "$ns" "$f" "$b" "$projected" "$(awk -v p="$projected" 'BEGIN{printf "%.1f", p/3600}')"
done
say "projection = files x ${PER_OBJ}s per object (rate measured on the largest namespace above, at S3_SYNC_CONCURRENCY=${S3_SYNC_CONCURRENCY:-8}); per-object latency dominates, so the rate is a function of the pool width"

step "result"
if [ -n "$FAULT" ] && [ "$ENGINE_CAUGHT_FAULT" = "1" ]; then
  say "NEGATIVE CONTROL RESULT: PASS — fault '${FAULT}' was caught AT THE ENGINE (exit ${PULL_RC}, key named, no unproven bytes written)."
  say "Exit 1 is the EXPECTED outcome of a --fault run: the restore is incomplete BY DESIGN, and a proof whose control still passed would be worthless."
  say "The criteria counted above ($FAILURES) describe the resulting gap; the control's job was to make the engine report it, which it did."
  exit 1
fi
if [ "$FAILURES" -eq 0 ]; then
  say "PASS — restore is byte-identical for $BASE_COUNT files across ${#NS_LIST[@]} namespace(s), and a scratch daemon read a known key out of the restored tree."
  exit 0
else
  say "FAIL — $FAILURES criterion/criteria failed. This is the proof doing its job: do not trust a restore until these pass."
  exit 1
fi
