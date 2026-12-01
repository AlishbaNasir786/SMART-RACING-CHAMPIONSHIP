import { validateResources } from './validate';

// =============================================================================
// Greedy 0/1 Knapsack — Alishba (Milestone 4)
// =============================================================================
// Heuristic approach: sort items by (benefit / cost) ratio in descending order,
// then greedily include each item while budget permits.
//
// NOT guaranteed to be optimal — use knapsackDP for the optimal solution.
//
// Time:  O(n log n)   (dominated by the sort)
// Space: O(n)
//
// Special case: items with cost = 0 and positive benefit are always taken first
// (infinite benefit/cost ratio).
//
// Rules (AGENTS.md): No UI/DOM/React; hand-implemented stable sort; deterministic.
// =============================================================================

import type { ResourceItem, ResourcePlan } from '../../types';

/** Step emitted for each item considered during the greedy pass. */
export interface GreedyStep {
  item:          ResourceItem;
  selected:      boolean;   // was this item added to the knapsack?
  considered:    number;    // how many items have been examined so far
  selectedCount: number;    // how many items are currently selected
  cost:          number;    // total cost used so far
  benefit:       number;    // total benefit accumulated so far
}

/**
 * Solve the 0/1 Knapsack problem using the greedy benefit/cost ratio heuristic.
 *
 * @param items  - Candidate items.
 * @param budget - Total discrete budget units (non-negative integer).
 * @returns ResourcePlan with method 'greedy' and dpStateCount = 0.
 */
export function greedyKnapsack(
  items:   readonly ResourceItem[],
  budget:  number,
  onStep?: (step: GreedyStep) => void,
): ResourcePlan {

  validateResources(items, budget);

  const B = Math.floor(budget);

  if (items.length === 0) {
    return { method: 'greedy', selectedIds: [], totalCost: 0, totalBenefit: 0, feasible: true, dpStateCount: 0 };
  }

  // --- Separate zero-cost items (infinite ratio) from regular items ---
  const zeroCost: ResourceItem[] = [];
  const normal:   ResourceItem[] = [];

  for (const item of items) {
    if (Math.floor(item.cost) === 0) zeroCost.push(item);
    else                             normal.push(item);
  }

  // Sort zero-cost items: highest benefit first; tie-break by id (lexicographic)
  const sortedZero = ordered(zeroCost, (a, b) => {
    if (b.benefit !== a.benefit) return b.benefit - a.benefit;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });

  // Sort regular items: highest benefit/cost ratio first; tie-break by id
  const sortedNormal = ordered(normal, (a, b) => {
    const ratioA = a.benefit / Math.floor(a.cost);
    const ratioB = b.benefit / Math.floor(b.cost);
    if (Math.abs(ratioB - ratioA) > 1e-12) return ratioB - ratioA;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });

  const selectedIds: string[] = [];
  let remaining    = B;
  let totalBenefit = 0;
  let considered   = 0;

  // --- Phase 1: always take zero-cost items with positive benefit ---
  for (const item of sortedZero) {
    const take = item.benefit > 0;

    if (take) {
      selectedIds.push(item.id);
      totalBenefit += item.benefit;
      // remaining is unchanged because cost = 0
    }

    onStep?.({
      item,
      selected:      take,
      considered:    ++considered,
      selectedCount: selectedIds.length,
      cost:          B - remaining,
      benefit:       totalBenefit,
    });
  }

  // --- Phase 2: greedily take regular items while budget allows ---
  for (const item of sortedNormal) {
    const cost = Math.floor(item.cost);
    const take = cost <= remaining;

    if (take) {
      selectedIds.push(item.id);
      remaining    -= cost;
      totalBenefit += item.benefit;
    }

    onStep?.({
      item,
      selected:      selectedIds.includes(item.id),
      considered:    ++considered,
      selectedCount: selectedIds.length,
      cost:          B - remaining,
      benefit:       totalBenefit,
    });
  }

  const totalCost = B - remaining;

  return {
    method:       'greedy',
    selectedIds,
    totalCost,
    totalBenefit,
    feasible:     totalCost <= B,
    dpStateCount: 0,
  };
}

// ---------------------------------------------------------------------------
// Internal: hand-written stable merge sort used for the ratio ordering pass.
// Using our own sort keeps this algorithm library-free (AGENTS.md requirement).
// ---------------------------------------------------------------------------

function ordered(
  items:   readonly ResourceItem[],
  compare: (a: ResourceItem, b: ResourceItem) => number,
): ResourceItem[] {

  if (items.length < 2) return [...items];

  const mid   = Math.floor(items.length / 2);
  const left  = ordered(items.slice(0, mid), compare);
  const right = ordered(items.slice(mid), compare);

  // Merge the two sorted halves
  const result: ResourceItem[] = [];
  let i = 0;
  let j = 0;

  while (i < left.length && j < right.length) {
    // ≤ 0 → left wins (stable: preserve original order on equal keys)
    result.push(compare(left[i], right[j]) <= 0 ? left[i++] : right[j++]);
  }

  return [...result, ...left.slice(i), ...right.slice(j)];
}
