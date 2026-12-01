import { describe, expect, it, vi } from 'vitest';
import { RaceTrack } from '../../src/ui/audio/RaceTrack';
import { createDrivingDemo } from '../../src/ui/fixtures/driving-demo';
import type { RaceViewState } from '../../src/ui/adapters/race-view';

const grid = createDrivingDemo().getState();
const frame = (phase: RaceViewState['phase'] = 'running', clock = 1): RaceViewState => ({ ...grid, phase, clock });
function fixture(play = vi.fn(async () => {})) {
  const audio = Object.assign(new EventTarget(), {
    volume: 1, currentTime: 0, preload: '', loop: false,
    play, pause: vi.fn(), removeAttribute: vi.fn(), load: vi.fn(),
  });
  const failed = vi.fn();
  return { audio, play, failed, track: new RaceTrack(audio as unknown as HTMLAudioElement, failed) };
}

describe('supplied race recording', () => {
  it('unlocks silently during countdown and plays from zero after GO', async () => {
    const { track, audio, play } = fixture();
    track.update(frame('ready', 0), false, true, 20);
    track.unlock(); await Promise.resolve();
    expect(audio.volume).toBe(0);
    expect(audio.pause).toHaveBeenCalled();
    track.update(frame('countdown', 0), true, true, 20);
    audio.currentTime = 0.3;
    track.update(frame('running', 0), true, true, 20);
    await Promise.resolve();
    expect(audio.currentTime).toBe(0);
    expect(audio.volume).toBe(0.2);
    expect(play).toHaveBeenCalledTimes(2);
    track.dispose();
  });
  it('pauses/resumes at the same position and rewinds for each new race', async () => {
    const { track, audio, play } = fixture();
    track.update(frame(), true, true, 35); await Promise.resolve();
    audio.currentTime = 19;
    track.update(frame('running', 2), true, true, 55);
    expect(audio.volume).toBe(0.55);
    expect(play).toHaveBeenCalledOnce();
    track.update(frame('running', 2), false, true, 55);
    expect(audio.currentTime).toBe(19); expect(audio.volume).toBe(0);
    track.update(frame('running', 2), true, true, 55); await Promise.resolve();
    expect(audio.currentTime).toBe(19);
    track.update(frame('ready', 0), false, true, 55);
    expect(audio.currentTime).toBe(0);
    track.update(frame('countdown', 0), true, true, 55);
    track.update(frame('running', 0), true, true, 55); await Promise.resolve();
    expect(audio.currentTime).toBe(0);
    expect(play).toHaveBeenCalledTimes(3);
    track.dispose();
  });
  it('obeys race mute and pit stops, and stops when the player or race finishes', async () => {
    const { track, audio } = fixture();
    track.update(frame(), true, true, 20); await Promise.resolve();
    audio.currentTime = 8;
    track.update(frame('running', 2), true, false, 20);
    expect(audio.volume).toBe(0);
    track.update(frame('running', 2), true, true, 20); await Promise.resolve();
    expect(audio.currentTime).toBe(8);
    const pit = { ...frame('running', 3), cars: grid.cars.map(car => ({ ...car, refueling: car.isHuman })) };
    track.update(pit, true, true, 20); expect(audio.volume).toBe(0);
    track.update(frame('running', 4), true, true, 20); await Promise.resolve();
    expect(audio.currentTime).toBe(8);
    track.update({ ...frame('running', 5), cars: grid.cars.map(car => ({ ...car, status: car.isHuman ? 'dnf' : car.status })) }, true, true, 20);
    expect(audio.volume).toBe(0);
    track.update(frame('finished', 6), false, true, 20);
    expect(audio.currentTime).toBe(0);
    track.dispose();
  });
  it('reports blocked playback and retries from the sound button', async () => {
    const play = vi.fn(async () => {}).mockRejectedValueOnce(new DOMException('Blocked', 'NotAllowedError'));
    const { track, failed } = fixture(play);
    track.update(frame(), true, true, 20); await Promise.resolve();
    expect(failed).toHaveBeenCalledWith(expect.stringContaining('Enable sound'));
    track.unlock(); await Promise.resolve();
    expect(failed).toHaveBeenLastCalledWith('');
    track.dispose();
  });
  it('releases pending playback and does not resume after disposal', async () => {
    let resolve = () => {};
    const { track, audio, play } = fixture(vi.fn(() => new Promise<void>(done => { resolve = done; })));
    track.update(frame(), true, true, 20);
    track.dispose(); resolve(); await Promise.resolve();
    expect(audio.pause).toHaveBeenCalledTimes(2);
    expect(audio.removeAttribute).toHaveBeenCalledWith('src');
    track.unlock(); expect(play).toHaveBeenCalledOnce();
  });
});
