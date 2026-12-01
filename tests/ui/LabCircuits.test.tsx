// @vitest-environment jsdom
import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { App } from '../../src/app/App';
import { productionRaceSetupProvider, productionLabAlgorithms } from '../../src/adapters';
import { EventLab } from '../../src/ui/screens/algorithm-lab/EventLab';
import type { TrackMapData } from '../../src/ui/components/map/map-model';
import { AlgorithmLab } from '../../src/ui/screens/algorithm-lab/AlgorithmLab';

afterEach(() => vi.useRealTimers());

describe('Lab circuit navigation', () => {
  it('clears traversal playback and selects a valid start when circuit vertex IDs change', () => {
    vi.useFakeTimers();
    const first: TrackMapData = { name: 'A', vertices: [{ id: 10, x: 0, y: 0, kind: 'start', label: 'Start A' }, { id: 20, x: 100, y: 0, kind: 'checkpoint', label: 'Goal A' }], roads: [{ id: 'a', from: 10, to: 20, status: 'open' }] };
    const second: TrackMapData = { name: 'B', vertices: [{ id: 100, x: 0, y: 0, kind: 'start', label: 'Start B' }, { id: 200, x: 100, y: 0, kind: 'checkpoint', label: 'Goal B' }], roads: [{ id: 'b', from: 100, to: 200, status: 'open' }] };
    function Wrapper() {
      const [track, setTrack] = useState(first);
      return <AlgorithmLab track={track} circuits={[{ id: 'a', title: 'A', track: first }, { id: 'b', title: 'B', track: second }]} onTrackChange={setTrack} />;
    }
    render(<Wrapper />);
    fireEvent.click(screen.getByRole('button', { name: 'BFS / DFS exploration' }));
    fireEvent.change(screen.getByLabelText('Start vertex'), { target: { value: '20' } });
    fireEvent.click(screen.getByRole('button', { name: 'Play', exact: true }));
    expect(vi.getTimerCount()).toBe(1);
    fireEvent.change(screen.getByLabelText('Circuit'), { target: { value: 'b' } });
    expect(screen.getByLabelText('Start vertex')).toHaveValue('100');
    expect(screen.getByRole('status')).toHaveTextContent('Ready.');
    expect(vi.getTimerCount()).toBe(0);
  });
  it('opens the workbench, changes circuits and resets prior traces and event state', async () => {
    HTMLDialogElement.prototype.close = () => {};
    render(<App raceSetupProvider={productionRaceSetupProvider} labAlgorithms={productionLabAlgorithms} />);
    const nav = within(screen.getByRole('navigation', { name: 'Main navigation' }));
    fireEvent.click(nav.getByRole('button', { name: /Algorithm Lab/ }));
    await screen.findByRole('heading', { name: /Algorithm workbench/ });
    expect(screen.getByRole('button', { name: 'Algorithm workbench', exact: true })).toHaveAttribute('aria-pressed', 'true');
    const selection = within(screen.getByRole('region', { name: 'Lab circuit selection' }));
    expect(selection.getByText('Grand Prix Raceway')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Run algorithm' }));
    await screen.findByRole('button', { name: 'Export trace JSON' });
    fireEvent.change(screen.getByLabelText('Circuit'), { target: { value: 'circuit-desert-canyon' } });
    await screen.findByRole('button', { name: 'Run algorithm' });
    expect(screen.queryByRole('button', { name: 'Export trace JSON' })).not.toBeInTheDocument();
    const desert = productionRaceSetupProvider.circuits.find(circuit => circuit.id === 'circuit-desert-canyon')!;
    expect(selection.getByText(desert.track.name, { selector: 'strong' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Event simulation' }));
    expect(screen.getByRole('status')).toHaveTextContent(desert.track.name);
    fireEvent.click(screen.getByRole('button', { name: 'Next timestamp' }));
    fireEvent.click(screen.getByRole('button', { name: 'Next timestamp' }));
    expect(screen.getByText('Simulation clock: 5 s')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Circuit'), { target: { value: 'circuit-city-grid' } });
    const city = productionRaceSetupProvider.circuits.find(circuit => circuit.id === 'circuit-city-grid')!;
    expect(screen.getByText('Simulation clock: 0 s')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(city.track.name);
    expect(document.querySelectorAll('.event-batch')).toHaveLength(0);
    fireEvent.click(nav.getByRole('button', { name: /Track Explorer/ }));
    expect(screen.getByText(city.track.name)).toBeInTheDocument();
    fireEvent.click(nav.getByRole('button', { name: /Algorithm Lab/ }));
    await screen.findByRole('heading', { name: /Algorithm workbench/ });
    expect(screen.getByLabelText('Circuit')).toHaveValue('circuit-city-grid');
    fireEvent.click(screen.getByRole('button', { name: 'Binary heap', exact: true }));
    expect(screen.getByRole('heading', { name: 'Binary min-heap' })).toBeInTheDocument();
  });
  it('handles absent roads and services and resets when vertex IDs change', () => {
    const empty: TrackMapData = { name: 'Single', vertices: [{ id: 99, x: 0, y: 0, kind: 'start', label: 'Start' }], roads: [] };
    const { rerender } = render(<EventLab showLabels track={empty} />);
    expect(screen.getByRole('button', { name: 'Next timestamp' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Collect nitro' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Cancel 10 s blockage' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Advance 5 s' }));
    expect(screen.getByText('Simulation clock: 5 s')).toBeInTheDocument();
    rerender(<EventLab showLabels track={productionRaceSetupProvider.circuits[0].track} />);
    expect(screen.getByText('Simulation clock: 0 s')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next timestamp' })).toBeEnabled();
  });
});
