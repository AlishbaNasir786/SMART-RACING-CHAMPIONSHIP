// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { RaceSession } from '../../src/ui/screens/racing/RaceSession';
import { createDrivingDemo } from '../../src/ui/fixtures/driving-demo';
import type { RaceDriver, RaceViewState } from '../../src/ui/adapters/race-view';

vi.mock('../../src/ui/hooks/useRaceAudio', () => ({ useRaceAudio: () => ({ enabled: false, loading: false, volume: 50, enableForRace: vi.fn(), toggle: vi.fn(), setVolume: vi.fn() }) }));
vi.mock('../../src/ui/components/racing/RaceScene', () => ({ RaceScene: () => <div /> }));
vi.mock('../../src/ui/components/racing/CarRouteHistory', () => ({ CarRouteHistory: () => <div /> }));

beforeEach(() => {
  vi.stubGlobal('requestAnimationFrame', vi.fn(() => 1));
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', { configurable: true, value: function (this: HTMLDialogElement) { this.setAttribute('open', ''); } });
  Object.defineProperty(HTMLDialogElement.prototype, 'close', { configurable: true, value: function (this: HTMLDialogElement) { this.removeAttribute('open'); } });
});
afterEach(() => {
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'close');
  vi.restoreAllMocks(); vi.unstubAllGlobals();
});

function fixture(fuel = 60) {
  let state: RaceViewState = { ...createDrivingDemo().getState(), phase: 'running', pendingRefuel: { stationId: 12, fuel, amount: Math.min(40, 100 - fuel), eligible: fuel < 100, stopSeconds: 2 } };
  const chooseRefuel = vi.fn(async () => { state = { ...state, pendingRefuel: null }; });
  const driver: RaceDriver = { kind: 'live', runtime: 'python', getState: () => state, start: vi.fn(), step: vi.fn(), restart: vi.fn(), chooseRefuel };
  render(<RaceSession driver={driver} showLabels={false} onViewResults={() => {}} />);
  return { chooseRefuel, driver };
}

it.each([true, false])('asks for a station decision and resumes after choosing refuel=%s', async refuel => {
  const { chooseRefuel } = fixture();
  expect(screen.getByRole('dialog', { name: 'Would you like to refuel?' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Resume session' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: refuel ? 'Refuel and continue' : 'Skip and continue' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(chooseRefuel).toHaveBeenCalledExactlyOnceWith(12, refuel);
  expect(screen.getByRole('button', { name: 'Pause session' })).toBeEnabled();
});

it('explains a full tank and allows skipping the station', async () => {
  const { chooseRefuel } = fixture(100);
  expect(screen.getByRole('button', { name: 'Refuel and continue' })).toBeDisabled();
  expect(screen.getByText(/Your tank is full/)).toBeInTheDocument();
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Skip and continue' })));
  expect(chooseRefuel).toHaveBeenCalledExactlyOnceWith(12, false);
});

it('offers only the remaining tank space above 25% fuel', () => {
  fixture(85);
  expect(screen.getByRole('button', { name: 'Refuel and continue' })).toBeEnabled();
  expect(screen.getByText(/Refuel adds 15.0 units/)).toBeInTheDocument();
});
