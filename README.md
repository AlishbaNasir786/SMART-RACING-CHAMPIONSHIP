# Smart Racing Championship

DAA course project by Muhammad Jibran (24I-3134) and Alishba Nasir (24I-3176), section SE-C.

A browser-based strategic racing game with three official circuits, a three-round championship, reproducible generated quick-race circuits, route exploration, resource recommendations and an Algorithm Lab. Live races use the hand-written Python engine and algorithms in `python/racing`. React and TypeScript display Python snapshots and send controls. The Lab can select the same Python algorithms; the TypeScript core remains available for exploration, pre-race recommendations, championship standings, experiments and regression comparisons.

## Install and run

Use Node.js 22.12 or newer, npm and Python 3.10 or newer. From the extracted project directory:

```sh
npm ci
npm run dev:python
```

Open the localhost URL printed by Vite. For the included production build:

```sh
npm run preview -- --host 127.0.0.1
```

To rebuild from source, run `npm run build` first. On PowerShell, use `npm.cmd` if execution policy blocks `npm.ps1`. Python runs locally; no account is required. For preview, also run `npm run python:serve`. A static deployment needs a `/python-api` reverse proxy to the Python service. The game and season are stored in tab memory; export results before closing or reloading the tab.

## Play

The app uses Python for every live race. `npm run dev:python` starts Python and Vite together; alternatively run `npm run python:serve` and `npm run dev` in separate terminals. The race panel shows **Python engine**. If Python is unavailable, preparation reports the error. See [Python runtime](python/README.md) for code and API details. The explicitly labelled driving demo remains a TypeScript fixture.

- Championship follows Grand Prix Raceway, Desert Canyon and City Grid. Continue from the dashboard; the champion appears after round three. Start new championship clears season scores and invalidates old prepared grids. Quick races never score season points.
- On the Championship dashboard, **Live sorting** plays Merge Sort, Quick Sort and Heap Sort on actual season totals in racer registration order. Use Play/Pause, Previous/Next step, the timeline and 0.5×/1×/2× speed. Racer rows move between actual core snapshots; highlights show changed positions and the counter shows comparisons. Practice racers provide a separate example with mixed points and ties. Changing algorithms or receiving new season results resets playback. The animation uses the same TypeScript sorting functions as championship standings and does not change scores.
- Quick Race opens on Route Divide, a city map with branching districts in the North, East, South and West. With the default Balanced preset, A* takes each balanced street, the fixed-route opponent follows the authored main roads, the shortcut strategy uses designated shortcuts, and distance-only Dijkstra takes direct technical roads. Cars split repeatedly throughout each lap and meet at mandatory checkpoints. Their algorithms/strategies are labelled directly. Racing keeps the normal follow-car camera, instruments and minimap; Compare routes opens the map. Presets, fuel planning and closures can change route choices.
- In Quick Race, select an official circuit or generate a circuit from a numeric seed. The same seed reproduces the same track. The generation pipeline uses Prim, extra roads, backtracking and physical validation.
- All supplied circuits, generated circuits and the driving demo use one-way roads. Ordinary routing follows each road's `from` → `to` direction; only emergency turnback on an already-entered road may reverse after a closure. Generated tracks include forward bypasses with spaced fuel services so detours and multi-lap refuelling remain possible. Reprepare an existing race to use the updated road layout.
- Explore a circuit to choose arbitrary endpoints, inspect BFS/DFS, compare four route presets, and test road closures. Explorer edits are analysis changes; race events are owned by the engine.
- Select a DP or Greedy service recommendation, prepare the grid, then press Start race. Resource selections schedule visits to actual service vertices; they do not grant free starting fuel or nitro.
- Cars steer automatically. Click the race view and use N for nitro, Space to pause, C for camera and M for sound, or use the on-screen controls.
- Only the supplied `race.mp3` plays during races; generated car sounds are disabled. It starts from the beginning after GO for each race. It pauses with the race, mute or refueling, stops at the finish, and uses the race Master volume control.
- App music plays the complete original `main.mp3` from start to end and loops across all screens. The header music volume slider adjusts it from 0% to 100%. It starts on launch when allowed by the browser, otherwise on the first click or keypress. Background music fades to silence during racing and returns afterward. Use the header music button to mute/resume it separately from the race recording.
- Fuel capacity is 100; an active station sells up to 40 below 25% fuel, with a two-second stop. All racers use the same rules. Nitro has a capacity of three, boosts speed by 1.5 for four seconds and doubles fuel burn over the boosted portion.
- Main-route and shortcut opponents refuel at the first eligible station along their chosen route; the distance opponent uses the nearest reachable eligible station on its distance route. The shortcut opponent falls back to the stored main loop when a shortcut closes. Fixed detours, actual-fuel forecasting and the common recovery policy are documented in `docs/interfaces/opponent-rules.md`.
- Random closures can affect every strategy. Cars on a newly blocked road brake before the barrier, pause, then turn back to a junction when an alternative route exists. Their actual roads and alternative plans appear beside the event feed. If no route exists they wait, with elapsed time counting toward the 600-second race limit. DNF racers earn zero points.
- Algorithm Lab provides real intermediate traces and counters for every mandatory family. Import experiment JSON under Experiment results for measured tables, charts and raw exports.

The Algorithm Lab opens the Algorithm workbench by default. Use its Circuit selector to choose any available official, demo or generated circuit; the current-track name remains visible. The selection is shared with Track Explorer. Changing circuits clears track-based traces, traversal inputs and event playback. Event simulation uses an isolated copy of the selected circuit and its real road/service IDs, preserving the race graph. The Binary heap workspace remains available as a tree and array inspector.

## Commands

| Command | Purpose |
| --- | --- |
| `npm run dev:python` | Start Python and the browser app together |
| `npm run python:test` | Verify Python algorithms and live race rules |
| `npm run python:race-check` | Check real HTTP races, movement, generated circuits and championship scoring |
| `npm run typecheck` | Check application, tests and experiment types |
| `npm run lint` | ESLint with zero warnings allowed |
| `npm test` | Unit, integration and UI regression suite |
| `npm run build` | Typecheck and generate `dist/` |
| `npm run experiments -- --experiment all` | Reproduce all five measured studies |
| `npm run experiments -- --experiment 2` | Run one study (IDs 1 through 5) |
| `npm run submission:check` | Validate required report, metadata and evidence |
| `python experiments/build-report.py` | Rebuild the report using actual measured evidence; requires ReportLab |
| `python experiments/package-submission.py` | Package source, assets, built game, report and raw evidence |

The final two commands are optional packaging tools; ReportLab is needed only to rebuild the report; Python itself is required for live races. Install ReportLab with `python -m pip install reportlab` if rebuilding the report on another machine.

## Architecture and evidence

`src/core` contains graph modelling, exploration, routing, resource DP/Greedy, event heap/effects, simulation, generation and championship algorithms. `src/adapters` connects it to `src/ui`. Three official input circuits are in `src/data/tracks`; generated circuits are created in memory. Tests live alongside core modules and in `tests/unit`, `tests/integration` and `tests/ui`.

Experiments use deterministic seeds, warm-ups and at least five measured runs. Raw JSON/CSV, summary CSV and per-study reports are written to `experiments/results/`, excluded from Git but explicitly included in the submission ZIP. Resource samples retain selected item IDs; routing samples retain expanded vertices, relaxations and heap operations. Ranking compares k=1, small k and k near n across five input distributions. Allocation/copying inside the public algorithm call is included in timing; input generation, correctness assertions, rendering and file I/O are excluded.

The report is `docs/report/technical-report.pdf`. It describes model assumptions, algorithms, proofs, complexity, integration, tests, actual measurements, limitations and acknowledgements. Source/config and details are covered in `AGENTS.md`, `docs/interfaces/race-setup-and-results.md` and `Project.pdf`.

## Acknowledgements

React, Vite, TypeScript, Tailwind CSS, Framer Motion, Recharts, Vitest and testing utilities are permitted infrastructure; no algorithm library implements the course algorithms. Audio credits and licenses are included under `public/audio`. AI-assisted implementation, review, debugging and report preparation were used and must be disclosed in accordance with course policy. Both team members must review the implementation/report and be able to explain it at the demonstration and viva.
