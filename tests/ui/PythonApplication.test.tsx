// @vitest-environment jsdom
import { fireEvent, render, screen, within, waitFor, act, renderHook } from '@testing-library/react';
import { beforeAll, afterEach, expect, it, vi } from 'vitest';
import { App } from '../../src/app/App';
import { productionRaceSetupProvider as provider, productionPresetProvider, productionChampionshipProvider as championship } from '../../src/adapters';
import { RaceSetup } from '../../src/ui/screens/racing/RaceSetup';
import { AlgorithmLab } from '../../src/ui/screens/algorithm-lab/AlgorithmLab';
import { TrackExplorer } from '../../src/ui/screens/track-explorer/TrackExplorer';
import { useRaceController } from '../../src/ui/hooks/useRaceController';
import { RaceSession } from '../../src/ui/screens/racing/RaceSession';
import { prepareLive, finishLive } from '../helpers/live';
import { captureSessionResult, sessionResultsCsv } from '../../src/ui/adapters/session-results';

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); this.dispatchEvent(new Event('close')); };
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('navigates the five screens and exposes instructions/settings', async () => {
  render(<App raceSetupProvider={provider} presetProvider={productionPresetProvider} championshipProvider={championship} />);
  const nav = within(screen.getByRole('navigation'));
  fireEvent.click(nav.getByRole('button', { name: /Track Explorer/ }));
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Track Explorer');
  fireEvent.click(nav.getByRole('button', { name: /Algorithm Lab/ }));
  await screen.findByRole('button', { name: 'Run algorithm' });
  expect(screen.queryByLabelText('Algorithm runtime')).not.toBeInTheDocument();
  fireEvent.click(nav.getByRole('button', { name: /Championship/ }));
  expect(screen.getByText('Live sorting')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Open settings' }));
  expect(screen.getByRole('checkbox', { name: /Map labels/ })).toBeInTheDocument();
});

it('awaits resource advice and sends selected settings to a real Python prepared grid', async () => {
  const prepared = vi.fn();
  render(<RaceSetup mode="quick" provider={provider} showLabels onPrepared={prepared} onExplore={() => {}} />);
  expect(screen.getByRole('button', { name: 'Prepare race' })).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Laps'), { target: { value: '3' } });
  fireEvent.change(screen.getByLabelText('Starting nitro'), { target: { value: '1' } });
  const choice = await screen.findByLabelText('Select Optimal (DP)', {}, { timeout: 5000 });
  fireEvent.click(choice); fireEvent.click(screen.getByRole('button', { name: 'Prepare race' }));
  await waitFor(() => expect(prepared).toHaveBeenCalledOnce());
  const [driver, request] = prepared.mock.calls[0];
  expect(request).toMatchObject({ laps: 3, initialNitro: 1, resourcePlanId: 'dp' });
  expect(driver.runtime).toBe('python'); expect(driver.getState().phase).toBe('ready'); driver.dispose?.();
});

it('generates a validated Python circuit and selects it for racing', async () => {
  render(<RaceSetup mode="quick" provider={provider} showLabels={false} onPrepared={() => {}} onExplore={() => {}} />);
  fireEvent.change(screen.getByLabelText('Track seed'), { target: { value: '123' } });
  fireEvent.click(screen.getByRole('button', { name: 'Generate circuit' }));
  await waitFor(() => expect(screen.getByLabelText('Circuit')).toHaveValue('generated-123'));
  expect(await screen.findByLabelText('Select Optimal (DP)', {}, { timeout: 5000 })).toBeEnabled();
});

it('renders backend explorer reachability, alternatives and exact preset metrics', async () => {
  const track = provider.circuits[0].track;
  render(<TrackExplorer track={track} showLabels={false} presetProvider={productionPresetProvider} />);
  await waitFor(() => expect(screen.queryByText('Analyzing routes...')).not.toBeInTheDocument());
  expect(screen.getByRole('button', { name: /BFS route/ })).toBeInTheDocument();
  expect(screen.getByRole('region', { name: 'Four-preset route comparison' })).toBeInTheDocument();
  await waitFor(() => expect(screen.getAllByText('Optimized scalar cost')).toHaveLength(4));
  fireEvent.click(screen.getByRole('button', { name: 'Block selected road' }));
  await waitFor(() => expect(screen.queryByText('Analyzing routes...')).not.toBeInTheDocument());
  expect(screen.queryByRole('button', { name: /BFS route/ })).not.toBeInTheDocument();
});

it.each(['Binary heap', 'BFS / DFS exploration', 'Event simulation'])('runs the %s workspace through the Python API', async workspace => {
  render(<AlgorithmLab track={provider.circuits[0].track} />);
  fireEvent.click(screen.getByRole('button', { name: workspace, exact: true }));
  fireEvent.click(await screen.findByRole('button', { name: 'Run algorithm' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Go to result' }));
  expect(screen.getByRole('region', { name: 'Algorithm result' })).toHaveTextContent('Python');
});

it('preserves exact session results and exports after a complete backend race', async () => {
  const driver = await prepareLive(); await finishLive(driver);
  const state = driver.getState();
  const session = captureSessionResult(state, driver.kind, 'python-ui-check', '2026-12-05T00:00:00Z');
  expect(sessionResultsCsv(session)).toContain('finishTime');
  expect(state.cars.every(car => car.status === 'finished')).toBe(true);
  expect(state.totalLaps).toBe(2); driver.dispose?.();
});

it('offers live speed controls and asynchronously restarts the Python session', async () => {
  const driver = await prepareLive();
  render(<RaceSession driver={driver} showLabels={false} onViewResults={() => {}} />);
  const speed = screen.getByLabelText('Race speed');
  fireEvent.change(speed, { target: { value: '1.5' } }); expect(speed).toHaveValue('1.5');
  fireEvent.change(speed, { target: { value: '2' } }); expect(speed).toHaveValue('2');
  fireEvent.click(screen.getByRole('button', { name: 'Restart session' }));
  await waitFor(() => expect(driver.getState().phase).toBe('ready')); driver.dispose?.();
});

it('awaits each HTTP frame before advancing and stops after pause', async () => {
  const driver = await prepareLive(); await driver.start(); await driver.step(4);
  const frames = new Map<number, FrameRequestCallback>(); let next = 0;
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { frames.set(++next, callback); return next; });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
  const { result } = renderHook(() => useRaceController(driver));
  act(() => result.current.play()); await waitFor(() => expect(result.current.playing).toBe(true));
  const executeFrame = (time: number) => { const pending = [...frames.values()]; frames.clear(); pending.forEach(callback => callback(time)); };
  act(() => executeFrame(0)); await waitFor(() => expect(frames.size).toBe(1));
  const before = driver.getState().clock;
  act(() => executeFrame(100)); await waitFor(() => expect(driver.getState().clock).toBeGreaterThan(before));
  act(() => result.current.pause()); expect(result.current.playing).toBe(false);
  await act(async () => { await driver.restart(); }); driver.dispose?.();
});
