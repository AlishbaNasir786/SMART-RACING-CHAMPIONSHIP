# Python algorithm experiment

This branch adds hand-written Python versions of all 14 Algorithm Workbench entries. It uses only the Python standard library; no pip packages are required. Use Python 3.10 or newer (`python --version`), alongside the existing Node/npm installation.

The browser race, championship and existing experiment runners remain on TypeScript. **This is an optional Python workbench backend, not a migration of the live race engine.** The Python HTTP service, JSON-lines worker, Python tests and comparison runner all call the same pure functions in `python/racing`. A live Python race would additionally need a Python simulation/session boundary; HTTP requests cannot replace synchronous per-frame engine calls directly.

## Run it in the app

From the repository root, start these in two terminals:

```sh
npm run python:serve
```

```sh
npm run dev
```

Open the Vite URL, choose Algorithm Lab → Algorithm workbench, set **Algorithm runtime** to **Python experiment**, and run an algorithm. The existing circuit/input selectors, step playback, counters and trace export work with Python responses. TypeScript remains the default. Python errors are shown directly; an unavailable server does not silently run TypeScript instead.

The Python service listens on `127.0.0.1:8765`. Vite forwards `/python-api/*` to it, so browser requests stay on the app's origin. The experimental backend is available through the development server; a deployed/static build needs an explicit backend proxy before Python mode can work there. Neither the Python core nor the HTTP handler imports React or the TypeScript core.

## Read the code

The code uses descriptive variable names, one statement per line and short comments
at the main decisions. The algorithm steps are written directly with lists,
dictionaries, loops and the shared heap.

Suggested reading order:

1. `racing/common.py`: input checks, operation counters and saved trace snapshots.
2. `racing/structures.py`: the min-heap and event ordering rules.
3. `racing/exploration.py`: separate BFS and DFS functions, then path reconstruction.
4. `racing/routing.py`: route priority, safe A* estimates, search and checkpoint legs.
5. `racing/resources.py`: resource validation, the DP table and the greedy baseline.
6. `racing/ranking.py`: the five ranking rules, three sorts and top-k selection.
7. `racing/generation.py`: Prim's tree and the try/search/undo backtracking steps.
8. `racing/api.py` and `racing/__main__.py`: request dispatch and HTTP/CLI transport.

The browser bridge in `src/ui/adapters/python-lab.ts` follows the same sequence:
prepare the request, call Python, validate the reply, then build playback steps.
`experiments/python-parity.ts` groups comparisons by algorithm family;
`experiments/python-lab-check.ts` checks the real HTTP service and all Lab adapters.

## Verify

```sh
npm run python:test
npm run python:compare
npm run python:lab-check
```

- The 20 Python unit tests cover route optimality, closure/reverse traversal,
  A*'s zero-heuristic fallback, checkpoint legs, deterministic cycle detection,
  exhaustive subset checks for DP, the greedy counterexample, ranking, heapify,
  event ordering/cancellation, MST connectivity, placement and validation. They
  also check integer-valued JSON costs such as `2.0`, station spacing, bounded
  backtracking and independent trace snapshots.
- The parity runner uses seed `0xdecaf` and compares 524 cases against the existing TypeScript implementations across all four supplied circuits. It covers all 14 algorithms, all routing presets, closed roads, active hazards and edge cases. Route paths/metrics, selected resources, rankings, event order, MST edges and placement roles must match. Floating-point metrics allow a relative tolerance of `1e-9`.
- The Lab check starts a temporary Python HTTP service on a free loopback port, runs all 14 adapters through the real service and existing trace validator, checks HTTP errors, then stops the helper. It does not require another server to be running.

These are correctness comparisons, not a performance benchmark. Python process startup, JSON serialization and HTTP latency are not comparable to the TypeScript core's algorithm runtime. Counter definitions describe actual work in each implementation; counts need not be identical across languages. A deployment decision needs separately measured algorithm and transport costs.

## Supported algorithms

| IDs | Implementation |
| --- | --- |
| `bfs`, `dfs` | Adjacency-list queue BFS and iterative colour DFS; BFS minimizes edge count. |
| `dijkstra`, `astar` | Shared hand-written comparator heap, insertion-order tie breaks, normalized scalar costs, optional active effects and ordered checkpoint legs. |
| `knapsack`, `greedy` | Full 0/1 DP table with reconstruction; ratio-greedy with hand-written stable ordering and zero-cost handling. |
| `merge-sort`, `quick-sort`, `heap-sort` | Stable bottom-up merge sort, iterative three-way middle-pivot quicksort, in-place max-heap sort. |
| `top-k` | Size-k heap with the worst selected entry at its root; final output uses the championship comparator. |
| `min-heap`, `event-queue` | Insert/heapify and extraction; lazy cancellation ordered by `(time, priority, insertionSequence)`. |
| `mst`, `backtracking` | Prim over the undirected candidate projection and deterministic role placement with station-spacing pruning. |

The Python `NORMALIZATION` and `PRESETS` mirror the frozen TypeScript configuration. `python:compare` asserts equality with `src/core/config.ts` before comparing results, so configuration drift fails loudly. No shared TypeScript interface/configuration values were changed.

Exploration uses the map's input adjacency order, matching the UI exploration adapter; weighted routing uses edge-ID order. A* uses the same minimum-cost-per-distance lower bound and falls back to zero when geometric bounds fail. Route `time` and `fuelNeeded` follow the existing TypeScript route-result convention: stored edge state, including a stored speed cap, while additional effect overlays change the optimized scalar cost. Missing/invalid endpoints and malformed inputs are API validation errors; a valid unreachable route returns `result: null`.

Prim treats candidates as undirected, matching the current TypeScript MST; this does not certify a playable circuit. Backtracking mirrors the current role-placement search, not complete track generation/validation. Its search is bounded to 50 vertices and at most 50,000 assignments by default; exceeding the assignment limit is reported as an error, not a proof of infeasibility. DFS's `hasCycle` describes the reachable component, not all components. The event queue port provides ordering/cancellation; the full in-race effect processor is still TypeScript.

## Direct interface

`GET /health` reports runtime/schema, supported algorithms and configuration. `POST /run` accepts an object or a batch of requests and returns:

```json
{"algorithm":"min-heap","runtime":"python","result":{"extracted":[1,3,8],"construction":"insert"},"counters":{},"trace":[],"traceTruncated":false}
```

The example omits counter values for brevity; real responses contain nonnegative cumulative counters. For example, send:

```json
{"algorithm":"min-heap","values":[8,1,3],"trace":true}
```

Graph requests use the existing `vertices` and `edges` JSON schema, plus `source`, `target`, `preset`, optional `blockedEdges` and `effects`. For ordered routing, provide `checkpoints` and use `target` for the final destination. Ranking requests use `values` and `mode: "championship"`; numeric arrays use the default numeric mode. Resource requests use `items` and an integer `budget`. Event requests use `events` containing `id`, `time`, `priority` and optional `cancel`.

For subprocess integrations, `python -m python.racing stdio` reads one request/batch per JSON line and writes one response per line, with no log text on stdout. Malformed requests produce an `error` object and a nonzero worker exit status.

Requests are bounded to 2 MB; graphs to 2,000 vertices/12,000 edges; resource tables to two million cells. Traces are optional, default to at most 2,000 snapshots and have a hard 5,000-snapshot limit. The browser adapter requests 1,500 snapshots and preserves `traceTruncated`; recording stops when the limit is reached, while the algorithm continues computing its full result. Existing browser trace size/input limits also apply. Generated outputs belong under the ignored `experiments/results` directory.
