// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { productionRaceSetupProvider } from '../../src/adapters';
import { RaceScene } from '../../src/ui/components/racing/RaceScene';
import { TrackMap } from '../../src/ui/components/map/TrackMap';
import { RaceSetup } from '../../src/ui/screens/racing/RaceSetup';

describe('live route comparison', () => {
  it('selects Route Divide and Balanced by default in Quick Race setup', async () => {
    render(<RaceSetup mode="quick" provider={productionRaceSetupProvider} showLabels onPrepared={vi.fn()} onExplore={vi.fn()} />);
    expect(screen.getByLabelText('Circuit')).toHaveValue('circuit-route-divide');
    expect(screen.getByLabelText('Route preset')).toHaveValue('balanced');
  });
  it('exposes engine plans, identifies strategies and switches to the whole circuit', async () => {
    const driver = await productionRaceSetupProvider.createRace({ resourcePlanId: 'dp', circuitId: 'circuit-grand-prix', mode: 'quick', laps: 2, initialNitro: 3, eventsEnabled: false });
    await driver.start(); await driver.step(6);
    const state = driver.getState();
    expect(state.cars.every(car => car.plannedEdges?.length)).toBe(true);
    render(<RaceScene state={state} playing showLabels={false} onTogglePause={vi.fn()} onNitro={vi.fn()} nitroAvailable onToggleSound={vi.fn()} />);
    expect(screen.queryByRole('region', { name: 'Live route comparison' })).not.toBeInTheDocument();
    expect(document.querySelector('.route-card')).not.toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'A* (Balanced)' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Dijkstra (Distance)' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Dijkstra (Shortcuts)' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'Main Apex' })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Camera car'), { target: { value: '2' } });
    expect(screen.getByLabelText('Camera car')).toHaveValue('2');
    fireEvent.click(screen.getByRole('button', { name: 'Route overlays' }));
    expect(screen.getByRole('button', { name: 'Route overlays' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Compare routes' }));
    expect(screen.getByRole('button', { name: 'Circuit view' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Route overlays' })).toHaveAttribute('aria-pressed', 'true');
  });
  it('keeps the original follow camera and instruments on Route Divide', async () => {
    const driver = await productionRaceSetupProvider.createRace({ resourcePlanId: 'dp', circuitId: 'circuit-route-divide', mode: 'quick', laps: 2, initialNitro: 3, eventsEnabled: false });
    render(<RaceScene state={driver.getState()} playing={false} showLabels onTogglePause={vi.fn()} onNitro={vi.fn()} nitroAvailable={false} onToggleSound={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Follow car' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByLabelText('Driving instruments')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Live route comparison' })).not.toBeInTheDocument();
  });
  it('fits every vertex of the larger circuit in the setup and explorer preview', async () => {
    const track = productionRaceSetupProvider.circuits.find(circuit => circuit.id === 'circuit-route-divide')!.track;
    render(<TrackMap track={track} accessibleName="Route Divide preview" />);
    expect(screen.getByText('CP1', { selector: '.node-watermark' })).toBeInTheDocument();
    expect(screen.getByText('J100', { selector: '.node-watermark' })).toBeInTheDocument();
    expect(screen.getByText('F30', { selector: '.node-watermark' })).toBeInTheDocument();
    expect(document.querySelector('.node-label')).not.toBeInTheDocument();
    const [x, y, width, height] = screen.getByRole('group', { name: 'Route Divide preview' }).getAttribute('viewBox')!.split(' ').map(Number);
    expect(track.vertices.every(vertex => vertex.x > x && vertex.x < x + width && vertex.y > y && vertex.y < y + height)).toBe(true);
  });
});
