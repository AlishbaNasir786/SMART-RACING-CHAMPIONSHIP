import { describe, expect, it } from 'vitest';
import { engineSound } from '../../src/ui/audio/engine-sound';

describe('powertrain-linked engine tone', () => {
  it('revs with RPM and drops with the RPM after an upshift', () => {
    expect(engineSound(14000, true).rate).toBeGreaterThan(engineSound(8000, true).rate * 1.7);
    expect(engineSound(10300, true).rate).toBeLessThan(engineSound(14400, true).rate * 0.75);
  });
  it('holds a steady idle before GO regardless of launch telemetry', () => {
    expect(engineSound(15000, false)).toEqual(engineSound(3500, false));
  });
  it('bounds malformed or extreme telemetry to finite safe audio parameters', () => {
    for (const rpm of [NaN, Infinity, -100, 0, 50000]) {
      const tone = engineSound(rpm, true);
      expect(tone.rate).toBeGreaterThanOrEqual(0.65);
      expect(tone.rate).toBeLessThanOrEqual(2.1);
      expect(Number.isFinite(tone.level + tone.lowpass)).toBe(true);
    }
  });
});
