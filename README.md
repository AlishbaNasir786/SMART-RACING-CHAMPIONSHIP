# Smart Racing Championship

A 2D strategic racing game: three official championship circuits, Route Divide, generated Quick Race circuits, route exploration, resource advice, live racing, algorithm visualization, and championship sorting/top-k.

**All game logic and algorithms run in Python. TypeScript/React is the UI and HTTP client.** There is no frontend algorithm fallback. See [architecture](docs/architecture.md), [Python services](python/README.md), and [migration/verification](docs/interfaces/python-migration.md).

## Run

Requirements: Python 3.10+ (standard library only), Node 22.12+, npm, and a modern browser.

```sh
npm ci
npm run dev
```

This starts the Python service and Vite together. Open the displayed Vite URL. On PowerShell use `npm.cmd` if script execution policy blocks `npm.ps1`. Restart the command after changing Python code. If an older service occupies port 8765, the command starts a fresh backend on a free port and points Vite at it automatically.

Choose Quick Race or Championship, choose a car and circuit/settings, select a feasible resource plan, then Prepare race and Start race. Driving follows legal graph edges automatically; the player chooses the route preset and service plan, times nitro, and accepts/skips fuel stops. The whole race pauses at an available station while the player decides. Purchases add up to 40 units without exceeding 100 and cost two race seconds. Opponents refuel below 25%.

Algorithm Lab and all specialized workspaces use the same Python functions as the game. There is no runtime selector. The Explorer's exploratory paths can skip checkpoints; race planning always preserves mandatory order. The dashboard animates Python sorting operations from reverse ranking order.

## Verification and build

```sh
npm run typecheck
npm run lint
npm test -- --maxWorkers=2
npm run python:test
npm run python:lab-check
npm run python:race-check
npm run assets:check
npm run build
```

Run `npm run verify:final` to reproduce the complete verification, five measured Python studies and technical report (report authoring additionally requires ReportLab and Matplotlib).

UI tests start isolated real Python servers. Backend tests cover graph/routing/resources/events/generation/ranking, full races, and the audit regressions. The previous TypeScript simulation and algorithm tests were migrated to Python; recorded Python snapshots remain only as UI playback fixtures. Build regenerates bootstrap data and public track exports from the canonical inputs.

For production preview run `npm run python:serve` and `npm run preview`. A static deployment must proxy `/python-api/*` to the Python service. Backend race sessions and season state are held in memory; restarting Python clears them. UI results are held in tab memory and can be exported.

## Experiments

```sh
npm run experiments -- --experiment all
```

All five studies call the real Python implementations with two warm-ups and five measured runs by default. Raw JSON/CSV, summaries and reports are saved to ignored `experiments/results`. Import a study JSON into Algorithm Lab > Experiment results for charts. Reproducibility and methodology: [docs/experiments.md](docs/experiments.md).

## Assets and attribution

Required images/audio are bundled; see `public/audio/CREDITS.txt` and `public/cars/CREDITS.md`. Optional Sketchfab 3D garage models require network access; the game remains functional when those are unavailable. React, Vite, Tailwind, Framer Motion and Recharts provide UI infrastructure; no algorithm libraries are used. AI assistance is disclosed in the technical report. `Project.pdf` is the assignment source; `DAA Project division.docx` records the original ownership plan. The final implementation language changed to Python at the user's request on 5 December 2026.
