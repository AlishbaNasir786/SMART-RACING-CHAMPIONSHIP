import { backendRequest } from '../../adapters/backend';
import type { ChampionshipSortingTrace, RankingMethod, StandingView } from './championship-view';
/** Requests recorded Python operations; the frontend never computes a ranking. */
export function championshipSortingTrace(entries: readonly StandingView[], method: RankingMethod): Promise<ChampionshipSortingTrace> {
 return backendRequest({ action: 'sorting-trace', method, entries: entries.map(entry => ({racerId: String(entry.racerId), totalPoints: entry.points, wins: entry.wins, sumOfFinishPositions: entry.sumOfPositions, bestFastestLap: entry.fastestLap})), metadata: Object.fromEntries(entries.map(entry => [String(entry.racerId),entry])) });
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
