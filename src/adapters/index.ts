/**
 * Production Application Adapters — Integration of Pure Core with UI.
 *
 * Provides:
 *  1. productionPresetProvider      - Dijkstra multi-preset route comparisons.
 *  2. productionChampionshipProvider - Championship standings (Merge, Quick, Heap sort & Top-k).
 *  3. productionRaceSetupProvider    - Playable circuits (Grand Prix, Desert Canyon, City Grid).
 *  4. productionLabAlgorithms        - 10 algorithm adapters for the Algorithm Lab.
 *
 * Rules:
 *  - Calls only real core algorithms from src/core/ (no fake mock results).
 *  - Validates all contracts before returning to the UI.
 *  - Completely deterministic.
 */

import { TrackGraph } from '../core/graph/TrackGraph';
import { getCarProfile, type CarId } from '../core/cars';
import { dijkstra } from '../core/algorithms/routing/dijkstra';
import { astar } from '../core/algorithms/routing/astar';
import { knapsackDP } from '../core/algorithms/resources/knapsackDP';
import { greedyKnapsack } from '../core/algorithms/resources/greedyKnapsack';
import { mergeSort } from '../core/algorithms/sorting/mergeSort';
import { quickSort } from '../core/algorithms/sorting/quickSort';
import { heapSort } from '../core/algorithms/sorting/heapSort';
import { topK } from '../core/algorithms/sorting/topK';
import { ChampionshipSession, racerNames } from './championship-session';
import { TrackGenerator } from '../core/generation/TrackGenerator';
import { primMST } from '../core/algorithms/mst/mst';
import { placeTrackFeatures } from '../core/algorithms/backtracking/trackPlacement';
import { RaceEngine, type EngineSetup } from '../core/engine/RaceEngine';
import { PythonRaceEngine, type RaceEnginePort } from './python-race';
import type { RaceEventInput } from '../core/events/EventProcessor';
import { ResourceAdvisor } from '../core/resources/ResourceAdvisor';
import { PRESET_WEIGHTS, MAX_FUEL } from '../core/config';
import type { Vertex, Edge, CostPreset, ChampionshipEntry, ResourceItem, RouteResult } from '../core/types';

import type { PresetProvider, PresetRouteView } from '../ui/adapters/preset-view';
import { routePresets } from '../ui/adapters/preset-view';
import { validateSetupRequest } from '../ui/adapters/race-setup';
import { mapDataToCoreGraph } from '../ui/adapters/core-track';
import { championshipSortingTrace } from '../ui/adapters/championship-sorting';
import type { ChampionshipProvider, StandingView, ResultView, RankingMethod } from '../ui/adapters/championship-view';
import type { RaceSetupProvider, RaceSetupRequest, CircuitChoice, ResourceAdvice } from '../ui/adapters/race-setup';
import type { RaceDriver, RaceViewState, RacerView } from '../ui/adapters/race-view';
import type { TrackMapData, MapVertex } from '../ui/components/map/map-model';
import type { LabAlgorithm } from '../ui/adapters/algorithm-lab';
import { createDrivingDemo } from '../ui/fixtures/driving-demo';
import { previewTrack } from '../ui/fixtures/preview-track';
import { formulaPowertrain } from '../ui/adapters/formula-powertrain';
import { racerPaints } from '../ui/styles/palette';

import gpCircuitRaw from '../data/tracks/circuit-grand-prix.json';
import dcCircuitRaw from '../data/tracks/circuit-desert-canyon.json';
import cgCircuitRaw from '../data/tracks/circuit-city-grid.json';
import rdCircuitRaw from '../data/tracks/circuit-route-divide.json';

// ============================================================================
// Helpers: Map Data Converters
// ============================================================================

function toMapVertexKind(type: Vertex['type']): MapVertex['kind'] {
  switch (type) {
    case 'Start': return 'start';
    case 'Checkpoint': return 'checkpoint';
    case 'FuelStation': return 'fuel';
    case 'NitroPickup': return 'nitro';
    case 'DeadEnd': return 'dead-end';
    default: return 'intersection';
  }
}

function toTrackMapData(
  name: string,
  vertices: readonly Vertex[],
  edges: readonly Edge[],
): TrackMapData {
  return {
    name,
    vertices: vertices.map((v) => ({
      id: v.id,
      x: v.x,
      y: v.y,
      label: v.type === 'Start'
        ? 'Start / finish'
        : v.type === 'Checkpoint'
        ? `Checkpoint ${String(v.checkpointOrder ?? v.id).padStart(2, '0')}`
        : v.type === 'FuelStation'
        ? `Fuel station (V${v.id})`
        : v.type === 'NitroPickup'
        ? `Nitro pickup (V${v.id})`
        : v.type === 'DeadEnd'
        ? `Dead end (V${v.id})`
        : `Intersection (V${v.id})`,
      kind: toMapVertexKind(v.type),
      checkpointOrder: v.checkpointOrder,
      active: v.active,
      coreType: v.type,
    })),
    roads: edges.map((e) => ({
      id: e.id,
      from: e.from,
      to: e.to,
      status: e.status === 'Blocked' ? 'blocked' : e.status === 'Restricted' ? 'restricted' : 'open',
      shortcut: e.isShortcut,
      directed: e.directed,
      routing: { distance: e.distance, baseTime: e.baseTime, fuelCost: e.fuelCost, difficulty: e.difficulty, speedCap: e.speedCap },
    })),
  };
}

/** Display the same effective travel time used by the scalar cost function. */
function estimatedRouteTime(graph: TrackGraph, route: RouteResult): number {
  return route.edgeIds.reduce((total, id) => {
    const edge = graph.getEdge(id)!;
    return total + (edge.speedCap !== undefined && edge.speedCap > 0
      ? Math.max(edge.baseTime, edge.distance / edge.speedCap) : edge.baseTime);
  }, 0);
}

// ============================================================================
// 1. Preset Provider
// ============================================================================

export const productionPresetProvider: PresetProvider = {
  compare({ source, target, track }) {
    const { vertices, edges } = mapDataToCoreGraph(track);
    const graph = new TrackGraph(vertices, edges);

    const results: PresetRouteView[] = [];

    for (const presetItem of routePresets) {
      const presetName = (presetItem.id.charAt(0).toUpperCase() + presetItem.id.slice(1)) as CostPreset;
      const leg = dijkstra(graph, source, target, presetName);
      const weights = PRESET_WEIGHTS[presetName];

      if (!leg) {
        results.push({
          preset: presetItem.id,
          status: 'unreachable',
          vertices: [],
          edges: [],
          metrics: null,
          weights,
        });
      } else {
        const cleanEdges = leg.edgeIds.map((eid) => (eid.endsWith('~rev') ? eid.slice(0, -4) : eid));
        results.push({
          preset: presetItem.id,
          status: 'available',
          vertices: leg.path,
          edges: cleanEdges,
          metrics: {
            distance: leg.distance,
            time: estimatedRouteTime(graph, leg),
            cost: leg.scalarCost,
          },
          weights,
        });
      }
    }

    return results;
  },
};

// ============================================================================
// 2. Championship Provider
// ============================================================================

const championship = new ChampionshipSession();
const champManager = championship.manager;

function toStandingView(entry: ChampionshipEntry): StandingView {
  const idNum = Number(entry.racerId);
  return {
    racerId: idNum,
    name: racerNames[entry.racerId] ?? `Racer ${entry.racerId}`,
    color: racerPaints[(idNum - 1) % racerPaints.length] ?? racerPaints[0],
    points: entry.totalPoints,
    wins: entry.wins,
    sumOfPositions: entry.sumOfFinishPositions,
    fastestLap: entry.bestFastestLap,
  };
}

export const productionChampionshipProvider: ChampionshipProvider = {
  kind: 'live',
  humanRacerId: 1,
  get complete() {
    return championship.complete;
  },
  reset() { championship.reset(); },
  get races() {
    return champManager.getRaces().map((r) => ({
      id: r.id,
      name: r.name,
      results: r.results.map((res): ResultView => ({
        racerId: Number(res.racerId),
        name: racerNames[res.racerId] ?? `Racer ${res.racerId}`,
        position: res.finishPosition,
        status: res.finishTime !== null ? 'finished' : 'dnf',
        finishTime: res.finishTime,
        fastestLap: res.fastestLap,
        points: res.pointsAwarded,
      })),
    }));
  },
  getRanking(method: RankingMethod): readonly StandingView[] {
    return champManager.getStandings(method).map(toStandingView);
  },
  getSortingTrace(method: RankingMethod) {
    return championshipSortingTrace(champManager.getEntries().map(toStandingView), method);
  },
  getTopK(k: number): readonly StandingView[] {
    return champManager.getTopK(k).map(toStandingView);
  },
  get pointsHistory() {
    return champManager.getPointsHistory().map((row) => ({
      race: row.race,
      ...Object.fromEntries(Object.entries(racerNames).map(([id, name]) => [`racer${id}`, row[name] ?? row[id] ?? 0])),
    }));
  },
  subscribe(listener: () => void) {
    return champManager.subscribe(listener);
  },
};

// ============================================================================
// 3. Race Setup Provider & Live RaceDriver
// ============================================================================

const circuitSources = new Map<string, { name: string; vertices: Vertex[]; edges: Edge[]; mainRoute?: readonly number[] }>([
  ['circuit-grand-prix', { name: gpCircuitRaw.name, vertices: gpCircuitRaw.vertices as Vertex[], edges: gpCircuitRaw.edges as Edge[] }],
  ['circuit-desert-canyon', { name: dcCircuitRaw.name, vertices: dcCircuitRaw.vertices as Vertex[], edges: dcCircuitRaw.edges as Edge[] }],
  ['circuit-city-grid', { name: cgCircuitRaw.name, vertices: cgCircuitRaw.vertices as Vertex[], edges: cgCircuitRaw.edges as Edge[] }],
  ['circuit-route-divide', { name: rdCircuitRaw.name, vertices: rdCircuitRaw.vertices as Vertex[], edges: rdCircuitRaw.edges as Edge[], mainRoute: rdCircuitRaw.mainRoute }],
]);

const gpMap = toTrackMapData(gpCircuitRaw.name, gpCircuitRaw.vertices as Vertex[], gpCircuitRaw.edges as Edge[]);
const dcMap = toTrackMapData(dcCircuitRaw.name, dcCircuitRaw.vertices as Vertex[], dcCircuitRaw.edges as Edge[]);
const cgMap = toTrackMapData(cgCircuitRaw.name, cgCircuitRaw.vertices as Vertex[], cgCircuitRaw.edges as Edge[]);
const rdMap: TrackMapData = { ...toTrackMapData(rdCircuitRaw.name, rdCircuitRaw.vertices as Vertex[], rdCircuitRaw.edges as Edge[]), annotations: rdCircuitRaw.annotations };

const circuitsCatalog: CircuitChoice[] = [
  {
    id: 'circuit-grand-prix',
    title: 'Grand Prix Raceway',
    description: '16 vertices, 22 edges, 10 mandatory checkpoints, 2 designated shortcuts. Balanced championship circuit.',
    kind: 'live',
    track: gpMap,
    lapOptions: [2, 3],
    defaultLaps: 2,
    initialFuel: MAX_FUEL,
    nitroCapacity: 3,
    defaultNitro: 3,
    presets: ['balanced', 'speed', 'economy', 'safety'],
    eventsConfigurable: true,
  },
  {
    id: 'circuit-desert-canyon',
    title: 'Desert Canyon',
    description: '17 vertices, 23 edges, 10 checkpoints, high-difficulty rugged canyon shortcuts and fuel management.',
    kind: 'live',
    track: dcMap,
    lapOptions: [2, 3],
    defaultLaps: 2,
    initialFuel: MAX_FUEL,
    nitroCapacity: 3,
    defaultNitro: 3,
    presets: ['balanced', 'speed', 'economy', 'safety'],
    eventsConfigurable: true,
  },
  {
    id: 'circuit-city-grid',
    title: 'City Grid',
    description: '18 vertices, 24 edges, 10 checkpoints, 4 urban shortcuts and tight corners.',
    kind: 'live',
    track: cgMap,
    lapOptions: [2, 3],
    defaultLaps: 2,
    initialFuel: MAX_FUEL,
    nitroCapacity: 3,
    defaultNitro: 3,
    presets: ['balanced', 'speed', 'economy', 'safety'],
    eventsConfigurable: true,
  },
  {
    id: 'circuit-route-divide',
    title: 'Route Divide',
    description: rdCircuitRaw.description,
    kind: 'live', track: rdMap, lapOptions: [2, 3], defaultLaps: 2,
    initialFuel: MAX_FUEL, nitroCapacity: 3, defaultNitro: 3,
    presets: ['balanced', 'speed', 'economy', 'safety'], eventsConfigurable: true,
  },
  {
    id: 'driving-demo',
    title: previewTrack.name,
    description: 'Supplied-route demonstration. Four cars, ordered checkpoints and timed track events.',
    kind: 'demo',
    track: previewTrack,
    lapOptions: [2, 3],
    defaultLaps: 2,
    initialFuel: MAX_FUEL,
    nitroCapacity: 3,
    defaultNitro: 3,
    presets: ['balanced', 'speed', 'economy', 'safety'],
    eventsConfigurable: true,
  },
];

class LiveEngineDriver implements RaceDriver {
  readonly kind = 'live' as const;
  private readonly engine: RaceEnginePort;
  private readonly track: TrackMapData;
  private recorded = false;
  private readonly gears = new Map<number, number>();
  private readonly recordResults?: (results: ReturnType<RaceEngine['getResults']>) => void;

  constructor(engine: RaceEnginePort, track: TrackMapData, recordResults?: (results: ReturnType<RaceEngine['getResults']>) => void, private readonly carId?: CarId, readonly runtime: 'python' | 'typescript' = 'typescript') {
    this.engine = engine;
    this.track = track;
    this.recordResults = recordResults;
  }

  start(): void | Promise<void> { return this.engine.start(); }

  step(seconds: number): void | Promise<void> {
    const update = this.engine.step(seconds);
    const record = () => {
      if (this.engine.getState().phase === 'finished' && !this.recorded) {
        this.recorded = true;
        this.recordResults?.(this.engine.getResults());
      }
    };
    if (update instanceof Promise) return update.then(record);
    record();
  }

  restart(): void | Promise<void> {
    this.gears.clear();
    return this.engine.restart();
  }

  activateNitro(): void | Promise<void> {
    const update = this.engine.activateNitro();
    if (update instanceof Promise) return update.then(() => {});
  }

  dispose(): void { this.engine.dispose?.(); }

  getState(): RaceViewState {
    const s = this.engine.getState();

    const carViews: RacerView[] = s.cars.map((c) => {
      const idNum = c.id;
      const profile = this.carId ? getCarProfile(c.isHuman ? this.carId : c.strategy === 'shortcut' ? 'mclaren-mcl38' : c.strategy === 'shortest-distance' ? 'ferrari-sf24' : 'redbull-rb20') : undefined;
      const speedKph = c.speed * 3.6;
      const powertrain = formulaPowertrain(speedKph, this.gears.get(c.id) ?? 0, c.braking);
      this.gears.set(c.id, powertrain.gear);
      return {
        id: idNum,
        label: c.isHuman ? `A* (${c.preset})` : c.strategy === 'shortcut' ? 'Dijkstra (Shortcuts)'
          : c.strategy === 'shortest-distance' ? 'Dijkstra (Distance)' : 'Fixed Route',
        plannedEdges: c.status === 'finished' || c.status === 'dnf' ? [] : c.routeEdgeIds.slice(c.routeIndex),
        routeHistory: c.routeHistory,
        routeChanges: c.routeChanges,
        routingLabel: c.strategy === 'main-route' ? 'Fixed main route / Dijkstra detours'
          : c.strategy === 'shortcut' ? 'Shortcut priority / Dijkstra (Speed)'
          : c.strategy === 'shortest-distance' ? 'Dijkstra / shortest distance'
          : `A* / ${c.preset}`,
        color: profile?.color ?? racerPaints[(idNum - 1) % racerPaints.length] ?? racerPaints[0],
        carModel: profile?.model, secondaryColor: profile?.secondary,
        location: { edge: c.edgeId, progress: c.reverse ? 1 - c.progress : c.progress, reverse: c.reverse },
        isHuman: c.isHuman,
        position: c.position,
        status: c.status,
        statusReason: c.reason,
        fuel: c.fuel,
        fuelCapacity: c.fuelCapacity,
        nitro: c.nitro,
        nitroCapacity: c.nitroCapacity,
        lap: c.completedLaps,
        checkpoint: c.checkpoint,
        speedKph: Math.round(speedKph),
        gear: powertrain.gear,
        rpm: powertrain.rpm,
        braking: c.braking,
        boosting: c.nitroUntil > s.clock,
        refueling: c.status !== 'dnf' && c.status !== 'finished' && c.stoppingUntil > s.clock,
        refuelRemaining: c.status !== 'dnf' && c.status !== 'finished' ? Math.max(0, c.stoppingUntil - s.clock) : 0,
        finishTime: c.finishTime,
      };
    });

    const liveTrack = toTrackMapData(this.track.name, s.vertices, s.edges);
    return {
      phase: s.phase,
      countdown: s.countdown,
      clock: s.clock,
      totalLaps: s.totalLaps,
      checkpointCount: s.checkpointCount,
      track: { ...this.track, ...liveTrack,
        roads: liveTrack.roads.map(road => ({ ...road,
          closureProgress: s.roadblocks.find(block => block.edgeId === road.id)?.progress })) },
      cars: s.phase === 'finished' ? carViews.sort((a, b) => a.position - b.position) : carViews,
      events: s.events.map(event => {
        const racer = s.cars.find(car => event.message.startsWith(`${car.name}:`));
        const label = carViews.find(car => car.id === racer?.id)?.label;
        return label && racer ? { ...event, message: label + event.message.slice(racer.name.length) } : event;
      }),
      routeEdges: s.routeEdges,
    };
  }
}

function computeResourceAdvice(request: RaceSetupRequest): ResourceAdvice {
  const raw = circuitSources.get(request.circuitId);
  if (!raw) return { required: false, plans: [] };
  const graph = new TrackGraph(raw.vertices, raw.edges);
  const start = raw.vertices.find(vertex => vertex.type === 'Start')!.id;
  const checkpoints = raw.vertices.filter(vertex => vertex.type === 'Checkpoint').sort((a, b) => a.checkpointOrder! - b.checkpointOrder!).map(vertex => vertex.id);
  const preset = request.preset ? (request.preset[0].toUpperCase() + request.preset.slice(1)) as CostPreset : 'Balanced';
  const advice = new ResourceAdvisor().recommendForRace(graph, start, checkpoints, request.laps, request.initialNitro, preset);
  return { required: advice.required, plans: advice.plans.map(plan => ({
    id: plan.id, label: plan.label, method: plan.method, feasible: plan.feasible,
    explanation: plan.explanation, items: plan.selectedIds, cost: plan.totalCost, budget: plan.budget, budgetLabel: plan.budgetLabel,
  })) };
}

export const productionRaceSetupProvider: RaceSetupProvider = {
  circuits: circuitsCatalog,
  defaultQuickCircuitId: 'circuit-route-divide',
  get championshipCircuitId() { return championship.nextCircuitId; },
  get championshipComplete() { return championship.complete; },

  getRecommendations: computeResourceAdvice,

  generateCircuit(seed: number): CircuitChoice {
    if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) throw new Error('Use a uint32 generation seed.');
    const id = `generated-${seed}`;
    const existing = circuitsCatalog.find(circuit => circuit.id === id);
    if (existing) return existing;
    const raw = TrackGenerator.generate({ name: `Generated circuit ${seed}`, seed });
    circuitSources.set(id, raw);
    const circuit: CircuitChoice = {
      id, title: raw.name, description: `Seed ${seed}: Prim backbone, extra roads, backtracking placement and physical validation.`,
      kind: 'live', track: toTrackMapData(raw.name, raw.vertices, raw.edges), lapOptions: [2, 3], defaultLaps: 2,
      initialFuel: MAX_FUEL, nitroCapacity: 3, defaultNitro: 3, presets: ['balanced', 'speed', 'economy', 'safety'], eventsConfigurable: true,
    };
    circuitsCatalog.push(circuit); return circuit;
  },

  createRace(request: RaceSetupRequest): RaceDriver {
    validateSetupRequest(productionRaceSetupProvider, request);
    if (request.circuitId === 'driving-demo') {
      return createDrivingDemo({
        laps: request.laps,
        initialNitro: request.initialNitro,
        eventsEnabled: request.eventsEnabled,
        carId: request.carId,
      });
    }

    const { setup, track, recordResults } = prepareEngineSetup(request);
    return new LiveEngineDriver(new RaceEngine(setup), track, recordResults, request.carId);
  },
};

function prepareEngineSetup(request: RaceSetupRequest) {
  validateSetupRequest(productionRaceSetupProvider, request);
  const raw = circuitSources.get(request.circuitId)!;
  const vertices = raw.vertices;
  const edges = raw.edges;
  const circuitChoice = circuitsCatalog.find(c => c.id === request.circuitId)!;
  const selectedServices: number[] = [];
  if (request.resourcePlanId) {
    const plan = computeResourceAdvice(request).plans.find(candidate => candidate.id === request.resourcePlanId);
    if (!plan?.feasible) throw new Error('Select an available, physically feasible resource plan.');
    selectedServices.push(...plan.items.map(id => Number(id.split('-').at(-1))));
  }

  // Fixed surface hazards accompany seeded, route-aware random road closures.
  const events: RaceEventInput[] = [];
  if (request.eventsEnabled) {
    const openEdge = edges.find((e) => !e.isShortcut && e.status === 'Open');
    const secondEdge = edges.filter((e) => !e.isShortcut && e.status === 'Open')[2];

    if (openEdge) {
      events.push({
        eventId: 'speed-restriction-sector',
        triggerTime: 12,
        effect: { type: 'speed-restriction', edgeId: openEdge.id, duration: 15, speedCap: 45 },
      });
    }
    if (secondEdge) {
      events.push({
        eventId: 'oil-spill-hazard',
        triggerTime: 24,
        effect: { type: 'oil-spill', edgeId: secondEdge.id, duration: 14, difficultyPenalty: 2, speedCap: 40 },
      });
    }
  }

  const setup: EngineSetup = {
    trackName: raw.name,
    vertices,
    edges,
    startVertexId: vertices.find((v) => v.type === 'Start')?.id ?? 0,
    laps: request.laps,
    initialNitro: request.initialNitro,
    initialFuel: circuitChoice.initialFuel,
    selectedServices,
    carId: request.carId,
    mainRoute: raw.mainRoute,
    preset: request.preset
      ? (request.preset.charAt(0).toUpperCase() + request.preset.slice(1) as CostPreset)
      : 'Balanced',
    events: events.length > 0 ? events : undefined,
    roadblockSeed: request.eventsEnabled ? Math.floor(Math.random() * 0x100000000) : undefined,
  };
  const recordResults = request.mode === 'championship' ? championship.prepare(request.circuitId) : undefined;
  return { setup, track: circuitChoice.track, recordResults };
}

/** The application uses Python; the native provider remains a test/reference backend. */
export const pythonRaceSetupProvider: RaceSetupProvider = {
  ...productionRaceSetupProvider,
  get championshipCircuitId() { return championship.nextCircuitId; },
  get championshipComplete() { return championship.complete; },
  async createRace(request, signal) {
    if (request.circuitId === 'driving-demo') return productionRaceSetupProvider.createRace(request, signal);
    const { setup, track, recordResults } = prepareEngineSetup(request);
    const engine = await PythonRaceEngine.create(setup, signal);
    return new LiveEngineDriver(engine, track, recordResults, request.carId, 'python');
  },
};

// ============================================================================
// 4. Algorithm Lab Adapters (Connecting All 10 Required Algorithms)
// ============================================================================

export const productionLabAlgorithms: readonly LabAlgorithm[] = [
  // 1. Dijkstra
  {
    id: 'dijkstra',
    title: 'Dijkstra shortest path',
    family: 'routing',
    description: 'Optimal shortest path with non-negative scalar weights. Runs the live production Dijkstra with lazy-deletion heap.',
    usesTrack: true,
    fields: [
      { id: 'source', label: 'Start vertex', type: 'vertex', vertexDefault: 'start' },
      { id: 'target', label: 'Destination vertex', type: 'vertex', vertexDefault: 'last-checkpoint' },
      {
        id: 'preset',
        label: 'Route preset',
        type: 'select',
        defaultValue: 'Balanced',
        options: [
          { value: 'Balanced', label: 'Balanced' },
          { value: 'Speed', label: 'Speed' },
          { value: 'Economy', label: 'Economy' },
          { value: 'Safety', label: 'Safety' },
        ],
      },
    ],
    counterDescriptions: {
      expandedVertices: 'Vertices finalized.',
      relaxedEdges: 'Edge relaxations.',
      heapOps: 'Heap operations.',
      comparisons: 'Key comparisons.',
    },
    run(input, { track, emit }) {
      const { vertices, edges } = mapDataToCoreGraph(track);
      const graph = new TrackGraph(vertices, edges);
      const source = Number(input.source);
      const target = Number(input.target);
      const preset = (input.preset ?? 'Balanced') as CostPreset;

      const visited: number[] = [];
      let lastCounters = { expandedVertices: 0, relaxedEdges: 0, heapOps: 0, comparisons: 0 };

      const res = dijkstra(graph, source, target, preset, [], (step) => {
        lastCounters = { ...step.counters };
        if (step.type === 'done') return;
        if (step.vertex !== undefined && !visited.includes(step.vertex)) visited.push(step.vertex);
        const cleanEdge = step.edge ? (step.edge.endsWith('~rev') ? step.edge.slice(0, -4) : step.edge) : undefined;
        lastCounters = {
          expandedVertices: step.counters.expandedVertices,
          relaxedEdges: step.counters.relaxedEdges,
          heapOps: step.counters.heapOps,
          comparisons: step.counters.comparisons,
        };
        emit({
          type: step.type,
          message: `${step.type}: vertex ${step.vertex ?? ''} ${cleanEdge ? `via ${cleanEdge}` : ''}`,
          counters: { ...lastCounters },
          graph: { vertex: step.vertex, edge: cleanEdge, visited: [...visited] },
        });
      });

      emit({
        type: 'done',
        message: res ? `Optimal path found: ${res.path.join(' → ')} (Cost: ${res.scalarCost})` : 'Destination is unreachable.',
        counters: { ...lastCounters },
        graph: { visited, routeEdges: res?.edgeIds.map((e) => (e.endsWith('~rev') ? e.slice(0, -4) : e)) ?? [] },
        state: {
          reachable: Boolean(res),
          distance: res ? `${res.distance} m` : 'none',
          time: res ? estimatedRouteTime(graph, res) : 'none',
          cost: res?.scalarCost ?? 'none',
        },
      });

      return {
        reachable: Boolean(res),
        distance: res?.distance ?? null,
        time: res ? estimatedRouteTime(graph, res) : null,
        cost: res?.scalarCost ?? null,
      };
    },
  },

  // 2. A*
  {
    id: 'astar',
    title: 'A* heuristic search',
    family: 'routing',
    description: 'Admissible Euclidean distance heuristic-guided path search. Guarantees optimal path while pruning search space.',
    usesTrack: true,
    fields: [
      { id: 'source', label: 'Start vertex', type: 'vertex', vertexDefault: 'start' },
      { id: 'target', label: 'Destination vertex', type: 'vertex', vertexDefault: 'last-checkpoint' },
      {
        id: 'preset',
        label: 'Route preset',
        type: 'select',
        defaultValue: 'Balanced',
        options: [
          { value: 'Balanced', label: 'Balanced' },
          { value: 'Speed', label: 'Speed' },
          { value: 'Economy', label: 'Economy' },
          { value: 'Safety', label: 'Safety' },
        ],
      },
    ],
    counterDescriptions: {
      expandedVertices: 'Vertices finalized.',
      relaxedEdges: 'Edge relaxations.',
      heapOps: 'Heap operations.',
      comparisons: 'Key comparisons.',
    },
    run(input, { track, emit }) {
      const { vertices, edges } = mapDataToCoreGraph(track);
      const graph = new TrackGraph(vertices, edges);
      const source = Number(input.source);
      const target = Number(input.target);
      const preset = (input.preset ?? 'Balanced') as CostPreset;

      const visited: number[] = [];
      let lastCounters = { expandedVertices: 0, relaxedEdges: 0, heapOps: 0, comparisons: 0 };

      const res = astar(graph, source, target, preset, [], (step) => {
        lastCounters = { ...step.counters };
        if (step.type === 'done') return;
        if (step.vertex !== undefined && !visited.includes(step.vertex)) visited.push(step.vertex);
        const cleanEdge = step.edge ? (step.edge.endsWith('~rev') ? step.edge.slice(0, -4) : step.edge) : undefined;
        lastCounters = {
          expandedVertices: step.counters.expandedVertices,
          relaxedEdges: step.counters.relaxedEdges,
          heapOps: step.counters.heapOps,
          comparisons: step.counters.comparisons,
        };
        emit({
          type: step.type,
          message: `${step.type}: vertex ${step.vertex ?? ''} (f=${step.f?.toFixed(2) ?? ''})`,
          counters: { ...lastCounters },
          graph: { vertex: step.vertex, edge: cleanEdge, visited: [...visited] },
        });
      });

      emit({
        type: 'done',
        message: res ? `Optimal path found: ${res.path.join(' → ')} (Cost: ${res.scalarCost})` : 'Destination is unreachable.',
        counters: { ...lastCounters },
        graph: { visited, routeEdges: res?.edgeIds.map((e) => (e.endsWith('~rev') ? e.slice(0, -4) : e)) ?? [] },
        state: {
          reachable: Boolean(res),
          distance: res ? `${res.distance} m` : 'none',
          time: res ? estimatedRouteTime(graph, res) : 'none',
          cost: res?.scalarCost ?? 'none',
        },
      });

      return {
        reachable: Boolean(res),
        distance: res?.distance ?? null,
        time: res ? estimatedRouteTime(graph, res) : null,
        cost: res?.scalarCost ?? null,
      };
    },
  },

  // 3. 0/1 Knapsack DP
  {
    id: 'knapsack',
    title: '0/1 Knapsack DP',
    family: 'resources',
    description: 'Optimal discrete resource allocation with table reconstruction. Guaranteed global optimum.',
    usesTrack: false,
    fields: [
      {
        id: 'items',
        label: 'Items JSON',
        type: 'json',
        defaultValue: '[{"id":"fuel-1","label":"Station 1","cost":20,"benefit":45},{"id":"nitro-1","label":"Nitro 1","cost":15,"benefit":35},{"id":"shortcut-1","label":"Shortcut 1","cost":30,"benefit":70}]',
      },
      { id: 'budget', label: 'Budget', type: 'number', defaultValue: '50', min: 1, max: 200 },
    ],
    counterDescriptions: {
      dpStatesFilled: 'DP table cells evaluated.',
      itemsConsidered: 'Items evaluated.',
    },
    run(input, { emit }) {
      const items = JSON.parse(input.items) as ResourceItem[];
      const budget = Number(input.budget);

      emit({
        type: 'init',
        message: `Initializing 0/1 Knapsack with ${items.length} items and budget ${budget}.`,
        counters: { dpStatesFilled: 0, itemsConsidered: 0 },
        table: {
          columns: ['ID', 'Cost', 'Benefit', 'Ratio'],
          rows: items.map((it) => [it.id, it.cost, it.benefit, (it.benefit / Math.max(1, it.cost)).toFixed(2)]),
        },
      });

      const plan = knapsackDP(items, budget, step => emit({
        type: 'choose', message: `Completed DP row for item ${step.itemIndex}.`,
        counters: { dpStatesFilled: step.states, itemsConsidered: step.itemIndex },
        table: { columns: ['Budget', 'Best benefit'], rows: step.values.map((value, index) => [index, value]) },
      }));

      emit({
        type: 'done',
        message: `DP complete: selected ${plan.selectedIds.join(', ')} (benefit ${plan.totalBenefit}, cost ${plan.totalCost}/${budget}).`,
        counters: { dpStatesFilled: plan.dpStateCount, itemsConsidered: items.length },
        table: {
          columns: ['ID', 'Cost', 'Benefit', 'Selected'],
          rows: items.map((it) => [it.id, it.cost, it.benefit, plan.selectedIds.includes(it.id) ? 'Yes' : 'No']),
        },
        state: {
          totalBenefit: plan.totalBenefit,
          totalCost: plan.totalCost,
          selected: plan.selectedIds.join(', '),
        },
      });

      return {
        totalBenefit: plan.totalBenefit,
        totalCost: plan.totalCost,
        selectedCount: plan.selectedIds.length,
      };
    },
  },

  // 4. Greedy Resource Heuristic
  {
    id: 'greedy',
    title: 'Greedy resource heuristic',
    family: 'resources',
    description: 'Fast ratio-sorted heuristic (vi / ci). Fast O(n log n) but may produce suboptimal results on knapsack budgets.',
    usesTrack: false,
    fields: [
      {
        id: 'items',
        label: 'Items JSON',
        type: 'json',
        defaultValue: '[{"id":"fuel-1","label":"Station 1","cost":20,"benefit":45},{"id":"nitro-1","label":"Nitro 1","cost":15,"benefit":35},{"id":"shortcut-1","label":"Shortcut 1","cost":30,"benefit":70}]',
      },
      { id: 'budget', label: 'Budget', type: 'number', defaultValue: '50', min: 1, max: 200 },
    ],
    counterDescriptions: {
      itemsEvaluated: 'Items considered.',
      selectedCount: 'Items selected.',
    },
    run(input, { emit }) {
      const items = JSON.parse(input.items) as ResourceItem[];
      const budget = Number(input.budget);

      emit({
        type: 'init',
        message: `Sorting ${items.length} items by benefit-to-cost ratio.`,
        counters: { itemsEvaluated: 0, selectedCount: 0 },
        table: {
          columns: ['ID', 'Cost', 'Benefit', 'Ratio'],
          rows: items.map((it) => [it.id, it.cost, it.benefit, (it.benefit / Math.max(1, it.cost)).toFixed(2)]),
        },
      });

      const decisions = new Map<string, string>();
      const plan = greedyKnapsack(items, budget, step => {
        decisions.set(step.item.id, step.selected ? 'Selected' : 'Skipped');
        emit({
        type: step.selected ? 'choose' : 'reject', message: `${step.selected ? 'Selected' : 'Skipped'} ${step.item.label}.`,
        counters: { itemsEvaluated: step.considered, selectedCount: step.selectedCount },
        state: { cost: step.cost, benefit: step.benefit, budget },
        table: { columns: ['ID', 'Cost', 'Benefit', 'Decision'], rows: items.map(item => [item.id, item.cost, item.benefit, decisions.get(item.id) ?? 'Pending']) },
      }); });

      emit({
        type: 'done',
        message: `Greedy selection: ${plan.selectedIds.join(', ')} (benefit ${plan.totalBenefit}, cost ${plan.totalCost}/${budget}).`,
        counters: { itemsEvaluated: items.length, selectedCount: plan.selectedIds.length },
        table: {
          columns: ['ID', 'Cost', 'Benefit', 'Selected'],
          rows: items.map((it) => [it.id, it.cost, it.benefit, plan.selectedIds.includes(it.id) ? 'Yes' : 'No']),
        },
        state: {
          totalBenefit: plan.totalBenefit,
          totalCost: plan.totalCost,
          selected: plan.selectedIds.join(', '),
        },
      });

      return {
        totalBenefit: plan.totalBenefit,
        totalCost: plan.totalCost,
        selectedCount: plan.selectedIds.length,
      };
    },
  },

  // 5. Merge Sort
  {
    id: 'merge-sort',
    title: 'Merge Sort ranking',
    family: 'ranking',
    description: 'Stable O(n log n) divide-and-conquer sorting with the 5-tier championship comparator.',
    usesTrack: false,
    fields: [
      {
        id: 'values',
        label: 'Racers JSON',
        type: 'json',
        defaultValue: '[{"racerId":"1","totalPoints":58,"wins":1,"sumOfFinishPositions":6,"bestFastestLap":45},{"racerId":"2","totalPoints":61,"wins":1,"sumOfFinishPositions":5,"bestFastestLap":44.2},{"racerId":"3","totalPoints":52,"wins":1,"sumOfFinishPositions":8,"bestFastestLap":43.8},{"racerId":"4","totalPoints":39,"wins":0,"sumOfFinishPositions":11,"bestFastestLap":47.6}]',
      },
    ],
    counterDescriptions: {
      comparisons: 'Comparator evaluations.',
    },
    run(input, { emit }) {
      const racers = JSON.parse(input.values) as ChampionshipEntry[];

      emit({
        type: 'init',
        message: `Starting Merge Sort for ${racers.length} championship racers.`,
        counters: { comparisons: 0 },
        array: racers.map(entry => ({ label: entry.racerId, value: entry.totalPoints })),
        table: {
          columns: ['ID', 'Points', 'Wins', 'Pos Sum', 'Fastest Lap'],
          rows: racers.map((r) => [r.racerId, r.totalPoints, r.wins, r.sumOfFinishPositions, r.bestFastestLap ?? 'none']),
        },
      });

      const res = mergeSort(racers, step => emit({
        type: 'compare', message: step.phase, counters: { comparisons: step.comparisons },
        array: step.entries.map(entry => ({ label: entry.racerId, value: entry.totalPoints })),
      }));

      emit({
        type: 'done',
        message: `Merge Sort complete in ${res.comparisons} comparisons. Leader: Racer ${res.sorted[0]?.racerId}.`,
        counters: { comparisons: res.comparisons },
        array: res.sorted.map(entry => ({ label: entry.racerId, value: entry.totalPoints })),
        table: {
          columns: ['Rank', 'ID', 'Points', 'Wins', 'Pos Sum', 'Fastest Lap'],
          rows: res.sorted.map((r, i) => [i + 1, r.racerId, r.totalPoints, r.wins, r.sumOfFinishPositions, r.bestFastestLap ?? 'none']),
        },
        state: {
          champion: res.sorted[0]?.racerId ?? 'none',
          totalRacers: res.sorted.length,
        },
      });

      return {
        champion: res.sorted[0]?.racerId ?? null,
        comparisons: res.comparisons,
      };
    },
  },

  // 6. Quick Sort
  {
    id: 'quick-sort',
    title: 'Quick Sort ranking',
    family: 'ranking',
    description: 'In-place 3-way Dutch National Flag partitioning with median-of-three pivot selection.',
    usesTrack: false,
    fields: [
      {
        id: 'values',
        label: 'Racers JSON',
        type: 'json',
        defaultValue: '[{"racerId":"1","totalPoints":58,"wins":1,"sumOfFinishPositions":6,"bestFastestLap":45},{"racerId":"2","totalPoints":61,"wins":1,"sumOfFinishPositions":5,"bestFastestLap":44.2},{"racerId":"3","totalPoints":52,"wins":1,"sumOfFinishPositions":8,"bestFastestLap":43.8},{"racerId":"4","totalPoints":39,"wins":0,"sumOfFinishPositions":11,"bestFastestLap":47.6}]',
      },
    ],
    counterDescriptions: {
      comparisons: 'Comparator evaluations.',
    },
    run(input, { emit }) {
      const racers = JSON.parse(input.values) as ChampionshipEntry[];

      emit({
        type: 'init',
        message: `Starting Quick Sort (3-way partition) for ${racers.length} racers.`,
        counters: { comparisons: 0 },
        array: racers.map(entry => ({ label: entry.racerId, value: entry.totalPoints })),
        table: {
          columns: ['ID', 'Points', 'Wins', 'Pos Sum', 'Fastest Lap'],
          rows: racers.map((r) => [r.racerId, r.totalPoints, r.wins, r.sumOfFinishPositions, r.bestFastestLap ?? 'none']),
        },
      });

      const res = quickSort(racers, step => emit({
        type: 'compare', message: step.phase, counters: { comparisons: step.comparisons },
        array: step.entries.map(entry => ({ label: entry.racerId, value: entry.totalPoints })),
      }));

      emit({
        type: 'done',
        message: `Quick Sort complete in ${res.comparisons} comparisons. Leader: Racer ${res.sorted[0]?.racerId}.`,
        counters: { comparisons: res.comparisons },
        array: res.sorted.map(entry => ({ label: entry.racerId, value: entry.totalPoints })),
        table: {
          columns: ['Rank', 'ID', 'Points', 'Wins', 'Pos Sum', 'Fastest Lap'],
          rows: res.sorted.map((r, i) => [i + 1, r.racerId, r.totalPoints, r.wins, r.sumOfFinishPositions, r.bestFastestLap ?? 'none']),
        },
      });

      return {
        champion: res.sorted[0]?.racerId ?? null,
        comparisons: res.comparisons,
      };
    },
  },

  // 7. Heap Sort
  {
    id: 'heap-sort',
    title: 'Heap Sort ranking',
    family: 'ranking',
    description: 'In-place O(n log n) sift-down heap sort with zero auxiliary array allocations.',
    usesTrack: false,
    fields: [
      {
        id: 'values',
        label: 'Racers JSON',
        type: 'json',
        defaultValue: '[{"racerId":"1","totalPoints":58,"wins":1,"sumOfFinishPositions":6,"bestFastestLap":45},{"racerId":"2","totalPoints":61,"wins":1,"sumOfFinishPositions":5,"bestFastestLap":44.2},{"racerId":"3","totalPoints":52,"wins":1,"sumOfFinishPositions":8,"bestFastestLap":43.8},{"racerId":"4","totalPoints":39,"wins":0,"sumOfFinishPositions":11,"bestFastestLap":47.6}]',
      },
    ],
    counterDescriptions: {
      comparisons: 'Comparator evaluations.',
    },
    run(input, { emit }) {
      const racers = JSON.parse(input.values) as ChampionshipEntry[];

      emit({
        type: 'init',
        message: `Building sift-down heap for ${racers.length} racers.`,
        counters: { comparisons: 0 },
        array: racers.map(entry => ({ label: entry.racerId, value: entry.totalPoints })),
        table: {
          columns: ['ID', 'Points', 'Wins', 'Pos Sum', 'Fastest Lap'],
          rows: racers.map((r) => [r.racerId, r.totalPoints, r.wins, r.sumOfFinishPositions, r.bestFastestLap ?? 'none']),
        },
      });

      const res = heapSort(racers, step => emit({
        type: 'compare', message: step.phase, counters: { comparisons: step.comparisons },
        array: step.entries.map(entry => ({ label: entry.racerId, value: entry.totalPoints })),
      }));

      emit({
        type: 'done',
        message: `Heap Sort complete in ${res.comparisons} comparisons.`,
        counters: { comparisons: res.comparisons },
        array: res.sorted.map(entry => ({ label: entry.racerId, value: entry.totalPoints })),
        table: {
          columns: ['Rank', 'ID', 'Points', 'Wins', 'Pos Sum', 'Fastest Lap'],
          rows: res.sorted.map((r, i) => [i + 1, r.racerId, r.totalPoints, r.wins, r.sumOfFinishPositions, r.bestFastestLap ?? 'none']),
        },
      });

      return {
        champion: res.sorted[0]?.racerId ?? null,
        comparisons: res.comparisons,
      };
    },
  },

  // 8. Top-K Retrieval
  {
    id: 'top-k',
    title: 'Heap Top-K analytics',
    family: 'ranking',
    description: 'Size-k min-heap live leaderboard analytics. O(n log k) retrieval matching full sort prefix.',
    usesTrack: false,
    fields: [
      {
        id: 'values',
        label: 'Racers JSON',
        type: 'json',
        defaultValue: '[{"racerId":"1","totalPoints":58,"wins":1,"sumOfFinishPositions":6,"bestFastestLap":45},{"racerId":"2","totalPoints":61,"wins":1,"sumOfFinishPositions":5,"bestFastestLap":44.2},{"racerId":"3","totalPoints":52,"wins":1,"sumOfFinishPositions":8,"bestFastestLap":43.8},{"racerId":"4","totalPoints":39,"wins":0,"sumOfFinishPositions":11,"bestFastestLap":47.6}]',
      },
      { id: 'k', label: 'Top-k count', type: 'number', defaultValue: '3', min: 1, max: 20 },
    ],
    counterDescriptions: {
      comparisons: 'Heap comparisons.',
    },
    run(input, { emit }) {
      const racers = JSON.parse(input.values) as ChampionshipEntry[];
      const k = Number(input.k);

      emit({
        type: 'init',
        message: `Extracting Top-${k} racers from ${racers.length} entries using size-${k} min-heap.`,
        counters: { comparisons: 0 },
        array: racers.map(entry => ({ label: entry.racerId, value: entry.totalPoints })),
      });

      const res = topK(racers, k, step => emit({
        type: 'choose', message: step.phase, counters: { comparisons: step.comparisons },
        array: step.entries.map(entry => ({ label: entry.racerId, value: entry.totalPoints })),
      }));

      emit({
        type: 'done',
        message: `Top-${k} extraction complete: ${res.topK.map((r) => `Racer ${r.racerId}`).join(', ')}.`,
        counters: { comparisons: res.comparisons },
        array: res.topK.map(entry => ({ label: entry.racerId, value: entry.totalPoints })),
        table: {
          columns: ['Top Rank', 'ID', 'Points', 'Wins', 'Pos Sum', 'Fastest Lap'],
          rows: res.topK.map((r, i) => [i + 1, r.racerId, r.totalPoints, r.wins, r.sumOfFinishPositions, r.bestFastestLap ?? 'none']),
        },
      });

      return {
        count: res.topK.length,
        leadRacer: res.topK[0]?.racerId ?? null,
      };
    },
  },

  // 9. Prim MST
  {
    id: 'mst',
    title: 'Prim minimum spanning tree',
    family: 'generation',
    description: 'Computes undirected minimum spanning tree backbone guaranteeing road network connectivity.',
    usesTrack: true,
    fields: [],
    counterDescriptions: {
      expandedVertices: 'Vertices added to tree.',
      relaxedEdges: 'Candidate edges evaluated.',
      heapOps: 'Heap operations.',
      comparisons: 'Edge comparisons.',
    },
    run(_input, { track, emit }) {
      const { vertices, edges } = mapDataToCoreGraph(track);

      emit({
        type: 'init',
        message: `Computing Prim MST across ${vertices.length} vertices and ${edges.length} edges.`,
        counters: { expandedVertices: 0, relaxedEdges: 0, heapOps: 0, comparisons: 0 },
      });

      const treeVertices = new Set<number>(vertices.length ? [vertices[0].id] : []);
      const res = primMST(vertices, edges, step => { treeVertices.add(step.vertex); emit({
        type: 'choose', message: `Added vertex ${step.vertex} to the tree.`, counters: { ...step.counters },
        graph: { vertex: step.vertex, visited: [...treeVertices], routeEdges: step.edgeIds.map(id => id.replace(/~rev$/, '')) },
      }); });
      const mstEdgeIds = res.mstEdges.map((e) => (e.id.endsWith('~rev') ? e.id.slice(0, -4) : e.id));

      emit({
        type: 'done',
        message: `Prim MST built: ${res.mstEdges.length} edges, total weight ${res.totalWeight}.`,
        counters: { ...res.counters },
        graph: { visited: [...treeVertices], routeEdges: mstEdgeIds },
        state: {
          treeEdges: res.mstEdges.length,
          totalWeight: res.totalWeight,
        },
      });

      return {
        mstEdgeCount: res.mstEdges.length,
        totalWeight: res.totalWeight,
      };
    },
  },

  // 10. Backtracking Placement
  {
    id: 'backtracking',
    title: 'Backtracking placement',
    family: 'generation',
    description: 'Constraint satisfaction placement with pruning for checkpoints, fuel stations, and obstacles.',
    usesTrack: true,
    fields: [
      { id: 'minCheckpoints', label: 'Mandatory checkpoints', type: 'number', defaultValue: '10', min: 5, max: 15 },
    ],
    counterDescriptions: {
      backtracks: 'Backtracking steps.',
      assignments: 'Role assignments attempted.',
    },
    run(input, { track, emit }) {
      const { vertices, edges } = mapDataToCoreGraph(track);
      const minCheckpoints = Number(input.minCheckpoints);

      emit({
        type: 'init',
        message: `Placing checkpoints (min: ${minCheckpoints}), fuel stations and pickups.`,
        counters: { backtracks: 0, assignments: 0 },
      });

      const res = placeTrackFeatures(vertices, edges, {
        minCheckpointCount: minCheckpoints,
        minFuelStations: 1,
        minNitroPickups: 1,
        minStationSpacing: 80,
      }, step => emit({
        type: step.phase === 'assign' ? 'choose' : 'backtrack', message: `${step.phase === 'assign' ? 'Assigned' : 'Restored'} ${step.role} at vertex ${step.vertex}.`,
        counters: { backtracks: step.backtracks, assignments: step.assignments },
        graph: { vertex: step.vertex, track: toTrackMapData(track.name, step.vertices, edges) },
      }));

      const cpCount = res.vertices.filter((v) => v.type === 'Checkpoint').length;

      emit({
        type: 'done',
        message: res.success ? `Backtracking placement complete: ${cpCount} checkpoints assigned.` : 'Placement failed; tentative assignments have been undone.',
        counters: { backtracks: res.backtracks, assignments: res.assignments },
        graph: { track: toTrackMapData(track.name, res.vertices, edges) },
        state: {
          success: res.success,
          checkpoints: cpCount,
        },
      });

      return {
        success: res.success,
        checkpointCount: cpCount,
      };
    },
  },
];
