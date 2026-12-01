import { afterEach, describe, expect, it, vi } from 'vitest';
import { productionLabAlgorithms, productionRaceSetupProvider } from '../../src/adapters';
import { defaultLabInputs, executeLabAlgorithm } from '../../src/ui/adapters/algorithm-lab';
import { pythonLabAlgorithm } from '../../src/ui/adapters/python-lab';
import { builtinLabAlgorithms } from '../../src/ui/adapters/builtin-lab-algorithms';

const track = productionRaceSetupProvider.circuits.find(
  circuit => circuit.id === 'circuit-route-divide',
)!.track;

const dijkstra = productionLabAlgorithms.find(algorithm => algorithm.id === 'dijkstra')!;

function pythonResponse(algorithm: string, result: unknown) {
  return new Response(JSON.stringify({
    algorithm,
    runtime: 'python',
    result,
    counters: {
      expandedVertices: 1,
      relaxedEdges: 0,
      heapOps: 2,
      comparisons: 1,
    },
    trace: [],
    traceTruncated: false,
  }));
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Python workbench boundary', () => {
  it('preserves real road costs, the selected preset and cancellation signal', async () => {
    const fetch = vi.fn().mockResolvedValue(pythonResponse('dijkstra', null));
    vi.stubGlobal('fetch', fetch);

    const controller = new AbortController();
    const inputs = {
      ...defaultLabInputs(dijkstra, track),
      preset: 'Economy',
    };

    const trace = await executeLabAlgorithm(
      pythonLabAlgorithm(dijkstra), inputs, track, controller.signal,
    );

    expect(trace.summary.runtime).toBe('Python');
    expect(trace.summary.reachable).toBe(false);

    const [url, options] = fetch.mock.calls[0];
    const request = JSON.parse(options.body);

    expect(url).toBe('/python-api/run');
    expect(options.signal).toBe(controller.signal);
    expect(request.preset).toBe('Economy');
    expect(request.edges[0].distance).toBe(track.roads[0].routing!.distance);
    expect(request.edges[0].fuelCost).toBe(track.roads[0].routing!.fuelCost);
  });

  it('reports an unavailable service instead of running TypeScript silently', async () => {
    const fetch = vi.fn().mockRejectedValue(new TypeError('Network error'));
    vi.stubGlobal('fetch', fetch);

    const run = executeLabAlgorithm(
      pythonLabAlgorithm(dijkstra),
      defaultLabInputs(dijkstra, track),
      track,
      new AbortController().signal,
    );

    await expect(run).rejects.toThrow('npm run python:serve');
  });

  it('rejects a response from the wrong algorithm', async () => {
    const fetch = vi.fn().mockResolvedValue(pythonResponse('astar', null));
    vi.stubGlobal('fetch', fetch);

    const run = executeLabAlgorithm(
      pythonLabAlgorithm(dijkstra),
      defaultLabInputs(dijkstra, track),
      track,
      new AbortController().signal,
    );

    await expect(run).rejects.toThrow('invalid response');
  });

  it('reports an unreachable BFS target even when traversal visits other nodes', async () => {
    const bfs = builtinLabAlgorithms.find(algorithm => algorithm.id === 'bfs')!;
    const response = pythonResponse('bfs', { order: [0], path: null });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response));

    const trace = await executeLabAlgorithm(
      pythonLabAlgorithm(bfs),
      defaultLabInputs(bfs, track),
      track,
      new AbortController().signal,
    );

    expect(trace.summary.reachable).toBe(false);
  });
});
