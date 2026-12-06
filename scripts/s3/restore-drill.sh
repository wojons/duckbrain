#!/usr/bin/env bash
# S3-RESTORE-DRILL-001: run a restore proof and retain its receipt.
# Example weekly cron (set an absolute checkout path and a real small namespace):
# 0 3 * * 0 cd /path/to/duckbrain && AWS_PROFILE=duckbrain scripts/s3/restore-drill.sh --namespaces "<small-ns>" --with-history
set -euo pipefail

here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
proof="$here/../restore-proof.sh"
results_dir="${HOME}/.duckbrain-ops/restore-drills"
retention=30
namespaces=${RESTORE_PROOF_NAMESPACES:-hermes\ chat-archive}
fault=""
history=0
status=0
dry_run=0
args=()

usage() { printf '%s\n' 'Usage: restore-drill.sh [--namespaces "a b"] [--with-history] [--fault MODE] [--endpoint URL] [--bucket B] [--results-dir DIR] [--retention N] [--status | --dry-run]'; }
while (($#)); do
  case "$1" in
    --namespaces|--fault|--endpoint|--bucket|--results-dir|--retention)
      flag=$1
      if (($# < 2)) || [[ -z $2 || $2 == --* ]]; then printf 'Missing value for %s\n' "$flag" >&2; exit 2; fi
      value=$2; shift 2
      case "$flag" in
        --namespaces) namespaces=$value; args+=("$flag" "$value") ;;
        --fault) fault=$value; args+=("$flag" "$value") ;;
        --endpoint|--bucket) args+=("$flag" "$value") ;;
        --results-dir) results_dir=$value ;;
        --retention) retention=$value ;;
      esac ;;
    --with-history) history=1; args+=("$1"); shift ;;
    --status) status=1; shift ;;
    --dry-run) dry_run=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) printf 'Unknown option: %s\n' "$1" >&2; exit 2 ;;
  esac
done
[[ $retention =~ ^[1-9][0-9]*$ ]] || { echo 'Retention must be a positive integer' >&2; exit 2; }
case "$fault" in ''|corrupt-one|delete-one|delete-history) ;; *) echo 'Invalid fault mode' >&2; exit 2 ;; esac
if [[ $fault == delete-history && $history != 1 ]]; then echo 'delete-history requires --with-history' >&2; exit 2; fi
read -r -a ns_list <<< "$namespaces"
((${#ns_list[@]})) || { echo 'At least one namespace is required' >&2; exit 2; }
if ((status && dry_run)); then echo '--status and --dry-run are mutually exclusive' >&2; exit 2; fi
if ((status)); then exec python3 "$here/restore-drill-receipt.py" status "$results_dir"; fi
if ((dry_run)); then
  printf 'Would run:'; printf ' %q' bash "$proof" "${args[@]}"; printf '\nResults directory: %s\nRetention: %s\n' "$results_dir" "$retention"
  exit 0
fi
mkdir -p "$results_dir"
log=$(mktemp "${TMPDIR:-/tmp}/restore-drill.XXXXXXXX")
trap 'rm -f "$log"' EXIT
rc=0
bash "$proof" "${args[@]}" > "$log" 2>&1 || rc=$?
cat "$log"
python3 "$here/restore-drill-receipt.py" write "$results_dir" "$retention" "$rc" "$history" "$fault" "$namespaces" "$log"
if ((rc == 0)); then exit 0; else exit 1; fi
