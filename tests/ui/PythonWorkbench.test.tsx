// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AlgorithmWorkbench } from '../../src/ui/screens/algorithm-lab/AlgorithmWorkbench';
import { productionLabAlgorithms, productionRaceSetupProvider } from '../../src/adapters';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('optional Python workbench runtime', () => {
  it('keeps TypeScript as the default and sends Python runs to the service', async () => {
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

    expect(screen.getByLabelText('Algorithm runtime')).toHaveValue('typescript');

    fireEvent.change(screen.getByLabelText('Algorithm runtime'), {
      target: { value: 'python' },
    });
    expect(screen.getByText(/in another terminal/)).toHaveTextContent('npm run python:serve');

    fireEvent.click(screen.getByRole('button', { name: 'Run algorithm' }));
    const replay = await screen.findByRole('heading', { name: 'Breadth-first search replay' });

    expect(replay).toBeInTheDocument();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(JSON.parse(fetch.mock.calls[0][1].body).algorithm).toBe('bfs');

    fireEvent.change(screen.getByLabelText('Algorithm runtime'), {
      target: { value: 'typescript' },
    });
    expect(screen.queryByRole('heading', {
      name: 'Breadth-first search replay',
    })).not.toBeInTheDocument();
  });
});
