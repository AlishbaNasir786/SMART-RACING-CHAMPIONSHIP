# Python exploration contract

`python/racing/exploration.py` implements shared BFS/DFS, weak components, dead-end analysis and bounded alternatives for the Explorer, Algorithm Workbench, validation and experiments.

BFS minimizes edge count, not weighted distance/time. DFS uses explicit stack frames and per-edge reversal semantics: returning along the same undirected arrival road is not a cycle, even in a mixed graph. Components are weak components for directed/mixed graphs. A dead end is a reachable non-mandatory vertex unable to reach the selected finish without reversing its arrival edge. Start/Finish/mandatory checkpoints are excluded.

Alternatives are simple source-to-target paths with at least one edge differing from the supplied main path. The Explorer limits enumeration to four alternatives, fourteen edges and 2,000 expansions; the workbench/backend analysis defaults to four routes, at most V?1 edges and 50,000 expansions. A truncation flag is returned. Ordinary traversal is O(V+E), components O(V+E), dead-end analysis O(V(V+E)); simple-path enumeration is exponential in general and is bounded explicitly.

Python trace snapshots include frontier/visited IDs, parent edges and counters. TypeScript renders responses and discards stale requests when endpoints/track change; it never traverses the graph itself.
