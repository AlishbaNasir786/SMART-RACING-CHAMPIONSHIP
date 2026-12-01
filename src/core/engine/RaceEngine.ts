// =============================================================================
// Race Engine — Core Simulation & Game Rules (Alishba & Jibran)
// =============================================================================
// Deterministic fixed-step physics engine (120 Hz) driving race sessions:
//   - Laps: 1 to 3 laps through all mandatory checkpoints in sequential order.
//   - Route Planning: Handled via A* (Human/Balanced) or Bot strategies.
//   - Dynamic Road Closures: Racers complete their current road, then choose a
//     new legal route at the next vertex (or wait if no route is open).
//   - Pit Stop Refueling: Below 25% fuel, car stops for 2.0s to buy up to 40 units.
//   - Nitro Boost: Boosts speed by 1.5x for 4s, burns 2x fuel during boost.
//   - Finish Order & Points: Awarded according to official championship points table.
//
// Rules (AGENTS.md):
//   - Pure core logic; no UI/DOM/React imports.
//   - Deterministic tie-breaking on arrival times and car IDs.
// =============================================================================

import { TrackGraph } from '../graph/TrackGraph';
import { getCarProfile, type CarId } from '../cars';
import { dijkstra } from '../algorithms/routing/dijkstra';
import { astar } from '../algorithms/routing/astar';
import { EventProcessor } from '../events/EventProcessor';
import type { EventWorld, RaceEventInput } from '../events/EventProcessor';
import { MainRouteBot } from './opponents/MainRouteBot';
import { ShortcutBot } from './opponents/ShortcutBot';
import { ShortestDistanceBot } from './opponents/ShortestDistanceBot';
import { forecastRouteFuel } from './opponents/routePolicy';
import { planFuelJourney, edgeFuel, belowRefuelThreshold } from '../resources/FuelJourney';
import type { FuelJourney } from '../resources/FuelJourney';
import { raceWaypoints } from '../resources/raceWaypoints';
import type { Vertex, Edge, EdgeStatus, CostPreset, RaceResult, CostWeights } from '../types';
import {
  MAX_FUEL,
  INITIAL_NITRO,
  MAX_NITRO,
  NITRO_SPEED_MULTIPLIER,
  NITRO_DURATION_SECONDS,
  NITRO_FUEL_MULTIPLIER,
  REFUEL_STOP_SECONDS,
  MAX_STATION_PURCHASE,
  RACE_TIME_LIMIT_SECONDS,
  pointsForPosition,
} from '../config';

// -----------------------------------------------------------------------------
// Engine Configuration Interfaces
// -----------------------------------------------------------------------------

export interface RacerConfig {
  id:        number;
  name:      string;
  isHuman:   boolean;
  speed:     number;
  strategy?: 'player' | 'main-route' | 'shortcut' | 'shortest-distance';
  preset?:   CostPreset;
  fuel?:     number;
  carId?:    CarId;
}

export interface EngineSetup {
  trackName:          string;
  vertices:           readonly Vertex[];
  edges:              readonly Edge[];
  startVertexId:      number;
  laps?:              number;
  initialNitro?:      number;
  initialFuel?:       number;
  racers?:            readonly RacerConfig[];
  preset?:            CostPreset;
  events?:            readonly RaceEventInput[];
  /** Enables reproducible random closures; a new race supplies a fresh uint32 seed. */
  roadblockSeed?:     number;
  selectedServices?:  readonly number[];
  /** Circuit-authored main loop for the fixed-route opponent. */
  mainRoute?:         readonly number[];
  /** Player chassis; opponents retain their deterministic strategies. */
  carId?:             CarId;
}

export interface EngineRoadTraversal {
  edgeId: string;
  from: number;
  to: number;
  lap: number;
  time: number;
  retreat: boolean;
  completed: boolean;
  interrupted: boolean;
  detourIndex?: number;
}

export interface EngineRouteChange {
  time: number;
  lap: number;
  from: number;
  blockedEdges: string[];
  originalEdges: string[];
  alternativeEdges: string[];
}

export interface EngineCarState {
  id:            number;
  name:          string;
  isHuman:       boolean;
  position:      number;
  status:        'racing' | 'finished' | 'dnf' | 'waiting';
  reason?:       string;
  currentVertex: number;
  route:         number[];
  routeEdgeIds:  string[];
  routeIndex:    number;
  edgeId:        string;
  progress:      number;
  reverse:       boolean;
  speed:         number;
  fuel:          number;
  fuelCapacity:  number;
  nitro:         number;
  nitroCapacity: number;
  nitroUntil:    number;
  completedLaps: number;
  checkpoint:    number;
  distance:      number;
  finishTime:    number | null;
  stoppingUntil: number;
  braking:       boolean;
  lapStartTime:  number;
  fastestLap:    number | null;
  elapsedTime:   number;
  routeHistory: EngineRoadTraversal[];
  routeChanges: EngineRouteChange[];
}

export interface EngineFeedMessage {
  id:      string;
  time:    number;
  message: string;
}

// Fixed timestep for deterministic simulation physics (120 Hz)
const FIXED_STEP = 1 / 120;
const TIME_LIMIT = RACE_TIME_LIMIT_SECONDS;

const canonical = (id: string) => (id.endsWith('~rev') ? id.slice(0, -4) : id);
const distanceWeights: CostWeights = { distance: 1, time: 0, fuel: 0, difficulty: 0, obstacle: 0 };

export class RaceEngine {
  readonly trackName: string;

  private graph:           TrackGraph;
  private readonly setup:  EngineSetup;
  private readonly startId: number;
  private readonly totalLaps: number;
  private readonly initialNitro: number;
  private readonly initialFuel: number;
  private readonly checkpointIds: number[];

  private readonly cars: EngineCarState[] = [];
  private processor!: EventProcessor;
  private readonly initialEvents: readonly RaceEventInput[];

  private readonly feed:        EngineFeedMessage[] = [];
  private readonly definitions = new Map<number, RacerConfig>();
  private readonly bots        = new Map<number, MainRouteBot | ShortcutBot | ShortestDistanceBot>();
  private readonly goals       = new Map<number, number[]>();
  private readonly atVertex    = new Set<number>();
  private readonly dirty       = new Set<number>();
  private readonly retreating = new Set<number>();
  private readonly history = new Map<number, { edgeId: string; reverse: boolean }[]>();
  private readonly roadblocks = new Map<string, number>();
  private readonly closureStops = new Map<number, { progress: number; deceleration: number; turnAt?: number }>();
  private readonly closureCounts = new Map<number, number>();
  private readonly pendingClosures = new Map<number, { blockedEdges: string[]; originalEdges: string[] }>();

  private phase:       'ready' | 'countdown' | 'running' | 'finished' = 'ready';
  private time:        number = -3; // 3-second starting countdown before lights out
  private accumulator: number = 0;
  private sequence:    number = 0;
  private results:     RaceResult[] = [];
  private roadblockRandom = 0;
  private nextRoadblockAt = Infinity;
  private roadblockSequence = 0;

  // ---------------------------------------------------------------------------
  // Constructor
  // ---------------------------------------------------------------------------

  constructor(setup: EngineSetup) {
    this.setup        = structuredClone(setup);
    this.trackName    = setup.trackName;
    this.startId      = setup.startVertexId;
    this.totalLaps    = setup.laps ?? 2;
    this.initialNitro = setup.initialNitro ?? INITIAL_NITRO;
    this.initialFuel  = setup.initialFuel ?? MAX_FUEL;

    if (!Number.isInteger(this.totalLaps) || this.totalLaps < 1 || this.totalLaps > 3) {
      throw new Error('Laps must be between one and three.');
    }
    if (!Number.isFinite(this.initialFuel) || this.initialFuel <= 0 || this.initialFuel > MAX_FUEL) {
      throw new Error('Invalid starting fuel.');
    }
    if (!Number.isInteger(this.initialNitro) || this.initialNitro < 0 || this.initialNitro > MAX_NITRO) {
      throw new Error('Invalid starting nitro.');
    }
    if (setup.roadblockSeed !== undefined && (!Number.isInteger(setup.roadblockSeed) || setup.roadblockSeed < 0 || setup.roadblockSeed > 0xffffffff)) {
      throw new Error('Road closure seed must be a uint32.');
    }

    this.initialEvents = structuredClone(setup.events ?? []);
    this.graph         = new TrackGraph(setup.vertices, setup.edges);

    if (!this.graph.getVertex(this.startId)) {
      throw new Error('Start vertex does not exist.');
    }

    // Extract checkpoints sorted by their 1-based order
    this.checkpointIds = setup.vertices
      .filter((v) => v.type === 'Checkpoint')
      .sort((a, b) => a.checkpointOrder! - b.checkpointOrder!)
      .map((v) => v.id);

    // Validate authored main route if provided
    if (setup.mainRoute) {
      const route       = setup.mainRoute;
      const checkpoints = route.filter((id) => this.checkpointIds.includes(id));

      const isValidLoop =
        route[0] === this.startId &&
        route[route.length - 1] === this.startId &&
        checkpoints.length === this.checkpointIds.length &&
        checkpoints.every((id, idx) => id === this.checkpointIds[idx]) &&
        route.slice(1).every((id, idx) =>
          this.graph.getAllNeighborEdges(route[idx]).some((e) => e.to === id),
        );

      if (!isValidLoop) {
        throw new Error('The main route must be a legal loop through every checkpoint in order.');
      }
    }

    this.initializeCars();
    this._initProcessor();
  }

  // ---------------------------------------------------------------------------
  // Car Grid Setup & Initial Path Planning
  // ---------------------------------------------------------------------------

  private initializeCars(): void {
    this.cars.length = 0;
    this.definitions.clear();
    this.bots.clear();
    this.goals.clear();
    this.atVertex.clear();
    this.dirty.clear();
    this.retreating.clear();
    this.history.clear();
    this.roadblocks.clear();
    this.closureStops.clear();
    this.closureCounts.clear();
    this.pendingClosures.clear();

    const definitions: readonly RacerConfig[] = this.setup.racers ?? [
      { id: 1, name: 'Player', isHuman: true, speed: 85, preset: this.setup.preset ?? 'Balanced', carId: this.setup.carId },
      { id: 2, name: 'Main Apex', isHuman: false, speed: 88, strategy: 'main-route' as const, carId: this.setup.carId ? 'redbull-rb20' : undefined },
      { id: 3, name: 'Shortcut Phantom', isHuman: false, speed: 83, strategy: 'shortcut' as const, carId: this.setup.carId ? 'mclaren-mcl38' : undefined },
      { id: 4, name: 'Metric Shadow', isHuman: false, speed: 86, strategy: 'shortest-distance' as const, carId: this.setup.carId ? 'ferrari-sf24' : undefined },
    ];

    // Compute main route loop for the MainRouteBot if not explicitly provided
    const main = this.setup.mainRoute ? [...this.setup.mainRoute] : [this.startId];
    if (!this.setup.mainRoute) {
      const mainGraph = new TrackGraph(this.setup.vertices, this.setup.edges.filter((e) => !e.isShortcut));
      let current = this.startId;

      for (const goal of [...this.checkpointIds, this.startId]) {
        const route = dijkstra(mainGraph, current, goal, 'Balanced');
        if (!route) {
          main.length = 0;
          break;
        }
        main.push(...route.path.slice(1));
        current = goal;
      }
    }

    const mainBot = new MainRouteBot('main', 'Main route', main);
    mainBot.prepare(this.graph);

    for (const [index, definition] of definitions.entries()) {
      if (definition.carId) getCarProfile(definition.carId);
      if (this.definitions.has(definition.id)) throw new Error('Duplicate racer ID.');
      this.definitions.set(definition.id, definition);

      // Mandatory sequence of goal vertices for the entire race
      const goals = raceWaypoints(
        this.graph,
        this.startId,
        this.checkpointIds,
        this.totalLaps,
        definition.isHuman ? this.setup.selectedServices : [],
      );
      this.goals.set(definition.id, goals);

      // Wire AI bot strategies
      if (!definition.isHuman) {
        if (definition.strategy === 'shortcut') {
          this.bots.set(definition.id, new ShortcutBot('shortcut', definition.name, mainBot));
        } else if (definition.strategy === 'shortest-distance') {
          this.bots.set(definition.id, new ShortestDistanceBot());
        } else {
          this.bots.set(definition.id, mainBot);
        }
      }

      // Initial racer state
      const car: EngineCarState = {
        id:            definition.id,
        name:          definition.name,
        isHuman:       definition.isHuman,
        position:      index + 1,
        currentVertex: this.startId,
        status:        'racing',
        route:         [this.startId],
        routeEdgeIds:  [],
        routeIndex:    0,
        edgeId:        canonical(this.graph.getAllNeighborEdges(this.startId)[0]?.id ?? ''),
        progress:      0,
        reverse:       false,
        speed:         0,
        fuel:          definition.fuel ?? this.initialFuel,
        fuelCapacity:  MAX_FUEL,
        nitro:         this.initialNitro,
        nitroCapacity: MAX_NITRO,
        nitroUntil:    -1,
        completedLaps: 0,
        checkpoint:    0,
        distance:      0,
        finishTime:    null,
        stoppingUntil: 0,
        braking:       false,
        lapStartTime:  0,
        fastestLap:    null,
        elapsedTime:   0,
        routeHistory: [],
        routeChanges: [],
      };

      this.cars.push(car);
      this.history.set(car.id, []);
      this.atVertex.add(car.id);
      this.dirty.add(car.id);

      // Plan initial route
      this.planCar(car);
    }
  }

  private _initProcessor(): void {
    const world: EventWorld = {
      getEdge: (id) => {
        const edge = this.graph.getEdge(id);
        if (!edge) return undefined;
        return {
          status:     edge.status,
          difficulty: edge.difficulty,
          speedCap:   edge.speedCap,
          isShortcut: edge.isShortcut,
        };
      },

      getVertex: (id) => {
        const vertex = this.graph.getVertex(id);
        if (!vertex) return undefined;
        const type = vertex.type === 'FuelStation' || vertex.type === 'NitroPickup' ? vertex.type : 'Other';
        return { type, active: vertex.active };
      },

      setEdgeState: (id, state) => {
        const edge = this.graph.getEdge(id);
        if (edge) {
          const mutableEdge = edge as {
            status: EdgeStatus;
            difficulty: number;
            speedCap?: number;
          };
          mutableEdge.status     = state.status;
          mutableEdge.difficulty = state.difficulty;
          if (state.speedCap !== undefined) {
            mutableEdge.speedCap = state.speedCap;
          } else {
            delete mutableEdge.speedCap;
          }

          const revEdge = this.graph.getEdge(`${id}~rev`);
          if (revEdge) {
            const mutableRev = revEdge as {
              status: EdgeStatus;
              difficulty: number;
              speedCap?: number;
            };
            mutableRev.status     = state.status;
            mutableRev.difficulty = state.difficulty;
            if (state.speedCap !== undefined) {
              mutableRev.speedCap = state.speedCap;
            } else {
              delete mutableRev.speedCap;
            }
          }
        }
      },

      setVertexActive: (id, active) => {
        this.graph.setStationActive(id, active);
      },
    };

    this.processor = new EventProcessor(world);
    for (const ev of this.initialEvents) {
      this.processor.schedule(ev);
    }
    this.roadblockRandom = this.setup.roadblockSeed ?? 0;
    this.roadblockSequence = 0;
    this.nextRoadblockAt = this.setup.roadblockSeed === undefined ? Infinity : 6 + this.randomRoadblockValue() * 4;
  }

  // ---------------------------------------------------------------------------
  // Lifecycle & User Controls
  // ---------------------------------------------------------------------------

  /** Begin start countdown sequence. */
  start(): void {
    if (this.phase === 'ready') {
      this.phase = 'countdown';
    }
  }

  /** Reset engine to starting grid. */
  restart(): void {
    this.graph        = new TrackGraph(this.setup.vertices, this.setup.edges);
    this.phase        = 'ready';
    this.time         = -3;
    this.accumulator  = 0;
    this.sequence     = 0;
    this.feed.length  = 0;
    this.results      = [];

    this.initializeCars();
    this._initProcessor();
  }

  /** Activate nitro boost on the specified racer (defaults to human player). */
  activateNitro(racerId?: number): boolean {
    const car = this.cars.find((c) => (racerId === undefined ? c.isHuman : c.id === racerId));

    if (
      !car ||
      this.phase !== 'running' ||
      car.status !== 'racing' ||
      car.stoppingUntil > this.time ||
      car.nitro <= 0 ||
      car.nitroUntil > this.time
    ) {
      return false;
    }

    car.nitro--;
    car.nitroUntil = this.time + NITRO_DURATION_SECONDS;
    this.dirty.add(car.id);
    this._log(`${car.name}: Nitro engaged!`);
    return true;
  }

  /** Dynamically block an edge during race. */
  blockEdge(id: string): void {
    this.graph.blockEdge(id);
    this.placeRoadblock(canonical(id));
    this.invalidateRoutes();
    this._log(`Race Control: Road ${id} has been closed.`);
  }

  /** Dynamically unblock an edge during race. */
  unblockEdge(id: string): void {
    this.graph.unblockEdge(id);
    this.roadblocks.delete(canonical(id));
    this.invalidateRoutes();
    this._log(`Race Control: Road ${id} has been reopened.`);
  }

  /** Schedule a dynamic race event. */
  scheduleEvent(event: RaceEventInput): void {
    this.processor.schedule(event);
  }

  private invalidateRoutes(): void {
    for (const car of this.cars) {
      this.dirty.add(car.id);
      if (car.status === 'finished' || car.status === 'dnf') continue;
      const remaining = car.routeEdgeIds.slice(car.routeIndex);
      const blocked = remaining.filter(id => this.graph.getEdge(id)?.status === 'Blocked').map(canonical);
      if (blocked.length) {
        const pending = this.pendingClosures.get(car.id);
        this.pendingClosures.set(car.id, {
          blockedEdges: [...new Set([...(pending?.blockedEdges ?? []), ...blocked])],
          originalEdges: pending?.originalEdges ?? [...remaining],
        });
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Physics Ticking Loop
  // ---------------------------------------------------------------------------

  /** Step simulation forward by `seconds` using fixed 120Hz sub-stepping. */
  step(seconds: number): void {
    if (!Number.isFinite(seconds) || seconds < 0 || this.phase === 'ready' || this.phase === 'finished') {
      return;
    }

    this.accumulator += seconds;

    while (this.accumulator + 1e-10 >= FIXED_STEP && this.phase !== 'finished') {
      this.accumulator = Math.max(0, this.accumulator - FIXED_STEP);

      // Countdown phase before green light
      if (this.time < 0) {
        this.time = Math.min(0, this.time + FIXED_STEP);
        if (this.time > -1e-9) {
          this.time  = 0;
          this.phase = 'running';
          this._log('Lights out! Race underway!');
          this.applyEvents();
          for (const car of this.cars) {
            if (this.dirty.has(car.id) && this.atVertex.has(car.id)) {
              this.planCar(car);
            }
          }
        }
        continue;
      }

      // Live race simulation sub-steps aligned to event boundaries
      let remaining = FIXED_STEP;
      while (remaining > 1e-9) {
        this.applyEvents();
        const next = Math.min(this.processor.nextTime ?? Infinity, this.nextRoadblockAt);
        const dt   = Math.min(remaining, Math.max(0, next - this.time));

        if (dt <= 1e-9) {
          this.time = next!;
          this.applyEvents();
          continue;
        }

        for (const car of this.cars) {
          this.advanceCar(car, dt);
        }

        this.time += dt;
        remaining -= dt;
        this.applyEvents();
      }

      // Check max race time limit (600s)
      if (this.time >= TIME_LIMIT) {
        for (const car of this.cars) {
          if (car.status !== 'finished' && car.status !== 'dnf') {
            this.dnf(car, 'Race time limit reached.');
          }
        }
      }

      // Conclude race when all cars reach final state
      if (this.cars.every((c) => c.status === 'finished' || c.status === 'dnf')) {
        this.phase = 'finished';
        this.finalizeResults();
        this._log('Race completed! All positions finalized.');
      }
    }
  }

  // ---------------------------------------------------------------------------
  // State Accessors
  // ---------------------------------------------------------------------------

  getState() {
    // Sort cars by race order to compute positions
    for (const car of this.cars) {
      car.position = 1 + this.cars.filter((other) => this.compareCars(other, car) < 0).length;
    }

    return {
      phase:           this.phase,
      clock:           Math.max(0, this.time),
      countdown:       this.phase === 'countdown' ? Math.max(1, Math.ceil(-this.time - 1e-8)) : null,
      totalLaps:       this.totalLaps,
      checkpointCount: this.checkpointIds.length,
      cars: this.cars.map((car) => ({
        ...car,
        route:        [...car.route],
        routeEdgeIds: [...car.routeEdgeIds],
        routeHistory: car.routeHistory.map(road => ({ ...road })),
        routeChanges: car.routeChanges.map(change => ({ ...change, blockedEdges: [...change.blockedEdges],
          originalEdges: [...change.originalEdges], alternativeEdges: [...change.alternativeEdges] })),
        strategy:     this.definitions.get(car.id)?.strategy ?? (car.isHuman ? 'player' : 'main-route'),
        preset:       this.definitions.get(car.id)?.preset ?? this.setup.preset ?? 'Balanced',
      })),
      events:     this.feed.map((event) => ({ ...event })),
      routeEdges: this.cars.find((car) => car.isHuman)?.routeEdgeIds.map(canonical) ?? [],
      roadblocks: [...this.roadblocks].map(([edgeId, progress]) => ({ edgeId, progress })),
      vertices:   this.graph.getVertices().map((vertex) => ({ ...vertex })),
      edges:      this.graph.getEdges().filter((edge) => !edge.id.endsWith('~rev')).map((edge) => ({ ...edge })),
    };
  }

  getResults(): readonly RaceResult[] {
    return this.results.map((result) => ({ ...result }));
  }

  // ---------------------------------------------------------------------------
  // Car Path Planning & Fuel Optimization
  // ---------------------------------------------------------------------------

  private planCar(car: EngineCarState): void {
    this.dirty.delete(car.id);
    const avoidsClosure = car.routeEdgeIds.slice(car.routeIndex).some(id => this.graph.getEdge(id)?.status === 'Blocked');

    const goals = this.goals.get(car.id)!;
    while (goals[0] === car.currentVertex) {
      goals.shift();
    }

    const definition = this.definitions.get(car.id)!;
    const bot        = this.bots.get(car.id);
    const preset     = definition.preset ?? this.setup.preset ?? 'Balanced';

    // Route search using bot strategy or human A* preset
    const path: number[] = [car.currentVertex];
    const edgeIds: string[] = [];
    let current  = car.currentVertex;
    let ordinary = true;
    let fuel     = car.fuel;

    for (const goal of goals) {
      const route = bot
        ? bot.planNextLeg(this.graph, current, [goal], this.startId, fuel)
        : astar(this.graph, current, goal, preset);

      if (!route) {
        ordinary = false;
        break;
      }

      const forecast = forecastRouteFuel(this.graph, route, fuel);
      if (!forecast.feasible || route.path[0] !== current || route.path[route.path.length - 1] !== goal) {
        ordinary = false;
        break;
      }

      fuel = forecast.remainingFuel;
      path.push(...route.path.slice(1));
      edgeIds.push(...route.edgeIds);
      current = goal;
    }

    let journey: FuelJourney | null = ordinary ? { path, edgeIds, purchases: [], states: 0 } : null;

    // If direct route is not feasible, plan fuel-journey with pit stops
    if (!journey) {
      const profile   = definition.strategy === 'shortest-distance' ? distanceWeights : definition.strategy === 'shortcut' ? 'Speed' : preset;
      const main      = bot instanceof MainRouteBot || bot instanceof ShortcutBot ? bot.defaultRoute : [];
      const mainEdges = new Set<string>();

      for (let i = 0; i < main.length - 1; i++) {
        for (const edge of this.graph.getNeighbors(main[i])) {
          if (edge.to === main[i + 1]) {
            mainEdges.add(canonical(edge.id));
          }
        }
      }

      journey = planFuelJourney(
        this.graph,
        car.currentVertex,
        goals,
        car.fuel,
        profile,
        (edge) =>
          mainEdges.size
            ? mainEdges.has(canonical(edge.id))
              ? 1
              : 5
            : definition.strategy === 'shortcut' && edge.isShortcut
              ? 0.5
              : 1,
      );
    }

    car.route        = journey?.path ?? [car.currentVertex];
    car.routeEdgeIds = journey?.edgeIds ?? [];
    car.routeIndex   = 0;

    if (journey?.edgeIds.length) {
      const pending = this.pendingClosures.get(car.id);
      if (pending && pending.blockedEdges.some(id => this.graph.getEdge(id)?.status === 'Blocked')) {
        car.routeChanges.push({ time: Math.max(0, this.time), lap: car.completedLaps + 1, from: car.currentVertex,
          blockedEdges: [...pending.blockedEdges], originalEdges: [...pending.originalEdges], alternativeEdges: [...journey.edgeIds] });
      }
      this.pendingClosures.delete(car.id);
      const edge   = this.graph.getEdge(journey.edgeIds[0])!;
      car.edgeId   = canonical(edge.id);
      car.reverse  = edge.id.endsWith('~rev');
      car.progress = 0;
      car.status   = 'racing';
      car.reason   = undefined;
      if (avoidsClosure && this.phase === 'running') {
        this._log(`${car.name}: Route recalculated to avoid a blocked road.`);
      }
    } else if (goals.length) {
      let curr = car.currentVertex;
      const reachable = goals.every((goal) => {
        const route = dijkstra(this.graph, curr, goal, preset);
        curr = goal;
        return Boolean(route);
      });

      if (reachable) {
        this.dnf(car, 'Fuel exhausted.');
      } else {
        if (this.canRetreat(car, this.graph)) {
          const previous = this.history.get(car.id)!.pop()!;
          car.edgeId = previous.edgeId;
          car.reverse = !previous.reverse;
          car.progress = 0;
          this.beginRetreat(car);
          return;
        }
        car.status = 'waiting';
        car.reason = 'Waiting for a legal route to reopen.';
        car.speed  = 0;
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Car Advancement Along Edges
  // ---------------------------------------------------------------------------

  private advanceCar(car: EngineCarState, dt: number): void {
    if (car.status === 'finished' || car.status === 'dnf') return;

    car.elapsedTime = this.time + dt;

    // Pit stop waiting timer
    if (car.stoppingUntil > this.time) {
      car.speed   = 0;
      car.braking = false;
      return;
    }

    // A closure on an occupied road allows emergency retreat to its entrance.
    // Preserve the exact map position while reversing the travel direction.
    if (!this.atVertex.has(car.id) && !this.retreating.has(car.id)
      && this.graph.getEdge(car.edgeId)?.status === 'Blocked'
      && (this.closureStops.has(car.id) || this.canReachGoals(car, this.graph, car.currentVertex) || this.canRetreat(car, this.graph))) {
      this.stopBeforeRoadblock(car, dt);
      return;
    }
    this.closureStops.delete(car.id);

    // Departure logic at vertex
    if (this.atVertex.has(car.id)) {
      if (this.refuelCar(car, this.time)) return;
      if (this.dirty.has(car.id)) this.planCar(car);
      if (!this.isRacing(car)) return;
      if (!this.atVertex.has(car.id)) {
        this.advanceCar(car, dt);
        return;
      }

      let edge = this.graph.getEdge(car.routeEdgeIds[car.routeIndex]);
      if (!edge || edge.status === 'Blocked') {
        this.planCar(car);
        edge = this.graph.getEdge(car.routeEdgeIds[0]);
      }

      if (!edge || !this.isRacing(car)) return;
      if (edge.from !== car.currentVertex) throw new Error('Route does not depart from the current vertex.');
      if (edgeFuel(edge) > car.fuel + 1e-8) {
        this.dnf(car, 'Fuel exhausted.');
        return;
      }

      car.edgeId   = canonical(edge.id);
      car.reverse  = edge.id.endsWith('~rev');
      car.progress = 0;
      this.atVertex.delete(car.id);
      this.recordRoadTraversal(car, false);
    }

    // Traversal physics along edge
    const edge       = this.graph.getEdge(car.edgeId)!;
    const boosted    = car.nitroUntil > this.time;
    const speedMult  = boosted ? NITRO_SPEED_MULTIPLIER : 1;
    const definition = this.definitions.get(car.id)!;
    const profile    = definition.carId ? getCarProfile(definition.carId) : undefined;
    const baseSpeed  = (profile?.speed ?? definition.speed) * speedMult;
    const remaining  = edge.distance * (1 - car.progress);

    // Target speed accounting for difficulty and braking curve
    let target = Math.min(
      baseSpeed / (1 + (profile?.difficultyPenalty ?? 0.08) * (edge.difficulty - 1)),
      Math.sqrt(400 + 90 * remaining),
    );

    if (edge.speedCap !== undefined) {
      target = Math.min(target, edge.speedCap);
    }

    car.braking = car.speed > target + 1;
    car.speed   = Math.max(
      0,
      car.speed + Math.max(-45 * dt, Math.min((profile?.acceleration ?? 14) * speedMult * dt, target - car.speed)),
    );

    if (edge.speedCap !== undefined) {
      car.speed = Math.min(car.speed, edge.speedCap);
    }

    const travel = edge.distance === 0 ? 0 : Math.min(remaining, car.speed * dt);
    const fuel   = edge.distance === 0
      ? edgeFuel(edge)
      : (travel / edge.distance) * edgeFuel(edge) * (boosted ? NITRO_FUEL_MULTIPLIER : 1);

    if (fuel > car.fuel + 1e-8) {
      this.dnf(car, 'Fuel exhausted.');
      return;
    }

    car.fuel     = Math.max(0, car.fuel - fuel);
    car.distance += this.retreating.has(car.id) ? -travel : travel;
    car.progress = edge.distance === 0 ? 1 : Math.min(1, car.progress + travel / edge.distance);

    // Still moving along current edge
    if (car.progress < 1 - 1e-9) return;

    // Arrived at destination vertex
    car.currentVertex = car.reverse ? edge.from : edge.to;
    this.atVertex.add(car.id);
    const traversal = car.routeHistory.at(-1);
    if (traversal) traversal.completed = true;

    if (this.retreating.delete(car.id)) {
      this.dirty.add(car.id);
      this._log(`${car.name}: Returned to junction ${car.currentVertex}; recalculating route.`);
      return;
    }
    this.history.get(car.id)!.push({ edgeId: car.edgeId, reverse: car.reverse });

    const goals = this.goals.get(car.id)!;
    while (goals[0] === car.currentVertex) {
      goals.shift();
    }

    // Checkpoint verification
    if (car.currentVertex === this.checkpointIds[car.checkpoint]) {
      car.checkpoint++;
      this._log(`${car.name}: Checkpoint ${car.checkpoint} reached.`);
    }

    // Lap completion check
    if (car.currentVertex === this.startId && car.checkpoint === this.checkpointIds.length) {
      car.completedLaps++;
      const duration    = this.time + dt - car.lapStartTime;
      car.lapStartTime  = this.time + dt;
      car.fastestLap    = Math.min(car.fastestLap ?? Infinity, duration);

      this._log(`${car.name}: Lap ${car.completedLaps} finished in ${duration.toFixed(2)}s.`);

      if (car.completedLaps >= this.totalLaps) {
        car.status     = 'finished';
        car.speed      = 0;
        car.finishTime = this.time + dt;
        return;
      }

      car.checkpoint = 0;
    }

    // Service vertices: refuel & nitro pickup
    const vertex = this.graph.getVertex(car.currentVertex)!;
    this.refuelCar(car, this.time + dt);

    if (vertex.type === 'NitroPickup' && car.nitro < MAX_NITRO && this.processor.collectNitro(vertex.id)) {
      car.nitro++;
      this._log(`${car.name}: Nitro charge collected!`);
    }

    car.routeIndex++;
    if (car.routeIndex >= car.routeEdgeIds.length && goals.length) {
      this.dirty.add(car.id);
    }
  }

  // ---------------------------------------------------------------------------
  // Event Application & Refueling Rules
  // ---------------------------------------------------------------------------

  private applyEvents(): void {
    if (this.time + 1e-9 >= this.nextRoadblockAt) this.scheduleRandomRoadblock();
    for (const batch of this.processor.advanceTo(this.time)) {
      for (const event of batch.events) {
        this._log(`Event ${event.eventId}: ${event.outcome}`);
      }

      if (batch.changedEdges.length || batch.changedVertices.length) {
        this.invalidateRoutes();
      }
      for (const id of batch.changedEdges) {
        if (this.graph.getEdge(id)?.status === 'Blocked') {
          this.placeRoadblock(id);
          this._log(`Race Control: Road ${id} blocked. Cars will reroute or turn back to an available junction.`);
        } else {
          this.roadblocks.delete(id);
          if (batch.events.some(event => event.eventId.startsWith('random-road-open-'))) this._log(`Race Control: Road ${id} reopened.`);
        }
      }
    }
  }

  private randomRoadblockValue(): number {
    this.roadblockRandom = (Math.imul(this.roadblockRandom, 1664525) + 1013904223) >>> 0;
    return this.roadblockRandom / 0x100000000;
  }

  private canReachGoals(car: EngineCarState, graph: TrackGraph, from: number): boolean {
    let current = from;
    return this.goals.get(car.id)!.every(goal => {
      const route = dijkstra(graph, current, goal, 'Balanced');
      current = goal;
      return route !== null;
    });
  }

  private canRetreat(car: EngineCarState, graph: TrackGraph): boolean {
    return this.history.get(car.id)!.some(previous => {
      const edge = graph.getEdge(previous.edgeId) ?? this.graph.getEdge(previous.edgeId)!;
      return this.canReachGoals(car, graph, previous.reverse ? edge.to : edge.from);
    });
  }

  private beginRetreat(car: EngineCarState): void {
    const previous = car.routeHistory.at(-1);
    if (previous && !previous.completed) previous.interrupted = true;
    this.retreating.add(car.id);
    this.atVertex.delete(car.id);
    this.dirty.add(car.id);
    car.status = 'racing';
    car.reason = undefined;
    car.speed = 0;
    car.braking = true;
    this.recordRoadTraversal(car, true);
    this._log(`${car.name}: Road blocked ahead; turning back to find another path.`);
  }

  private recordRoadTraversal(car: EngineCarState, retreat: boolean): void {
    const edge = this.graph.getEdge(car.edgeId)!;
    car.routeHistory.push({ edgeId: car.edgeId, from: car.reverse ? edge.to : edge.from,
      to: car.reverse ? edge.from : edge.to, lap: car.completedLaps + 1, time: Math.max(0, this.time),
      retreat, completed: false, interrupted: false,
      detourIndex: !retreat && car.routeChanges.length ? car.routeChanges.length - 1 : undefined });
  }

  private roadblockGap(edge: Edge): number {
    const from = this.graph.getVertex(edge.from)!, to = this.graph.getVertex(edge.to)!;
    return edge.distance * Math.min(0.4, 32 / Math.max(1, Math.hypot(to.x - from.x, to.y - from.y)));
  }

  private placeRoadblock(id: string): void {
    if (this.roadblocks.has(id)) return;
    const edge = this.graph.getEdge(id)!;
    const occupants = this.cars.filter(car => car.edgeId === id && !this.atVertex.has(car.id)
      && !this.retreating.has(car.id) && car.status === 'racing');
    const lead = occupants.sort((a, b) => b.progress - a.progress)[0];
    if (!lead || edge.distance === 0) { this.roadblocks.set(id, 0.5); return; }
    const gap = this.roadblockGap(edge);
    const ahead = Math.max(...occupants.filter(car => car.reverse === lead.reverse)
      .map(car => car.progress + (car.speed * car.speed / 90 + car.speed * FIXED_STEP + gap) / edge.distance));
    const progress = Math.min(1, ahead);
    this.roadblocks.set(id, lead.reverse ? 1 - progress : progress);
  }

  /** Brake to a standstill with room for the car's nose, pause, then turn back. */
  private stopBeforeRoadblock(car: EngineCarState, dt: number): void {
    const edge = this.graph.getEdge(car.edgeId)!;
    this.placeRoadblock(car.edgeId);
    let stop = this.closureStops.get(car.id);
    if (!stop) {
      const barrier = this.roadblocks.get(car.edgeId)!;
      const ahead = car.reverse ? 1 - barrier : barrier;
      const progress = Math.max(car.progress, ahead - this.roadblockGap(edge) / Math.max(1, edge.distance));
      const distance = (progress - car.progress) * edge.distance;
      stop = { progress, deceleration: Math.max(45, car.speed * car.speed / Math.max(0.001, 2 * distance)) };
      this.closureStops.set(car.id, stop);
      this._log(`${car.name}: Braking before the road barrier.`);
    }
    car.braking = true;
    if (stop.turnAt !== undefined) {
      if (this.time + 1e-9 >= stop.turnAt) {
        car.reverse = !car.reverse;
        car.progress = 1 - car.progress;
        car.currentVertex = car.reverse ? edge.to : edge.from;
        this.closureStops.delete(car.id);
        this.beginRetreat(car);
      }
      return;
    }
    const speed = Math.max(0, car.speed - stop.deceleration * dt);
    const travel = Math.min(Math.max(0, (stop.progress - car.progress) * edge.distance), (car.speed + speed) * 0.5 * dt);
    const fuel = edge.distance ? travel / edge.distance * edgeFuel(edge) * (car.nitroUntil > this.time ? NITRO_FUEL_MULTIPLIER : 1) : 0;
    if (fuel > car.fuel + 1e-8) { this.dnf(car, 'Fuel exhausted.'); return; }
    car.fuel = Math.max(0, car.fuel - fuel);
    car.distance += travel;
    car.progress += edge.distance ? travel / edge.distance : 0;
    car.speed = speed;
    if (speed < 0.01 || car.progress >= stop.progress - 1e-9) {
      car.speed = 0;
      stop.turnAt = this.time + dt + 0.35;
    }
  }

  /** Prefer occupied roads so closures visibly trigger a turn back and detour. */
  private scheduleRandomRoadblock(): void {
    this.nextRoadblockAt = this.time + 28 + this.randomRoadblockValue() * 12;
    const active = this.cars.filter(car => car.status !== 'finished' && car.status !== 'dnf');
    const upcoming = (car: EngineCarState) => car.routeEdgeIds
      .slice(car.routeIndex, car.routeIndex + 7)
      .map(canonical);
    const occupied = (car: EngineCarState) => !this.atVertex.has(car.id) && !this.retreating.has(car.id)
      && car.progress >= 0.12 && car.progress <= 0.85 ? [car.edgeId] : [];
    const order = active.map(car => ({ car, tie: this.randomRoadblockValue() }))
      .sort((a, b) => (this.closureCounts.get(a.car.id) ?? 0) - (this.closureCounts.get(b.car.id) ?? 0) || a.tie - b.tie);
    const groups = order.map(({ car }) => ({ car, ids: occupied(car) }));
    if (this.roadblockSequence > 0) groups.push(...order.map(({ car }) => ({ car, ids: upcoming(car) })));
    for (const { car: targeted, ids } of groups) {
      const candidates = [...new Set(ids)].filter(id => this.graph.getEdge(id)?.status === 'Open');
      while (candidates.length) {
        const index = Math.floor(this.randomRoadblockValue() * candidates.length);
        const [id] = candidates.splice(index, 1);
        // Use an isolated graph for feasibility checks; live event state stays untouched.
        const detour = new TrackGraph(this.graph.getVertices(), this.graph.getEdges()
          .filter(edge => !edge.id.endsWith('~rev') && canonical(edge.id) !== id));
        const safe = active.every(car => {
          const edge = this.graph.getEdge(car.edgeId)!;
          const current = this.atVertex.has(car.id) || car.edgeId === id
            ? car.currentVertex : car.reverse ? edge.from : edge.to;
          // Do not close a mandatory connector and force a trip back around the
          // lap. Occupants need a detour at this road's entrance; other cars
          // need one ahead. Reserve fuel for reaching that junction as well.
          const portion = this.atVertex.has(car.id) ? 0 : car.edgeId === id ? car.progress : 1 - car.progress;
          const brakingPortion = car.edgeId === id && !this.atVertex.has(car.id) && edge.distance
            ? 2 * (car.speed * car.speed / 90 + car.speed * FIXED_STEP) / edge.distance : 0;
          const reserve = (portion + brakingPortion) * edgeFuel(edge) * (car.nitroUntil > this.time ? NITRO_FUEL_MULTIPLIER : 1);
          if (car.edgeId === id && !this.atVertex.has(car.id)
            && (1 - car.progress) * edge.distance < car.speed * car.speed / 90 + car.speed * FIXED_STEP + this.roadblockGap(edge)) return false;
          return car.fuel >= reserve && this.canReachGoals(car, detour, current)
            && planFuelJourney(detour, current, this.goals.get(car.id)!, car.fuel - reserve, 'Balanced') !== null;
        });
        if (!safe) continue;
        const sequence = this.roadblockSequence++;
        this.closureCounts.set(targeted.id, (this.closureCounts.get(targeted.id) ?? 0) + 1);
        this._log(`Race Control: Closure on ${targeted.name}'s route (${id}).`);
        const duration = 18 + this.randomRoadblockValue() * 6;
        this.processor.schedule({ eventId: `random-road-block-${sequence}`, triggerTime: this.time,
          effect: { type: 'road-blockage', edgeId: id, blocked: true } });
        this.processor.schedule({ eventId: `random-road-open-${sequence}`, triggerTime: this.time + duration,
          effect: { type: 'road-blockage', edgeId: id, blocked: false } });
        return;
      }
    }
    // A narrow section may have no legal detour yet. Try again shortly.
    this.nextRoadblockAt = this.time + 2;
  }

  /** Refueling logic shared identically across human and bot racers. */
  private refuelCar(car: EngineCarState, arrivalTime: number): boolean {
    const vertex = this.graph.getVertex(car.currentVertex);

    if (
      car.status === 'finished' ||
      car.status === 'dnf' ||
      car.stoppingUntil > arrivalTime ||
      vertex?.type !== 'FuelStation' ||
      !vertex.active ||
      !belowRefuelThreshold(car.fuel)
    ) {
      return false;
    }

    const amount      = Math.min(MAX_STATION_PURCHASE, MAX_FUEL - car.fuel);
    car.fuel         += amount;
    car.stoppingUntil = arrivalTime + REFUEL_STOP_SECONDS;
    car.speed         = 0;
    car.braking       = false;

    this.dirty.add(car.id);
    this._log(`${car.name}: Pit stop refuelling (+${amount.toFixed(1)} fuel).`);
    return true;
  }

  private isRacing(car: EngineCarState): boolean {
    return car.status === 'racing';
  }

  private dnf(car: EngineCarState, reason: string): void {
    car.status = 'dnf';
    car.reason = reason;
    car.speed  = 0;
    this._log(`${car.name}: DNF (${reason})`);
  }

  /**
   * Deterministic car comparison for position ranking:
   *   1. Finished cars rank above unfinished.
   *   2. Finished: lowest finishTime ASC, then id ASC.
   *   3. In-progress: completedLaps DESC, checkpoint DESC, distance DESC, then id ASC.
   */
  private compareCars(a: EngineCarState, b: EngineCarState): number {
    if (a.status === 'finished' || b.status === 'finished') {
      if (a.status !== 'finished') return 1;
      if (b.status !== 'finished') return -1;
      return a.finishTime! - b.finishTime! || a.id - b.id;
    }

    return (
      b.completedLaps - a.completedLaps ||
      b.checkpoint - a.checkpoint ||
      (this.phase === 'finished' ? a.elapsedTime - b.elapsedTime : b.distance - a.distance) ||
      a.id - b.id
    );
  }

  private finalizeResults(): void {
    this.results = [...this.cars]
      .sort((a, b) => this.compareCars(a, b))
      .map((car, index) => ({
        raceId:         `race-${this.trackName.toLowerCase().replace(/\s+/g, '-')}`,
        racerId:        String(car.id),
        finishPosition: index + 1,
        finishTime:     car.finishTime,
        fastestLap:     car.fastestLap,
        bonusPoints:    0,
        pointsAwarded:  car.status === 'dnf' ? 0 : pointsForPosition(index + 1),
        dnfReason:      car.reason,
      }));
  }

  private _log(message: string): void {
    this.feed.push({
      id:      `msg-${this.sequence++}`,
      time:    Math.max(0, this.time),
      message,
    });

    if (this.feed.length > 100) {
      this.feed.shift();
    }
  }
}
