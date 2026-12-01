import { describe, expect, it } from 'vitest';
import { createRaceEffects } from '../../src/ui/audio/race-effects';

function context() {
  return {
    sampleRate: 8000,
    createBuffer: (_channels: number, length: number, rate: number) => {
      const data = new Float32Array(length);
      return { duration: length / rate, getChannelData: () => data };
    },
  } as unknown as AudioContext;
}

describe('original action sound loops', () => {
  it('generates distinct reproducible audible signals with headroom and softened loop seams', () => {
    const first = createRaceEffects(context()), second = createRaceEffects(context());
    for (const kind of ['refuel', 'nitro'] as const) {
      const values = first[kind].getChannelData(0);
      expect(values).toEqual(second[kind].getChannelData(0));
      const energy = values.reduce((sum, value) => sum + value * value, 0) / values.length;
      expect(Math.sqrt(energy)).toBeGreaterThan(0.08);
      expect(Math.max(...values.map(Math.abs))).toBeLessThan(0.8);
      expect(Math.abs(values[0] - values.at(-1)!)).toBeLessThan(0.005);
    }
    expect(first.refuel.getChannelData(0).slice(100, 200)).not.toEqual(first.nitro.getChannelData(0).slice(100, 200));
  });
});
