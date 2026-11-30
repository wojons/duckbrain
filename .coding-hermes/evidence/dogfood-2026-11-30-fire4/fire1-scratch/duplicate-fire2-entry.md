
## 2026-11-30b — DUPLICATE FIRE tick `duckbrain-dogfood-2026-11-30-00-00-45` — records-only, no re-walk, no new rows.

This is the second inbound dispatch for the same tick (gateway census: 2 lines at 2026-11-29 19:00:50 and 19:29:14, same API chat). The first delivery already landed at `d527a01d`; this fire did not rerun the product or install leg and did not mint an id.

Remote closeout was re-verified at `origin/main` with local parity `0 0`. The committed board contains `DOGFOOD-036` and `DOGFOOD-037` exactly once, both pending, with one paired `task_created` event each (`8834`, `8835`); the committed board has 655 rows and zero duplicate task ids. The prior real-use evidence and the explicit `SKIPPED-install-bunker` keygen/ENOSPC finding remain bound to the unchanged product tree. The scratch evidence bundle remains at `/home/kara/.hermes/cache/scratch/duckbrain-dogfood-20261130-000045/`.

DuckBrain record written and read back in namespace `dogfood` at `/dogfood/duckbrain/ticks/duckbrain-dogfood-2026-11-30-00-00-45/fire2`, id `2aefefa9-fc96-4955-ba74-c376acdcf349`; attributes record `fire=2`, `dispatches=2`, `rows_filed=0`, and `head=d527a01de62b3556e8b60259a48e547e955f5b37`. No foreman wake was performed.

ch:trace tick=duckbrain-dogfood-2026-11-30-00-00-45 fire=2 mode=duplicate-record-only target=d527a01de62b3556e8b60259a48e547e955f5b37 rows_filed=0 memory=/dogfood/duckbrain/ticks/duckbrain-dogfood-2026-11-30-00-00-45/fire2 install=SKIPPED-install-bunker:keygen-no-space
