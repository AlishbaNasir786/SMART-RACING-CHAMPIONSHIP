"""Build the final technical PDF from current Python/GUI verification and studies.

Optional report-authoring dependencies: reportlab and matplotlib. Neither is a
runtime dependency of the game or its algorithms.
"""
import json
from collections import defaultdict
from datetime import datetime, timezone, timedelta
from pathlib import Path
from statistics import mean, median, pstdev
from xml.sax.saxutils import escape

def main():
    import matplotlib
    matplotlib.use('Agg')
    import matplotlib.pyplot as plt
    from reportlab.lib import colors
    from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
    from reportlab.lib.units import cm
    from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, PageBreak, Preformatted, Image
    from .common import PRESETS, NORMALIZATION
    from .application import ROOT
    directory=ROOT/'experiments/results'
    metadata=json.loads((ROOT/'docs/submission.json').read_text())
    ui=json.loads((directory/'verification.json').read_text())
    backend=json.loads((directory/'python-verification.json').read_text())
    checks=json.loads((directory/'checks.json').read_text())
    bundles=[json.loads((directory/f'experiment-{i}.json').read_text()) for i in range(1,6)]
    if not ui.get('success') or not backend.get('success') or not all(checks.get(k) is True for k in ('typecheck','lint','test','build','python')):
        raise SystemExit('Final passing UI/backend/static verification is required before report generation.')
    if any(not b['environment']['runtime'].startswith('Python') or any(not c['passed'] for c in b['checks']) for b in bundles):
        raise SystemExit('Fresh passing Python studies are required; retired Node evidence is not accepted.')
    styles=getSampleStyleSheet();styles['BodyText'].fontSize=9;styles['BodyText'].leading=13
    styles.add(ParagraphStyle(name='CellSmall',fontSize=7,leading=9));styles.add(ParagraphStyle(name='Pseudo',fontName='Courier',fontSize=8,leading=10))
    story=[]
    def text(value):story.extend([Paragraph(escape(str(value)),styles['BodyText']),Spacer(1,5)])
    def heading(value,level=1):story.extend([Spacer(1,9),Paragraph(escape(value),styles[f'Heading{level}']),Spacer(1,5)])
    def table(headers,rows):
        data=[[Paragraph(escape(str(cell)),styles['CellSmall']) for cell in row] for row in [headers,*rows]]
        item=Table(data,repeatRows=1,hAlign='LEFT');item.setStyle(TableStyle([('BACKGROUND',(0,0),(-1,0),colors.HexColor('#dce9f0')),('GRID',(0,0),(-1,-1),.25,colors.lightgrey),('VALIGN',(0,0),(-1,-1),'TOP'),('BOTTOMPADDING',(0,0),(-1,-1),5)]));story.extend([item,Spacer(1,10)])
    heading('SMART RACING CHAMPIONSHIP')
    text('Design and Analysis of Algorithms | Section '+metadata['section'])
    table(['Member','Registration','Contribution'],[['Muhammad Jibran',metadata['registrationNumbers'][0],'UI, BFS/DFS, heap/events, studies 1/4, integration'],['Alishba Nasir',metadata['registrationNumbers'][1],'Graph/routing, resources, generation, ranking, studies 2/3/5, integration']])
    text('Final repository implementation: Python algorithms/game services; TypeScript/React UI. Prepared '+datetime.now(timezone(timedelta(hours=5))).strftime('%d %B %Y, %H:%M PKT'))
    text('Sources: Project.pdf (all 14 pages) and DAA Project division.docx. The user authorized the Python-only algorithm migration on 5 December 2026. Historical TypeScript modules and measurements are not used as the current implementation/evidence. The old submission ZIP is outside this repository verification.')
    story.append(PageBreak())
    heading('2. Introduction and problem statement')
    text('The game models strategic racing on a dynamic sparse graph. One human strategy and three deterministic opponents traverse ordered checkpoints over two or three laps. The player compares route presets, selects optional service visits, manages fuel and nitro, chooses fuel stops and responds to closures through documented recovery. Correctness, shared algorithm integration, analysis and reproducible evidence take priority over graphical realism.')
    heading('3. System architecture and game flow')
    table(['Layer','Responsibility'],[['python/racing','Authoritative pure algorithms, graph/costs, resource planning, generation, ranking, race physics, event effects and season/session services'],['src/adapters','Asynchronous HTTP client, cached Python views and presentation mapping'],['src/ui and src/app','React controls, loading/errors, maps/cars, cameras/audio, trace replay, charts and exports'],['Python experiments','Imports the same backend functions as game and Lab; warm-ups, repeated timing and independent untimed oracles']])
    text('Flow: backend bootstrap -> menu -> car/circuit/settings -> Python resource advice -> chosen plan -> prepared Python session -> countdown/race/refuel choices -> exact-once season scoring -> dashboard. Championship order is Grand Prix, Desert Canyon, City Grid. Route Divide and generated circuits are extra Quick Race/Lab choices. Startup requires backend schema 2. No TypeScript algorithm/physics fallback exists.')
    heading('4. Data models, assumptions and rules')
    text('Graph uses adjacency lists and ID maps, O(V+E) storage. Vertices carry integer ID, coordinates, type, service availability and checkpoint order. Roads carry ID/endpoints, nonnegative distance/base time/base fuel, difficulty 1..5, status, shortcut/direction flags and optional speed cap. Reverse arcs represent two-way roads. Live mutations update state without rebuilding the graph. Blocked roads are excluded; restrictions affect effective cost/time.')
    text('Racer/session state contains current vertex/road/progress, ordered goal index, fuel/nitro, lap/checkpoints, speed, lap/finish time, status/reason and actual route histories. Results preserve finish positions/times, fastest laps, zero bonus and awarded points. Championship entries retain points, wins, position sum and best completed lap. Events have a deterministic time/priority/sequence key, validated target/payload and independent expiry identity.')
    table(['Quantity','Rule'],[['Tank/start','100 units; full at start'],['Fuel','fuelCost * (1 + 0.1*(difficulty-1)); consumed over traveled road fraction'],['Player refuel','Available station and tank space; buy up to min(40,100-current); positive purchase costs 2 race seconds'],['Opponent refuel','First eligible on-route station below 25%; distance bot follows its distance route'],['Decision pause','All cars, events and clock freeze while the player chooses; skip adds no stop time'],['Nitro','Capacity 3; 1 charge gives 1.5x speed for 4 seconds and 2x fuel burn on affected travel'],['Race','2/3 laps; all checkpoints in order before crossing lap boundary; 600-second limit'],['Recovery','Brake at occupied closure, permitted emergency return to a junction, replan/wait; no physical permitted plan -> DNF'],['Scoring','25,18,15,12,10,8,6,4,2,1 for positions 1..10; DNF 0; bonus 0']])
    text('Finish ties use integer racer ID. Championship total order: higher points, higher wins, lower sum of finishing positions, lower best lap (missing last), then lower numeric racer ID. Every sort/top-k uses this comparator. Initial setup, event seed/sequence and control sequence determine simulation behavior; application events default to reproducible seed 42.')
    table(['Normalization','Reference'],list(NORMALIZATION.items()))
    table(['Preset','Distance','Time','Fuel','Difficulty','Obstacle'],[[name,*[weights[key] for key in ('distance','time','fuel','difficulty','obstacle')]] for name,weights in PRESETS.items()])
    text('Scalar cost is the nonnegative weighted sum of normalized distance, effective travel time/fuel, difficulty and obstacle proxy. The displayed value is exactly the optimized cost. Scalar scores from different weight sets are not directly comparable and do not enumerate a Pareto frontier. Route Divide uses about 56 units per Balanced lap; its shared stations 30/33/34 keep its strategies viable. Public circuit JSON is regenerated from canonical inputs.')
    heading('5. Algorithm design, correctness and complexity')
    algorithms=[
      ('BFS','mark/enqueue(source)\nwhile queue: pop u; discover/parent/enqueue unvisited neighbors','FIFO discovery establishes nondecreasing edge depth, so the parent path minimizes edge count.','O(V+E) time; O(V) auxiliary memory.','Explorer reachability, validator, Lab and study 1 share breadth_first_search.'),
      ('DFS / components / bounded alternatives','push frame(source)\nadvance one outgoing arc; discover or detect gray back edge\nignore reverse of incoming undirected edge; finish exhausted frames','Colors prevent revisiting; per-edge direction handles mixed graphs. Weak components use symmetric connectivity. Dead ends exclude mandatory vertices and reversing the arrival road. Alternatives preserve a per-path visited set.','DFS/components O(V+E); dead-end analysis O(V(V+E)); simple-path enumeration exponential, bounded by route/edge/expansion caps.','Explorer, Python Lab, generation validation and study 1 share the same traversal helpers.'),
      ('Dijkstra','dist[source]=0; heap.push(source)\nextract minimum; skip stale entries\nrelax legal arcs; record improved parent/cost','Nonnegative costs make the minimum unsettled distance final. Parent reconstruction yields an optimal scalar path.','Lazy heap O((V+E) log E), O(V+E) storage; log E=O(log V) on simple sparse graphs.','Bot routes, preset cards, advice/generation estimates, Lab and study 2 call shortest_path.'),
      ('A*','validate edge-length geometry\nh(v)=Euclidean(v,target)*minimum legal cost/distance\notherwise h=0; extract minimum g+h','The checked scaled geometric bound is admissible and consistent. Zero fallback is Dijkstra; no universal reduction in expansions is promised.','Worst-case heap-search complexity comparable to Dijkstra plus O(E) lower-bound validation.','Human routing, Lab and study 2 use shortest_path with the A* option.'),
      ('0/1 Knapsack DP','dp[0,b]=0\nfor item i,b: exclude or include item once if it fits\nreconstruct selected IDs from the table','Induction over include/exclude cases proves optimality. Reconstruction respects each item once, including free positive-value items.','O(mB) time/space with reconstruction; pseudo-polynomial in numeric budget.','Python advice, Lab and study 3 call resources / choose_with_dp.'),
      ('Greedy resources','process free positive-benefit items\nhand-sort remaining items by benefit/cost, then ID\naccept each item while it fits','Each accepted choice respects the scalar budget, but ratio order does not prove 0/1 optimality. Strict counterexamples show its limitation.','O(m log m) ordering plus linear selection; O(m) storage.','Selectable Python advice, Lab and study 3 call choose_with_greedy.'),
      ('Prim MST','start at one vertex; push crossing roads\npop cheapest edge to unseen vertex\nretain edge and expose its frontier','The cut property permits the cheapest crossing edge. Disconnected candidates are rejected; a connected graph has V-1 tree edges.','Lazy heap O(E log E), equivalent to O(E log V) for simple graphs; O(V+E) storage.','Playable Python generator and Lab call generation.mst.'),
      ('Backtracking placement','try role at vertex; prune degree/spacing conflicts\nrecurse and undo on failure\nchoose spaced obstacle edges; reject bridges','Accepted assignments satisfy required counts. Obstacle spacing and bridge checks prune incompatible choices. Exhausted candidates correctly fail; final directed/fuel validation is independent.','Exponential worst case. Assignment budget and ten generator retries bound work, not asymptotic complexity.','Playable generator and Lab call generation.placement for checkpoint/service/obstacle choices.'),
      ('Heap / event queue','sift-up insert; sift-down extract; bottom-up heapify\nevent key=(time,priority,sequence)\ncancel marks tombstone; skip cancelled root','The heap invariant makes the root minimal. Unique sequence resolves all ties. Lazy cancellation prevents cancelled events from firing. Independent effect expiry recomputes surviving modifiers.','Push/pop O(log n), peek O(1) for heap; heapify O(n). Cancellation marking O(1); retained storage until extraction.','Shared MinHeap/EventQueue serve routing, generation, top-k, live RaceEvents, Lab and study 4.'),
      ('Merge Sort','merge runs of width 1,2,4,...\nchoose left on equal comparator result','Sorted runs merge into a sorted union; choosing the left equal preserves stability.','O(n log n) time; O(n) auxiliary storage.','Primary Python championship ranking, Lab and study 5 call merge_sort.'),
      ('Quick Sort','choose middle pivot\nthree-way partition into better/equal/worse\nprocess outer ranges with explicit stack','Partition preserves elements and establishes range order. Induction over remaining ranges gives the common comparator order.','O(n log n) average; O(n^2) worst case. Public copy O(n); explicit range stack.','Alternative Python ranking, Lab and study 5 call quick_sort.'),
      ('Heap Sort and top-k','build worst-at-root heap; extract to fixed suffix\ntop-k keeps only k best candidates in a worst-root heap','Each extraction fixes the next worst suffix element. The top-k invariant retains the best k seen; ordered extraction equals the full-sort prefix.','Heap sort O(n log n); public working copy O(n). Top-k O(n log k), O(k) working storage.','Python championship, Lab and study 5 call heap_sort and select_top_k.'),
    ]
    for name,pseudo,proof,complexity,integration in algorithms:
        heading(name,2);story.append(Preformatted(pseudo,styles['Pseudo']));text('Correctness: '+proof);text('Complexity: '+complexity);text('Integration: '+integration)
    heading('Fuel-state planning extension',2)
    text('The search augments vertex and next ordered goal with tenths of fuel and a purchase-used-this-visit bit. Travel consumes ceil(effectiveFuel*10). A purchase is at most 400 scaled units once per visit and obeys the player/opponent eligibility policy. Continuous reconstruction clips against actual tank space, avoiding the prior false-DNF caused by rounded near-full purchases. A consistent relaxed reverse-distance bound guides the search. The finite state space is O(WVC), with travel transitions O(WEC); heap cost depends on explored labels. Fixed-route refueling DP is not counted as another mandatory family; the active general fuel planner is the shared resource-constrained state search.')
    heading('6. Integration and visualization')
    text('All algorithm computation is Python. The app bootstrap supplies catalogue, configuration and cached season rankings/traces/top-k. Explorer calls shared BFS/DFS analysis and Dijkstra comparisons. Advice calls shared knapsack/greedy and physical fuel validation. Generated circuits call shared Prim and backtracking with obstacle choices. Racing uses shared routing, queue/effects and fuel search. Finished season sessions invoke shared sorting/top-k. Every Lab workspace calls the same API-dispatched functions; trace playback never reimplements or reruns algorithms.')
    text('TypeScript renders maps/cars, visual telemetry, settings/forms, loading/error states, cameras/audio and exported snapshots. It ignores stale asynchronous replies, pauses on hidden tabs, and awaits each backend frame. State reset invalidates prior championship attempts. Recorded Python snapshots are UI fixtures, not a replacement simulator. Optional external 3D assets can fail without stopping core racing.')
    heading('7. Testing and results')
    table(['Verification','Recorded result'],[['UI/transport tests',f"{ui['numPassedTests']} passed; {ui['numFailedTests']} failed; {len(ui['testResults'])} files"],['Python tests',f"{backend['testsRun']} groups passed; {backend['failures']} failures; {backend['errors']} errors; {backend['skipped']} skipped"],['Static/build checks','Typecheck, lint, production build and canonical assets passed'],['HTTP/Lab checks','All fourteen algorithms, ten supplied/generated two/three-lap races, and exact-once three-round championship passed']])
    text('Python tests cover graph edge cases, independent Bellman-Ford routing, exhaustive small knapsack subsets, numeric-ID sorting/top-k oracles, heaps, mixed-road cycles, obstacle generation, live cancellation/invalid targets/overlap/expiry, fuel capacity/availability, player choices, complete laps, DNF/recovery, and stale season grids. Subtests exercise many inputs per top-level test group. TypeScript simulation tests were migrated rather than retained as a second game implementation; old/new test totals are not directly comparable.')
    text('Regression evidence specifically covers the former Grand Prix three-lap false fuel DNF, purchases above 25%, fractional tank space, one purchase per visit, frozen clock/cars during choices, mixed directed/undirected trees, 2-versus-10 racer ID ties and exact canonical public track copies. UI tests use isolated real Python servers; only transport error/latency cases are mocked. Machine-readable records are retained under experiments/results.')
    heading('8. Five experimental studies')
    text('Each study uses deterministic inputs, a fixed seed, two warm-ups and five measured runs by default. Rendering, I/O, artificial delays, graph generation and correctness oracles are excluded from timing. Public function allocations/counters/reconstruction remain included. Queue construction is outside timed insertion/extraction. Raw measurements, selected items, counters, means/medians/dispersion and reproduction commands are published. The studies import the exact Python gameplay/Lab functions.')
    conclusions={1:'BFS and DFS operation counts track reachable V+E; dense edge growth changes the workload. Exponential alternatives are not included in ordinary traversal timings.',2:'Optimal costs agree. Expansion counts show heuristic/data dependence; invalid geometric bounds fall back to zero, and no universal A* speedup is claimed.',3:'DP matches exhaustive small-instance optima. The assignment and two team examples show strictly worse greedy benefit. Numeric budget controls the pseudo-polynomial DP state space.',4:'Insertion and extraction use the same live heap queue. Cancellation is cheap marking with delayed retained-memory cleanup. Exact timestamp/priority/sequence ties match the oracle; live effect expiry is independently tested.',5:'Every complete ranking and heap top-k agrees with the five-tier comparator. Small k avoids complete sorting; k near n reduces the advantage. Quick Sort retains a quadratic worst case.'}
    for bundle in bundles:
        number=bundle['experiment'];heading(f"8.{number} {bundle['title']}",2)
        text('Objective, inputs and procedure: '+ ' '.join(bundle['methodology']))
        text('Environment: '+json.dumps(bundle['environment'])+'. Config: '+json.dumps(bundle['config']))
        groups=defaultdict(list)
        for sample in bundle['samples']:groups[(sample['family'],sample['size'],sample['algorithm'],sample['phase'])].append(sample['runtimeMs'])
        table(['Family','n','Algorithm','Phase','Mean ms','Median ms','SD ms'],[[family,size,algorithm,phase,f'{mean(values):.6f}',f'{median(values):.6f}',f'{pstdev(values):.6f}'] for (family,size,algorithm,phase),values in groups.items()])
        family=next(iter(groups))[0];figure,axis=plt.subplots(figsize=(7,3))
        series=defaultdict(list)
        for (current,size,algorithm,phase),values in groups.items():
            if current==family:series[(algorithm,phase)].append((size,mean(values)))
        for (algorithm,phase),values in series.items():
            values=sorted(values);axis.plot([x for x,_ in values],[y for _,y in values],marker='o',label=f'{algorithm} / {phase}')
        axis.set(xlabel='Input size',ylabel='Mean runtime (ms)',title=f"Study {number}: {family} family");axis.legend(fontsize=6);axis.grid(alpha=.2);figure.tight_layout()
        path=directory/f'experiment-{number}.runtime.png';figure.savefig(path,dpi=160);plt.close(figure);story.append(Image(str(path),width=17*cm,height=7.3*cm))
        text(f"Correctness: {len(bundle['checks'])} groups passed; {len(bundle['samples'])} raw measurements. Interpretation: "+conclusions[number])
        text('Limitations: Measurements do not prove asymptotic bounds. Interpreter/allocation/timer/system-load effects matter; the chart displays one labelled family while the table and raw files retain all families. Conclusion: the recorded inputs passed the listed certificates; no universal speed winner is claimed.')
    heading('9. Limitations, challenges and future work')
    text('All three extension challenges are accessible: seeded Prim/backtracking generation with invalid-track rejection, four-preset comparison with scalarization limitations, and live heap top-k analytics compared with full sorting. The generator is bounded and conservative rather than an unrestricted random-world generator. Fuel discretization deliberately overestimates road burn; continuous reconstruction is rechecked. Search/trace/file limits bound visualization workloads.')
    text('Runtime/season storage is memory-only; restart clears state. Local HTTP is required for algorithms. Optional external 3D assets require network access. Automated correctness tests and proofs for stated assumptions do not certify arbitrary extensions, asset permissions, clean installation on every machine, actual student understanding, viva attendance or Classroom upload. The old ZIP was excluded at the user’s request. Future work can add persisted seasons, richer multi-resource planning and wider cross-platform performance studies.')
    heading('10. Conclusion and references / acknowledgements')
    text('The final application integrates all twelve algorithm families into actual Python gameplay services, the same Python Lab and reproducible Python studies. Verification records and the final repository audit document the tested behavior and remaining human delivery responsibilities.')
    text('References: Project.pdf (assignment specification); DAA Project division.docx (original work allocation); source docstrings and current docs/architecture.md, docs/experiments.md, docs/interfaces/python-migration.md. React, Vite, TypeScript, Tailwind, Framer Motion and Recharts provide UI/build infrastructure; Vitest/Testing Library provide UI verification. Python algorithms use only the standard library. No algorithm library replaces course implementations.')
    text('Audio/image/model sources and license statements are retained in public/audio/CREDITS.txt, public/audio/licenses and public/cars/CREDITS.md. Optional published Sketchfab models retain artist attribution. Report authoring uses ReportLab and Matplotlib. AI assistance was used for implementation, debugging, review, tests and report preparation; both students remain responsible for understanding and presenting all submitted work.')
    output=ROOT/'docs/report/technical-report.pdf';output.parent.mkdir(exist_ok=True)
    def footer(canvas,doc):
        canvas.setFont('Helvetica',8);canvas.drawString(1.5*cm,1*cm,'Smart Racing Championship | Python algorithms / React UI | '+metadata['section']);canvas.drawRightString(19.5*cm,1*cm,str(doc.page))
    SimpleDocTemplate(str(output),pagesize=(21*cm,29.7*cm),leftMargin=1.5*cm,rightMargin=1.5*cm,topMargin=1.5*cm,bottomMargin=1.7*cm).build(story,onFirstPage=footer,onLaterPages=footer)
    print('Generated',output)

if __name__=='__main__':main()
