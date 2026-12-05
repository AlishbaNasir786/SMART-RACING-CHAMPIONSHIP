import type { LabAlgorithm, LabStep, LabValue } from './algorithm-lab';
import type { TrackMapData } from '../components/map/map-model';
import { mapDataToCoreGraph } from './core-track';
import { toTrackMapData } from '../../adapters/map-data';
import type { Vertex } from '../../core/types';

interface PythonResponse {
  result: Record<string, unknown> | null;
  counters: Record<string, number>;
  trace: Record<string, unknown>[];
  traceTruncated: boolean;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readCounters(value: unknown): Record<string, number> {
  if (!isObject(value)) {
    throw new Error('Python returned invalid counters.');
  }

  const result: Record<string, number> = {};

  for (const [name, count] of Object.entries(value)) {
    if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0) {
      throw new Error('Python returned invalid counters.');
    }

    result[name] = count;
  }

  return result;
}

function physicalEdgeId(identity: string): string {
  return identity.replace(/~rev$/, '');
}

function readEdgeIds(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.map(identity => {
    if (typeof identity !== 'string') {
      throw new Error('Python returned an invalid road ID.');
    }

    return physicalEdgeId(identity);
  });
}

function arrayView(value: unknown): LabStep['array'] {
  if (!Array.isArray(value)) {
    return undefined;
  }

  return value.map((item, index) => {
    if (typeof item === 'number' && Number.isFinite(item)) {
      return { label: String(index), value: item };
    }

    if (isObject(item)) {
      const racerId = item.racerId;
      const points = item.totalPoints;

      if (typeof racerId === 'string' && typeof points === 'number' && Number.isFinite(points)) {
        return { label: racerId, value: points };
      }
    }

    throw new Error('Python returned an invalid array entry.');
  });
}

function buildRequest(
  algorithm: LabAlgorithm,
  input: Readonly<Record<string, string>>,
  track: TrackMapData,
): Record<string, unknown> {
  const request: Record<string, unknown> = {
    algorithm: algorithm.id,
    trace: true,
    traceLimit: 1500,
  };

  if (algorithm.usesTrack) {
    Object.assign(request, mapDataToCoreGraph(track));
  }

  for (const field of algorithm.fields) {
    const value = input[field.id];

    if (field.type === 'json') {
      request[field.id] = JSON.parse(value);
    } else if (field.type === 'vertex' || field.type === 'number') {
      request[field.id] = Number(value);
    } else {
      request[field.id] = value;
    }
  }

  if (algorithm.family === 'ranking') {
    request.mode = 'championship';
  }

  if (algorithm.id === 'backtracking') {
    request.constraints = {
      minCheckpointCount: Number(input.minCheckpoints),
      minFuelStations: 1,
      minNitroPickups: 1,
      minStationSpacing: 80,
      minObstacleCount: 1,
    };
  }

  return request;
}

async function requestPython(
  request: Record<string, unknown>,
  algorithmId: string,
  signal: AbortSignal,
): Promise<PythonResponse> {
  let response: Response;

  try {
    response = await fetch('/python-api/run', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request),
      signal,
    });
  } catch (error) {
    if (signal.aborted) {
      throw error;
    }

    throw new Error(
      'Python service unavailable. Run npm run python:serve in another terminal, then try again.',
      { cause: error },
    );
  }

  const text = await response.text();
  if (text.length > 4_500_000) {
    throw new Error('Python trace is too large. Use a smaller input.');
  }

  let payload: unknown;

  try {
    payload = JSON.parse(text);
  } catch (error) {
    throw new Error(
      'Python service unavailable. Start npm run python:serve and use npm run dev.',
      { cause: error },
    );
  }

  if (!response.ok) {
    let message = 'Python execution failed.';
    if (isObject(payload) && isObject(payload.error) && typeof payload.error.message === 'string') {
      message = payload.error.message;
    }
    throw new Error(message);
  }

  if (!isObject(payload) || payload.runtime !== 'python' || payload.algorithm !== algorithmId) {
    throw new Error('Python returned an invalid response.');
  }

  if (payload.result !== null && !isObject(payload.result)) {
    throw new Error('Python returned an invalid result.');
  }

  if (!Array.isArray(payload.trace) || payload.trace.length > 5000) {
    throw new Error('Python returned an invalid trace.');
  }

  const trace = payload.trace.map(step => {
    if (!isObject(step) || typeof step.type !== 'string') {
      throw new Error('Python returned an invalid trace step.');
    }
    return step;
  });

  if (typeof payload.traceTruncated !== 'boolean') {
    throw new Error('Python returned an invalid trace limit flag.');
  }

  return {
    result: payload.result,
    counters: readCounters(payload.counters),
    trace,
    traceTruncated: payload.traceTruncated,
  };
}

function playbackStep(
  raw: Record<string, unknown>,
  usesTrack: boolean,
  visited: number[],
  track?: TrackMapData,
): LabStep {
  const stepType = String(raw.type);
  const vertex = typeof raw.vertex === 'number' ? raw.vertex : undefined;
  const visitsVertex = ['visit', 'pop', 'choose'].includes(stepType);

  if (vertex !== undefined && visitsVertex && !visited.includes(vertex)) {
    visited.push(vertex);
  }

  let message = `Python ${stepType}`;
  if (vertex !== undefined) {
    message += `: vertex ${vertex}`;
  }
  if (typeof raw.role === 'string') {
    message += ` as ${raw.role}`;
  }
  if (typeof raw.eventId === 'string') {
    message += `: ${raw.eventId}`;
  }

  const step: LabStep = {
    type: stepType,
    message,
    counters: readCounters(raw.counters),
  };

  if (usesTrack) {
    step.graph = {
      vertex,
      edge: typeof raw.edge === 'string' ? physicalEdgeId(raw.edge) : undefined,
      visited: [...visited],
      frontier: Array.isArray(raw.frontier) ? raw.frontier.map(Number) : undefined,
      routeEdges: Array.isArray(raw.edgeIds) ? readEdgeIds(raw.edgeIds) : undefined,
    };
    if (track && Array.isArray(raw.vertices) && raw.vertices.length) {
      step.graph.track = toTrackMapData(track.name, raw.vertices as Vertex[], mapDataToCoreGraph(track).edges);
    }
  }

  if (raw.array !== undefined) {
    step.array = arrayView(raw.array);
  }

  if (Array.isArray(raw.values)) {
    step.table = {
      columns: ['Budget', 'Best benefit'],
      rows: raw.values.map((value, budget) => [budget, Number(value)]),
    };
  }
  if (Array.isArray(raw.events)) {
    step.table = eventTable(raw.events);
  }

  return step;
}

function eventTable(events: unknown[]): LabStep['table'] {
  return { columns: ['ID', 'Time', 'Priority', 'Sequence', 'Status'], rows: events.filter(isObject).map(event => [String(event.id), Number(event.time), Number(event.priority), Number(event.sequence), String(event.status)]) };
}

function resultEdges(result: PythonResponse['result']): string[] {
  if (!result) {
    return [];
  }

  if (Array.isArray(result.edgeIds)) {
    return readEdgeIds(result.edgeIds);
  }

  if (Array.isArray(result.mstEdges)) {
    return result.mstEdges.map(edge => {
      if (!isObject(edge) || typeof edge.id !== 'string') {
        throw new Error('Python returned an invalid MST edge.');
      }
      return physicalEdgeId(edge.id);
    });
  }

  if (isObject(result.path)) {
    return readEdgeIds(result.path.edges);
  }

  return [];
}

function resultSummary(algorithm: LabAlgorithm, response: PythonResponse): Record<string, LabValue> {
  const result = response.result;
  const summary: Record<string, LabValue> = {
    runtime: 'Python',
    traceTruncated: response.traceTruncated,
  };

  if (algorithm.family === 'exploration') {
    summary.reachable = result?.path !== null && result?.path !== undefined;
  }
  if (algorithm.family === 'routing') {
    summary.reachable = result !== null;
  }
  if (isObject(result?.path) && Array.isArray(result.path.vertices)) {
    summary.path = result.path.vertices.join(' → ').slice(0, 1900);
  }

  for (const [name, value] of Object.entries(result ?? {})) {
    if (value === null || typeof value === 'boolean' || typeof value === 'number' || typeof value === 'string') {
      summary[name] = value;
    } else if (Array.isArray(value)) {
      const simpleValues = value.every(item => typeof item === 'string' || typeof item === 'number');
      summary[name] = simpleValues ? value.join(' → ').slice(0, 1900) : value.length;
    }
  }

  return summary;
}

/** Workbench Python backend. An unavailable service never triggers a hidden fallback. */
export function pythonLabAlgorithm(original: LabAlgorithm): LabAlgorithm {
  return {
    ...original,
    description: original.description,
    counterDescriptions: {
      ...original.counterDescriptions,
      swaps: 'Python heap/array swaps.',
      states: 'Python DP cells considered.',
    },

    async run(input, { track, signal, emit }) {
      const request = buildRequest(original, input, track);
      const response = await requestPython(request, original.id, signal);
      const visited: number[] = [];

      for (const step of response.trace) {
        if (step.type !== 'done') {
          emit(playbackStep(step, original.usesTrack, visited, track));
        }
      }

      const result = response.result;
      const summary = resultSummary(original, response);

      emit({
        type: 'done',
        message: result ? 'Python execution complete.' : 'Python: destination is unreachable.',
        counters: response.counters,
        graph: original.usesTrack ? { visited, routeEdges: resultEdges(result) } : undefined,
        array: arrayView(result?.sorted ?? result?.topK ?? result?.extracted),
        table: Array.isArray(result?.records) ? eventTable(result.records) : undefined,
        state: summary,
      });

      return summary;
    },
  };
}
