// @vitest-environment jsdom
import { fireEvent, render, screen, act, waitFor } from '@testing-library/react';
import { prepareLive, finishLive } from '../helpers/live';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RaceSession } from '../../src/ui/screens/racing/RaceSession';
import { createDrivingDemo } from '../../src/ui/fixtures/driving-demo';
import { RaceScene } from '../../src/ui/components/racing/RaceScene';
import { productionRaceSetupProvider } from '../../src/adapters';

afterEach(() => vi.unstubAllGlobals());

describe('driving scene controls', () => {
  it('shows a numbered gear and RPM during a live production race', async () => {
    const driver = await productionRaceSetupProvider.createRace({ resourcePlanId: 'dp', circuitId: 'circuit-grand-prix', mode: 'quick', laps: 2, initialNitro: 3, eventsEnabled: false });
    await driver.start(); await driver.step(6);
    const state = driver.getState(), player = state.cars.find(car => car.isHuman)!;
    expect(player.speedKph).toBeGreaterThan(5);
    render(<RaceScene state={state} playing showLabels onTogglePause={vi.fn()} onNitro={vi.fn()} nitroAvailable onToggleSound={vi.fn()} />);
    expect(screen.getByText(String(player.gear), { selector: '.gear b' })).toBeInTheDocument();
    expect(screen.queryByText('N', { selector: '.gear b' })).not.toBeInTheDocument();
    expect(screen.getByText(/RPM$/, { selector: '.rpm-line span' })).toBeInTheDocument();
    expect(screen.queryByText('TELEMETRY PENDING')).not.toBeInTheDocument();
  });
  it('shows the pit countdown and clears it when refueling ends', async () => {
    const driver = createDrivingDemo(); await driver.start(); await driver.step(3.2);
    const state = driver.getState();
    const props = { playing: true, showLabels: true, onTogglePause: vi.fn(), onNitro: vi.fn(), nitroAvailable: false, onToggleSound: vi.fn() };
    const pit = { ...state, cars: state.cars.map(car => car.isHuman ? { ...car, refueling: true, refuelRemaining: 1.8, speedKph: 90 } : car) };
    const { rerender } = render(<RaceScene {...props} state={pit} />);
    expect(screen.getByText('1.8s remaining')).toBeInTheDocument();
    expect(screen.getByText(/stopped at fuel station/)).toBeInTheDocument();
    expect(screen.getByText('0', { selector: '.speedometer > strong' })).toBeInTheDocument();
    rerender(<RaceScene {...props} state={state} />);
    expect(screen.queryByText(/remaining$/)).not.toBeInTheDocument();
  });
  it('shows the chequered flag and actual finish state after a complete driving race', async () => {
    const driver = await prepareLive(); await finishLive(driver);
    render(<RaceSession driver={driver} showLabels onViewResults={() => {}} />);
    expect(screen.getByText('CHEQUERED FLAG')).toBeInTheDocument();
    expect(screen.getByText(/Finish time/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Restart session' })).toBeEnabled();
  });

  it('changes cameras and delegates focused keyboard nitro while ignoring form fields', async () => {
    vi.stubGlobal('requestAnimationFrame', vi.fn(() => 1));
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    const driver = await prepareLive(); await driver.start(); await driver.step(3.2);
    render(<RaceSession driver={driver} showLabels onViewResults={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Resume session' }));
    await screen.findByRole('button', { name: 'Pause session' });
    const viewport = screen.getByRole('group', { name: /^Racing viewport/ });
    expect(screen.getByRole('button', { name: 'Follow car' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Zoom racing camera in' }));
    fireEvent.keyDown(viewport, { code: 'KeyC' });
    expect(screen.getByRole('button', { name: 'Circuit view' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Zoom racing camera out' }));
    expect(screen.getByRole('button', { name: 'Zoom racing camera out' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Reset racing camera zoom' }));
    fireEvent.keyDown(screen.getByLabelText('Camera car'), { code: 'KeyN' });
    expect(driver.getState().cars.find((car) => car.isHuman)?.nitro).toBe(3);
    fireEvent.keyDown(viewport, { code: 'KeyN' });
    await waitFor(() => expect(driver.getState().cars.find((car) => car.isHuman)?.nitro).toBe(2));
    expect(screen.getByRole('button', { name: 'Nitro engaged' })).toBeDisabled();
    fireEvent.keyDown(viewport, { code: 'Space' });
    expect(screen.getByRole('button', { name: 'Resume session' })).toBeEnabled();
  });

  it('supports MP3 audio without AudioContext and pauses when the tab is hidden', async () => {
    vi.stubGlobal('AudioContext', undefined);
    const cancel = vi.fn();
    vi.stubGlobal('requestAnimationFrame', vi.fn(() => 19));
    vi.stubGlobal('cancelAnimationFrame', cancel);
    const driver = createDrivingDemo();
    render(<RaceSession driver={driver} showLabels onViewResults={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Enable sound' }));
    expect(await screen.findByRole('button', { name: 'Mute sound' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Start race' }));
    expect(screen.getByRole('button', { name: 'Pause session' })).toBeInTheDocument();
    const descriptor = Object.getOwnPropertyDescriptor(document, 'hidden');
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    act(() => document.dispatchEvent(new Event('visibilitychange')));
    expect(cancel).toHaveBeenCalledWith(19);
    expect(screen.getByRole('button', { name: 'Resume session' })).toBeInTheDocument();
    if (descriptor) Object.defineProperty(document, 'hidden', descriptor);
    else Reflect.deleteProperty(document, 'hidden');
  });
});
