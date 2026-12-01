// =============================================================================
// Edge Cost Evaluation — Alishba (Milestone 3)
// =============================================================================
// Computes the scalar traversal cost for an edge under a given preset (or custom weights):
//
// Formula (Project.pdf Section 3.3):
//   cost(e) = w_distance   * (distance / REF_distance)
//           + w_time       * (effectiveTime / REF_time)
//           + w_fuel       * (effectiveFuelCost / REF_fuel)
//           + w_difficulty * (effectiveDifficulty / REF_difficulty)
//           + w_obstacle   * obstacleScore
//
// Rules & Invariants:
//  - Never called on 'Blocked' edges.
//  - Effective difficulty is clamped to [1, 5] with active penalties added.
//  - Fuel multiplier scales quadratically with difficulty.
//  - A speed cap slows the car down: effectiveTime = max(baseTime, distance / speedCap).
//  - Returns a non-negative finite number.
// =============================================================================

import type { Edge, CostPreset, CostWeights } from '../types';
import { PRESET_WEIGHTS, NORMALIZATION_REF, fuelMultiplier } from '../config';
import type { ActiveEffect } from './TrackGraph';

/**
 * Compute the scalar cost for traversing a single edge.
 *
 * @param edge          - Target edge (must NOT be Blocked).
 * @param preset        - Cost preset name ('Balanced', 'Speed', 'Economy', 'Safety') or custom CostWeights.
 * @param activeEffects - In-flight event effects (oil spills, speed cameras, etc.).
 * @returns Non-negative scalar cost value for Dijkstra / A*.
 */
export function computeEdgeCost(
  edge:          Edge,
  preset:        CostPreset | CostWeights,
  activeEffects: readonly ActiveEffect[] = [],
): number {

  // Resolve weights from preset name or custom weights object
  const w   = typeof preset === 'string' ? PRESET_WEIGHTS[preset] : preset;
  const ref = NORMALIZATION_REF;

  // ---------------------------------------------------------------------------
  // 1. Collect in-flight modifiers affecting this edge
  // ---------------------------------------------------------------------------
  let maxDiffPenalty = 0;
  let minSpeedCap    = edge.speedCap ?? Infinity;

  for (const effect of activeEffects) {
    // Check if effect applies to either the forward edge or virtual reverse edge
    const isMatchingEdge = effect.edgeId === edge.id || `${effect.edgeId}~rev` === edge.id;
    if (!isMatchingEdge) continue;

    // Largest difficulty penalty wins
    if (effect.difficultyPenalty !== undefined && effect.difficultyPenalty > maxDiffPenalty) {
      maxDiffPenalty = effect.difficultyPenalty;
    }

    // Most restrictive (lowest) speed cap wins
    if (effect.speedCap !== undefined && effect.speedCap < minSpeedCap) {
      minSpeedCap = effect.speedCap;
    }
  }

  // ---------------------------------------------------------------------------
  // 2. Compute effective difficulty (clamped to 1..5)
  // ---------------------------------------------------------------------------
  const effectiveDifficulty = Math.min(5, Math.max(1, edge.difficulty + maxDiffPenalty));

  // ---------------------------------------------------------------------------
  // 3. Compute effective fuel burn (difficulty multiplier applied)
  // ---------------------------------------------------------------------------
  const effectiveFuelCost = edge.fuelCost * fuelMultiplier(effectiveDifficulty);

  // ---------------------------------------------------------------------------
  // 4. Compute effective traversal time (speed cap slows travel)
  // ---------------------------------------------------------------------------
  let effectiveTime = edge.baseTime;

  if (isFinite(minSpeedCap) && minSpeedCap > 0 && edge.distance > 0) {
    const cappedTime = edge.distance / minSpeedCap;
    effectiveTime    = Math.max(edge.baseTime, cappedTime);
  }

  // ---------------------------------------------------------------------------
  // 5. Compute obstacle score (normalized difficulty proxy)
  // ---------------------------------------------------------------------------
  const obstacleScore = effectiveDifficulty / ref.difficulty;

  // ---------------------------------------------------------------------------
  // 6. Normalized weighted sum
  // ---------------------------------------------------------------------------
  const cost =
    w.distance   * (edge.distance       / ref.distance)   +
    w.time       * (effectiveTime        / ref.time)       +
    w.fuel       * (effectiveFuelCost    / ref.fuel)       +
    w.difficulty * (effectiveDifficulty / ref.difficulty) +
    w.obstacle   * obstacleScore;

  // Guarantee non-negative, finite output
  return Math.max(0, isFinite(cost) ? cost : 0);
}
