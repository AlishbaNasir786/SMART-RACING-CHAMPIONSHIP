import type { TrackMapData, MapCar } from '../components/map/map-model';
import type { EngineRoadTraversal, EngineRouteChange } from '../../shared/race-contracts';

/** Presentation contracts only. Core game records/configuration remain shared work. */
export interface RacerView extends MapCar {
  carModel?: string;
  secondaryColor?: string;
  isHuman: boolean;
  position: number;
  status: 'racing' | 'finished' | 'dnf' | 'waiting';
  statusReason?: string;
  fuel: number;
  fuelCapacity: number;
  nitro: number;
  nitroCapacity: number;
  lap: number;
  checkpoint: number;
  speedKph?: number;
  rpm?: number;
  gear?: number;
  braking?: boolean;
  boosting?: boolean;
  refueling?: boolean;
  refuelRemaining?: number;
  finishTime?: number | null;
  /** Actual engine plan, including directed ~rev traversal IDs, from the current road onward. */
  plannedEdges?: readonly string[];
  routingLabel?: string;
  routeHistory?: readonly EngineRoadTraversal[];
  routeChanges?: readonly EngineRouteChange[];
}

export interface RaceViewState {
  pendingRefuel?: { stationId: number; fuel: number; eligible: boolean; amount: number; stopSeconds: number } | null;
  phase: 'ready' | 'countdown' | 'running' | 'finished';
  countdown?: number | null;
  clock: number;
  totalLaps: number;
  checkpointCount: number;
  track: TrackMapData;
  cars: readonly RacerView[];
  events: readonly { id: string; time: number; message: string }[];
  routeEdges: readonly string[];
}

export interface RaceDriver {
  kind: 'live' | 'replay' | 'demo';
  runtime?: 'python';
  getState(): RaceViewState;
  start(): void | Promise<void>;
  step(seconds: number): void | Promise<void>;
  restart(): void | Promise<void>;
  activateNitro?(): void | Promise<void>;
  chooseRefuel?(stationId: number, refuel: boolean): void | Promise<void>;
  dispose?(): void;
  /** Replay only: presentation seeking never rewinds a live engine. */
  seek?(seconds: number): void;
  duration?: number;
}

export function formatRaceTime(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds)) return '—';
  const tenths = Math.max(0, Math.floor(seconds * 10));
  return `${Math.floor(tenths / 600).toString().padStart(2, '0')}:${Math.floor(tenths / 10) % 60 < 10 ? '0' : ''}${Math.floor(tenths / 10) % 60}.${tenths % 10}`;
}
