import type { EngineSetup, EngineSnapshot, RaceReply } from '../shared/race-contracts';
import type { RaceResult } from '../core/types';

export type { EngineSnapshot } from '../shared/race-contracts';

/** Both engines expose snapshots; the HTTP implementation caches Python's reply. */
export interface RaceEnginePort {
  getState(): EngineSnapshot;
  getResults(): readonly RaceResult[];
  start(): void | Promise<void>;
  step(seconds: number): void | Promise<void>;
  restart(): void | Promise<void>;
  activateNitro(): unknown;
  chooseRefuel?(stationId: number, refuel: boolean): void | Promise<void>;
  dispose?(): void;
}

async function requestRace(body: object, signal?: AbortSignal): Promise<RaceReply> {
  let response: Response;
  try {
    response = await fetch('/python-api/race', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body), signal: signal ?? AbortSignal.timeout(30_000),
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new Error('Python race engine is unavailable. Run npm run python:serve and prepare the race again.', { cause: error });
  }
  if (response.status === 404) throw new Error('Python race service is out of date. Restart npm run python:serve.');
  let reply: RaceReply & { error?: { message: string } };
  try {
    reply = await response.json() as typeof reply;
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new Error(`Python race service returned an empty or invalid response (HTTP ${response.status}). Restart with npm run dev to start both the frontend and Python engine.`, { cause: error });
  }
  if (!reply || typeof reply !== 'object') throw new Error('Python race engine returned an invalid snapshot.');
  if (!response.ok) throw new Error(reply.error?.message ?? 'Python race update failed.');
  if (reply.runtime !== 'python' || !reply.sessionId || !reply.state || !Array.isArray(reply.state.cars) || !Array.isArray(reply.results)) {
    throw new Error('Python race engine returned an invalid snapshot.');
  }
  return reply;
}

export class PythonRaceEngine implements RaceEnginePort {
  private queue: Promise<void> = Promise.resolve();
  private failure: unknown;
  private closed = false;

  private constructor(private reply: RaceReply, private readonly onChampionship?: (value: unknown) => void) {}

  static fromReply(reply: RaceReply, onChampionship?: (value: unknown) => void): PythonRaceEngine {
    return new PythonRaceEngine(reply, onChampionship);
  }

  static async create(setup: EngineSetup, signal?: AbortSignal, interactiveRefueling = false): Promise<PythonRaceEngine> {
    return new PythonRaceEngine(await requestRace({ action: 'create', setup: { ...setup, interactiveRefueling } }, signal));
  }

  getState(): EngineSnapshot { return structuredClone(this.reply.state); }
  getResults(): readonly RaceResult[] { return structuredClone(this.reply.results); }

  private command(action: string, details: object = {}): Promise<void> {
    const update = this.queue.then(async () => {
      if (this.closed) throw new Error('This Python race has been closed.');
      // Never retry an ambiguous step automatically: the server may have applied it.
      if (this.failure) throw this.failure;
      try {
        this.reply = await requestRace({ action, sessionId: this.reply.sessionId, ...details });
        if (this.reply.championship) this.onChampionship?.(this.reply.championship);
      } catch (error) {
        this.failure = error;
        throw error;
      }
    });
    this.queue = update.catch(() => {});
    return update;
  }

  start(): Promise<void> { return this.command('start'); }
  step(seconds: number): Promise<void> { return this.command('step', { seconds }); }
  restart(): Promise<void> { return this.command('restart'); }
  activateNitro(): Promise<void> { return this.command('nitro'); }
  chooseRefuel(stationId: number, refuel: boolean): Promise<void> { return this.command('refuel', { stationId, refuel }); }

  dispose(): void {
    if (this.closed) return;
    this.closed = true;
    void this.queue.then(() => fetch('/python-api/race', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'close', sessionId: this.reply.sessionId }),
      signal: AbortSignal.timeout(5000),
    })).catch(() => {});
  }
}
