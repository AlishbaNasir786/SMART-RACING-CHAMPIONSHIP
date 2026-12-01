import { afterEach, describe, expect, it, vi } from 'vitest';
import { RacingAudio } from '../../src/ui/audio/RacingAudio';
import type { RaceSoundState } from '../../src/ui/audio/race-sound-state';

function parameter(initial = 0) {
  const value = {
    value: initial,
    setValueAtTime: vi.fn((next: number) => { value.value = next; }),
    setTargetAtTime: vi.fn((next: number) => { value.value = next; }),
    linearRampToValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn(), cancelScheduledValues: vi.fn(),
  };
  return value;
}
function node() { return { connect: vi.fn(), disconnect: vi.fn() }; }
function oscillator() { return { ...node(), frequency: parameter(), type: 'sine', start: vi.fn(), stop: vi.fn(), onended: null }; }
function bufferSource() { return { ...node(), buffer: null as AudioBuffer | null, loop: false, playbackRate: parameter(1), start: vi.fn(), stop: vi.fn() }; }

function audioFixture(withSamples = true) {
  const gains: ReturnType<typeof createGain>[] = [];
  const sources: ReturnType<typeof bufferSource>[] = [];
  const oscillators: ReturnType<typeof oscillator>[] = [];
  const panners: ReturnType<typeof createPanner>[] = [];
  function createGain() { return { ...node(), gain: parameter() }; }
  function createPanner() { return { ...node(), pan: parameter() }; }
  const samples = { engine: { duration: 4 } as AudioBuffer, tyres: { duration: 2.96 } as AudioBuffer };
  const context = {
    state: 'suspended', sampleRate: 8000, currentTime: 0, destination: node(),
    createGain: () => { const gain = createGain(); gains.push(gain); return gain; },
    createStereoPanner: () => { const panner = createPanner(); panners.push(panner); return panner; },
    createDynamicsCompressor: () => ({ ...node(), threshold: parameter(), ratio: parameter(), attack: parameter(), release: parameter() }),
    createBiquadFilter: () => ({ ...node(), type: 'lowpass', frequency: parameter(), Q: parameter() }),
    createOscillator: () => { const voice = oscillator(); oscillators.push(voice); return voice; },
    createBuffer: (_channels: number, length: number, rate: number) => {
      const data = new Float32Array(length);
      return { duration: length / rate, getChannelData: () => data };
    },
    createBufferSource: () => { const source = bufferSource(); sources.push(source); return source; },
    decodeAudioData: vi.fn(async () => samples.engine),
    resume: vi.fn(async () => { context.state = 'running'; }),
    suspend: vi.fn(async () => { context.state = 'suspended'; }),
    close: vi.fn(async () => { context.state = 'closed'; }),
  };
  return { context, gains, sources, oscillators, panners, samples, sound: new RacingAudio(context as unknown as AudioContext, withSamples ? samples : undefined) };
}
function frame(): RaceSoundState {
  return {
    phase: 'running', clock: 1, listener: { x: 0, y: 0, carId: 1, overview: false },
    cars: [0, 1, 2, 3].map((index) => ({ id: index + 1, x: index * 80, y: 0, rpm: 2200 + index * 1400, speedKph: 100 + index * 20, gear: 2 + index, braking: false, boosting: index === 0, refueling: false, running: true })),
  };
}
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('sample-based multi-car race audio', () => {
  it('keeps the focused engine in front regardless of grid size', () => {
    const { sound, gains, panners } = audioFixture();
    const state = frame(); sound.update(state);
    const output = gains.find(gain => gain.connect.mock.calls.some(([destination]) => destination === panners[0]))!;
    expect(output.gain.value).toBe(1);
    sound.update({ ...state, cars: [state.cars[0]] });
    expect(output.gain.value).toBe(1);
    sound.dispose();
  });
  it('replaces the racing mix with the pump during focused refueling and restores it on departure', () => {
    const { sound, sources, samples, context, panners, gains } = audioFixture();
    const state = frame(); sound.update(state);
    const initialPitch = sources.find(source => source.buffer === samples.engine)!.playbackRate.value;
    const engineLevel = sources.find(source => source.buffer === samples.engine)!.connect.mock.calls[0][0].gain;
    const pump = sources.find(source => source.buffer?.duration === 2.5)!;
    const pumpFilter = pump.connect.mock.calls[0][0];
    const pumpLevel = pumpFilter.connect.mock.calls[0][0].gain;
    const boost = sources.find(source => source.buffer?.duration === 1.5)!;
    const boostLevel = boost.connect.mock.calls[0][0].connect.mock.calls[0][0].gain;
    const rivalOutput = gains.find(gain => gain.connect.mock.calls.some(([destination]) => destination === panners[1]))!.gain;
    expect(engineLevel.value).toBeGreaterThan(0);
    expect(boostLevel.value).toBeGreaterThan(0);
    context.currentTime = 2;
    sound.update({ ...state, clock: 2, cars: state.cars.map(car => car.id === 1 ? { ...car, refueling: true } : car) });
    expect(engineLevel.value).toBe(0);
    expect(rivalOutput.value).toBe(0);
    expect(pumpLevel.value).toBeGreaterThan(0);
    expect(boostLevel.value).toBe(0);
    context.currentTime = 8;
    sound.update({ ...state, clock: 8, cars: state.cars.map(car => ({ ...car, boosting: false })) });
    expect(pumpLevel.value).toBe(0);
    expect(engineLevel.value).toBeGreaterThan(0);
    expect(rivalOutput.value).toBeGreaterThan(0);
    const pitch = sources.find(source => source.buffer === samples.engine)!.playbackRate;
    // Departure resumes the current RPM without a fabricated shift.
    expect(pitch.value).toBe(initialPitch);
    expect(pitch.linearRampToValueAtTime).not.toHaveBeenCalled();
    sound.dispose();
  });
  it('plays boost only during active nitro, stops it on expiry/finish and keeps engine pitch independent', () => {
    const { sound, sources, samples } = audioFixture();
    const state = frame(); sound.update({ ...state, cars: state.cars.map(car => ({ ...car, boosting: false })) });
    const pitch = sources.find(source => source.buffer === samples.engine)!.playbackRate;
    const rate = pitch.value;
    const boost = sources.find(source => source.buffer?.duration === 1.5)!;
    const gain = boost.connect.mock.calls[0][0].connect.mock.calls[0][0].gain;
    expect(gain.value).toBe(0);
    sound.update(state); expect(gain.value).toBeGreaterThan(0);
    expect(pitch.value).toBe(rate);
    sound.update({ ...state, cars: state.cars.map(car => ({ ...car, boosting: false })) });
    expect(gain.value).toBe(0);
    sound.update({ ...state, phase: 'countdown' }); expect(gain.value).toBe(0);
    sound.update({ ...state, cars: state.cars.map(car => ({ ...car, running: false })) }); expect(gain.value).toBe(0);
    sound.dispose();
  });
  it('does not silence the player when a rival is refueling', () => {
    const { sound, sources, samples } = audioFixture();
    const state = frame();
    sound.update({ ...state, cars: state.cars.map(car => ({ ...car, refueling: car.id === 2 })) });
    const engineLevels = sources.filter(source => source.buffer === samples.engine).map(source => source.connect.mock.calls[0][0].gain.value);
    expect(engineLevels[0]).toBeGreaterThan(0);
    expect(engineLevels[1]).toBe(0);
    sound.dispose();
  });
  it('idles during countdown, then follows live RPM only after GO', () => {
    const { sound, context, sources, samples } = audioFixture();
    const state = frame();
    const telemetry = (rpm: number, gear: number) => [{ ...state.cars[0], rpm, gear }];
    sound.update({ ...state, phase: 'countdown', clock: 0, cars: telemetry(14000, 0) });
    const pitch = sources.find(source => source.buffer === samples.engine)!.playbackRate;
    const idle = pitch.value;
    context.currentTime = 10;
    sound.update({ ...state, phase: 'countdown', clock: 0, cars: telemetry(8000, 0) });
    expect(pitch.value).toBe(idle);
    sound.update({ ...state, clock: 0, cars: telemetry(8000, 1) });
    const launch = pitch.value;
    expect(launch).toBeCloseTo(8000 / 7200 * 1.006);
    context.currentTime = 11;
    sound.update({ ...state, clock: 1, cars: telemetry(12000, 1) });
    expect(pitch.value).toBeGreaterThan(launch);
    sound.dispose();
  });
  it('starts at a quiet level and keeps three nearby rivals below the focused engine', async () => {
    const { sound, gains, panners, sources } = audioFixture();
    await sound.setActive(true);
    expect(gains[0].gain.value).toBe(0.2);
    const state = frame();
    sound.update({ ...state, cars: state.cars.map(car => ({ ...car, x: 0, speedKph: 180, braking: true, boosting: true })) });
    const outputs = panners.map(panner => gains.find(gain => gain.connect.mock.calls.some(([destination]) => destination === panner))!.gain.value);
    expect(outputs.slice(1).reduce((sum, level) => sum + level, 0)).toBeLessThan(outputs[0]);
    const tyres = sources.filter(source => source.buffer?.duration === 2.96);
    expect(tyres.map(source => source.connect.mock.calls[0][0].gain.value)).toEqual([0, 0, 0, 0]);
    sound.setVolume(0.7);
    expect(gains[0].gain.value).toBe(0.7);
    sound.dispose();
  });
  it('revs with RPM, cuts on real upshifts and rises on downshifts without timed shifts', () => {
    const { sound, sources, samples, context, gains } = audioFixture();
    const state = frame();
    const update = (rpm: number, gear: number) => {
      context.currentTime += 0.1;
      sound.update({ ...state, clock: context.currentTime, cars: [{ ...state.cars[0], rpm, gear }] });
      return sources.find(source => source.buffer === samples.engine)!.playbackRate.value;
    };
    const low = update(8000, 1), high = update(14400, 1);
    expect(high / low).toBeCloseTo(1.8);
    expect(update(10300, 2)).toBeLessThan(high * 0.75);
    const cut = gains.find(gain => gain.gain.setValueAtTime.mock.calls.some(([value]) => value === 0.35))!;
    expect(cut.gain.setValueAtTime).toHaveBeenCalledTimes(1);
    const pitch = sources.find(source => source.buffer === samples.engine)!.playbackRate;
    expect(pitch.setTargetAtTime).toHaveBeenLastCalledWith(10300 / 7200 * 1.006, context.currentTime, 0.035);
    const shifted = update(10300, 2);
    expect(cut.gain.setValueAtTime).toHaveBeenCalledTimes(1);
    expect(update(13900, 1)).toBeGreaterThan(shifted);
    expect(cut.gain.setValueAtTime).toHaveBeenCalledTimes(2);
    context.currentTime = 100;
    sound.update({ ...state, clock: 100, cars: [{ ...state.cars[0], rpm: 13900, gear: 1 }] });
    expect(cut.gain.setValueAtTime).toHaveBeenCalledTimes(2);
    sound.dispose();
  });
  it('holds pitch while telemetry stays steady across time and camera changes', () => {
    const { sound, context, sources, samples, gains } = audioFixture();
    const state = frame(); sound.update(state);
    context.currentTime = 8;
    sound.update(state);
    const engine = sources.find(source => source.buffer === samples.engine)!;
    const rate = engine.playbackRate.value;
    gains.forEach(gain => gain.gain.setValueAtTime.mockClear());
    sound.update({ ...state, clock: 999, listener: { ...state.listener, overview: true }, cars: state.cars });
    expect(engine.playbackRate.value).toBe(rate);
    expect(gains.some(gain => gain.gain.setValueAtTime.mock.calls.some(([value]) => value === 0.35))).toBe(false);
    sound.dispose();
  });
  it('resets gear history and returns to starting RPM when the race restarts', () => {
    const { sound, context, sources, samples } = audioFixture();
    const state = frame(); sound.update(state);
    const engine = sources.find(source => source.buffer === samples.engine)!;
    const initial = engine.playbackRate.value;
    context.currentTime = 10; sound.update({ ...state, clock: 10, cars: state.cars.map(car => ({ ...car, rpm: 14000, gear: 6 })) });
    expect(engine.playbackRate.value).toBeGreaterThan(initial);
    sound.update({ ...state, clock: 0 });
    expect(engine.playbackRate.value).toBe(initial);
    sound.dispose();
  });
  it('starts silent and creates independent sample-based engines for every car', async () => {
    const { sound, context, sources, oscillators, panners, samples, gains } = audioFixture();
    expect(gains[0].gain.value).toBe(0);
    expect(sources).toHaveLength(1); // Shared air/mechanical texture, not an engine.
    sound.setVolume(0.5); await sound.setActive(true);
    sound.update(frame());
    const engineLoops = sources.filter((source) => source.buffer === samples.engine);
    expect(engineLoops).toHaveLength(4);
    expect(sources.filter((source) => source.buffer === samples.tyres)).toHaveLength(4);
    expect(new Set(engineLoops.map((source) => source.playbackRate.value)).size).toBe(4);
    expect(new Set(engineLoops.map((source) => source.start.mock.calls[0][1])).size).toBe(4);
    expect(panners).toHaveLength(4);
    expect(panners[0].pan.value).toBe(0);
    expect(panners[3].pan.value).toBeGreaterThan(panners[1].pan.value);
    expect(oscillators).toHaveLength(0); // No continuous synthetic engine tone.
    expect(context.state).toBe('running');
    await sound.setActive(false);
    expect(gains[0].gain.value).toBe(0);
    expect(context.state).toBe('suspended');
    sound.dispose();
  });

  it('reuses bounded car voices and releases sources for removed cars', () => {
    const { sound, sources, panners, gains } = audioFixture();
    const state = frame(); sound.update(state);
    const count = sources.length;
    sound.update({ ...state, clock: 1.1 });
    expect(sources).toHaveLength(count);
    const stopped = { ...state, clock: 1.2, cars: state.cars.map((car) => car.id === 2 ? { ...car, running: false } : car) };
    sound.update(stopped);
    const secondOutput = gains.find((gain) => gain.connect.mock.calls.some(([destination]) => destination === panners[1]))!;
    expect(secondOutput.gain.value).toBe(0);
    sound.update({ ...state, clock: 1.3, cars: state.cars.slice(0, 1) });
    expect(sources.filter((source) => source.stop.mock.calls.length > 0)).toHaveLength(12);
    sound.dispose();
  });

  it('suspends enabled idle audio and closes every source, including pending cues', async () => {
    const { sound, context, sources } = audioFixture();
    await sound.resume(); await sound.setActive(false);
    expect(context.state).toBe('suspended');
    sound.update(frame()); sound.countdown();
    sound.dispose(); sound.dispose();
    expect(sources.every((source) => source.stop.mock.calls.length >= 1)).toBe(true);
    expect(context.close).toHaveBeenCalledOnce();
    expect(context.state).toBe('closed');
  });

  it('uses quiet race-control cues and suspends after the finish tail', async () => {
    vi.useFakeTimers();
    const { sound, context, oscillators } = audioFixture();
    sound.update(frame()); sound.countdown(); sound.countdown(true);
    expect(oscillators).toHaveLength(2);
    await sound.finish();
    expect(oscillators).toHaveLength(4);
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(850);
    expect(context.state).toBe('suspended');
    expect(vi.getTimerCount()).toBe(0);
    sound.dispose();
  });

  it('aborts pending sample downloads when the race closes', async () => {
    const { sound } = audioFixture(false);
    vi.stubGlobal('fetch', vi.fn((_url: string, options: RequestInit) => new Promise((_resolve, reject) => options.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError'))))));
    const loading = sound.loadSamples();
    sound.dispose();
    await expect(loading).rejects.toThrow('Aborted');
  });
});
