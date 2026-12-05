# Authoritative Python architecture

Updated 5 December 2026. `Project.pdf` is the behavior specification. The original division document describes the historical TypeScript implementation; the user explicitly requested Python algorithms and TypeScript only for UI.

| Layer | Responsibility |
|---|---|
| `python/racing/common.py` | Normalization, weights, validation, operation counters and trace recorder |
| `python/racing/exploration.py` | BFS, DFS, weak components, dead ends and bounded simple alternatives |
| `python/racing/routing.py` | Shared Dijkstra/A* search and admissible heuristic |
| `python/racing/structures.py` | Hand-written generic heap and shared lazy-cancellation event queue |
| `python/racing/resources.py`, `journey.py` | Knapsack, greedy and physically conservative fuel-state search |
| `python/racing/generation.py`, `application.py` | Prim/backtracking, obstacle placement, generation pipeline, validation and resource advice |
| `python/racing/ranking.py` | Common numeric-ID comparator, merge/quick/heap sort and heap top-k |
| `python/racing/engine.py`, `race_events.py` | Deterministic simulation and all six live effects/expiry rules |
| `python/racing/application.py`, `sessions.py`, `__main__.py` | Authoritative application/season/session services and HTTP boundary |
| `src/adapters` | HTTP transport and cached server views; map/snapshot presentation conversion |
| `src/ui`, `src/app` | React controls, asynchronous loading, rendering, cameras/audio, trace playback and exports |
| `src/core/types.ts`, `cars.ts` | Transport interfaces and car presentation metadata, not game algorithms |

The browser does not implement graph traversal, routing, resource optimization, generation, ranking, event scheduling or physics. It requests `/python-api/app` views and `/python-api/run` algorithm traces, and sends controls to `/python-api/race`. Vite forwards these to Python. Cached JSON is an initial display snapshot only; startup requires a current backend response and never uses a local algorithm fallback.

The Python application layer invokes the same functions as the Lab API and experiment runners. All twelve mandatory families have actual game roles. Pure algorithms have no React/DOM/rendering imports. Application I/O and HTTP are kept outside those algorithm modules. Browser ordering of already-ranked presentation rows and animation timelines is UI work.

Race preparation, advice and generation are asynchronous. Responses for obsolete settings/tracks are ignored. A successful season-scoring reply replaces cached backend rankings/traces/top-k and notifies the UI. The server checks round/generation/attempt identity and scores each prepared season grid at most once. A reset invalidates stale grids.

Canonical circuit inputs are in `src/data/tracks`; Python reads them, the asset generator mirrors them into `public/tracks`, and tests verify equality. Track metadata travels with backend snapshots. Settings/presentation metadata is not used to recompute game costs in React.
