# S3-HISTORY-PUSH-STALL-001 root cause

The CLI parses `--with-history` for either direction and forwards it to `syncNamespace`, but its push branch discards the option and invokes the data-only `pushNamespace`. That function excludes `.git` and never publishes history bundles. Wiring an `s3daily` remote therefore does not make `s3 sync ... push` refresh history. The scheduled data-only command must also explicitly opt in to history; this change cannot alter the fenced scheduler or CLI.

The supplied live evidence reports 217 stale, 103 absent and 3 current namespace rows, with stale ages 3.63–120.7 days and hermes 19.24 days. These observations do not independently prove which scheduled process caused each stale bundle.
