# Reproducible Python experiments

All five studies now benchmark the **same Python functions** used by gameplay and Algorithm Lab. Node/TypeScript algorithm studies are retired historical evidence and are excluded from builds/checks.

```sh
npm run experiments -- --experiment all
python -m python.racing.experiments --experiment 2 --sizes 16,64,128,256 --seed 20261117 --warmups 2 --runs 5
```

Choose study 1-5 or all. Defaults use two warm-ups and five measured runs. Studies use deterministic LCG datasets. Dataset generation, correctness oracles, rendering and file I/O are excluded from algorithm timings. Public-function allocations, counters and reconstruction are included; graph construction is excluded. Event queue construction is outside insertion/extraction intervals. Hardware, interpreter/platform, seed, input sizes and procedure are recorded per study. Run final timing studies without other heavy verification jobs.

| Study | Inputs | Metrics and correctness |
|---|---|---|
| 1 BFS/DFS | 64/256/1024 vertices; sparse, cyclic, dense and disconnected graphs | Runtime, visited/examined counters, BFS depth certificate, cycle/component checks; ordinary DFS excludes exponential alternative enumeration |
| 2 Dijkstra/A* | 16/64/128/256 vertices; grid, proximity and corridor | Runtime, expansions, relaxations, heap operations and optimal cost equality; no universal expansion advantage claimed |
| 3 DP/greedy | 10/20/50/100 items with varying budgets | Benefit, selected IDs, runtime and DP states; assignment example and two strict team counterexamples; exhaustive subsets on small instances |
| 4 Events | 100/1000/10000 events; mixed times, exact ties and lazy cancellations | Separate insertion/cancellation/extraction times and counters, exact time/priority/sequence oracle; backend tests additionally check effects/expirations |
| 5 Ranking/top-k | 10/50/100/500 records; random, sorted, nearly sorted, reversed and duplicate-heavy | Runtime/comparisons; all three sorts and k=1, bounded 5 and n-1 checked against an independent total-order key |

Each study writes `experiment-N.json`, `.raw.csv`, `.summary.csv` and `.report.md` under `experiments/results`. Reports include objective, environment, inputs, procedure, metrics, measured table, interpretation, limitations and conclusion. Raw CSV/JSON retains all measured runs; summaries report mean, median, population standard deviation and range. Seeds reproduce inputs/counters, not exact timings.

The Lab's Experiment results workspace validates and imports JSON, renders charts/tables and exports evidence. The technical report generator plots the same result files. These generated outputs are ignored by Git; preserve them explicitly for coursework delivery. Old Node timing files must not be presented as measurements of the Python implementation.

Run `npm run verify:final` for the complete static, UI/backend, HTTP, browser, experiment and report checks. The report command additionally requires `python -m pip install reportlab matplotlib`; these are authoring tools, not game dependencies. Fuel capacities, purchase limits, opponent threshold, normalization and presets are authoritative Python values in `python/racing/common.py`.
