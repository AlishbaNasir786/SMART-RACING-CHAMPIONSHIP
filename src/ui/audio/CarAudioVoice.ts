import type { RacingSamples } from './racing-samples';
import type { CarSoundState, RaceSoundState } from './race-sound-state';
import { spatialMix } from './race-sound-state';
import { engineSound } from './engine-sound';
import type { RaceEffects } from './race-effects';

/** One independently pitched, filtered and spatialized sample-based car. */
export class CarAudioVoice {
  private readonly engine: AudioBufferSourceNode;
  private readonly gearCut: GainNode;
  private readonly tyre: AudioBufferSourceNode;
  private readonly boost: AudioBufferSourceNode;
  private readonly refuel: AudioBufferSourceNode;
  private readonly refuelLevel: GainNode;
  private readonly output: GainNode;
  private readonly engineLevel: GainNode;
  private readonly tyreLevel: GainNode;
  private readonly boostLevel: GainNode;
  private readonly mechanicalLevel: GainNode;
  private readonly exhaust: BiquadFilterNode;
  private readonly panner: StereoPannerNode;
  private readonly boostFilter: BiquadFilterNode;
  private readonly mechanicalFilter: BiquadFilterNode;
  private readonly nodes: AudioNode[] = [];
  private history: { gear: number } | undefined;
  private shiftUntil = 0;
  private engineSuppressed = false;
  private readonly profile: number;

  constructor(private readonly context: AudioContext, samples: RacingSamples, effects: RaceEffects, private readonly noise: AudioBufferSourceNode, destination: AudioNode, id: number) {
    this.profile = [0.992, 1.006, 1.012, 0.985][Math.abs(id) % 4];
    // Original soft six-cylinder loop, synthesized at 3600 crank RPM.
    const recording = samples.engine;
    this.output = context.createGain(); this.output.gain.value = 0;
    this.panner = context.createStereoPanner(); this.output.connect(this.panner); this.panner.connect(destination);
    this.exhaust = context.createBiquadFilter(); this.exhaust.type = 'lowpass'; this.exhaust.frequency.value = 12000; this.exhaust.Q.value = 0.45;
    this.exhaust.connect(this.output);
    this.engineLevel = context.createGain(); this.engineLevel.gain.value = 0;
    this.gearCut = context.createGain(); this.gearCut.gain.value = 1;
    const rumbleCut = context.createBiquadFilter(); rumbleCut.type = 'highpass'; rumbleCut.frequency.value = 100; rumbleCut.Q.value = 0.5;
    this.engineLevel.connect(this.gearCut); this.gearCut.connect(rumbleCut); rumbleCut.connect(this.exhaust);
    const createLoop = (buffer: AudioBuffer, destination: AudioNode, offset: number) => {
      const source = context.createBufferSource(); source.buffer = buffer; source.loop = true;
      source.connect(destination); source.start(context.currentTime, offset % buffer.duration); return source;
    };
    this.engine = createLoop(recording, this.engineLevel, id * 0.317);
    this.tyreLevel = context.createGain(); this.tyreLevel.gain.value = 0; this.tyreLevel.connect(this.output);
    this.tyre = createLoop(samples.tyres, this.tyreLevel, id * 0.41);
    this.boostFilter = context.createBiquadFilter(); this.boostFilter.type = 'bandpass'; this.boostFilter.frequency.value = 1400; this.boostFilter.Q.value = 0.5;
    this.boostLevel = context.createGain(); this.boostLevel.gain.value = 0;
    this.boost = createLoop(effects.nitro, this.boostFilter, id * 0.19);
    this.boostFilter.connect(this.boostLevel); this.boostLevel.connect(this.output);
    this.refuelLevel = context.createGain(); this.refuelLevel.gain.value = 0;
    const pumpFilter = context.createBiquadFilter(); pumpFilter.type = 'lowpass'; pumpFilter.frequency.value = 1000;
    this.refuel = createLoop(effects.refuel, pumpFilter, id * 0.23);
    pumpFilter.connect(this.refuelLevel); this.refuelLevel.connect(this.output);
    this.mechanicalFilter = context.createBiquadFilter(); this.mechanicalFilter.type = 'bandpass'; this.mechanicalFilter.frequency.value = 320; this.mechanicalFilter.Q.value = 0.6;
    this.mechanicalLevel = context.createGain(); this.mechanicalLevel.gain.value = 0;
    noise.connect(this.mechanicalFilter); this.mechanicalFilter.connect(this.mechanicalLevel); this.mechanicalLevel.connect(this.output);
    this.nodes.push(this.engine, this.tyre, this.boost, this.refuel, pumpFilter, this.refuelLevel, this.output, this.engineLevel, this.gearCut, rumbleCut, this.tyreLevel, this.boostLevel, this.mechanicalLevel, this.exhaust, this.panner, this.boostFilter, this.mechanicalFilter);
  }

  resetPerspective(): void { this.history = undefined; }
  resetTelemetry(): void {
    const now = this.context.currentTime;
    this.history = undefined; this.shiftUntil = 0;
    this.engine.playbackRate.cancelScheduledValues(now);
    this.gearCut.gain.cancelScheduledValues(now);
    this.gearCut.gain.setValueAtTime(1, now);
  }

  update(car: CarSoundState, frame: RaceSoundState, pitFocus = false): void {
    const now = this.context.currentTime;
    const racing = frame.phase === 'running';
    const refueling = racing && car.running && car.refueling;
    const focused = car.id === frame.listener.carId;
    const suppressed = refueling || pitFocus;
    if (suppressed !== this.engineSuppressed) {
      this.engine.playbackRate.cancelScheduledValues(now);
      this.gearCut.gain.cancelScheduledValues(now); this.gearCut.gain.setValueAtTime(1, now);
      this.mechanicalLevel.gain.cancelScheduledValues(now); this.mechanicalLevel.gain.setValueAtTime(0, now);
      this.history = undefined; this.shiftUntil = 0; this.engineSuppressed = suppressed;
    }
    const tone = engineSound(car.rpm, racing);
    const mix = spatialMix(car, frame.listener);
    const shiftStarted = racing && !suppressed && car.running && car.gear > 0 && this.history && this.history.gear > 0 && car.gear !== this.history.gear;
    if (shiftStarted) {
      this.gearCut.gain.cancelScheduledValues(now);
      this.gearCut.gain.setValueAtTime(0.35, now);
      this.gearCut.gain.linearRampToValueAtTime(0.35, now + 0.08);
      this.gearCut.gain.linearRampToValueAtTime(1, now + 0.3);
      this.shiftUntil = now + 0.22;
      this.engine.playbackRate.cancelScheduledValues(now);
      this.mechanicalLevel.gain.cancelScheduledValues(now);
      this.mechanicalLevel.gain.setValueAtTime(0.0001, now);
      this.mechanicalLevel.gain.linearRampToValueAtTime(focused ? 0.09 : 0.005, now + 0.025);
      this.mechanicalLevel.gain.exponentialRampToValueAtTime(0.0001, now + 0.3);
    }
    this.engine.playbackRate.setTargetAtTime(tone.rate * this.profile, now, now < this.shiftUntil ? 0.035 : 0.12);
    this.tyre.playbackRate.setTargetAtTime(0.95, now, 0.2);
    this.engineLevel.gain.setTargetAtTime(suppressed ? 0 : tone.level * (focused && !frame.listener.overview ? 1.3 : 1), now, suppressed ? 0.025 : 0.12);
    this.exhaust.frequency.setTargetAtTime(Math.min(mix.lowpass, tone.lowpass), now, 0.2);
    const groupLevel = focused && (!frame.listener.overview || pitFocus) ? 1 : 1 / Math.sqrt(Math.max(1, frame.cars.length));
    const output = pitFocus && focused ? 1 : mix.gain * groupLevel;
    this.output.gain.setTargetAtTime(car.running && (!pitFocus || focused) ? output : 0, now, 0.04);
    this.panner.pan.setTargetAtTime(mix.pan, now, 0.085);
    // Effects and engine pitch follow the live car state.
    this.tyreLevel.gain.setTargetAtTime(0, now, 0.2);
    this.boostLevel.gain.setTargetAtTime(racing && car.running && car.boosting && !suppressed ? (focused ? 0.8 : 0.15) : 0, now, 0.06);
    this.refuelLevel.gain.setTargetAtTime(refueling ? (focused ? 0.9 : 0.2) : 0, now, 0.04);
    this.history = racing && !suppressed ? { gear: car.gear } : undefined;
  }

  fadeOut(): void { this.output.gain.setTargetAtTime(0, this.context.currentTime, 0.12); }
  dispose(): void {
    for (const source of [this.engine, this.tyre, this.boost, this.refuel]) { try { source.stop(); } catch { /* Already stopped. */ } }
    this.noise.disconnect(this.mechanicalFilter);
    this.nodes.forEach((node) => node.disconnect());
  }
}
