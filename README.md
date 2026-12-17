# `turbo watch`: git-ignored writes cause full rescans and delay task restarts (macOS)

A persistent, interruptible `dev` task writes 10,000 files to its git-ignored `dist/` when it starts, like a dev build does. After an edit to a tracked file, `turbo watch dev` takes many seconds to restart the task and prints:

```
file event error: NotifyError { error: Error { kind: Generic("file watching backend requires a full rescan"), paths: [] }, invalidation: true }
```

## Run it

Needs macOS and Node.js 22 or later. Takes about 10 minutes.

```sh
npm install
npm run repro
```

`scripts/repro.mjs` copies this repo to a temporary folder, adds 120 packages with 50 tracked files each, creates a linked git worktree, then edits `apps/app-a/src/index.js` twice per trial and times each restart.

A shorter run:

```sh
TURBO=2.11.17-canary.2 FILES=10000 TRIALS=1 npm run repro
```

Options (environment variables): `TURBO` (versions), `FILES` (ignored files per start), `CHECKOUTS` (`main,linked`), `TRIALS`, `PACKAGES`.

## Results

macOS 27.2.1, Apple silicon, 12 cores, Node.js 26.13.0. Three trials each.

| turbo | checkout | ignored files | restart after 1st edit | after 2nd edit | "full rescan" lines |
| --- | --- | --- | --- | --- | --- |
| 2.10.5 | main | 0 | 0.3 s | 0.3 s | 0 |
| 2.10.5 | linked worktree | 0 | 0.3–0.4 s | 0.3–0.4 s | 0 |
| 2.10.5 | main | 10,000 | 1.7–1.8 s (*) | 1.8–2.7 s (*) | 0 |
| 2.10.5 | linked worktree | 10,000 | 1.5–1.7 s | 1.5–1.6 s | 0 |
| 2.11.17-canary.2 | main | 0 | 0.4 s | 0.4–0.5 s | 0 |
| 2.11.17-canary.2 | linked worktree | 0 | 0.4–0.5 s | 0.4–0.5 s | 0 |
| 2.11.17-canary.2 | main | 10,000 | 2.9–3.2 s | **6.5–8.1 s** | 50–54 |
| 2.11.17-canary.2 | linked worktree | 10,000 | 3.1–3.2 s | **26.6–36.6 s** | 160–216 |

(*) Two trials: in the third, turbo 2.10.5 exited by itself. 2.10.5 is fast but not fully reliable: in a separate run of 8 trials, 3 of 16 edits did not restart the task within 60 s. The canary picked up every edit, only late.

The first version with the problem is `2.10.6-canary.5`; `2.10.6-canary.4` prints no rescan lines.
