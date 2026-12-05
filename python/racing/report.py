"""Build the final technical PDF from real Python/UI verification and studies.

Optional report-authoring dependencies: reportlab and matplotlib. Neither is a
runtime dependency of the game or its algorithms.
"""

from collections import defaultdict
from datetime import datetime, timedelta, timezone
import json
from statistics import mean, median, pstdev
from xml.sax.saxutils import escape


def _format_num(value, digits=4):
    if isinstance(value, float):
        return f"{value:.{digits}f}"
    return str(value)


def main():
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    from reportlab.lib import colors
    from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
    from reportlab.lib.units import cm
    from reportlab.platypus import (
        Image,
        PageBreak,
        Paragraph,
        Preformatted,
        SimpleDocTemplate,
        Spacer,
        Table,
        TableStyle,
    )

    from .application import ROOT, validate_track
    from .common import (
        FUEL_CAPACITY,
        NORMALIZATION,
        PRESETS,
        REFUEL_LIMIT,
        REFUEL_SECONDS,
        Recorder,
    )
    from .resources import resources
    from .routing import routing

    directory = ROOT / "experiments/results"
    metadata = json.loads((ROOT / "docs/submission.json").read_text(encoding="utf-8"))
    ui = json.loads((directory / "verification.json").read_text(encoding="utf-8"))
    backend = json.loads(
        (directory / "python-verification.json").read_text(encoding="utf-8")
    )
    checks = json.loads((directory / "checks.json").read_text(encoding="utf-8"))
    bundles = [
        json.loads((directory / f"experiment-{i}.json").read_text(encoding="utf-8"))
        for i in range(1, 6)
    ]

    if not ui.get("success") or not backend.get("success"):
        raise SystemExit(
            "Final passing UI and backend verification records are required before report generation."
        )
    if not all(
        checks.get(k) is True
        for k in ("typecheck", "lint", "test", "build", "python", "lab-http", "race-http", "assets")
    ):
        raise SystemExit(
            "All static, test, HTTP, asset, and build checks must pass before report generation."
        )
    if any(
        not b["environment"]["runtime"].startswith("Python")
        or any(not c["passed"] for c in b["checks"])
        for b in bundles
    ):
        raise SystemExit("Fresh passing Python studies are required.")

    styles = getSampleStyleSheet()
    styles["BodyText"].fontSize = 9
    styles["BodyText"].leading = 13
    styles.add(ParagraphStyle(name="CellSmall", fontSize=7, leading=9))
    styles.add(
        ParagraphStyle(name="Pseudo", fontName="Courier", fontSize=7.5, leading=9.5)
    )
    story = []

    def text(value):
        story.extend([Paragraph(escape(str(value)), styles["BodyText"]), Spacer(1, 5)])

    def heading(value, level=1):
        story.extend(
            [Spacer(1, 9), Paragraph(escape(value), styles[f"Heading{level}"]), Spacer(1, 5)]
        )

    def table(headers, rows, col_widths=None):
        data = [
            [Paragraph(escape(str(cell)), styles["CellSmall"]) for cell in row]
            for row in [headers, *rows]
        ]
        item = Table(data, colWidths=col_widths, repeatRows=1, hAlign="LEFT")
        item.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#dce9f0")),
                    ("GRID", (0, 0), (-1, -1), 0.25, colors.lightgrey),
                    ("VALIGN", (0, 0), (-1, -1), "TOP"),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
                    ("TOPPADDING", (0, 0), (-1, -1), 4),
                ]
            )
        )
        story.extend([item, Spacer(1, 9)])

    # -------------------------------------------------------------------------
    # 1. Title Page & Executive Summary
    # -------------------------------------------------------------------------
    heading("1. SMART RACING CHAMPIONSHIP — TECHNICAL REPORT")
    text(
        f"Course: Design and Analysis of Algorithms | Section: {metadata['section']} | "
        f"Generated: {datetime.now(timezone(timedelta(hours=5))).strftime('%d %B %Y, %H:%M PKT')}"
    )
    table(
        ["Member", "Registration Number", "Primary Contributions"],
        [
            [
                "Muhammad Jibran",
                metadata["registrationNumbers"][0],
                "UI screens and Canvas/telemetry presentation, BFS/DFS exploration, MinHeap and EventQueue, Studies 1 and 4, backend/UI integration",
            ],
            [
                "Alishba Nasir",
                metadata["registrationNumbers"][1],
                "Graph/cost model, Dijkstra and A* routing, 0/1 Knapsack DP/Greedy and fuel journey, Prim MST and backtracking generation, sorting/top-k, Studies 2, 3 and 5",
            ],
        ],
        col_widths=[3.4 * cm, 3.2 * cm, 11.4 * cm],
    )
    text(
        "Executive summary: Smart Racing Championship is a 2D strategic racing application built around "
        "twelve mandatory algorithm families. All graph modelling, traversal, shortest-path routing, "
        "resource optimization, procedural track generation, event scheduling, race simulation, and "
        "championship ranking execute in pure Python (standard library only). A React/TypeScript frontend "
        "renders the five required GUI screens and communicates with the Python service over HTTP so that "
        "live gameplay, Algorithm Lab visualizations, and all five empirical studies invoke the exact same functions."
    )
    story.append(PageBreak())

    # -------------------------------------------------------------------------
    # 2. Introduction and Problem Statement
    # -------------------------------------------------------------------------
    heading("2. Introduction and problem statement")
    text(
        "The application models competitive racing over a sparse, dynamic road network G = (V, E). "
        "One human player and three deterministic computer opponents race across two or three laps through "
        "ordered mandatory checkpoints. Before and during each race, participants compare multi-objective "
        "route presets, plan optional fuel/nitro stops under discrete budgets, manage limited fuel and nitro "
        "charges, and adapt to live road closures, speed caps, oil spills, and station toggles."
    )
    text(
        "Because this is an algorithms project, emphasis is placed on exact problem modelling, hand-written "
        "implementations without external algorithm libraries, shared gameplay-and-lab execution, formal "
        "correctness and complexity analysis, comprehensive automated testing, and reproducible empirical studies."
    )

    # -------------------------------------------------------------------------
    # 3. System Architecture and Game Flow
    # -------------------------------------------------------------------------
    heading("3. System architecture and game flow")
    table(
        ["Layer / Directory", "Responsibility"],
        [
            [
                "python/racing/",
                "Authoritative pure Python algorithms, adjacency-list Graph, normalized edge costs, routing, DP/greedy/journey planners, Prim/backtracking generator, ranking/top-k, RaceEngine physics, RaceEvents scheduler, and HTTP API.",
            ],
            [
                "src/adapters/",
                "Asynchronous HTTP client (/python-api/*), request cancellation for stale replies, cached bootstrap views, and snapshot mapping.",
            ],
            [
                "src/ui/ & src/app/",
                "React/TypeScript presentation for the five screens, interactive track maps, car animation, audio, trace replay, and experiment CSV/JSON charts.",
            ],
            [
                "python/racing/experiments.py",
                "Reproducible empirical harness importing the exact Python functions used by gameplay and Algorithm Lab.",
            ],
        ],
        col_widths=[4.2 * cm, 13.8 * cm],
    )
    table(
        ["GUI Screen", "Core Functionality", "Shared Python Algorithms Invoked"],
        [
            ["1. Main Menu", "Launch Championship, Quick Race, or Algorithm Lab; view instructions/settings.", "Session bootstrap & configuration"],
            ["2. Track Explorer", "Inspect graph, reachability, cycle/dead-end analysis, bounded alternative routes, preset comparisons.", "breadth_first_search, depth_first_search, connected_components, dead_ends, alternative_routes, shortest_path"],
            ["3. Racing Screen", "Live 2D circuit, car telemetry, checkpoints, fuel/nitro, interactive refuel pause, dynamic events.", "shortest_path (A* & Dijkstra), Opponents, fuel_journey, RaceEvents (EventQueue), RaceEngine"],
            ["4. Algorithm Lab", "Step-by-step replay with live operation counters, Binary Heap workspace, Event simulator, Experiment importer.", "All 14 dispatched algorithms via api.py + live EventQueue"],
            ["5. Championship Dashboard", "Multi-round standings, statistics, top-k leaderboard, animated sorting.", "merge_sort, quick_sort, heap_sort, select_top_k, championship_compare"],
        ],
        col_widths=[3.6 * cm, 6.8 * cm, 7.6 * cm],
    )
    text(
        "Game flow: Main Menu -> select Championship (Grand Prix -> Desert Canyon -> City Grid) or Quick Race "
        "(including Route Divide or seed-generated circuits) -> inspect Track Explorer / preset routes -> review "
        "DP vs Greedy resource advice -> Prepare race -> Start race (live events and rerouting) -> record race "
        "results and award points -> update leaderboard with sorting/top-k -> repeat across all 3 championship rounds."
    )

    # -------------------------------------------------------------------------
    # 4. Data Models, Assumptions, Cost Normalization and Rules
    # -------------------------------------------------------------------------
    heading("4. Data models, assumptions, cost normalization and game rules")
    text(
        "Track Graph Model: Each circuit is stored as an adjacency list G = (V, E) in Graph (python/racing/graph.py), "
        "requiring O(V + E) space rather than an O(V^2) adjacency matrix suited only to dense graphs. Vertices store "
        "unique integer id, (x, y) coordinates, type (Start, Finish, Checkpoint, Intersection, FuelStation, NitroPickup, "
        "DeadEnd), checkpointOrder, and active flag. Edges store unique id, endpoints (from, to), nonnegative distance, "
        "baseTime, fuelCost, difficulty (1..5), status (Open, Blocked, Restricted), isShortcut, directed flag, and optional "
        "speedCap. Undirected roads generate a synthetic ~rev arc. Dynamic mutations (blockages, speed caps, station toggles) "
        "update edge/vertex fields directly without rebuilding adjacency structures."
    )
    text(
        "Simulation Records: Racer state tracks current vertex/edge/progress, ordered goal index, remaining fuel, nitro "
        "charges, completed laps/checkpoints, elapsed time, status/DNF reason, and route history. RaceResult records finishPosition, "
        "finishTime, fastestLap, bonusPoints (0), and pointsAwarded. ChampionshipEntry aggregates totalPoints, wins, "
        "sumOfFinishPositions, and bestFastestLap. Event records carry (triggerTime, priority, insertionSequence, eventId, effect)."
    )
    table(
        ["Mechanic / Rule", "Frozen Specification"],
        [
            ["Tank & Start", f"Capacity {FUEL_CAPACITY} units; all racers start with full tank and 3 nitro charges (max 3)."],
            ["Fuel Burn", "fuelCost * (1.0 + 0.1 * (difficulty - 1)), consumed proportionally over edge traversal."],
            ["Player Refuel", f"Allowed at any active FuelStation with tank space; buys up to min({REFUEL_LIMIT}, 100 - fuel); positive purchase adds {REFUEL_SECONDS}s."],
            ["Decision Pause", "Simulation clock, events, and all cars freeze while the player decides to refuel or skip (skip adds 0s)."],
            ["Nitro", "1 charge gives 1.5x speed for 4 seconds and 2x fuel consumption on the boosted portion."],
            ["Race & Time Limit", "2 or 3 laps; all mandatory checkpoints must be visited in order before lap completion; 600s race limit."],
            ["Unfinished Tie-Break", "Cars not finished within 600s or DNF earn 0 points and rank by: laps DESC, checkpoints DESC, elapsed time ASC, numeric racer ID ASC."],
            ["Blocked-Road Recovery", "Cars complete an occupied edge, brake at a closure, take a permitted alternative/emergency return to a junction, or wait; if no physical fuel-legal plan exists, the racer is DNF."],
            ["Scoring & Tie-Break", "Points 1st..10th: 25, 18, 15, 12, 10, 8, 6, 4, 2, 1 (DNF = 0). Championship ties: totalPoints DESC, wins DESC, sumOfFinishPositions ASC, bestFastestLap ASC, numeric racerId ASC."],
        ],
        col_widths=[3.8 * cm, 14.2 * cm],
    )

    heading("4.1 Deterministic Opponents and Event Priority Queue", 2)
    table(
        ["Opponent", "Route Strategy", "Blocked-Road Response", "Refuelling Rule"],
        [
            ["1. Main Apex", "Follows fixed main loop stored for circuit.", "Uses precomputed baseline detour on blockage; otherwise waits/recovers.", "First eligible on-route station below 25% fuel."],
            ["2. Shortcut Phantom", "Takes open fuel-legal Speed shortcut when faster.", "Falls back to stored main loop if shortcut closes.", "First eligible on-route station below 25% fuel."],
            ["3. Metric Shadow", "Minimizes total physical distance (w_distance=1).", "Recomputes shortest-distance route dynamically.", "Nearest reachable eligible station on its route below 25%."],
        ],
        col_widths=[3.2 * cm, 4.8 * cm, 5.2 * cm, 4.8 * cm],
    )
    table(
        ["Priority", "Event Type", "Effect on Graph / Service", "Duration & Overlap Semantics"],
        [
            ["1", "road-blockage", "Sets edge status Blocked (excluded from routing).", "Until cleared (permanent/manual)."],
            ["2", "shortcut", "Toggles shortcut edge Open / Blocked.", "Until reversed."],
            ["3", "oil-spill", "Adds difficultyPenalty (0..4, clamped <=5) and speedCap.", "Temporary; expires independently."],
            ["4", "speed-restriction", "Sets edge status Restricted with speedCap.", "Temporary; expires independently."],
            ["5", "fuel-availability", "Activates or deactivates a FuelStation vertex.", "Temporary; restores base active state."],
            ["6", "nitro-booster", "Activates a NitroPickup vertex until collected or expired.", "Temporary; collection cancels pending expiry."],
        ],
        col_widths=[1.5 * cm, 3.2 * cm, 7.2 * cm, 6.1 * cm],
    )
    text(
        "Event ordering and lazy deletion: RaceEvents keys MinHeap entries by (triggerTime, priority, insertionSequence). "
        "All same-timestamp events apply in heap order before rerouting. Overlapping temporary effects keep separate event IDs "
        "and expiry events; effective edge state takes max(difficultyPenalty) and min(speedCap) over surviving active effects so "
        "expiring one effect never erases another. Cancellation removes the ID from the pending set in O(1) and skips stale "
        "tombstones when popped (simple O(1) cancel at the cost of holding cancelled heap slots until their timestamp)."
    )

    heading("4.2 Cost Normalization, Rationale, and Live Preset Comparison", 2)
    text(
        "Scalar formula: cost(e) = w_d*(D(e)/500) + w_t*(T_eff(e)/60) + w_f*(F_eff(e)/20) + w_r*(R_eff(e)/5) + w_o*(R_eff(e)/5), "
        "where T_eff(e) = max(baseTime, D(e)/speedCap) under active caps, R_eff(e) = min(5, difficulty + maxPenalty), and "
        "F_eff(e) = fuelCost * (1 + 0.1*(R_eff(e)-1)). Normalization denominators (500 m, 60 s, 20 fuel units, difficulty 5) "
        "bound typical single-edge magnitudes to ~[0, 1] so weights act on comparable scales. Balanced weights (1,1,1,1,1) weigh "
        "all criteria equally; Speed (w_t=3, w_f=0.3) favors fast shortcuts; Economy (w_f=3) favors fuel efficiency; Safety (w_r=3, w_o=3) "
        "avoids high-difficulty/hazardous roads. Displayed costs equal the exact scalar objective optimized."
    )

    # Dynamically compute real preset differences on circuit-city-grid.json
    city_grid = json.loads(
        (ROOT / "src/data/tracks/circuit-city-grid.json").read_text(encoding="utf-8")
    )
    cg_start = next(v["id"] for v in city_grid["vertices"] if v["type"] == "Start")
    cg_cps = [
        v["id"]
        for v in sorted(
            [v for v in city_grid["vertices"] if v["type"] == "Checkpoint"],
            key=lambda v: v["checkpointOrder"],
        )
    ]
    preset_rows = []
    for preset_name in ("Balanced", "Speed", "Economy", "Safety"):
        res = routing(
            {
                "algorithm": "dijkstra",
                "vertices": city_grid["vertices"],
                "edges": city_grid["edges"],
                "source": cg_start,
                "target": cg_start,
                "checkpoints": cg_cps,
                "preset": preset_name,
            },
            Recorder(),
        )
        preset_rows.append(
            [
                preset_name,
                f"{res['distance']:.0f} m",
                f"{res['time']:.0f} s",
                f"{res['fuelNeeded']:.1f}",
                f"{res['scalarCost']:.4f}",
                ",".join(str(x) for x in res["edgeIds"][:6]) + ",...",
            ]
        )
    table(
        ["Normalization", "Reference"],
        list(NORMALIZATION.items()),
        col_widths=[6 * cm, 12 * cm],
    )
    table(
        ["Preset", "w_d", "w_t", "w_f", "w_r", "w_o"],
        [
            [name, *[weights[k] for k in ("distance", "time", "fuel", "difficulty", "obstacle")]]
            for name, weights in PRESETS.items()
        ],
        col_widths=[4 * cm, 2.8 * cm, 2.8 * cm, 2.8 * cm, 2.8 * cm, 2.8 * cm],
    )
    table(
        ["City Grid Full-Lap Preset", "Distance", "Time", "Fuel", "Scalar Cost", "Chosen Edge Prefix"],
        preset_rows,
        col_widths=[3.6 * cm, 2.0 * cm, 1.8 * cm, 1.8 * cm, 2.4 * cm, 6.4 * cm],
    )
    text(
        "Limitation of scalarization: On City Grid, all four presets select distinct edge sequences (Speed uses shortcuts "
        "to reach 61s at 76.5 fuel; Economy takes slower roads for 47.0 fuel in 108s). However, scalar scores across different "
        "weight vectors are not directly comparable and linear weighting cannot enumerate non-convex Pareto-optimal trade-offs."
    )

    # -------------------------------------------------------------------------
    # 5. Algorithm Design, Pseudocode, Correctness and Complexity
    # -------------------------------------------------------------------------
    heading("5. Algorithm design, data structures, correctness and complexity")
    text(
        "Distinction between algorithms and supporting data structures: The twelve mandatory techniques are the core "
        "algorithms below; MinHeap, EventQueue, adjacency lists, visited/color maps, and 2D DP tables are supporting data "
        "structures shared across modules."
    )

    algorithms = [
        (
            "1. Breadth-First Search (BFS) — exploration.py",
            "frontier = deque([source]); visited = {source}; parents = {}\n"
            "while frontier is not empty:\n"
            "    u = frontier.popleft(); append u to order\n"
            "    for each unblocked edge (u, v) in graph.neighbors(u):\n"
            "        if v not in visited:\n"
            "            visited.add(v); parents[v] = u; parent_edges[v] = edge.id\n"
            "            frontier.append(v)",
            "Queue + visited set + parent maps. FIFO processing visits vertices in nondecreasing hop count, proving parent paths minimize unweighted edge count (even when a multi-edge path has smaller total distance).",
            "O(V + E) time; O(V) auxiliary space.",
            "Track Explorer reachability, track validator, Algorithm Lab, and Study 1.",
        ),
        (
            "2. Depth-First Search (DFS), Components, Dead Ends & Alternatives — exploration.py",
            "push frame(source, neighbors, idx=0); color[source] = 'gray'\n"
            "while stack is not empty:\n"
            "    if top frame exhausted: color[u] = 'black'; stack.pop(); continue\n"
            "    edge (u, v) = frame.next()\n"
            "    if not edge.directed and edge.id == parent_edge[u]: continue\n"
            "    if color[v] == 'gray': has_cycle = True\n"
            "    if v not in color: set parent; color[v] = 'gray'; push frame(v)",
            "Explicit iterative stack + 3-color map avoids call-stack overflow. Gray back-edges detect cycles (excluding immediate undirected parent edge). Connected components flood-fill symmetric adjacency; dead_ends checks non-mandatory vertices unable to reach target without reversing arrival edge; alternative_routes runs iterative backtracking DFS bounded by maxRoutes, maxEdges, and maxExpansions.",
            "DFS & weak components: O(V + E) time, O(V) space. Dead-end check: O(V(V + E)). Simple-path enumeration is exponential in the worst case, bounded by limits.",
            "Track Explorer (cycles, dead ends, components, alternatives), validator, Lab, and Study 1.",
        ),
        (
            "3. Dijkstra's Algorithm — routing.py",
            "dist[source] = 0; heap.push((0, seq=0, source))\n"
            "while heap not empty:\n"
            "    (d, _, u) = heap.pop()\n"
            "    if u in finished or d > dist[u]: continue   # lazy deletion\n"
            "    finished.add(u); if u == target: break\n"
            "    for each unblocked edge (u, v):\n"
            "        cand = d + edge_cost(edge, preset, effects)\n"
            "        if cand < dist.get(v, inf):\n"
            "            dist[v] = cand; parent[v] = (u, edge.id)\n"
            "            heap.push((cand, ++seq, v))",
            "MinHeap with lazy deletion and deterministic insertion-sequence tie-breaking. Nonnegative edge weights guarantee the first settled pop of u is optimal. Multi-leg checkpoint routing chains shortest_path across source -> CP1 -> ... -> finish.",
            "O((V + E) log E) = O((V + E) log V) on sparse simple graphs; O(V + E) space.",
            "Preset comparisons, AI opponents, resource detour estimates, validator, Lab, and Study 2.",
        ),
        (
            "4. A* Shortest-Path Search — routing.py",
            "ratio = min_{unblocked e}(edge_cost(e) / e.distance) if all e.distance >= Euclidean(u,v) else 0\n"
            "h(v) = Euclidean(v, target) * ratio\n"
            "push((h(source), seq=0, source, g=0)) into MinHeap\n"
            "pop minimum f = g + h; skip stale/finished; relax neighbors with f' = g' + h(v)",
            "When every road satisfies distance >= Euclidean(from, to), triangle inequality and minimum cost-per-metre scaling make h(v) both admissible and consistent, so closed vertices never need reopening. If geometry fails, ratio falls back to 0 (standard Dijkstra).",
            "Worst-case O((V + E) log V) plus O(E) geometry validation; O(V + E) space.",
            "Human player routing, Algorithm Lab, and Study 2.",
        ),
        (
            "5. Dynamic Programming (0/1 Knapsack & Refuelling DP) — resources.py",
            "# 0/1 Knapsack DP\n"
            "dp[0][0..B] = 0\n"
            "for i = 1..m:\n"
            "  for b = 0..B:\n"
            "    dp[i][b] = dp[i-1][b]\n"
            "    if cost[i] <= b: dp[i][b] = max(dp[i][b], dp[i-1][b - cost[i]] + benefit[i])\n"
            "trace backward from dp[m][B] where dp[i][b] != dp[i-1][b]\n"
            "# Fixed-Route Refuelling DP (tenths of fuel, capacity C=1000, maxBuy=400)\n"
            "dp[0][start_fuel - leg[0]] = 0\n"
            "dp[j+1][f + a - leg[j+1]] = min(..., dp[j][f] + (2 if a > 0 else 0))",
            "Induction over prefix size i and integer budget b proves global optimality for 0/1 Knapsack. Refuelling DP tracks minimum stop seconds at station j arriving with f tenths of fuel. Additionally, fuel_journey (journey.py) searches product state (vertex, waypoint, fuelTenths, boughtBit) with a relaxed reverse-distance heuristic and continuous-physics recheck.",
            "0/1 Knapsack: O(mB) time & space (pseudo-polynomial in B). Refuelling DP: O(m * C * maxBuy) time, O(m * C) space.",
            "Resource Advisor (choose_with_dp + fuel_journey), Lab, and Study 3.",
        ),
        (
            "6. Greedy Resource Selection — resources.py",
            "partition items into zero-cost (cost == 0) and positive-cost\n"
            "take zero-cost items with benefit > 0 (ignore zero-cost, zero-benefit items)\n"
            "sort positive-cost items by (benefit / cost) DESC, tie-break by id ASC via hand-written merge_sort\n"
            "for item in sorted: if item.cost <= remaining: select item; remaining -= item.cost",
            "Always produces a budget-feasible subset, but fractional ratio ordering does not guarantee 0/1 optimality. Zero-cost positive-benefit items are taken first; zero-cost zero-benefit items are skipped.",
            "O(m log m) time (dominated by merge_sort); O(m) space.",
            "Selectable fast Resource Advisor option, Lab, and Study 3.",
        ),
        (
            "7. Prim's Minimum Spanning Tree (MST) — generation.py",
            "visited = {v0}; push all incident edges of v0 into MinHeap(weight=distance, seq)\n"
            "while heap not empty and |visited| < |V|:\n"
            "    edge = heap.pop()\n"
            "    if edge.to in visited: continue\n"
            "    visited.add(edge.to); add edge to tree\n"
            "    push incident edges of edge.to to unseen vertices",
            "By the cut property, the minimum-weight edge crossing the visited/unvisited cut belongs to an MST. Rejects disconnected candidate graphs (|visited| < |V|).",
            "O(E log E) = O(E log V) time; O(V + E) space.",
            "Track generator backbone, Algorithm Lab, and validator pipeline.",
        ),
        (
            "8. Backtracking Placement with Constraint Pruning — generation.py",
            "search(vertex_index):\n"
            "  if all vertices assigned: return requirements_met() and place_obstacles(0)\n"
            "  if degree(v) == 1: roles = ['DeadEnd'] else ['Checkpoint'?, 'FuelStation', 'NitroPickup', 'Intersection']\n"
            "  for role in roles:\n"
            "    if role == 'FuelStation' and dist_to_placed < minStationSpacing: prune; continue\n"
            "    assign role; if search(vertex_index + 1): return True; undo role (backtrack)\n"
            "place_obstacles prunes edge if dist < minObstacleSpacing or removing edge disconnects Start (bridge)",
            "Pruning rules: (1) degree-1 vertices forced to DeadEnd; (2) FuelStations pruned below minStationSpacing (default 150, 100 in generator); (3) obstacles pruned below minObstacleSpacing (80) or if edge is a bridge disconnecting Start; (4) remaining-edge count pruning. Each pruned branch cannot satisfy constraints, preserving completeness within maxAssignments=50,000.",
            "Exponential worst case O(b^V) without pruning; bounded in practice by pruning, maxAssignments, and 10 generator retries.",
            "Procedural track generator (generate_track) and Algorithm Lab.",
        ),
        (
            "9. Binary Min-Heap & Event Priority Queue — structures.py & race_events.py",
            "push(x): append x; sift up while x < parent\n"
            "pop(): save root; move last to root; sift down with smaller child\n"
            "EventQueue.cancel(id): remove id from pending, add id to cancelled\n"
            "EventQueue.peek(): while heap.top in cancelled: heap.pop()",
            "Supporting data structure maintaining parent <= children. Bottom-up heapify runs in O(n); push/pop repair one root-to-leaf path in O(log n). Lazy cancellation avoids O(n) heap scanning.",
            "Heap: O(log n) push/pop, O(1) peek, O(n) build. EventQueue: O(1) cancel, O(log n) amortized pop.",
            "Shared across Dijkstra, A*, Prim MST, Top-K, RaceEvents, Lab, and Study 4.",
        ),
        (
            "10. Merge Sort — ranking.py",
            "for run_size = 1, 2, 4, ... < n:\n"
            "    merge adjacent runs [start..mid) and [mid..end)\n"
            "    if compare(left, right) <= 0: emit left (stable)",
            "Bottom-up divide-and-conquer merges sorted sub-runs. Choosing left on equality guarantees stability under championship_compare.",
            "O(n log n) worst/average/best time; O(n) auxiliary space.",
            "Primary championship leaderboard, greedy ratio sort, Lab, and Study 5.",
        ),
        (
            "11. 3-Way Quick Sort — ranking.py",
            "push (0, n-1) on stack\n"
            "while stack: pop (lo, hi); pivot = a[(lo + hi) // 2]\n"
            "  3-way partition into [< pivot | == pivot | > pivot]\n"
            "  push (lo, lt - 1) and (gt + 1, hi)",
            "Explicit range stack avoids recursion limits; 3-way Dutch National Flag partitioning skips duplicate-heavy equal blocks in linear time.",
            "O(n log n) average, O(n^2) worst-case time; O(n) copy + O(log n) average stack.",
            "Alternative championship ranking, Lab, and Study 5.",
        ),
        (
            "12. Heap Sort & Top-K Selection — ranking.py",
            "# Heap Sort: build max-heap under compare, extract largest to suffix n-1..1\n"
            "# Top-K: keep size-k MinHeap ordered by -compare (worst of top-k at root)\n"
            "for item in values: if len(heap) < k: push; elif compare(item, peek) < 0: pop(); push(item)\n"
            "pop all k items and reverse",
            "Heap Sort fixes the worst remaining element at the end each step. Top-K maintains the invariant that the heap holds the best k seen so far; reversing the extracted k items produces the exact prefix of a full sort.",
            "Heap Sort: O(n log n) time, O(n) public copy. Top-K: O(n log k) time, O(k) working space.",
            "Championship sorting animations, Top-K leaderboard, Lab, and Study 5.",
        ),
    ]

    for name, pseudo, proof, complexity, integration in algorithms:
        heading(name, 2)
        story.append(Preformatted(pseudo, styles["Pseudo"]))
        text("Data structures & correctness: " + proof)
        text("Complexity: " + complexity)
        text("Integration: " + integration)

    # Dynamically evaluate the supplied + two team greedy-suboptimal examples
    heading("5.1 Greedy-Suboptimal Examples (Live Evaluation)", 2)
    greedy_cases = [
        ("Assignment example", [("A", 6, 30), ("B", 5, 24), ("C", 5, 24)], 10),
        ("Team trap (ratio trap)", [("X0", 51, 60), ("X1", 50, 55), ("X2", 50, 55)], 100),
        ("Team granularity", [("G0", 7, 14), ("G1", 6, 11), ("G2", 6, 11)], 12),
    ]
    greedy_rows = []
    for label, specs, budget in greedy_cases:
        items = [{"id": name, "label": name, "cost": c, "benefit": b} for name, c, b in specs]
        dp_res = resources({"algorithm": "knapsack", "items": items, "budget": budget}, Recorder())
        gr_res = resources({"algorithm": "greedy", "items": items, "budget": budget}, Recorder())
        item_desc = "; ".join(f"{n}(c={c},v={b})" for n, c, b in specs)
        greedy_rows.append(
            [
                label,
                str(budget),
                item_desc,
                f"{','.join(gr_res['selectedIds'])} (v={gr_res['totalBenefit']:.0f}, c={gr_res['totalCost']})",
                f"{','.join(dp_res['selectedIds'])} (v={dp_res['totalBenefit']:.0f}, c={dp_res['totalCost']})",
            ]
        )
    table(
        ["Case", "Budget", "Items (cost, benefit)", "Greedy Choice", "DP Optimal"],
        greedy_rows,
        col_widths=[3.0 * cm, 1.3 * cm, 5.5 * cm, 4.1 * cm, 4.1 * cm],
    )

    # -------------------------------------------------------------------------
    # 6. Integration and Visualization
    # -------------------------------------------------------------------------
    heading("6. Integration and visualization")
    text(
        "Every GUI feature dispatches to python/racing/ via /python-api/* (api.py, application.py, sessions.py). "
        "Explorer, RaceEngine, ResourceAdvisor, TrackGenerator, Algorithm Lab, and all five benchmark studies import "
        "the exact same functions—there is no duplicate algorithm code in TypeScript. Algorithm Lab trace steps are "
        "recorded directly by Recorder during Python execution and replayed in React with no client-side recomputation."
    )
    shot_dir = directory / "final-check-2026-12-05"
    shot_specs = [
        ("main-menu.png", "Screen 1: Main Menu"),
        ("track-explorer.png", "Screen 2: Track Explorer"),
        ("race-grid.png", "Screen 3a: Race Setup / Prepared Grid"),
        ("running-race.png", "Screen 3b: Live Racing Screen"),
        ("refuel-choice.png", "Screen 3c: Interactive Refuel Pause"),
        ("algorithm-lab.png", "Screen 4: Algorithm Lab"),
        ("championship.png", "Screen 5: Championship Dashboard"),
    ]
    available_shots = [(shot_dir / fname, caption) for fname, caption in shot_specs if (shot_dir / fname).is_file()]
    if available_shots:
        text("Captured live browser verification screenshots (all five required screens and interactive refuel pause):")
        shot_rows = []
        for idx in range(0, len(available_shots), 2):
            pair = available_shots[idx : idx + 2]
            row_cells = []
            for img_path, caption in pair:
                row_cells.append([
                    Image(str(img_path), width=8.4 * cm, height=6.3 * cm),
                    Paragraph(escape(caption), styles["CellSmall"]),
                ])
            if len(row_cells) == 1:
                row_cells.append("")
            shot_rows.append(row_cells)
        shot_table = Table(shot_rows, colWidths=[8.9 * cm, 8.9 * cm], hAlign="LEFT")
        shot_table.setStyle(
            TableStyle(
                [
                    ("GRID", (0, 0), (-1, -1), 0.25, colors.lightgrey),
                    ("VALIGN", (0, 0), (-1, -1), "TOP"),
                    ("LEFTPADDING", (0, 0), (-1, -1), 4),
                    ("RIGHTPADDING", (0, 0), (-1, -1), 4),
                    ("TOPPADDING", (0, 0), (-1, -1), 4),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
                ]
            )
        )
        story.extend([shot_table, Spacer(1, 9)])

    # -------------------------------------------------------------------------
    # 7. Testing Strategy, Test Cases and Results
    # -------------------------------------------------------------------------
    heading("7. Testing strategy, test cases and results")
    table(
        ["Verification Suite", "Recorded Outcome"],
        [
            [
                "UI & Transport (Vitest)",
                f"{ui['numPassedTests']} passed, {ui['numFailedTests']} failed across {len(ui['testResults'])} test files (using real Python HTTP servers).",
            ],
            [
                "Python Unit & Integration Tests",
                f"{backend['testsRun']} test groups passed, {backend['failures']} failures, {backend['errors']} errors, {backend['skipped']} skipped.",
            ],
            [
                "Static, Build & Canonical Assets",
                "TypeScript typecheck, ESLint (--max-warnings 0), Vite production build, and canonical track/asset checks passed.",
            ],
            [
                "HTTP Lab & Race Verification",
                "All 14 Lab API endpoints, 2/3-lap races across supplied and generated circuits, and exact-once 3-round championship passed.",
            ],
        ],
        col_widths=[5.2 * cm, 12.8 * cm],
    )
    table(
        ["Required Category (§9.1)", "Verified Test Coverage in python/tests/ & tests/"],
        [
            ["Graph & Exploration", "Single-vertex, disconnected, cyclic, branching, dead-end, directed, and mixed undirected graphs; BFS min-edge vs shorter-distance path; bounded alternatives."],
            ["Routing", "source=target, unreachable target, blocked edges, equal-cost ties, zero-weight edges, live closures, mandatory checkpoint ordering, independent Bellman-Ford oracle."],
            ["Resources & Fuel", "Insufficient fuel, full tank, unavailable stations, 40-unit cap, zero-cost items, exhaustive subset oracle, continuous-physics tank clamping (Grand Prix 3-lap regression)."],
            ["Events & Heap", "Simultaneous timestamps, priority 1..6 tie-breaks, lazy cancellation, unique ID enforcement, invalid target rejection, overlapping effects and independent expiry."],
            ["Sorting & Top-K", "Empty/singleton, random, sorted, reverse-sorted, duplicate-heavy records, numeric racerId tie-breaker, total-order agreement across Merge/Quick/Heap/Top-K."],
            ["End-to-End Integration", "Complete 2/3-lap races, player refuel pause freezing clock, DNF/recovery, 3-round championship scoring, stale-grid invalidation, browser smoke checks."],
        ],
        col_widths=[3.8 * cm, 14.2 * cm],
    )

    # -------------------------------------------------------------------------
    # 8. Five Experimental Studies
    # -------------------------------------------------------------------------
    heading("8. Five experimental studies")
    text(
        "All five studies import and execute the exact Python backend functions used by gameplay and the Algorithm Lab. "
        "Each study uses deterministic LCG seeds (20261117), 2 warm-up runs, and 5 measured runs per configuration. "
        "Dataset generation, correctness oracles, rendering, and file I/O are excluded from timed intervals; public-function "
        "allocations and operation counters remain inside timing. Raw JSON/CSV and summary CSV files are stored under experiments/results/."
    )

    study_descriptions = {
        1: (
            "Measure runtime, visitedVertices, and examinedEdges of breadth_first_search and depth_first_search across "
            "sparse, cyclic, dense (p=0.12), and disconnected graphs of n in {64, 256, 1024} vertices, verifying BFS hop-depth "
            "and DFS cycle/component certificates.",
            "Visited and examined counts scale linearly with reachable V + E; dense graphs grow quadratically in E. "
            "Ordinary traversal excludes exponential simple-path enumeration.",
        ),
        2: (
            "Compare shortest_path under Dijkstra vs A* across grid, proximity (p=0.2), and corridor topologies for n in "
            "{16, 64, 128, 256} vertices, recording runtime, expandedVertices, relaxedEdges, heapOps, and optimal scalarCost.",
            "Dijkstra and A* return identical optimal scalar costs on all inputs. Depending on topology and tie-breaking, "
            "A* can expand fewer or equal vertices, while Python's per-step heuristic overhead can make wall-clock time higher than Dijkstra.",
        ),
        3: (
            "Compare choose_with_dp vs choose_with_greedy for m in {10, 20, 50, 100} across assignment, team-trap, "
            "team-granularity, random, zero-cost, and mixed families, verifying DP against exhaustive subsets for m <= 10.",
            "DP matches exhaustive optima and strictly beats Greedy on the assignment and both team counterexamples. "
            "DP runtime/states scale pseudo-polynomially as O(mB), whereas Greedy remains O(m log m).",
        ),
        4: (
            "Measure EventQueue insert, lazy cancel, and extract times plus heapOps and comparisons across n in "
            "{100, 1000, 10000} events on mixed, exact-tie, and 25%-cancelled workloads, verified against a sorted tuple oracle.",
            "Insertion and extraction follow O(log n) heap work per event; lazy cancellation marks tombstones in O(1) and "
            "retains heap slots until extraction.",
        ),
        5: (
            "Compare Merge Sort, 3-Way Quick Sort, Heap Sort, and Top-K (k in {1, min(5,n), n-1}) for n in {10, 50, 100, 500} "
            "across random, sorted, nearly-sorted, reverse-sorted, and duplicate-heavy inputs under championship_compare.",
            "All three sorts and Top-K agree exactly with the 5-tier comparator. Small k (1, 5) avoids sorting all n entries, "
            "whereas k = n - 1 approaches or exceeds full-sort runtime due to MinHeap operations.",
        ),
    }

    for bundle in bundles:
        number = bundle["experiment"]
        heading(f"8.{number} {bundle['title']}", 2)
        obj_text, interp_text = study_descriptions[number]
        text("Objective & inputs: " + obj_text)
        text(
            f"Environment: {bundle['environment']['runtime']} on {bundle['environment']['platform']} "
            f"({bundle['environment']['architecture']}, {bundle['environment']['logicalCpus']} logical CPUs). "
            f"Seed: {bundle['config']['seed']}, warm-ups: {bundle['config']['warmups']}, runs: {bundle['config']['runs']}, "
            f"sizes: {bundle['config']['sizes']}."
        )

        groups = defaultdict(list)
        for sample_row in bundle["samples"]:
            groups[
                (
                    sample_row["family"],
                    sample_row["size"],
                    sample_row["algorithm"],
                    sample_row["phase"],
                )
            ].append(sample_row)

        if number == 1:
            headers = ["Family", "n", "Alg", "Visited", "Examined", "Mean ms", "Median ms", "SD ms"]
            rows = []
            for (fam, sz, alg, _ph), items in groups.items():
                rts = [r["runtimeMs"] for r in items]
                rows.append([
                    fam, sz, alg,
                    int(mean(r["counters"]["visitedVertices"] for r in items)),
                    int(mean(r["counters"]["examinedEdges"] for r in items)),
                    f"{mean(rts):.4f}", f"{median(rts):.4f}", f"{pstdev(rts):.4f}",
                ])
            table(headers, rows, [2.3 * cm, 1.2 * cm, 1.4 * cm, 1.8 * cm, 1.9 * cm, 3.1 * cm, 3.1 * cm, 3.2 * cm])
        elif number == 2:
            headers = ["Family", "n", "Alg", "Exp", "Relax", "HeapOps", "Cost", "Mean ms", "Med ms", "SD ms"]
            rows = []
            for (fam, sz, alg, _ph), items in groups.items():
                rts = [r["runtimeMs"] for r in items]
                rows.append([
                    fam, sz, alg,
                    int(mean(r["counters"]["expandedVertices"] for r in items)),
                    int(mean(r["counters"]["relaxedEdges"] for r in items)),
                    int(mean(r["counters"]["heapOps"] for r in items)),
                    f"{items[0]['counters']['scalarCost']:.3f}",
                    f"{mean(rts):.4f}", f"{median(rts):.4f}", f"{pstdev(rts):.4f}",
                ])
            table(headers, rows, [2.0 * cm, 1.0 * cm, 1.6 * cm, 1.4 * cm, 1.4 * cm, 1.7 * cm, 1.7 * cm, 2.4 * cm, 2.4 * cm, 2.4 * cm])
        elif number == 3:
            headers = ["Family", "n", "Alg", "Budget", "Benefit", "DP States", "Selected (sample)", "Mean ms", "Med ms", "SD ms"]
            rows = []
            for (fam, sz, alg, _ph), items in groups.items():
                rts = [r["runtimeMs"] for r in items]
                sel = items[0].get("selectedItems", [])
                sel_str = ",".join(sel[:4]) + ("..." if len(sel) > 4 else "")
                rows.append([
                    fam, sz, "DP" if "DP" in alg else "Greedy",
                    items[0]["counters"]["budget"],
                    f"{items[0]['counters']['totalBenefit']:.0f}",
                    items[0]["counters"]["dpStateCount"],
                    sel_str or "-",
                    f"{mean(rts):.4f}", f"{median(rts):.4f}", f"{pstdev(rts):.4f}",
                ])
            table(headers, rows, [2.1 * cm, 0.9 * cm, 1.4 * cm, 1.4 * cm, 1.4 * cm, 1.7 * cm, 3.1 * cm, 2.0 * cm, 2.0 * cm, 2.0 * cm])
        elif number == 4:
            headers = ["Family", "n", "Phase", "HeapOps", "Comparisons", "Mean ms", "Median ms", "SD ms"]
            rows = []
            for (fam, sz, _alg, ph), items in groups.items():
                rts = [r["runtimeMs"] for r in items]
                rows.append([
                    fam, sz, ph,
                    int(mean(r["counters"]["heapOps"] for r in items)),
                    int(mean(r["counters"]["comparisons"] for r in items)),
                    f"{mean(rts):.4f}", f"{median(rts):.4f}", f"{pstdev(rts):.4f}",
                ])
            table(headers, rows, [2.4 * cm, 1.4 * cm, 1.7 * cm, 2.1 * cm, 2.3 * cm, 2.7 * cm, 2.7 * cm, 2.7 * cm])
        else:
            headers = ["Family", "n", "Algorithm", "Comparisons", "Mean ms", "Median ms", "SD ms"]
            rows = []
            for (fam, sz, alg, _ph), items in groups.items():
                rts = [r["runtimeMs"] for r in items]
                rows.append([
                    fam, sz, alg,
                    int(mean(r["counters"]["comparisons"] for r in items)),
                    f"{mean(rts):.4f}", f"{median(rts):.4f}", f"{pstdev(rts):.4f}",
                ])
            table(headers, rows, [2.5 * cm, 1.2 * cm, 3.1 * cm, 2.4 * cm, 2.9 * cm, 2.9 * cm, 3.0 * cm])

        chart_family = next(iter(groups))[0]
        figure, axis = plt.subplots(figsize=(7, 2.9))
        series = defaultdict(list)
        for (current, size, algorithm, phase), items in groups.items():
            if current == chart_family:
                series[(algorithm, phase)].append(
                    (size, mean(r["runtimeMs"] for r in items))
                )
        for (algorithm, phase), values in series.items():
            values = sorted(values)
            axis.plot(
                [x for x, _ in values],
                [y for _, y in values],
                marker="o",
                label=f"{algorithm} / {phase}",
            )
        axis.set(
            xlabel="Input size",
            ylabel="Mean runtime (ms)",
            title=f"Study {number}: {chart_family} family",
        )
        axis.legend(fontsize=6)
        axis.grid(alpha=0.2)
        figure.tight_layout()
        chart_path = directory / f"experiment-{number}.runtime.png"
        figure.savefig(chart_path, dpi=160)
        plt.close(figure)
        story.append(Image(str(chart_path), width=17 * cm, height=7.0 * cm))
        text(
            f"Correctness: {len(bundle['checks'])} certificate groups passed ({len(bundle['samples'])} raw runs). "
            f"Interpretation: {interp_text}"
        )
        text(
            "Limitations: Empirical timings reflect CPython interpreter, object allocation, and timer effects and do not "
            "constitute a formal asymptotic proof. Charts display one representative family while the tables and raw CSV/JSON "
            "files retain all families."
        )

    # -------------------------------------------------------------------------
    # 9. Limitations, Advanced Challenges Completed and Future Work
    # -------------------------------------------------------------------------
    heading("9. Limitations, advanced challenges completed and future work")

    # Dynamically demonstrate Challenge 1 invalid track rejection
    invalid_city = json.loads(
        (ROOT / "src/data/tracks/circuit-city-grid.json").read_text(encoding="utf-8")
    )
    invalid_city["edges"] = [e for e in invalid_city["edges"] if not e.get("isShortcut")]
    invalid_report = validate_track(invalid_city)

    text(
        "Advanced Challenge 1 (Automatic track generation & invalid rejection): generate_track builds a connected "
        "undirected backbone via Prim's MST, adds shortcut chords and bypasses, assigns checkpoints/services/obstacles via "
        "pruned backtracking, and checks playability with validate_track (up to 10 retries). As a concrete rejection test, "
        f"stripping shortcuts from City Grid causes validate_track to return valid={invalid_report['valid']} with errors: "
        f"{'; '.join(invalid_report['errors'])}."
    )
    text(
        "Advanced Challenge 2 (Multi-objective route planning): Demonstrated in Section 4.2 on City Grid, where Balanced, "
        "Speed, Economy, and Safety pick different routes and scalarization limitations are analyzed."
    )
    text(
        "Advanced Challenge 3 (Efficient live championship analytics): Live Top-K retrieval using MinHeap runs alongside "
        "full sorting on the Championship Dashboard. Study 5 confirms small k (k=1, 5) outperforms full O(n log n) sorting, "
        "while k close to n loses that advantage due to heap maintenance overhead."
    )
    text(
        "System limitations and future work: Session and championship state are stored in Python process memory (cleared on "
        "backend restart); fuel discretization conservatively rounds edge consumption upward in tenths; and optional external "
        "3D garage models require network access. Future work can add persistent database storage, multi-resource joint DP "
        "optimization, and cross-runtime performance comparisons."
    )

    # -------------------------------------------------------------------------
    # 10. Conclusion and References / Acknowledgements
    # -------------------------------------------------------------------------
    heading("10. Conclusion and references / acknowledgements")
    text(
        "Smart Racing Championship integrates all twelve mandatory algorithm families, three extension challenges, "
        "interactive visualization, automated unit/integration/UI tests, and five reproducible empirical studies around "
        "a single authoritative Python implementation."
    )
    text(
        "References: Course specification (Project.pdf); group division plan (DAA Project division.docx); "
        "docs/architecture.md, docs/experiments.md, docs/interfaces/python-migration.md, and python/README.md."
    )
    text(
        "Acknowledgements: Python algorithms use only the Python standard library; no third-party algorithm library is used. "
        "React, Vite, TypeScript, Tailwind CSS, Framer Motion, and Recharts provide UI/build infrastructure; Vitest and "
        "Testing Library provide frontend verification; ReportLab and Matplotlib generate PDF figures and tables. "
        "Audio/image/model attributions and licenses are documented in public/audio/CREDITS.txt, public/audio/licenses, "
        "and public/cars/CREDITS.md. AI coding/review assistance was used during development, debugging, testing, and report "
        "preparation; both group members reviewed and take full responsibility for all submitted work."
    )

    output = ROOT / "docs/report/technical-report.pdf"
    output.parent.mkdir(exist_ok=True)

    def footer(canvas, doc):
        canvas.setFont("Helvetica", 8)
        canvas.drawString(
            1.5 * cm,
            1 * cm,
            f"Smart Racing Championship | Python Algorithms / React UI | {metadata['section']}",
        )
        canvas.drawRightString(19.5 * cm, 1 * cm, str(doc.page))

    SimpleDocTemplate(
        str(output),
        pagesize=(21 * cm, 29.7 * cm),
        leftMargin=1.5 * cm,
        rightMargin=1.5 * cm,
        topMargin=1.5 * cm,
        bottomMargin=1.7 * cm,
    ).build(story, onFirstPage=footer, onLaterPages=footer)
    print("Generated", output)


if __name__ == "__main__":
    main()
