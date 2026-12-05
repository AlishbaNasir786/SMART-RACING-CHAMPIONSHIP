# Python Algorithm Workbench

Every workbench entry calls `POST /python-api/run`, dispatching through `python/racing/api.py` to the same functions used by gameplay and studies. Fourteen entries cover BFS, DFS, heap, event queue, Dijkstra, A*, knapsack, greedy, three sorts, top-k, Prim and backtracking. TypeScript holds field definitions, validates input/response envelopes, renders snapshots and exports/imports traces; it contains no alternate algorithm implementation or runtime selector.

Trace capture is separate from replay. Replay never reruns an algorithm, and timings exclude rendering. Changing inputs/track invalidates a recording. Cancellation ignores late replies. Graph frames retain frontier/visited state, DP frames show budget rows, heap/sort frames show arrays, event frames show actual queued/fired/cancelled records, and backtracking frames show role assignments and obstacle edge choices. Capture/step/file limits prevent unbounded visual workloads.

The specialized heap/search/event tabs reuse this same workbench/backend. Complete DFS component/dead-end/alternative analysis is also available in the Explorer. Imported traces are labelled supplied recordings; parsing does not authenticate their correctness.
