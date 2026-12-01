"""Build the submission PDF from source metadata and actual experiment/test evidence.
Optional authoring dependency: pip install reportlab matplotlib
The game itself needs only Node/npm and a browser.
"""
import csv
import json
from collections import defaultdict
from datetime import datetime, timezone, timedelta
from pathlib import Path
from statistics import mean, median, pstdev
from xml.sax.saxutils import escape

import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.units import cm
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, PageBreak, Preformatted, Image

ROOT = Path(__file__).resolve().parents[1]
RESULTS = ROOT / 'experiments/results'
META = json.loads((ROOT / 'docs/submission.json').read_text())
TESTS = json.loads((RESULTS / 'verification.json').read_text())
if not TESTS.get('success') or TESTS.get('numFailedTests'):
    raise SystemExit('Generate a passing verification.json before building the report.')
CHECKS = json.loads((RESULTS / 'checks.json').read_text())
if not all(CHECKS.get(name) is True for name in ['typecheck', 'lint', 'test', 'build']):
    raise SystemExit('All required project checks must pass before building the report.')

styles = getSampleStyleSheet()
styles['BodyText'].fontSize = 9
styles['BodyText'].leading = 13
styles['BodyText'].spaceAfter = 7
styles.add(ParagraphStyle(name='Cover', parent=styles['Title'], fontSize=27, leading=34, alignment=TA_CENTER, textColor=colors.HexColor('#12304a')))
styles.add(ParagraphStyle(name='Cell', fontName='Helvetica', fontSize=7, leading=9))
styles.add(ParagraphStyle(name='CodeSmall', fontName='Courier', fontSize=8, leading=10, spaceAfter=10))
story = []


def para(text):
    story.append(Paragraph(escape(text), styles['BodyText']))


def heading(text, level=1):
    story.append(Paragraph(escape(text), styles[f'Heading{level}']))


def table(headers, rows, widths=None):
    cells = [[Paragraph(escape(str(cell)), styles['Cell']) for cell in row] for row in [headers, *rows]]
    item = Table(cells, colWidths=widths, repeatRows=1, hAlign='LEFT')
    item.setStyle(TableStyle([
        ('BACKGROUND', (0, 0), (-1, 0), colors.HexColor('#dce9f0')),
        ('VALIGN', (0, 0), (-1, -1), 'TOP'), ('GRID', (0, 0), (-1, -1), .25, colors.HexColor('#b5c2cc')),
        ('TOPPADDING', (0, 0), (-1, -1), 4), ('BOTTOMPADDING', (0, 0), (-1, -1), 4),
        ('ROWBACKGROUNDS', (0, 1), (-1, -1), [colors.white, colors.HexColor('#f4f7f9')]),
    ]))
    story.extend([item, Spacer(1, 10)])


def algorithm(name, pseudo, correctness, complexity, integration):
    heading(name, 2)
    story.append(Preformatted(pseudo, styles['CodeSmall']))
    para('Correctness: ' + correctness)
    para('Complexity and structures: ' + complexity)
    para('Gameplay integration: ' + integration)


story.extend([Spacer(1, 3 * cm), Paragraph('SMART RACING<br/>CHAMPIONSHIP', styles['Cover']), Spacer(1, cm)])
para('Design and Analysis of Algorithms | Section ' + META['section'])
table(['Member', 'Registration number', 'Responsibilities'], [
    ['Muhammad Jibran', META['registrationNumbers'][0], 'UI, exploration, heap/events, studies 1/4, preset comparison, integration'],
    ['Alishba Nasir', META['registrationNumbers'][1], 'Graph/routing, engine/resources, ranking/generation, studies 2/3/5, integration'],
], [110, 90, 275])
para('Prepared ' + datetime.now(timezone(timedelta(hours=5))).strftime('%d %B %Y, %H:%M PKT'))
para('Assignment source: Project.pdf; work allocation: DAA Project division.docx. This report is generated from the measured evidence shipped in experiments/results. It does not certify a demonstration or viva that has not occurred.')
story.append(PageBreak())
heading('2. Introduction and problem statement')
para('Smart Racing Championship models strategic racing as a changing sparse graph. One human-controlled strategy races three deterministic opponents through at least ten ordered checkpoints per circuit over two or three laps. The player compares weighted routes, selects service visits, times nitro, reacts to closures, and reviews championship rankings. The implementation emphasizes algorithm correctness, reproducible behavior and evidence rather than graphics.')
para('The three official topologies are Grand Prix Raceway, Desert Canyon and City Grid. Quick Race can additionally create seeded circuits through Prim, extra roads, backtracking placement and validation. All twelve mandatory algorithm families have a functional path in the game and use the same modules in the Algorithm Lab and Node experiments.')
heading('3. System architecture and game flow')
table(['Layer', 'Responsibility'], [
    ['src/core', 'Pure TypeScript graph, algorithms, resources, event effects, engine, generation and ranking; no React/DOM/UI imports.'],
    ['src/adapters', 'Preserves canonical road costs, exposes race/setup/season APIs, maps real algorithm traces into view snapshots.'],
    ['src/ui', 'React screens, SVG/Canvas maps and cars, trace playback, Recharts measurements, sound and exports.'],
    ['experiments', 'Seeded Node datasets, untimed correctness certificates, warm-ups and repeated measurements.'],
], [105, 370])
para('Flow: menu -> circuit/setup -> exploration and resource advice -> prepared grid -> fixed-step race -> session results -> championship dashboard. Championship uses Grand Prix, Desert Canyon and City Grid in that order. Only championship grids update season scores, once per round. Reset invalidates stale grids; quick races and replays remain separate.')
heading('4. Data models, assumptions and game rules')
para('TrackGraph uses adjacency lists and Map lookups. Vertex IDs are integers, with coordinates, kind, active service flag and ordered checkpoint number. Roads store unique IDs, endpoints, nonnegative distance/base time/fuel, difficulty 1..5, status, shortcut and directed flags, and optional speed cap. Undirected roads have internal reverse arcs; UI/export uses canonical IDs. Dynamic mutations preserve adjacency lists.')
para('Routing cost = wd*(distance/500) + wt*(effective time/60) + wf*(effective fuel/20) + wr*(difficulty/5) + wo*(difficulty/5). Effective time is max(base time, distance/speed cap); effective fuel is base fuel times (1 + 0.1*(difficulty-1)). Difficulty proxies obstacle severity. Preset vectors are Balanced (1,1,1,1,1), Speed (.5,3,.3,.5,.5), Economy (.5,.5,3,1,.5), Safety (.5,.5,.5,3,3). All weights are nonnegative. UI and Lab retain original input costs and full optimized scalar values.')
para('Cars start at the start vertex with full 100 fuel and the selected 0..3 nitro charges. Only a legal edge can be entered; insufficient fuel stops the car before departure. Ordered checkpoints must all be visited before crossing start completes a lap. An occupied road may be completed after closure; remaining routing changes only at vertices. Temporary effects recompute from independently identified active effects. Oil uses maximum difficulty penalty and speed restrictions use the strictest cap.')
para('All racers may buy up to 40 fuel at active stations below 25%, with a two-second positive-purchase delay. Nitro boosts speed 1.5x for four seconds and doubles burn only while active. Pickups are shared and consumed once, respecting capacity three. Fuel planning conservatively rounds up edge consumption to tenths (1001 fuel states); actual physics uses continuous fuel. Waiting counts toward the 600-second deadline. DNF receives zero points. Unfinished ties use laps, checkpoints, elapsed time then ID; finished ties use finish time then ID.')
para('Opponents follow a stored main route, prefer legal designated shortcuts, or optimize distance respectively. Resource feasibility may require a deterministic fuel detour. Human ordinary routing invokes A*. The fuel-state planner searches complete remaining ordered waypoints, including future laps, instead of assuming a nearby station guarantees survival. Restarts reconstruct original graph, services, routes, allocations, events and clocks.')
para('Knapsack utility is 45 for a fuel service and 35 for nitro. Its scalar cost is estimated extra detour time in tenths of a second, with budget 200 (20 seconds). This is separate from tank fuel and nitro capacity. Chosen IDs become real first-lap service waypoints and receive a physical fuel certificate. Starting allocations are never silently increased. Shared pickup competition can reduce realized utility.')
para('Championship points for positions 1..10 are 25,18,15,12,10,8,6,4,2,1; bonus points are zero. Every ranking uses points descending, wins descending, position sum ascending, best fastest lap ascending (missing last), then racer ID. DNFs never count as wins.')
heading('5. Algorithm design, correctness and complexity')
algorithm('BFS', 'enqueue(start); mark(start)\nwhile queue not empty:\n  u = dequeue()\n  for each legal neighbor v not marked:\n    parent[v] = u; mark(v); enqueue(v)', 'The FIFO frontier visits vertices by nondecreasing edge count, so its parent path has minimum edge count, not minimum weighted distance.', 'O(V+E) time, O(V) auxiliary storage; adjacency lists, queue, visited and parent maps.', 'Explorer reachability and minimum-edge paths; track validation also calls the same BFS.')
algorithm('DFS and bounded alternatives', 'push(start)\nwhile stack not empty:\n  examine next outgoing arc\n  discover unvisited vertex; record parent\n  detect back edge; finish exhausted frame\nenumerate simple paths only within declared bounds', 'Visited colors prevent infinite cycles. Components and DFS edges describe traversed connectivity. Alternative paths keep a per-path visited set, so each emitted route is simple.', 'Ordinary DFS O(V+E), O(V) storage. Simple-path enumeration is exponential in general; UI/validation impose route, edge and expansion bounds.', 'Explorer cycle/components/dead-end analysis and bounded alternatives; validator checks a second simple route.')
algorithm('Dijkstra', 'distance[start] = 0; heap.push(start)\nwhile heap not empty:\n  pop minimum tentative cost; skip stale entries\n  relax each legal outgoing edge\n  update distance/parent and push improvements', 'Nonnegative edge costs make the minimum extracted unsettled label final. Reconstructing parents yields the optimal scalar-cost route.', 'O((V+E) log E) with lazy heap entries; O(V+E) auxiliary space. On simple sparse road graphs log E is O(log V).', 'Preset comparison, bot planning, generation validation and resource detour estimates.')
algorithm('A*', 'validate geometric lower bound; otherwise h = 0\nh(v) = euclidean(v, goal) * minimum cost/distance\nextract minimum g+h; relax improvements\nreturn goal parent path', 'The geometric heuristic is used only if every legal edge length bounds its endpoint distance. The minimum cost density yields consistency; zero fallback remains Dijkstra-optimal.', 'Worst-case heap search comparable to Dijkstra, plus O(E) heuristic validation; improvement is dataset-dependent, never universal.', 'Human ordinary route planning invokes this exact function; Lab and routing experiments reuse it.')
algorithm('0/1 Knapsack DP', 'dp[0,b] = 0\nfor item i, budget b:\n  dp[i,b] = dp[i-1,b]\n  if cost[i] <= b: consider dp[i-1,b-cost[i]] + value[i]\ntrace changed table cells backward to select IDs', 'Each solution either excludes or includes the last item once. Induction over items proves the recurrence optimal. Reconstruction follows those choices; zero-cost positive items also work at budget zero.', 'O(mB) time/space with reconstruction; pseudo-polynomial in numeric budget B.', 'Resource recommendations choose optional service visits under the explicit scalar detour budget.')
algorithm('Greedy pickup heuristic', 'process free positive-benefit items\nhand-merge-sort remaining items by value/cost descending\nresolve ratio ties by ID\naccept each item if it fits remaining budget', 'Each accepted item fits the scalar budget, so the result is feasible. Ratio ordering does not prove 0/1 optimality; assignment and two team counterexamples demonstrate failure.', 'O(m log m) ordering plus O(m) selection; O(m) storage.', 'The selectable fast recommendation is compared against DP, using identical candidates.')
algorithm('Backtracking placement', 'at vertex i, try allowed roles in fixed order\nprune incompatible degree/station-spacing choices\nassign a role and recurse\nundo assignment on failure\naccept only if all required counts hold', 'Every accepted assignment satisfies checked constraints. Safe pruning removes only locally incompatible choices. Exhausting candidates correctly reports failure.', 'Exponential worst case in candidate roles and vertices; bounded generator retries prevent unbounded retries.', 'Generated quick-race circuits call this function; Lab snapshots are emitted after actual assignments.')
algorithm('Prim MST', 'start with one vertex\npush adjacent undirected candidate roads\nrepeatedly pop cheapest edge to an unseen vertex\nadd it and expose its frontier edges\nreject if the candidate graph is disconnected', 'The cut property permits the cheapest crossing edge at each step. A connected candidate graph produces V-1 tree edges. Extra roads are added afterward for alternatives.', 'O(E log E) lazy-heap time, O(V+E) storage; O(E log V) on simple graphs.', 'Playable generated circuits retain the MST edges before adding ring alternatives and shortcuts.')
algorithm('Heap / priority queue and top-k', 'event key = (time, priority, sequence)\ninsert/extract using sift operations\ncancellation marks tombstones; skip on extraction\ntop-k keeps a worst-at-root heap of size k\nreplace root when a better record arrives', 'The heap invariant makes the root globally minimum. Sequence makes ties deterministic. The top-k invariant retains exactly the best k candidates seen; extraction/reversal equals the full comparator prefix.', 'Heap insert/extract O(log n), peek O(1), heapify O(n); top-k O(n log k), O(k) space including ordered output.', 'Race event scheduling, routing/generation heaps and championship top-k all reuse the generic structure.')
algorithm('Merge Sort', 'recursively sort both halves\nmerge with the common total comparator\nwhen equal, take left first', 'Induction gives sorted halves; repeatedly taking their smaller front produces the sorted union. Left-on-equality preserves stability.', 'O(n log n) time, O(n) peak auxiliary space, plus recursion stack.', 'Primary championship ranking and the live dashboard method selector.')
algorithm('Quick Sort', 'choose median-of-three pivot\npartition into better / equal / worse ranges\nrecursively sort outer ranges', 'Partition preserves every element and establishes range order. Induction on smaller outer ranges yields the comparator order.', 'O(n log n) average; O(n^2) worst case remains possible. Public API copies input; recursion may use O(n) worst-case stack.', 'Alternative championship ranking, Lab partition playback and ranking experiments.')
algorithm('Heap Sort', 'bottom-up build a heap with worst rank at root\nmove root to end; shrink active heap\nsift down and repeat', 'The heap root is worst in the active prefix. Each extraction fixes the next suffix element; the final array is ordered best to worst.', 'O(n log n) time; O(1) heap workspace after the public API allocates its O(n) working copy.', 'Third championship method and Lab heapify/extraction snapshots.')
heading('Supporting fuel-state planning', 2)
para('The fuel certificate augments a state with vertex, next required waypoint and integer fuel. Legal transitions consume ceil(effectiveFuel*10); eligible stations add at most 400 units with positive stop cost. A parent chain reconstructs edge IDs and purchases. The finite state graph has at most (W+1)*V*1001 states and O(W*E*1001) travel transitions. A heap search uses relaxed reverse shortest distances as a consistent lower bound, independent of map geometry. This supports DP/resource and routing integration; it is not counted as an additional mandatory family. Fixed-route refuelling DP also includes the initial and final legs and prohibits buying at the start/destination.')
heading('6. Gameplay integration and visualization')
para('Main Menu offers Championship, Quick Race, Lab, instructions and settings. Explorer permits arbitrary endpoints, exposes BFS/DFS results, bounded alternatives and four real weighted route comparisons. Race Setup reviews physical plans and generates circuits from seeds. Racing displays legal edge movement, ordered checkpoints, fuel/nitro, time, live graph events, cameras and sound. Dashboard shows actual sessions separately from season standings, sorting methods, point history, top-k and final champion.')
para('Lab adapters call core functions with optional trace callbacks: BFS/DFS visits, Dijkstra/A* pops/relaxations, DP rows, greedy selections/rejections, sort merges/partitions/extractions, top-k heap updates, Prim additions and backtracking assignments. Snapshots are captured once, bounded, and replayed without rerunning or duplicating the algorithms. Counter definitions and input/capture metadata are exported with traces. Timing studies disable trace capture.')
para('Road arrows show allowed directions on two-way roads. Crowded racers use separate presentation lanes, visual spacing and simple optional floating names (without guide lines); the engine remains authoritative for route progress and positions. Reversals face their actual travel direction immediately. The overview and minimap fit each circuit rather than a fixed demonstration rectangle.')
heading('7. Testing strategy and results')
para(f"The recorded Vitest run passed {TESTS['numPassedTests']} tests in {len(TESTS['testResults'])} test files; failed tests: {TESTS['numFailedTests']}. Actual JSON evidence is included in experiments/results/verification.json. Typecheck, zero-warning lint and the production build passed according to checks.json.")
table(['Coverage', 'Regression evidence'], [
    ['Graph/search', 'Directed/undirected, disconnected, singleton, branching/cycles/dead ends; blocked, zero-weight, equal-cost and source=target routes; invalid geometry fallback.'],
    ['Resources', 'Assignment and two team counterexamples, exhaustive small inputs, free items at zero budget, invalid discrete values, full tank, unavailable stations, effective fuel above capacity and complete-route feasibility.'],
    ['Events', 'Simultaneous order, sequence ties, cancellation, independent expiry/overlap, missing targets, actual oil physics and restored speed caps.'],
    ['Full race', 'All four racers finish all three official circuits at two and three laps, with and without hazards. Restart reproduces original state/results. Closures preserve vertex continuity and recover after reopening.'],
    ['Season/UI', 'Quick-race isolation, three-round order, stale/duplicate grid rejection, resets, DNF scoring, common ranking/top-k, chart keys, original cost preservation and generated racing.'],
    ['Trace/evidence', 'Every production adapter emits intermediate steps; imported evidence/traces reject malformed structures; raw exports retain selected resource IDs.'],
], [95, 380])
heading('8. Five experimental studies')
para('Each study includes seeded inputs, warm-ups, repeated measurements, untimed assertions and raw files. Timings include allocations performed inside the public algorithm API, including sorting working copies and search initialization. Dataset generation, rendering, I/O and assertions are outside timing. Charts average tested families only for readability; tables retain each family. Mean is required; median and population standard deviation are also retained in summary CSV. Operation counters are deterministic for fixed inputs; runtime is not.')

objectives = {
    1: 'Compare BFS and DFS growth across sparse/denser and disconnected graphs using runtime, visited vertices and examined edges. Ordinary traversal is O(V+E); bounded alternative enumeration is excluded from timing.',
    2: 'Compare Dijkstra and A* on geometric-grid, dense-network and corridor graphs. Check equal optimal costs, runtime, expanded vertices, relaxed edges and heap operations. A* may expand fewer, equal or more vertices.',
    3: 'Compare DP and Greedy across item counts/budgets and fixed counterexamples. Record selected IDs, benefit, cost, runtime and DP states; exhaustive search certifies small inputs.',
    4: 'Compare event insertion, cancellation and extraction as event count grows. Verify time/priority/sequence ties and separate correctness tests for effect expiry/cancellation.',
    5: 'Compare three full sorts with top-k at k=1, small k and k=n-1 across random, sorted, nearly-sorted, reverse-sorted and duplicate-heavy inputs. Verify exact common-comparator order.',
}
counter_keys = {1: ['visitedVertices', 'examinedEdges'], 2: ['expandedVertices', 'relaxedEdges', 'heapOps', 'scalarCost'], 3: ['totalBenefit', 'dpStateCount'], 4: ['heapOps', 'comparisons'], 5: ['comparisons', 'k']}

for experiment in range(1, 6):
    bundle = json.loads((RESULTS / f'experiment-{experiment}.json').read_text())
    if any(not check['passed'] for check in bundle['checks']):
        raise SystemExit(f'Experiment {experiment} contains failed checks.')
    story.append(PageBreak())
    heading(f"8.{experiment}. {bundle['title']}")
    para('Objective: ' + objectives[experiment])
    para('Environment: ' + '; '.join(f'{key}: {value}' for key, value in bundle['environment'].items()))
    para('Generation/procedure: ' + ' '.join(bundle['methodology']))
    para(f"Sizes {bundle['config']['sizes']}; seed {bundle['config']['seed']}; {bundle['config']['warmups']} warm-ups; {bundle['config']['runs']} measured runs per case. Raw measurements: {len(bundle['samples'])}. Passed correctness certificates: {len(bundle['checks'])}.")
    groups = defaultdict(list)
    for sample in bundle['samples']:
        groups[(sample['caseId'], sample['algorithm'], sample['phase'])].append(sample)
    summaries = []
    for samples in groups.values():
        sample = samples[0]; times = [row['runtimeMs'] for row in samples]
        summaries.append({**sample, 'mean': mean(times), 'sd': pstdev(times), 'median': median(times), 'runs': len(times)})
    series = defaultdict(lambda: defaultdict(list))
    for row in summaries:
        label = row['algorithm'] + (' / ' + row['phase'] if experiment == 4 else '')
        if experiment == 5 and label.startswith('Top-K'):
            label = 'Top-k: k=n-1' if row['counters']['k'] == row['size'] - 1 else f"Top-k: k={row['counters']['k']}"
        series[label][row['size']].append(row['mean'])
    figure, axis = plt.subplots(figsize=(8, 3.3))
    for label, sizes in sorted(series.items()):
        x = sorted(sizes); axis.plot(x, [mean(sizes[n]) for n in x], marker='o', linewidth=1.2, label=label)
    axis.set(xlabel='Input size', ylabel='Mean runtime (ms)', xscale='log', yscale='log')
    axis.grid(alpha=.2); axis.legend(fontsize=6); figure.tight_layout()
    chart = RESULTS / f'experiment-{experiment}.runtime.png'
    figure.savefig(chart, dpi=160); plt.close(figure)
    story.append(Image(str(chart), width=17 * cm, height=7 * cm))
    table(['Family / phase', 'n', 'Algorithm', 'Mean ms', 'SD ms', 'Runs'], [
        [row['family'] + (' / ' + row['phase'] if experiment == 4 else ''), row['size'], row['algorithm'], f"{row['mean']:.6f}", f"{row['sd']:.6f}", row['runs']] for row in summaries
    ], [120, 25, 145, 70, 70, 35])
    available = [key for key in counter_keys[experiment] if any(key in row['counters'] for row in summaries)]
    table(['Case / algorithm', *available], [[row['caseId'] + ' / ' + row['algorithm'] + (' / ' + row['phase'] if experiment == 4 else ''), *[f"{row['counters'].get(key, 0):.6g}" for key in available]] for row in summaries], [215] + [250 / max(1, len(available))] * len(available))
    if experiment == 3:
        cases = [row for row in summaries if row['family'] in ['assignment', 'team-trap', 'team-granularity'] and row['size'] == min(bundle['config']['sizes'])]
        table(['Counterexample', 'Method', 'Budget', 'Benefit', 'Selected IDs'], [[row['family'], row['algorithm'], row['counters']['budget'], row['counters']['totalBenefit'], ', '.join(row.get('selectedItems', []))] for row in cases], [90, 100, 40, 45, 190])
    if experiment == 2:
        pairs = defaultdict(dict)
        for row in summaries: pairs[row['caseId']][row['algorithm']] = row
        relation = defaultdict(int)
        for pair in pairs.values():
            if 'A*' in pair and 'Dijkstra' in pair:
                difference = pair['A*']['counters']['expandedVertices'] - pair['Dijkstra']['counters']['expandedVertices']
                relation['fewer' if difference < 0 else 'more' if difference > 0 else 'equal'] += 1
        para('Observed A* expansion cases relative to Dijkstra: ' + ', '.join(f'{name}={relation[name]}' for name in ['fewer', 'equal', 'more']) + '. No assumption of universal improvement is made.')
    para('Interpretation: operation counts support the stated algorithmic work independently of timer noise. The table is measured evidence, not a complexity proof. Very short runs are sensitive to timer resolution, JIT and allocation effects. Compare paired inputs, means and dispersion; rerun on the same machine before making performance claims.')
    para('Conclusion: all included correctness certificates passed. The shipped raw JSON/CSV and summary CSV permit reproduction, with selected resource IDs and algorithm counters retained. Measured speedups apply only to these inputs and this environment.')

story.append(PageBreak())
heading('9. Limitations, advanced challenges and future work')
para('Completed extensions include playable seeded track generation with validator rejection cases, four-preset multi-objective comparisons, and heap-based live top-k analytics. The mandatory MST/backtracking and top-k functions remain integrated regardless of bonus assessment. The generator retries at most ten layouts and reports failure rather than accepting an invalid candidate.')
para('A weighted scalar cannot represent every Pareto-optimal trade-off. Fuel certificates round conservatively, and product-state search can be expensive for larger graphs/lap counts. Nitro is a strategic risk: a player can consume fuel reserved by a prior plan and DNF. Shared pickups may be collected by an opponent before a recommendation is executed. The fixed-step physical model estimates motion rather than reproducing vehicle dynamics. Season state is local to the tab; persistence and multiplayer are outside scope. Benchmarks use one machine and synthetic data, so they do not establish universal performance rankings.')
para('Before submission, both members should jointly review the final report, run the packaged build in a browser, prepare the demonstration and attend the viva. ZIP integrity and clean installation are engineering checks; they do not replace course-required originality, permitted-use or malware review.')
heading('10. Conclusion and references / acknowledgements')
para('The application connects exploration, optimal weighted routing, resource selection, deterministic dynamic simulation, constrained generation and championship analytics through shared pure modules. Regression tests address the observed race/fuel/restart/closure failures. Experiments separate correctness certificates from repeated measurements and publish raw evidence. The technical report and executable build are included with source and reproducible inputs.')
for reference in [
    'Project.pdf, Smart Racing Championship assignment, sections 1-9 (provided course brief).',
    'DAA Project division.docx, team ownership and interface agreement (provided team document).',
    'Repository source: src/core; configuration: src/core/config.ts; recorded tests and measurements: experiments/results.',
    'React, Vite, TypeScript, Tailwind CSS, Framer Motion and Recharts provide UI/build infrastructure; Vitest and Testing Library provide verification. Exact installed versions are locked in package-lock.json. No algorithm library supplies the required course algorithms.',
    'Audio assets and licenses: public/audio/CREDITS.txt and public/audio/licenses. Retain those credits in redistribution.',
    'Report authoring: Python, ReportLab and Matplotlib. These are optional authoring tools, not runtime game dependencies.',
    'AI assistance was used for implementation, review, debugging, tests and report preparation. Both authors remain responsible for reviewing the submitted code, checking course policy and understanding all algorithms for the viva.',
]:
    para(reference)


def footer(canvas, document):
    canvas.setFont('Helvetica', 8)
    canvas.setFillColor(colors.HexColor('#506070'))
    canvas.drawString(1.7 * cm, 1.1 * cm, 'Smart Racing Championship | 24I-3134 / 24I-3176 | SE-C')
    canvas.drawRightString(19 * cm, 1.1 * cm, str(document.page))


output = ROOT / 'docs/report/technical-report.pdf'
SimpleDocTemplate(str(output), rightMargin=1.7 * cm, leftMargin=1.7 * cm, topMargin=1.5 * cm, bottomMargin=1.7 * cm,
                  title='Smart Racing Championship - Technical Report', author='Muhammad Jibran and Alishba Nasir').build(story, onFirstPage=footer, onLaterPages=footer)
print(f'Generated {output}')
