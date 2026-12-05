import type { Vertex, Edge, CostPreset, RaceResult } from '../core/types';
import type { CarId } from '../core/cars';
export interface EngineSetup {
  trackName:          string;
  vertices:           readonly Vertex[];
  edges:              readonly Edge[];
  startVertexId:      number;
  laps?:              number;
  initialNitro?:      number;
  initialFuel?:       number;
  racers?:            readonly object[];
  preset?:            CostPreset;
  events?:            readonly object[];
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
  detourEdges?: string[];
  originalSection?: string[];
  rejoinVertex?: number;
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
  upcomingEdgeIds?: string[];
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


export interface RefuelDecision { stationId: number; fuel: number; eligible: boolean; amount: number; stopSeconds: number }
export interface EngineSnapshot {
 phase: 'ready' | 'countdown' | 'running' | 'finished';
 clock: number; countdown: number | null; totalLaps: number; checkpointCount: number;
 cars: (EngineCarState & {strategy: string; preset: CostPreset})[];
 events: EngineFeedMessage[]; routeEdges: string[]; roadblocks: {edgeId: string; progress: number}[];
 vertices: Vertex[]; edges: Edge[]; pendingRefuel?: RefuelDecision | null;
}
export interface RaceReply { runtime: 'python'; sessionId: string; state: EngineSnapshot; results: RaceResult[]; championship?: unknown }
