// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AlgorithmWorkbench } from '../../src/ui/screens/algorithm-lab/AlgorithmWorkbench';
import { productionLabAlgorithms, productionRaceSetupProvider } from '../../src/adapters';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Python workbench backend', () => {
  it('uses Python automatically without a runtime selector', async () => {
    const response = new Response(JSON.stringify({
      algorithm: 'bfs',
      runtime: 'python',
      result: {
        order: [0],
        path: { vertices: [0], edges: [] },
      },
      counters: {
        expandedVertices: 1,
        relaxedEdges: 0,
        heapOps: 0,
        comparisons: 0,
      },
      trace: [],
      traceTruncated: false,
    }));

    const fetch = vi.fn().mockResolvedValue(response);
    vi.stubGlobal('fetch', fetch);

    const track = productionRaceSetupProvider.circuits.find(
      circuit => circuit.id === 'circuit-route-divide',
    )!.track;

    render(
      <AlgorithmWorkbench
        track={track}
        showLabels
        algorithms={productionLabAlgorithms}
      />,
    );

    expect(screen.queryByLabelText('Algorithm runtime')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Run algorithm' }));
    const replay = await screen.findByRole('heading', { name: 'Breadth-first search replay' });

    expect(replay).toBeInTheDocument();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0][0]).toBe('/python-api/run');
    expect(JSON.parse(fetch.mock.calls[0][1].body).algorithm).toBe('bfs');

    fireEvent.change(screen.getByLabelText('Connected algorithm'), {
      target: { value: 'dfs' },
    });
    expect(screen.queryByRole('heading', {
      name: 'Breadth-first search replay',
    })).not.toBeInTheDocument();
  });

  it('reports backend unavailability rather than executing locally', async () => {
    const fetch = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    vi.stubGlobal('fetch', fetch);
    render(<AlgorithmWorkbench track={productionRaceSetupProvider.circuits[0].track} showLabels />);
    fireEvent.click(screen.getByRole('button', { name: 'Run algorithm' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Python service unavailable');
    expect(screen.queryByRole('button', { name: 'Export trace JSON' })).not.toBeInTheDocument();
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
