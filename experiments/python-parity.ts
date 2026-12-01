/** Reproducible correctness comparison; IPC/startup time is not an algorithm benchmark. */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { TrackGraph } from '../src/core/graph/TrackGraph';
import { dijkstra } from '../src/core/algorithms/routing/dijkstra';
import { astar } from '../src/core/algorithms/routing/astar';
import { bfs } from '../src/core/algorithms/exploration/bfs';
import { dfs } from '../src/core/algorithms/exploration/dfs';
import { reconstructPath } from '../src/core/algorithms/exploration/contracts';
import { knapsackDP } from '../src/core/algorithms/resources/knapsackDP';
import { greedyKnapsack } from '../src/core/algorithms/resources/greedyKnapsack';
import { mergeSort } from '../src/core/algorithms/sorting/mergeSort';
import { quickSort } from '../src/core/algorithms/sorting/quickSort';
import { heapSort } from '../src/core/algorithms/sorting/heapSort';
import { topK } from '../src/core/algorithms/sorting/topK';
import { primMST } from '../src/core/algorithms/mst/mst';
import { placeTrackFeatures } from '../src/core/algorithms/backtracking/trackPlacement';
import { MinHeap } from '../src/core/structures/MinHeap';
import { EventQueue } from '../src/core/events/EventQueue';
import { NORMALIZATION_REF, PRESET_WEIGHTS } from '../src/core/config';
import type { ChampionshipEntry, CostPreset, Edge, ResourceItem, RouteResult, Vertex } from '../src/core/types';
import { random } from './shared/random';

interface CircuitData {
  vertices: Vertex[];
  edges: Edge[];
}

interface PythonReply {
  result: unknown;
  counters: Record<string, number>;
  error?: { message: string };
}

interface ComparisonCase {
  name: string;
  expected: unknown;
  project: (value: unknown) => unknown;
}

const requests: Record<string, unknown>[] = [];
const cases: ComparisonCase[] = [];

function addCase(
  name: string,
  request: Record<string, unknown>,
  expected: unknown,
  project = (value: unknown) => value,
) {
  requests.push(request);
  cases.push({ name, expected, project });
}

function routeFields(route: RouteResult | null) {
  if (!route) {
    return null;
  }

  return {
    path: route.path,
    edgeIds: route.edgeIds,
    distance: route.distance,
    time: route.time,
    scalarCost: route.scalarCost,
    fuelNeeded: route.fuelNeeded,
  };
}

function projectRoute(value: unknown) {
  return routeFields(value as RouteResult | null);
}

const routingAlgorithms = [
  ['dijkstra', dijkstra],
  ['astar', astar],
] as const;

function addCircuitRoutingCases(id: string, circuit: CircuitData) {
  const graph = new TrackGraph(circuit.vertices, circuit.edges);
  const checkpoints = circuit.vertices
    .filter(vertex => vertex.type === 'Checkpoint')
    .sort((left, right) => left.checkpointOrder! - right.checkpointOrder!);

  const start = circuit.vertices.find(vertex => vertex.type === 'Start')!.id;
  const goals = checkpoints.map(vertex => vertex.id);
  const presets = Object.keys(PRESET_WEIGHTS) as CostPreset[];

  for (const preset of presets) {
    let source = start;

    for (const target of [...goals, start]) {
      for (const [algorithm, run] of routingAlgorithms) {
        const expected = run(graph, source, target, preset);

        addCase(
          `${id}/${preset}/${algorithm}/${source}-${target}`,
          { algorithm, ...circuit, source, target, preset },
          routeFields(expected),
          projectRoute,
        );
      }

      source = target;
    }
  }
}

function addExplorationCases(id: string, circuit: CircuitData) {
  // Preserve input adjacency order, matching the browser exploration adapter.
  const neighbors = new Map<number, { vertex: number; edge: string }[]>();
  for (const vertex of circuit.vertices) {
    neighbors.set(vertex.id, []);
  }

  for (const edge of circuit.edges) {
    if (edge.status === 'Blocked') {
      continue;
    }

    neighbors.get(edge.from)!.push({ vertex: edge.to, edge: edge.id });
    if (!edge.directed) {
      neighbors.get(edge.to)!.push({ vertex: edge.from, edge: edge.id });
    }
  }

  const graph = {
    directed: circuit.edges.some(edge => edge.directed),
    getVertices: () => circuit.vertices.map(vertex => ({ id: vertex.id })),
    getNeighbors: (vertex: number) => neighbors.get(vertex)!,
  };

  const start = circuit.vertices.find(vertex => vertex.type === 'Start')!.id;
  const destination = circuit.vertices.find(vertex => vertex.checkpointOrder === 1)!.id;
  const algorithms = [['bfs', bfs], ['dfs', dfs]] as const;

  for (const [algorithm, run] of algorithms) {
    const traversal = run(graph, start);
    const expected: Record<string, unknown> = {
      order: traversal.order,
      path: reconstructPath(traversal, start, destination),
    };

    if ('hasCycle' in traversal) {
      expected.hasCycle = traversal.hasCycle;
    }

    addCase(
      `${id}/${algorithm}`,
      { algorithm, ...circuit, source: start, target: destination },
      expected,
      value => {
        const result = value as Record<string, unknown>;
        const projected: Record<string, unknown> = {
          order: result.order,
          path: result.path,
        };

        if (algorithm === 'dfs') {
          projected.hasCycle = result.hasCycle;
        }

        return projected;
      },
    );
  }
}

function addClosureCases(id: string, circuit: CircuitData) {
  const start = circuit.vertices.find(vertex => vertex.type === 'Start')!.id;
  const destination = circuit.vertices.find(vertex => vertex.checkpointOrder === 1)!.id;
  const blockedRoad = circuit.edges.find(edge => edge.isShortcut)!.id;
  const graph = new TrackGraph(circuit.vertices, circuit.edges);
  graph.blockEdge(blockedRoad);

  const effects = [{
    edgeId: circuit.edges[0].id,
    difficultyPenalty: 2,
    speedCap: 10,
  }];

  for (const [algorithm, run] of routingAlgorithms) {
    const expected = run(graph, start, destination, 'Balanced', effects);

    addCase(
      `${id}/${algorithm}/closure-and-hazard`,
      {
        algorithm,
        ...circuit,
        source: start,
        target: destination,
        preset: 'Balanced',
        blockedEdges: [blockedRoad],
        effects,
      },
      routeFields(expected),
      projectRoute,
    );
  }
}

function addMstCase(id: string, circuit: CircuitData) {
  const tree = primMST(circuit.vertices, circuit.edges);

  addCase(
    `${id}/mst`,
    { algorithm: 'mst', ...circuit },
    {
      totalWeight: tree.totalWeight,
      edgeIds: tree.mstEdges.map(edge => edge.id),
    },
    value => {
      const result = value as { totalWeight: number; mstEdges: Edge[] };
      return {
        totalWeight: result.totalWeight,
        edgeIds: result.mstEdges.map(edge => edge.id),
      };
    },
  );
}

function addRankingAndResourceCases() {
  const nextRandom = random(0xdecaf);
  const sortingAlgorithms = [
    ['merge-sort', mergeSort],
    ['quick-sort', quickSort],
    ['heap-sort', heapSort],
  ] as const;

  for (let trial = 0; trial < 24; trial++) {
    const entries: ChampionshipEntry[] = [];

    for (let index = 0; index < trial; index++) {
      const totalPoints = Math.floor(nextRandom() * 40);
      const wins = Math.floor(nextRandom() * 4);
      const sumOfFinishPositions = Math.floor(nextRandom() * 30);
      let bestFastestLap: number | null = null;

      if (index % 5 !== 0) {
        bestFastestLap = Math.floor(nextRandom() * 10) + 40;
      }

      entries.push({
        racerId: String(index),
        totalPoints,
        wins,
        sumOfFinishPositions,
        bestFastestLap,
      });
    }

    for (const [algorithm, run] of sortingAlgorithms) {
      addCase(
        `ranking/${trial}/${algorithm}`,
        { algorithm, values: entries, mode: 'championship' },
        { sorted: run(entries).sorted },
      );
    }

    addCase(
      `ranking/${trial}/top-k`,
      { algorithm: 'top-k', values: entries, mode: 'championship', k: 3 },
      { topK: topK(entries, 3).topK },
    );

    const items: ResourceItem[] = [];
    for (let index = 0; index < trial % 10; index++) {
      items.push({
        id: String(index),
        label: `Resource ${index}`,
        cost: Math.floor(nextRandom() * 10),
        benefit: Math.floor(nextRandom() * 30),
      });
    }

    const resourceAlgorithms = [['knapsack', knapsackDP], ['greedy', greedyKnapsack]] as const;
    for (const [algorithm, run] of resourceAlgorithms) {
      addCase(
        `resources/${trial}/${algorithm}`,
        { algorithm, items, budget: 15 },
        run(items, 15),
      );
    }
  }
}

function addHeapAndEventCases() {
  const values = [7, 1, -3, 1, 12, 0];

  for (const construction of ['insert', 'heapify']) {
    const initialValues = construction === 'heapify' ? values : [];
    const heap = new MinHeap<number>((left, right) => left - right, initialValues);

    if (construction === 'insert') {
      for (const value of values) {
        heap.push(value);
      }
    }

    const extracted = [];
    while (!heap.isEmpty) {
      extracted.push(heap.pop());
    }

    addCase(
      `heap/${construction}`,
      { algorithm: 'min-heap', values, construction },
      { extracted, construction },
    );
  }

  const events = [
    { id: 'a', time: 2, priority: 3 },
    { id: 'b', time: 2, priority: 1 },
    { id: 'c', time: 2, priority: 3 },
    { id: 'cancelled', time: 1, priority: 1, cancel: true },
  ];
  const queue = new EventQueue<null>();

  for (const event of events) {
    queue.schedule({
      eventId: event.id,
      triggerTime: event.time,
      priority: event.priority,
      payload: null,
    });
  }
  queue.cancel('cancelled');

  addCase(
    'event-queue/ties-and-cancellation',
    { algorithm: 'event-queue', events },
    queue.popDue(10).map(event => event.eventId),
    value => (value as { order: string[] }).order,
  );
}

function addPlacementAndRouteEdgeCases() {
  const vertices: Vertex[] = [];
  const edges: Edge[] = [];

  for (let id = 0; id < 7; id++) {
    vertices.push({ id, x: id * 100, y: 0, type: 'Intersection', active: true });
    edges.push({
      id: `e${id}`,
      from: id,
      to: (id + 1) % 7,
      distance: 100,
      baseTime: 2,
      fuelCost: 1,
      difficulty: 1,
      status: 'Open',
      directed: false,
      isShortcut: false,
    });
  }

  const constraints = {
    minCheckpointCount: 3,
    minFuelStations: 1,
    minNitroPickups: 1,
    minStationSpacing: 100,
  };
  const placed = placeTrackFeatures(vertices, edges, constraints);

  addCase(
    'backtracking/roles-and-restoration',
    { algorithm: 'backtracking', vertices, edges, constraints },
    { success: placed.success, vertices: placed.vertices },
    value => {
      const result = value as typeof placed;
      return { success: result.success, vertices: result.vertices };
    },
  );

  for (const [algorithm, run] of routingAlgorithms) {
    const graph = new TrackGraph(vertices, edges);

    addCase(
      `${algorithm}/source-is-target`,
      { algorithm, vertices, edges, source: 0, target: 0 },
      routeFields(run(graph, 0, 0, 'Balanced')),
      projectRoute,
    );

    addCase(
      `${algorithm}/unreachable`,
      {
        algorithm,
        vertices,
        edges,
        source: 0,
        target: 4,
        blockedEdges: edges.map(edge => edge.id),
      },
      null,
    );
  }
}

function compareResults(actual: unknown, expected: unknown, name: string) {
  if (typeof actual === 'number' && typeof expected === 'number') {
    const tolerance = 1e-9 * Math.max(1, Math.abs(expected));
    assert.ok(Math.abs(actual - expected) <= tolerance, `${name}: ${actual} != ${expected}`);
    return;
  }

  if (Array.isArray(actual) && Array.isArray(expected)) {
    assert.equal(actual.length, expected.length, name);

    for (let index = 0; index < expected.length; index++) {
      compareResults(actual[index], expected[index], `${name}[${index}]`);
    }
    return;
  }

  if (actual && expected && typeof actual === 'object' && typeof expected === 'object') {
    const actualFields = actual as Record<string, unknown>;
    const expectedFields = expected as Record<string, unknown>;
    assert.deepEqual(Object.keys(actualFields).sort(), Object.keys(expectedFields).sort(), name);

    for (const field of Object.keys(expectedFields)) {
      compareResults(actualFields[field], expectedFields[field], `${name}.${field}`);
    }
    return;
  }

  assert.deepEqual(actual, expected, name);
}

function runPythonComparison() {
  const pythonCommand = process.env.PYTHON ?? 'python';
  const readConfiguration = [
    'import json',
    'from python.racing.common import NORMALIZATION, PRESETS',
    'print(json.dumps({"normalization": NORMALIZATION, "presets": PRESETS}))',
  ].join('\n');

  const configuration = spawnSync(pythonCommand, ['-c', readConfiguration], {
    encoding: 'utf8',
  });
  assert.equal(configuration.status, 0, configuration.stderr);
  assert.deepEqual(
    JSON.parse(configuration.stdout),
    { normalization: NORMALIZATION_REF, presets: PRESET_WEIGHTS },
    'Python configuration drift',
  );

  // JSON lines keep each graph request below the worker's 2 MB input limit.
  const input = requests.map(request => JSON.stringify(request)).join('\n') + '\n';
  const worker = spawnSync(pythonCommand, ['-m', 'python.racing', 'stdio'], {
    input,
    encoding: 'utf8',
    maxBuffer: 20_000_000,
    timeout: 60000,
  });
  assert.equal(worker.status, 0, worker.stderr || worker.stdout);

  const lines = worker.stdout.trim().split(/\r?\n/);
  const replies = lines.map(line => JSON.parse(line) as PythonReply);
  assert.equal(replies.length, cases.length);

  for (let index = 0; index < cases.length; index++) {
    const testCase = cases[index];
    const reply = replies[index];

    assert.ok(!reply.error, `${testCase.name}: ${reply.error?.message}`);
    compareResults(testCase.project(reply.result), testCase.expected, testCase.name);
    assert.ok(
      Object.values(reply.counters).every(value => Number.isSafeInteger(value) && value >= 0),
      testCase.name,
    );
  }
}

const circuitIds = [
  'circuit-grand-prix',
  'circuit-desert-canyon',
  'circuit-city-grid',
  'circuit-route-divide',
];

for (const id of circuitIds) {
  const json = readFileSync(`src/data/tracks/${id}.json`, 'utf8');
  const circuit = JSON.parse(json) as CircuitData;

  addCircuitRoutingCases(id, circuit);
  addExplorationCases(id, circuit);
  addClosureCases(id, circuit);
  addMstCase(id, circuit);
}

addRankingAndResourceCases();
addHeapAndEventCases();
addPlacementAndRouteEdgeCases();
runPythonComparison();

console.log(
  `Python/TypeScript parity: ${cases.length} cases passed across all 14 algorithms and four circuits (seed 0xdecaf).`,
);
console.log('Compared outputs and route metrics; counter values and runtimes need not match across implementations.');
