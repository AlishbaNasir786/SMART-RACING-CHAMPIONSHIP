// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { productionRaceSetupProvider } from '../../src/adapters';
import type { RaceDriver } from '../../src/ui/adapters/race-view';
import { useRaceController } from '../../src/ui/hooks/useRaceController';

afterEach(() => vi.unstubAllGlobals());

function controls() {
  const frames = new Map<number, FrameRequestCallback>();
  let frameId = 0;
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { frames.set(++frameId, callback); return frameId; });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
  const native = productionRaceSetupProvider.createRace({ circuitId: 'circuit-route-divide', mode: 'quick', laps: 2, initialNitro: 3, eventsEnabled: false });
  let resolveStep: (() => void) | undefined;
  const driver: RaceDriver = {
    kind: 'live', runtime: 'python', getState: () => native.getState(),
    start: async () => { native.start(); },
    restart: async () => { native.restart(); },
    step: vi.fn(seconds => new Promise<void>(resolve => {
      resolveStep = () => { native.step(seconds); resolve(); };
    })),
  };
  return {
    driver, frames,
    frame: (timestamp: number) => act(() => {
      const callbacks = [...frames.values()]; frames.clear();
      callbacks.forEach(callback => callback(timestamp));
    }),
    resolve: () => act(async () => { resolveStep?.(); }),
  };
}

it('waits for Python updates, applies 1.5×/2× and stays paused after an outstanding reply', async () => {
  const test = controls();
  const { result } = renderHook(() => useRaceController(test.driver));
  await act(async () => result.current.play());
  expect(result.current.playing).toBe(true);
  test.frame(0);
  expect(test.frames.size).toBe(0);
  expect(test.driver.step).toHaveBeenCalledTimes(1);
  await test.resolve();
  expect(test.frames.size).toBe(1);

  for (const speed of [1.5, 2]) {
    act(() => result.current.setSpeed(speed));
    test.frame(0); await test.resolve();
    test.frame(100);
    expect(test.driver.step).toHaveBeenLastCalledWith(0.1 * speed);
    await test.resolve();
  }
  test.frame(200);
  act(() => result.current.pause());
  await test.resolve();
  expect(result.current.playing).toBe(false);
  expect(test.frames.size).toBe(0);
  await act(async () => result.current.restart());
  expect(result.current.state?.phase).toBe('ready');
});

it('shows Python errors and stops requesting frames', async () => {
  const test = controls();
  test.driver.step = vi.fn(async () => { throw new Error('Python connection lost'); });
  const { result } = renderHook(() => useRaceController(test.driver));
  await act(async () => result.current.play());
  await act(async () => test.frame(0));
  expect(result.current.error).toBe('Python connection lost');
  expect(result.current.playing).toBe(false);
  expect(test.frames.size).toBe(0);
});
