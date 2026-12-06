#!/usr/bin/env python3
"""Hermetic wrapper integration tests, using an isolated fake proof script."""
import json
import os
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

S3 = Path(__file__).resolve().parent


class RestoreDrillTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.s3 = self.root / 'scripts' / 's3'
        self.s3.mkdir(parents=True)
        for name in ('restore-drill.sh', 'restore-drill-receipt.py'):
            shutil.copy(S3 / name, self.s3 / name)
        (self.root / 'scripts' / 'restore-proof.sh').write_text(
            '#!/usr/bin/env bash\nprintf "%s\\n" "$@" > "$FAKE_ARGS"\n'
            'echo "[S3] pull small: restored in 1250ms"\n'
            'echo "fake proof result $FAKE_RC"\nexit "$FAKE_RC"\n'
        )
        self.results = self.root / 'receipts'
        self.env = dict(os.environ, FAKE_ARGS=str(self.root / 'args'), FAKE_RC='0')

    def run_drill(self, *args, rc=0):
        env = dict(self.env, FAKE_RC=str(rc))
        return subprocess.run(['bash', str(self.s3 / 'restore-drill.sh'), '--results-dir', str(self.results), *args],
                              env=env, text=True, capture_output=True)

    def load(self):
        return [json.loads(p.read_text()) for p in sorted(self.results.glob('*.json'))]

    def test_success_failure_passthrough_and_status(self):
        result = self.run_drill('--namespaces', 'small other', '--with-history', '--bucket', 'b', '--endpoint', 'https://example.org')
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual((self.root / 'args').read_text().splitlines(),
                         ['--namespaces', 'small other', '--with-history', '--bucket', 'b', '--endpoint', 'https://example.org'])
        first = self.load()[0]
        self.assertEqual(first['overall'], 'PASS')
        self.assertEqual(first['per_namespace'][0]['rto_seconds'], 1.25)
        self.assertIsNone(first['per_namespace'][1]['rto_seconds'])
        failed = self.run_drill('--namespaces', 'small', '--fault', 'corrupt-one', rc=2)
        self.assertEqual(failed.returncode, 1, failed.stderr)
        receipt = self.load()[-1]
        self.assertEqual(receipt['restore_proof_exit_code'], 2)
        self.assertEqual(receipt['overall'], 'FAIL')
        self.assertEqual(receipt['per_namespace'], [])
        self.assertEqual(receipt['mode']['fault'], 'corrupt-one')
        status = self.run_drill('--status')
        self.assertIn('Last result: FAIL', status.stdout)
        self.assertIn('FAIL streak: 1', status.stdout)

    def test_explicit_engine_failure_is_attributed(self):
        (self.root / 'scripts' / 'restore-proof.sh').write_text(
            '#!/usr/bin/env bash\necho "[S3] pull small: downloaded=2 failed=1 in 1594ms"\nexit 1\n'
        )
        result = self.run_drill('--namespaces', 'small other', '--fault', 'corrupt-one')
        self.assertEqual(result.returncode, 1)
        entries = self.load()[0]['per_namespace']
        self.assertEqual(len(entries), 1)
        self.assertEqual(entries[0]['ns'], 'small')
        self.assertEqual(entries[0]['verdict'], 'FAIL')
        self.assertEqual(entries[0]['rto_seconds'], 1.594)
        self.assertIn('failed=1', entries[0]['error'])

    def test_retention_and_dry_run(self):
        dry = self.run_drill('--dry-run', '--namespaces', 'small')
        self.assertEqual(dry.returncode, 0)
        self.assertFalse(self.results.exists())
        self.assertFalse((self.root / 'args').exists())
        self.assertEqual(self.run_drill('--retention', '1').returncode, 0)
        self.assertEqual(self.run_drill('--retention', '1').returncode, 0)
        self.assertEqual(len(self.load()), 1)

    def test_bad_options_fail_without_writes(self):
        for args in (('--retention', '0'), ('--fault', 'oops'), ('--fault', 'delete-history'), ('--bucket',), ('--unknown',)):
            with self.subTest(args=args):
                self.assertEqual(self.run_drill(*args).returncode, 2)
                self.assertFalse(self.results.exists())


if __name__ == '__main__':
    unittest.main()
