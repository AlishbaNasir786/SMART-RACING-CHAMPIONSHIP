// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useRaceTrack } from '../../src/ui/hooks/useRaceTrack';
import { createDrivingDemo } from '../../src/ui/fixtures/driving-demo';
import type { RaceViewState } from '../../src/ui/adapters/race-view';

afterEach(() => vi.unstubAllGlobals());

it('keeps one race.mp3 stream across frames and resets it when the same session restarts', async () => {
  const players: FakeAudio[] = [];
  class FakeAudio extends EventTarget {
    loop = false; preload = ''; volume = 0; currentTime = 0;
    play = vi.fn(async () => {}); pause = vi.fn(); load = vi.fn(); removeAttribute = vi.fn();
    constructor(readonly src: string) { super(); players.push(this); }
  }
  vi.stubGlobal('Audio', FakeAudio);
  const grid = createDrivingDemo().getState();
  const { result, rerender, unmount } = renderHook(({ state, playing }) => useRaceTrack(state, playing, true, 40), {
    initialProps: { state: grid as RaceViewState, playing: false },
  });
  await act(async () => { result.current.unlock(); });
  expect(players[0].src).toBe('/audio/race.mp3');
  expect(players[0].volume).toBe(0);
  rerender({ state: { ...grid, phase: 'countdown' }, playing: true });
  await act(async () => { rerender({ state: { ...grid, phase: 'running', clock: 1 }, playing: true }); });
  expect(players[0].volume).toBe(0.4);
  players[0].currentTime = 18;
  rerender({ state: { ...grid, phase: 'running', clock: 2 }, playing: false });
  expect(players[0].volume).toBe(0); expect(players[0].currentTime).toBe(18);
  await act(async () => { rerender({ state: { ...grid, phase: 'running', clock: 2 }, playing: true }); });
  expect(players[0].currentTime).toBe(18);
  rerender({ state: grid, playing: false });
  expect(players[0].currentTime).toBe(0);
  expect(players).toHaveLength(1);
  unmount();
  expect(players[0].removeAttribute).toHaveBeenCalledWith('src');
});
