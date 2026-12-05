export type RankingMethod = 'merge' | 'quick' | 'heap';
export interface StandingView {
  racerId: number;
  name: string;
  color: string;
  points: number;
  wins: number;
  sumOfPositions: number;
  fastestLap: number | null;
}
export interface ResultView {
  racerId: number;
  name: string;
  position: number;
  status: 'finished' | 'dnf';
  finishTime: number | null;
  fastestLap: number | null;
  points: number;
}

export interface SortingFrame {
  phase: string;
  entries: readonly StandingView[];
  comparisons: number;
  activeIds: readonly number[];
}

export interface ChampionshipSortingTrace {
  frames: readonly SortingFrame[];
  comparisons: number;
}
export interface ChampionshipProvider {
  kind: 'live' | 'example';
  /** Optional presentation identity for highlighting the human racer. */
  humanRacerId?: number;
  complete: boolean;
  /** Starts a fresh season and invalidates unfinished grids from the old season. */
  reset?(): void | Promise<void>;
  races: readonly { id: string; name: string; results: readonly ResultView[] }[];
  /** Ordered core outputs. The UI never computes a championship comparator. */
  getRanking(method: RankingMethod): readonly StandingView[];
  /** Actual intermediate core outputs, starting from registration order. */
  getSortingTrace?(method: RankingMethod): ChampionshipSortingTrace;
  getPracticeSortingTrace?(method: RankingMethod): ChampionshipSortingTrace;
  getTopK(k: number): readonly StandingView[];
  pointsHistory: readonly { race: string; [series: string]: number | string }[];
  /** Notify after core standings/history change; return an unsubscribe function. */
  subscribe?(listener: () => void): () => void;
}
