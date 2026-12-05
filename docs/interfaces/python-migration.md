# Python-only migration and verification

Authorized by the user on 5 December 2026: resolve the repository audit findings and use Python algorithms, with TypeScript reserved for UI. This supersedes the historical language boundaries in the division plan.

## Closed findings

- Fuel-state certificate reconstruction clamps the real purchase to continuous tank space. The former three-lap Grand Prix false-DNF case is a permanent regression; all four supplied circuits are checked for two/three laps with interactive fueling and seeded hazards.
- Explorer, all Lab workspaces, advice, generator, race engine, championship sorts/top-k and five experiment studies call the same Python modules. The TypeScript engine/algorithms were removed from active source.
- `EventQueue` is shared between live events and Lab/experiments. Cancellation is lazy, expired/cancelled entries are skipped, IDs cannot be reused, and effect targets/required fields are validated before insertion.
- DFS ignores the incoming undirected reverse arc per edge, including mixed graphs. Backend analysis includes weak components, non-mandatory dead ends and bounded simple alternatives.
- Numeric racer IDs use numeric final tie-breaking in every sorting/top-k method.
- The playable generator calls the shared Prim and role/obstacle backtracking functions. Obstacles have spacing and bridge-safety pruning; generated directed circuits are validated and retried at most ten times.
- Public track copies are generated from canonical inputs before builds and checked by tests.
- Current README, architecture, experiment documentation and technical report describe Python. Prior iteration/contribution notes are labelled historical.

## Test migration

The old synchronous TypeScript algorithm, engine and historical UI contracts cannot verify the new backend. Their implementations/tests were preserved as ignored historical migration evidence, not compiled or used as a fallback. Equivalent algorithm/gameplay requirements now live in `python/tests/test_algorithms.py`, `test_races.py`, `test_refueling_choices.py` and `test_application.py`.

The Python tests include independent Bellman-Ford routing, exhaustive knapsack subsets, total-order sorting/top-k oracles, heap families, mixed-graph DFS, obstacle generation, live cancellations/invalid targets, complete races and exact-once season scoring/stale-grid invalidation. Seeded/subtest families exercise many cases per test group; old/new top-level test counts are not directly comparable.

Vitest now checks UI, transport, rendering, trace validation, asynchronous controls, late-response handling and exports. Tests start isolated real Python HTTP services. Only genuine transport-failure/latency scenarios are mocked. Recorded Python snapshots isolate visual/audio playback tests without implementing physics in TypeScript.

## Final acceptance commands

Run typecheck, lint, full Vitest suite, all Python tests, all fourteen Lab HTTP checks, the multi-circuit race/season HTTP check, canonical asset check, full-size five-study experiments and production build. Record fresh machine-readable results before regenerating the PDF and final audit. Browser smoke tests exercise five screens and the paused refueling interaction. Coursework upload, viva/attendance and external asset permission remain human responsibilities. The old ZIP is outside this task.
