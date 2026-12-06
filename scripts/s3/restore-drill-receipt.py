#!/usr/bin/env python3
"""Receipt storage for restore-drill.sh; no S3 access or proof interpretation here.

Schedule example (replace path and namespace):
0 3 * * 0 cd /path/to/duckbrain && AWS_PROFILE=duckbrain scripts/s3/restore-drill.sh --namespaces "<small-ns>" --with-history

Per-namespace PASS derives from the proof's aggregate PASS. On failure only
explicit engine-reported namespace failures are included. Null RTO means the
engine did not report a duration.
"""
import json
import os
import re
import sys
import tempfile
from datetime import datetime, timezone
from pathlib import Path


def receipts(directory):
    return sorted(Path(directory).glob('restore-drill-*.json'), reverse=True)


def write(directory, retention, rc, history, fault, namespaces, logfile):
    now = datetime.now(timezone.utc)
    # Microseconds avoid overwriting two drills launched during the same second.
    drill_id = now.strftime('%Y%m%dT%H%M%S%fZ')
    output = Path(logfile).read_text(encoding='utf-8', errors='replace')
    ns_list = namespaces.split()
    per_namespace = []
    for ns in ns_list:
        matches = re.findall(r'^\[S3\] pull ' + re.escape(ns) + r': ([^\n]*?) in (\d+)ms\s*$', output, re.MULTILINE)
        rto = int(matches[-1][1]) / 1000 if matches else None
        if int(rc) == 0:
            per_namespace.append({'ns': ns, 'verdict': 'PASS', 'rto_seconds': rto})
        elif matches and re.search(r'\bfailed=[1-9][0-9]*\b', matches[-1][0]):
            per_namespace.append({'ns': ns, 'verdict': 'FAIL', 'rto_seconds': rto,
                                  'error': 'Engine reported ' + matches[-1][0]})
    receipt = {
        'schema_version': 1,
        'drill_id': drill_id,
        'timestamp_utc': now.isoformat().replace('+00:00', 'Z'),
        'namespaces': ns_list,
        'mode': {'with_history': history == '1', 'fault': fault or None},
        'per_namespace': per_namespace,
        'per_namespace_scope': 'aggregate proof PASS' if int(rc) == 0 else 'explicit engine failures only; others not attributable',
        'overall': 'PASS' if int(rc) == 0 else 'FAIL',
        'restore_proof_exit_code': int(rc),
        'output_tail': '\n'.join(output.splitlines()[-30:])[-12000:],
    }
    directory = Path(directory)
    target = directory / f'restore-drill-{drill_id}.json'
    fd, tmp = tempfile.mkstemp(prefix='.receipt-', dir=directory)
    try:
        with os.fdopen(fd, 'w', encoding='utf-8') as stream:
            json.dump(receipt, stream, indent=2, ensure_ascii=False)
            stream.write('\n')
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(tmp, target)
    finally:
        if os.path.exists(tmp):
            os.unlink(tmp)
    # Only remove files carrying our receipt prefix, never unrelated files.
    for old in receipts(directory)[int(retention):]:
        old.unlink()
    print(f'Receipt: {target}')


def status(directory):
    files = receipts(directory)
    if not files:
        print('No restore drill receipts found')
        return
    records = []
    for path in files:
        try:
            record = json.loads(path.read_text(encoding='utf-8'))
            if record['overall'] not in ('PASS', 'FAIL'):
                raise ValueError('invalid result')
            record['_time'] = datetime.fromisoformat(record['timestamp_utc'].replace('Z', '+00:00'))
            if record['_time'].tzinfo is None:
                raise ValueError('timestamp lacks timezone')
            records.append(record)
        except (ValueError, KeyError, TypeError, OSError) as exc:
            raise SystemExit(f'Invalid receipt {path}: {exc}') from exc
    records.sort(key=lambda item: item['_time'], reverse=True)
    last = records[0]
    age = max(0, int((datetime.now(timezone.utc) - last['_time']).total_seconds()))
    streak = 0
    for record in records:
        if record['overall'] != last['overall']:
            break
        streak += 1
    print(f"Last drill age: {age}s\nLast result: {last['overall']}\n{last['overall']} streak: {streak}")


if __name__ == '__main__':
    if sys.argv[1] == 'status':
        status(sys.argv[2])
    elif sys.argv[1] == 'write':
        write(*sys.argv[2:])
    else:
        raise SystemExit('unknown operation')
