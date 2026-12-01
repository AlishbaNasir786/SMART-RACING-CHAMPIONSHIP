// @vitest-environment jsdom
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { productionLabAlgorithms } from '../../src/adapters';
import { builtinLabAlgorithms } from '../../src/ui/adapters/builtin-lab-algorithms';
import { defaultLabInputs, executeLabAlgorithm } from '../../src/ui/adapters/algorithm-lab';
import { AlgorithmTracePlayer } from '../../src/ui/components/algorithm-viewer/AlgorithmTracePlayer';
import { previewTrack } from '../../src/ui/fixtures/preview-track';

async function capture(id: string) {
  const algorithm = [...builtinLabAlgorithms, ...productionLabAlgorithms].find(item => item.id === id)!;
  return executeLabAlgorithm(algorithm, defaultLabInputs(algorithm, previewTrack), previewTrack, new AbortController().signal);
}

describe('algorithm-specific replay visuals', () => {
  it('draws ranking order from the core snapshots, including input and result', async () => {
    const trace = await capture('merge-sort');
    render(<AlgorithmTracePlayer trace={trace} showLabels />);
    expect(screen.queryByRole('group', { name: 'Algorithm trace map' })).not.toBeInTheDocument();
    expect(within(screen.getByRole('list', { name: 'Ranking order' })).getAllByRole('listitem')[0]).toHaveTextContent('Racer 1');
    fireEvent.click(screen.getByRole('button', { name: 'Go to result' }));
    expect(within(screen.getByRole('list', { name: 'Ranking order' })).getAllByRole('listitem')[0]).toHaveTextContent('Racer 2');
  });
  it('shows the real heap root as items are inserted and extracted', async () => {
    render(<AlgorithmTracePlayer trace={await capture('min-heap')} showLabels />);
    fireEvent.change(screen.getByLabelText('Trace position'), { target: { value: '4' } });
    expect(within(screen.getByRole('group', { name: 'Heap tree' })).getByRole('img', { name: 'Index 0, value 3' })).toBeInTheDocument();
  });
  it('visualizes greedy decisions and completed DP budget rows', async () => {
    const { unmount } = render(<AlgorithmTracePlayer trace={await capture('greedy')} showLabels />);
    fireEvent.change(screen.getByLabelText('Trace position'), { target: { value: '2' } });
    expect(screen.getByRole('region', { name: 'Resource choices' })).toHaveTextContent('Selected');
    unmount();
    render(<AlgorithmTracePlayer trace={await capture('knapsack')} showLabels />);
    fireEvent.change(screen.getByLabelText('Trace position'), { target: { value: '2' } });
    expect(screen.getByRole('region', { name: 'DP budget visualization' })).toHaveTextContent('B 50');
  });
  it('keeps event cancellation visible in the timeline', async () => {
    render(<AlgorithmTracePlayer trace={await capture('event-queue')} showLabels />);
    fireEvent.click(screen.getByRole('button', { name: 'Go to result' }));
    expect(screen.getByRole('region', { name: 'Event timeline' }).querySelector('.event-cancelled')).toHaveTextContent('cancel-me');
  });
  it('applies the actual backtracking result roles to the circuit', async () => {
    const trace = await capture('backtracking');
    const final = trace.steps.at(-1)!.graph!.track!;
    expect(final.vertices).not.toEqual(trace.track!.vertices);
    render(<AlgorithmTracePlayer trace={trace} showLabels />);
    fireEvent.click(screen.getByRole('button', { name: 'Go to result' }));
    const map = screen.getByRole('group', { name: 'Algorithm trace map' });
    expect(map.querySelectorAll('.map-node.fuel')).toHaveLength(final.vertices.filter(vertex => vertex.kind === 'fuel').length);
    expect(map.querySelectorAll('.map-node.checkpoint')).toHaveLength(final.vertices.filter(vertex => vertex.kind === 'checkpoint').length);
  });
});
