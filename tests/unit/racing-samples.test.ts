import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadRacingSamples } from '../../src/ui/audio/racing-samples';

afterEach(() => vi.unstubAllGlobals());
describe('local racing samples', () => {
  it('includes exhaust harmonics rather than only a bass fundamental', () => {
    const data = readFileSync(new URL('../../public/audio/touring-engine.wav', import.meta.url)).subarray(44);
    const amplitude = (frequency: number) => {
      let real = 0, imaginary = 0;
      for (let index = 0; index < data.length / 2; index += 4) {
        const value = data.readInt16LE(index * 2) / 32768;
        const phase = 2 * Math.PI * frequency * index / 44100;
        real += value * Math.cos(phase); imaginary += value * Math.sin(phase);
      }
      return Math.hypot(real, imaginary);
    };
    expect(amplitude(540) / amplitude(180)).toBeGreaterThan(0.25);
  });
  it('ships a non-silent seamless PCM engine loop with headroom', () => {
    const wav = readFileSync(new URL('../../public/audio/touring-engine.wav', import.meta.url));
    expect(wav.toString('ascii', 0, 4)).toBe('RIFF');
    expect(wav.toString('ascii', 8, 12)).toBe('WAVE');
    expect(wav.readUInt16LE(22)).toBe(1);
    expect(wav.readUInt32LE(24)).toBe(44100);
    expect(wav.readUInt16LE(34)).toBe(16);
    const data = wav.subarray(44), count = data.length / 2;
    let energy = 0, peak = 0;
    for (let i = 0; i < count; i++) { const value = data.readInt16LE(i * 2) / 32768; energy += value * value; peak = Math.max(peak, Math.abs(value)); }
    expect(count / 44100).toBe(4);
    expect(Math.sqrt(energy / count)).toBeGreaterThan(0.05);
    expect(peak).toBeLessThan(0.7);
    expect(Math.abs(data.readInt16LE(0) - data.readInt16LE(data.length - 2)) / 32768).toBeLessThan(0.02);
  });
  it('loads and decodes the bundled samples without external requests', async () => {
    const fetch = vi.fn(async (url: string) => ({ ok: url.startsWith('/audio/'), arrayBuffer: async () => new ArrayBuffer(8) }));
    vi.stubGlobal('fetch', fetch);
    const buffer = { duration: 1 } as AudioBuffer;
    const decodeAudioData = vi.fn(async () => buffer);
    const result = await loadRacingSamples({ decodeAudioData } as unknown as BaseAudioContext, new AbortController().signal);
    expect(result).toEqual({ engine: buffer, tyres: buffer });
    expect(fetch.mock.calls.map(([url]) => url)).toEqual(['/audio/touring-engine.wav', '/audio/tire-squeal.wav']);
    expect(decodeAudioData).toHaveBeenCalledTimes(2);
  });
  it('reports missing samples clearly', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 404 })));
    await expect(loadRacingSamples({} as BaseAudioContext, new AbortController().signal)).rejects.toThrow('Could not load racing audio (404)');
  });
});
