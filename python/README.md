# Python engine, algorithms and application services

Python 3.10+ and its standard library run every algorithm and all game logic. TypeScript provides UI, transport, snapshot mapping and visual playback only. There is no algorithm fallback in the browser.

Run `npm run dev` from the repository root to start both Python and Vite. The standalone backend command is `npm run python:serve` (`python -m python.racing serve`, default `127.0.0.1:8765`). Vite rewrites `/python-api/*` to backend paths; `PYTHON_API_URL` can configure the proxy target. Health schema 2 identifies the migrated application service.

| Endpoint | Purpose |
|---|---|
| GET `/health` | Runtime/schema/algorithm/config metadata |
| POST `/run` | Execute one algorithm or batch through `api.py`; optional bounded operation traces |
| POST `/app` | Bootstrap, Explorer analysis, preset comparison, resource advice, preparation, generation, sorting traces and season reset |
| POST `/race` | Create/start/step/restart/nitro/refuel/cancel-event/state/close for a session |

`/app prepare` validates a feasible selected resource plan and creates an interactive race. All racers and the clock freeze when the player reaches an active fuel station. Resolve with `/race` action `refuel`, current `stationId` and boolean `refuel`. The player may buy above 25% if there is tank space; at most 40 units are added without exceeding 100. A positive purchase costs two race seconds; skip adds none. Opponents retain the below-25% strategy. Buffered wall time is discarded while a decision is pending.

Season state and prepared-grid ownership live in Python. Only matching finished championship sessions score, once; reset invalidates prior grids. Quick Race never scores season points. Seed 42 is the documented default for reproducible road events; direct engine setups can specify another uint32 seed. Service/race state is in-memory and cleared when Python restarts.

Source modules: `exploration.py`, `routing.py`, `resources.py`, `journey.py`, `ranking.py`, `generation.py`, `structures.py`, `engine.py`, `race_events.py`, `application.py`. The game, Lab and `experiments.py` import these same functions. EventQueue is shared by the live scheduler and Lab, with lazy cancellation, retained ID history and independent expiry effects.

Verification: `npm run python:test`, `npm run python:lab-check`, `npm run python:race-check`, and `npm run experiments -- --experiment all`. `assets.py` regenerates UI bootstrap/public track copies; `verify.py` retains backend test results. Recorded JSON race snapshots are display fixtures, never another simulation.
