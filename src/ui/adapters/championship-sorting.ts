import { mergeSort } from '../../core/algorithms/sorting/mergeSort';
import { quickSort } from '../../core/algorithms/sorting/quickSort';
import { heapSort } from '../../core/algorithms/sorting/heapSort';
import type { ChampionshipEntry } from '../../core/types';
import type { ChampionshipSortingTrace, RankingMethod, SortingFrame, StandingView } from './championship-view';

/** Capture the same algorithms used for standings; the renderer never sorts. */
export function championshipSortingTrace(entries: readonly StandingView[], method: RankingMethod): ChampionshipSortingTrace {
  const metadata = new Map(entries.map(entry => [String(entry.racerId), entry]));
  const input: ChampionshipEntry[] = entries.map(entry => ({
    racerId: String(entry.racerId), totalPoints: entry.points, wins: entry.wins,
    sumOfFinishPositions: entry.sumOfPositions, bestFastestLap: entry.fastestLap,
  }));
  const frames: SortingFrame[] = [{ phase: 'Starting order', entries: entries.map(entry => ({ ...entry })), comparisons: 0, activeIds: [] }];
  const sort = { merge: mergeSort, quick: quickSort, heap: heapSort }[method];
  const result = sort(input, step => {
    const previous = frames.at(-1)!.entries;
    const snapshot = step.entries.map(entry => ({ ...metadata.get(entry.racerId)! }));
    frames.push({ phase: step.phase, entries: snapshot, comparisons: step.comparisons,
      activeIds: snapshot.filter((entry, index) => entry.racerId !== previous[index]?.racerId).map(entry => entry.racerId) });
  });
  frames.push({ phase: 'Sorting complete', entries: result.sorted.map(entry => ({ ...metadata.get(entry.racerId)! })), comparisons: result.comparisons, activeIds: [] });
  return { frames, comparisons: result.comparisons };
}

/** Deliberately unsorted teaching data, separate from the player's season. */
export const sortingPracticeRacers: readonly StandingView[] = [
  { racerId: 1, name: 'Racer 1', color: '#ef3340', points: 18, wins: 0, sumOfPositions: 5, fastestLap: 48 },
  { racerId: 2, name: 'Racer 2', color: '#ff8700', points: 40, wins: 1, sumOfPositions: 4, fastestLap: 45 },
  { racerId: 3, name: 'Racer 3', color: '#51d8ef', points: 12, wins: 0, sumOfPositions: 8, fastestLap: 50 },
  { racerId: 4, name: 'Racer 4', color: '#9067ee', points: 40, wins: 2, sumOfPositions: 3, fastestLap: 46 },
  { racerId: 5, name: 'Racer 5', color: '#efb52f', points: 25, wins: 1, sumOfPositions: 6, fastestLap: 47 },
  { racerId: 6, name: 'Racer 6', color: '#56cb8d', points: 18, wins: 0, sumOfPositions: 5, fastestLap: 48 },
  { racerId: 7, name: 'Racer 7', color: '#ff72b6', points: 33, wins: 1, sumOfPositions: 5, fastestLap: 44 },
  { racerId: 8, name: 'Racer 8', color: '#7896c8', points: 8, wins: 0, sumOfPositions: 9, fastestLap: null },
];
