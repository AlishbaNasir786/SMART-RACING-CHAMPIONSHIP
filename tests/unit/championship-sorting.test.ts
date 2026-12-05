import { describe, expect, it } from 'vitest';
import { championshipSortingTrace, sortingPracticeRacers } from '../../src/ui/adapters/championship-sorting';

describe('championship sorting traces', () => {
  for (const method of ['merge', 'quick', 'heap'] as const) {
    it(`${method} records intermediate core operations and the complete championship order`, async () => {
      const input = structuredClone(sortingPracticeRacers);
      const trace = await championshipSortingTrace(input, method);
      expect(trace.frames[0].entries.map(entry => entry.racerId)).toEqual([8, 3, 6, 1, 5, 7, 2, 4]);
      expect(trace.frames[0].comparisons).toBe(0);
      expect(trace.frames.length).toBeGreaterThan(2);
      expect(trace.frames.at(-1)?.entries.map(entry => entry.racerId)).toEqual([4, 2, 7, 5, 1, 6, 3, 8]);
      expect(trace.frames.at(-1)?.phase).toBe('Sorting complete');
      expect(trace.comparisons).toBeGreaterThan(0);
      expect(trace.frames.some(frame => frame.activeIds.length)).toBe(true);
      expect(input).toEqual(sortingPracticeRacers);
      for (const frame of trace.frames) {
        expect(frame.entries).toHaveLength(8);
        expect(new Set(frame.entries.map(entry => entry.racerId)).size).toBe(8);
      }
      trace.frames[0].entries[0].points = -1;
      expect(trace.frames.at(-1)?.entries.find(entry => entry.racerId === 1)?.points).toBe(18);
      expect(input[0].points).toBe(18);
    });
    it(`${method} handles empty and singleton standings`, async () => {
      expect((await championshipSortingTrace([], method)).frames.at(-1)?.entries).toEqual([]);
      expect((await championshipSortingTrace([sortingPracticeRacers[0]], method)).frames.at(-1)?.entries).toEqual([sortingPracticeRacers[0]]);
    });
  }
});
