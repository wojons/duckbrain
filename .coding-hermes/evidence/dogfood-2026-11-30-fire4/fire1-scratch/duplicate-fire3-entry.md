2026-11-30c — DUPLICATE FIRE tick `duckbrain-dogfood-2026-11-30-00-00-45` — records-only, no re-walk, no new rows.

This is the third inbound dispatch for the same tick. Gateway census found three inbound timestamps for the same API chat: 2026-11-29 19:00:50, 19:29:14, and 19:49:06. The first delivery landed at `d527a01d`; the second records-only delivery landed at `3017b5f9`. This fire did not rerun the product, performance, or install workflow and minted no board id.

Remote closeout was re-verified at `origin/main` with local parity `0 0`; HEAD and origin/main are both `3017b5f9e6903146bb357240cc895985e315c9ab`. The committed board contains `DOGFOOD-036` and `DOGFOOD-037` exactly once, each with one paired `task_created` event (`8834`, `8835`), and zero duplicate task ids. The product allowlist `src bin dist package.json README.md docs skills` has no changed paths from the measured first-run tree `3af6fb10d6e11e9333b43ee3a7d597bccd6f6fd3` through the current remote tip; intervening commits are records-only.

Install leg remains explicitly `SKIPPED-install-bunker`, inherited from the same-tick primary evidence rather than silently passed: `bunker-las-03` is currently reachable with no agents listed, but the recorded launch failed before product cells at spawn keygen with `ssh-keygen failed ... Unable to save public key to /tmp/bunker-key-753a7778.pub: No space left on device`. No agent from this tick remains. The fresh host census also shows bunker-las-02 at 95% disk, so no replacement battery was launched during this duplicate fire. This is not a product install failure and is not a new skip finding; `DOGFOOD-036` owns the open proof gap.

Performance was not re-measured. The product surface is byte-identical to the measured tree, and the earlier warm/cold search timings plus `perf=no-new-row` remain the applicable evidence for this unchanged surface. No new PERF row was filed.

DuckBrain record for this fire was written and read back in namespace `dogfood`: key `/dogfood/duckbrain/ticks/duckbrain-dogfood-2026-11-30-00-00-45/fire3`, id `dec1541d-c6dd-46fb-890c-2124d3f12b1e`, attributes `fire=3`, `dispatches=3`, `rows_filed=0`, `head=3017b5f9e6903146bb357240cc895985e315c9ab`. No foreman wake was performed.

Writes made by this delivery: this records-only log entry. No board row, product file, scheduler state, config, visibility, permission, or credential change.

ch:trace tick=duckbrain-dogfood-2026-11-30-00-00-45 fire=3 mode=duplicate-record-only target=3017b5f9e6903146bb357240cc895985e315c9ab rows_filed=0 memory=/dogfood/duckbrain/ticks/duckbrain-dogfood-2026-11-30-00-00-45/fire3 install=SKIPPED-install-bunker:keygen-no-space product-delta=none perf=no-remeasure
