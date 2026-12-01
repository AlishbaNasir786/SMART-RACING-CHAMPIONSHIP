// @vitest-environment jsdom
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { RaceSession } from '../../src/ui/screens/racing/RaceSession';
import { createDrivingDemo } from '../../src/ui/fixtures/driving-demo';
import { App } from '../../src/app/App';

function fixture() {
  const players: FakeAudio[] = [];
  class FakeAudio extends EventTarget {
    loop = false; preload = ''; volume = 0; currentTime = 0;
    play = vi.fn(async () => {}); pause = vi.fn(); load = vi.fn(); removeAttribute = vi.fn();
    constructor(readonly src: string) { super(); players.push(this); }
  }
  vi.stubGlobal('Audio', FakeAudio);
  const context = vi.fn(); vi.stubGlobal('AudioContext', context);
  const fetch = vi.fn(); vi.stubGlobal('fetch', fetch);
  let next: FrameRequestCallback = () => {};
  vi.stubGlobal('requestAnimationFrame', vi.fn((callback: FrameRequestCallback) => { next = callback; return 1; }));
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  const advance = async () => { await act(async () => { for (let i = 0; i < 40; i++) next(i * 100); }); };
  return { players, context, fetch, advance };
}
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it('fades app music to zero for racing and restores it after pause or leaving the race', async () => {
  const { players } = fixture();
  HTMLDialogElement.prototype.close = () => {};
  const driver = createDrivingDemo(); driver.start(); driver.step(3.2);
  const { unmount } = render(<App raceDriver={driver} />);
  await screen.findByRole('button', { name: 'Mute background music' });
  const main = players.find(player => player.src.endsWith('/main.mp3'))!;
  main.currentTime = 60;
  vi.useFakeTimers();
  const navigation = within(screen.getByRole('navigation', { name: 'Main navigation' }));
  fireEvent.click(navigation.getByRole('button', { name: /Race/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Resume session' }));
  await act(async () => {});
  act(() => { vi.advanceTimersByTime(400); });
  expect(main.volume).toBeCloseTo(0.09);
  act(() => { vi.advanceTimersByTime(400); });
  expect(main.volume).toBe(0);
  expect(players.find(player => player.src.endsWith('/race.mp3'))!.volume).toBe(0.2);
  fireEvent.click(screen.getByRole('button', { name: 'Pause session' }));
  act(() => { vi.advanceTimersByTime(800); });
  expect(main.volume).toBe(0.18);
  fireEvent.click(screen.getByRole('button', { name: 'Resume session' }));
  await act(async () => {});
  act(() => { vi.advanceTimersByTime(800); });
  expect(main.volume).toBe(0);
  fireEvent.click(navigation.getByRole('button', { name: /Overview/ }));
  act(() => { vi.advanceTimersByTime(800); });
  expect(main.volume).toBe(0.18);
  expect(main.currentTime).toBe(60);
  unmount();
});

it('uses only race.mp3, starts after GO, follows volume and reports race focus to the app', async () => {
  const { players, context, fetch, advance } = fixture();
  const focus = vi.fn();
  const { unmount } = render(<RaceSession driver={createDrivingDemo()} showLabels onViewResults={() => {}} onRaceAudioActive={focus} />);
  expect(players.map(player => player.src)).toEqual(['/audio/race.mp3']);
  fireEvent.click(screen.getByRole('button', { name: 'Start race' }));
  await act(async () => {});
  expect(players[0].volume).toBe(0);
  await advance();
  expect(players[0].volume).toBe(0.2);
  expect(focus).toHaveBeenLastCalledWith(true);
  expect(screen.getByText(/Race soundtrack/)).toBeInTheDocument();
  expect(context).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('Master volume'), { target: { value: '70' } });
  expect(players[0].volume).toBe(0.7);
  players[0].currentTime = 22;
  fireEvent.click(screen.getByRole('button', { name: 'Pause session' }));
  expect(players[0].volume).toBe(0);
  expect(focus).toHaveBeenLastCalledWith(false);
  fireEvent.click(screen.getByRole('button', { name: 'Resume session' }));
  await act(async () => {});
  expect(players[0].volume).toBe(0.7);
  expect(players[0].currentTime).toBe(22);
  unmount();
  expect(focus).toHaveBeenLastCalledWith(false);
});

it('keeps an explicit race mute through pause and restart', async () => {
  const { players, advance } = fixture();
  render(<RaceSession driver={createDrivingDemo()} showLabels onViewResults={() => {}} />);
  fireEvent.click(screen.getByRole('button', { name: 'Start race' }));
  await act(async () => {}); await advance();
  fireEvent.click(screen.getByRole('button', { name: 'Mute sound' }));
  const starts = players[0].play.mock.calls.length;
  fireEvent.click(screen.getByRole('button', { name: 'Pause session' }));
  fireEvent.click(screen.getByRole('button', { name: 'Resume session' }));
  await act(async () => {});
  expect(players[0].volume).toBe(0);
  expect(players[0].play).toHaveBeenCalledTimes(starts);
  fireEvent.click(screen.getByRole('button', { name: 'Restart session' }));
  fireEvent.click(screen.getByRole('button', { name: 'Start race' }));
  await act(async () => {}); await advance();
  expect(players[0].play).toHaveBeenCalledTimes(starts);
  fireEvent.click(screen.getByRole('button', { name: 'Enable sound' }));
  await act(async () => {});
  expect(players[0].volume).toBe(0.2);
});
