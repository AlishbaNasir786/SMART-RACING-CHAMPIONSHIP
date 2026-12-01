import { validateResources } from './validate';

// =============================================================================
// 0/1 Knapsack — Dynamic Programming — Alishba (Milestone 4)
// =============================================================================
// Finds the OPTIMAL selection of items whose total cost ≤ budget and whose
// total benefit is maximised.  Classic bottom-up 2-D DP table.
//
//   dp[i][b] = maximum benefit achievable using the first i items with budget b
//
// Time:  O(n × B)   where B = budget (integer)
// Space: O(n × B)
//
// Rules (AGENTS.md): No UI/DOM/React imports; hand-implemented; deterministic
//                    (ties keep the lower-index item).
// =============================================================================

import type { ResourceItem, ResourcePlan } from '../../types';

/** Intermediate step emitted during DP table construction (for the Lab trace). */
export interface KnapsackStep {
  itemIndex: number;             // 1-based row just filled
  values:    readonly number[];  // dp[itemIndex][0..B]
  states:    number;             // total cells filled so far
}

/**
 * Solve the 0/1 Knapsack problem using dynamic programming.
 *
 * @param items  - Candidate items; cost and benefit must be non-negative integers.
 * @param budget - Total discrete budget units (non-negative integer).
 * @returns ResourcePlan with method 'dp' and dpStateCount = (n+1) × (B+1).
 */
export function knapsackDP(
  items:   readonly ResourceItem[],
  budget:  number,
  onStep?: (step: KnapsackStep) => void,
): ResourcePlan {

  validateResources(items, budget);

  const n = items.length;
  const B = Math.floor(budget);   // ensure integer budget

  // --- Edge case: nothing to choose ---
  if (n === 0) {
    return { method: 'dp', selectedIds: [], totalCost: 0, totalBenefit: 0, feasible: true, dpStateCount: 0 };
  }

  // --- Build DP table: (n+1) rows × (B+1) columns ---
  // dp[i][b] = best benefit from first i items with at most b budget units
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(B + 1).fill(0));

  for (let i = 1; i <= n; i++) {
    const item = items[i - 1];
    const cost = Math.floor(item.cost);   // discrete budget units this item costs
    const val  = item.benefit;

    for (let b = 0; b <= B; b++) {
      // Option A: skip item i (inherit the solution without it)
      dp[i][b] = dp[i - 1][b];

      // Option B: take item i (only possible if it fits in the budget)
      if (cost <= b) {
        const take = dp[i - 1][b - cost] + val;
        if (take > dp[i][b]) {
          dp[i][b] = take;   // taking item i is strictly better
        }
      }
    }

    // Emit the completed row to the Lab trace
    onStep?.({ itemIndex: i, values: [...dp[i]], states: (i + 1) * (B + 1) });
  }

  // --- Backtrack through the DP table to find which items were selected ---
  const selectedIds: string[] = [];
  let b = B;

  for (let i = n; i >= 1; i--) {
    // If the value changed from row i-1 to row i, item i was included
    if (dp[i][b] !== dp[i - 1][b]) {
      selectedIds.push(items[i - 1].id);
      b -= Math.floor(items[i - 1].cost);
    }
  }

  // Restore to input order (backtracking produces reverse order)
  selectedIds.reverse();

  const totalCost    = selectedIds.reduce((s, id) => s + Math.floor(items.find((it) => it.id === id)!.cost), 0);
  const totalBenefit = dp[n][B];

  return {
    method:        'dp',
    selectedIds,
    totalCost,
    totalBenefit,
    feasible:      totalCost <= B,
    dpStateCount:  (n + 1) * (B + 1),
  };
}
