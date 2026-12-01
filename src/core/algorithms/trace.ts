import type { ChampionshipEntry } from '../types';

export interface RankingStep {
  phase: string;
  entries: readonly ChampionshipEntry[];
  comparisons: number;
}
export type OnRankingStep = (step: RankingStep) => void;
