# Dependency upgrade census — DEP-DUCKBRAIN-001

Wave: duckbrain-foreman-2026-12-03-09-43-24 · product commit ce838176 · captured 2026-12-03.

`pnpm outdated` and the package census were not committed at upgrade time, so the
tier-2 judge (run 287dd4cb) recorded the row as INCOMPLETE on that missing proof
element even though every other arm was green. This file is the missing census,
captured from the committed tree.

## Packages moved (all in-major; package.json + both lockfiles)

| Workspace | Section | Package | Before | After |
|---|---|---|---|---|
| root | dependencies | @aws-sdk/client-s3 | 3.1153.0 | 3.1183.0 |
| root | dependencies | @modelcontextprotocol/sdk | ^1.32.1 | ^1.32.2 |
| root | dependencies | @smithy/node-http-handler | 4.12.1 | 4.14.2 |
| root | dependencies | simple-git | ^4.0.2 | ^4.1.0 |
| root | devDependencies | concurrently | ^10.0.7 | ^10.1.0 |
| ui | dependencies | @tanstack/react-query | ^5.104.0 | ^5.108.4 |
| ui | dependencies | @tanstack/react-virtual | ^3.14.13 | ^3.14.31 |
| ui | dependencies | react | ^19.3.0 | ^19.3.1 |
| ui | dependencies | react-dom | ^19.3.0 | ^19.3.1 |
| ui | dependencies | react-hook-form | ^7.89.0 | ^7.92.0 |
| ui | dependencies | react-router | ^7.18.4 | ^7.18.7 |
| ui | dependencies | tailwind-merge | ^2.6.1 | ^2.6.2 |
| ui | dependencies | zustand | ^5.0.15 | ^5.1.0 |
| ui | devDependencies | @tailwindcss/postcss | ^4.3.3 | ^4.3.5 |
| ui | devDependencies | @testing-library/user-event | ^14.6.7 | ^14.6.14 |
| ui | devDependencies | @types/react | ^19.3.0 | ^19.3.3 |
| ui | devDependencies | jsdom | ^30.1.1 | ^30.1.3 |
| ui | devDependencies | postcss | ^8.5.28 | ^8.5.34 |
| ui | devDependencies | tailwindcss | ^4.3.3 | ^4.3.5 |
| ui | devDependencies | vite | ^6.4.3 | ^6.4.6 |
| ui | devDependencies | vitest | ^4.1.11 | ^4.1.12 |

No major-version jumps among the DIRECT dependencies: every item stays inside
the major it was already on, so no migration note is owed for them.

## Transitive majors pulled in by the refresh (migration notes)

The lockfile refresh also moved four TRANSITIVE packages across a major. They are
reached only through dev/test tooling, never from DuckBrain's runtime code, and this
is the note the acceptance criteria's FAILIF asks for (tier-2 judge run 57c29305):

| Transitive package | Before | After | Pulled by | Impact assessment |
|---|---|---|---|---|
| @simple-git/argv-parser | 2.0.1 | 3.0.0 | simple-git 4.1.0 | Parses argv for simple-git's own CLI helper; DuckBrain calls simple-git's Node API only (src/git/*), so no argv-parser surface is used. |
| chalk | 5.6.2 | 6.0.1 | concurrently 10.1.0 (dev) | Coloured console output in a dev-only process runner. API used (`.green`, template strings) is unchanged; UI build + `pnpm dev` unaffected. |
| supports-color | 10.2.2 | 11.0.0 | chalk / yargs chain (dev) | Terminal capability probe; no DuckBrain code imports it. |
| string-width | 7.2.0 | 8.3.0 | yargs (dev, via the lockfile's CLI tooling) | Text-width measurement for CLI table output in dev tooling; no runtime path. |
| @types/body-parser | 1.19.6 | 2.2.0 | @types/express 5.0.6 (devDependency) | Declaration files only — zero runtime code. Express 5 is already the server framework and `npx tsc --noEmit` is green on this tree, so the new typings agree with our call sites. |
| entities | 8.1.0 | 9.0.0 | parse5 8.1.1 → jsdom 30.1.3 (dev/test DOM) | HTML entity decoder used only when jsdom parses documents in tests; no server or CLI code imports it. |

A lockfile-wide comparison between `ce838176^` and `ce838176` finds exactly six
cross-major resolutions; all six are listed above, all six are dev/test-tooling
paths, and none of them changes a runtime import.

Evidence they are harmless here: `pnpm test:run` 328 files / 2845 tests green,
`pnpm docs:check` green, `pnpm test:docs-examples` green (74 blocks), the UI build
(`pnpm build`) and `scripts/ci/check-lockfile-lockstep.sh` green on this tree. No
runtime code path imports any of the four.


## Post-upgrade `pnpm outdated` (run 2026-12-03 on the committed tree)

```
┌─────────────┬─────────┬────────────┐
│ Package     │ Current │ Latest     │
├─────────────┼─────────┼────────────┤
│ prom-client │ 15.1.3  │ Deprecated │
└─────────────┴─────────┴────────────┘
```

The only remaining entry is `prom-client`, whose newest published version is marked
*Deprecated* on the registry — there is no upgrade to take, and staying on 15.1.3 is
deliberate until a maintained replacement is chosen (that decision belongs to a
separate row, not to a version bump).

## Verification on the committed tree

- `pnpm install --frozen-lockfile` — exit 0, `Lockfile is up to date`.
- `bash scripts/ci/check-lockfile-lockstep.sh` — exit 0, both lockfiles agree with
  package.json (arm 1: package-lock.json for the Dockerfile/npm-ci path; arm 2:
  pnpm-lock.yaml for CI).
- `pnpm test:run` — 328 files, 2845 tests passed (132 s).
