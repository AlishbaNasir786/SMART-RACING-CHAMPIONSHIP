// @vitest-environment jsdom
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { productionRaceSetupProvider } from '../../src/adapters';
import { useRaceController } from '../../src/ui/hooks/useRaceController';
import { RaceSession } from '../../src/ui/screens/racing/RaceSession';

afterEach(() => vi.unstubAllGlobals());
const makeDriver = () => productionRaceSetupProvider.createRace({
  circuitId: 'circuit-route-divide', mode: 'quick', laps: 2, initialNitro: 3, eventsEnabled: false,
});

describe('race speed controls', () => {
  it('offers 1×, 1.5× and 2× during a live race with 1× selected initially', () => {
    render(<RaceSession driver={makeDriver()} showLabels onViewResults={() => {}} />);
    const speed = screen.getByRole('combobox', { name: 'Race speed' });
    expect(speed).toHaveValue('1');
    expect([...speed.querySelectorAll('option')].map(option => option.textContent)).toEqual(['1×', '1.5×', '2×']);
    fireEvent.change(speed, { target: { value: '1.5' } });
    expect(speed).toHaveValue('1.5');
    fireEvent.change(speed, { target: { value: '2' } });
    expect(speed).toHaveValue('2');
  });

  it('advances the actual engine at the selected rate and keeps pause and restart working', () => {
    const frames = new Map<number, FrameRequestCallback>();
    let frameId = 0;
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { frames.set(++frameId, callback); return frameId; });
    vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
    const frame = (time: number) => act(() => {
      const callbacks = [...frames.values()]; frames.clear();
      callbacks.forEach(callback => callback(time));
    });
    const driver = makeDriver();
    driver.start(); driver.step(4);
    const { result } = renderHook(() => useRaceController(driver));
    act(() => result.current.play());
    for (const speed of [1, 1.5, 2, 1]) {
      act(() => result.current.setSpeed(speed));
      const before = driver.getState().clock;
      frame(0); frame(100);
      expect(driver.getState().clock - before).toBeCloseTo(0.1 * speed, 6);
      expect(frames.size).toBe(1);
    }
    act(() => result.current.pause());
    expect(frames.size).toBe(0);
    const paused = driver.getState().clock;
    frame(200);
    expect(driver.getState().clock).toBe(paused);
    act(() => result.current.restart());
    expect(driver.getState().phase).toBe('ready');
    expect(driver.getState().clock).toBe(0);
  });
});
