export interface RaceEffects { refuel: AudioBuffer; nitro: AudioBuffer }

/** Original pump/liquid and compressed-gas loops; generated once per context. */
export function createRaceEffects(context: AudioContext): RaceEffects {
  const make = (seconds: number, pump: boolean) => {
    const buffer = context.createBuffer(1, Math.round(context.sampleRate * seconds), context.sampleRate);
    const values = buffer.getChannelData(0);
    let seed = 173, low = 0;
    for (let index = 0; index < values.length; index++) {
      const time = index / context.sampleRate;
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const white = seed / 2147483648 - 1;
      low += 0.12 * (white - low);
      const edge = Math.min(1, time / 0.02, (seconds - time) / 0.02);
      const signal = pump
        ? 0.20 * Math.sin(2 * Math.PI * 90 * time) * (1 + 0.3 * Math.sin(2 * Math.PI * 6 * time))
          + 0.11 * Math.sin(2 * Math.PI * 230 * time + 1.6 * Math.sin(2 * Math.PI * 7 * time)) + low * 0.75
        : (white * 0.35 + low * 0.4) * (0.85 + 0.15 * Math.sin(2 * Math.PI * 2 * time));
      values[index] = signal * Math.max(0, edge);
    }
    return buffer;
  };
  return { refuel: make(2.5, true), nitro: make(1.5, false) };
}
