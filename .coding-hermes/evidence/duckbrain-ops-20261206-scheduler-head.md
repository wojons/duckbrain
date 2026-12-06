Tick duckbrain-ops-2026-12-06-01-39-31; row OPS-017; measured published base 85c06955. Host paths below use ~ in place of /home/kara.

`git -C ~/duckbrain/namespaces/scheduler status -sb` (exit 128):
`fatal: bad object HEAD`

`git -C ~/duckbrain/namespaces/scheduler rev-parse HEAD` (exit 0):
`935f082acfd27bcbaefd2b5f98a216c39a166597`

`git -C ~/duckbrain/namespaces/scheduler cat-file -t 935f082acfd27bcbaefd2b5f98a216c39a166597` (exit 128):
`fatal: git cat-file: could not get object info`

`git -C ~/duckbrain/namespaces/scheduler fsck --connectivity-only --no-reflogs` (timeout exit 124 after 30 seconds):
`error: refs/heads/master: invalid sha1 pointer 935f082acfd27bcbaefd2b5f98a216c39a166597`
`error: HEAD: invalid sha1 pointer 935f082acfd27bcbaefd2b5f98a216c39a166597`
Full connectivity is unmeasured because fsck timed out.

`journalctl --user -u duckbrain-http.service --since '-90 min' --no-pager | rg -F -B 2 -A 1 'could not parse HEAD' | tail -n 12` included these journal records (Dec 05, local -05):
`20:35:18 [Git] Auto-commit warning for ~/duckbrain/namespaces/scheduler: Command failed: git ... commit -m chore: auto-commit namespace data`
`20:35:18 fatal: could not parse HEAD`
`20:40:17 [Git] Auto-commit warning for ~/duckbrain/namespaces/scheduler: Command failed: git ... commit -m chore: auto-commit namespace data`
`20:40:17 fatal: could not parse HEAD`
`20:50:17 [Git] Auto-commit warning for ~/duckbrain/namespaces/scheduler: Command failed: git ... commit -m chore: auto-commit namespace data`
`20:50:17 fatal: could not parse HEAD`
The ellipses redact repeated configured Git author arguments, not the error or target.

`systemctl --user show duckbrain-http.service -p ActiveState -p MainPID -p ExecMainStartTimestamp` returned `ActiveState=active`, `MainPID=1737933`, `ExecMainStartTimestamp=Tue 2026-12-01 02:02:31 -05`. `curl -sS --max-time 15 -w '\nHTTP %{http_code}\n' http://127.0.0.1:3000/health` returned HTTP 200 and status healthy; it does not test Git history integrity or backup recoverability.

No service restart, namespace write, data repair, reset, cleanup, or remote backup mutation was performed. The missing object and history recovery source require writer-safe investigation and a verified backup before changing the live namespace. No claim of lost records or working backup is made.
