import type { OnRankingStep } from '../trace';

// =============================================================================
// Heap Sort for ChampionshipEntry — Alishba (Milestone 5)
// =============================================================================
// In-place O(n log n) sort that:
//   1. Builds a MAX-heap (worst racer at root) in O(n) using bottom-up heapify.
//   2. Repeatedly extracts the max (worst) to the end of the array in O(n log n).
// The final array reads rank 1 … rank n from index 0 to n-1.
// Returns a sorted COPY — the input array is never mutated.
// Tracks `comparisons` and `swaps` for the Algorithm Lab.
//
// Rules (AGENTS.md): No UI; hand-implemented; deterministic.
// =============================================================================

import type { ChampionshipEntry } from '../../types';
import { compare } from '../../championship/comparator';

export interface HeapSortResult {
  sorted:      ChampionshipEntry[];
  comparisons: number;
  swaps:       number;
}

/**
 * Sort championship entries using Heap Sort (winner at index 0).
 *
 * @param entries - Input array (not mutated).
 */
export function heapSort(
  entries: readonly ChampionshipEntry[],
  onStep?: OnRankingStep,
): HeapSortResult {

  let comparisons = 0;
  let swaps       = 0;
  const arr       = entries.slice();   // working copy — input is never modified
  const n         = arr.length;

  if (n <= 1) return { sorted: arr, comparisons, swaps };

  // --- Helper: swap two elements ---
  function _swap(i: number, j: number): void {
    const tmp = arr[i];
    arr[i]    = arr[j];
    arr[j]    = tmp;
    swaps++;
  }

  /**
   * Sift-down for a MAX-heap where "max" means the WORST ranking entry
   * (compare(a, b) > 0  →  b beats a  →  a is "worse"  →  a is "larger").
   * This ensures the worst entry bubbles to the front of the heap and
   * gets placed at the back of the array during extraction.
   */
  function _siftDown(root: number, limit: number): void {
    let curr = root;

    while (curr * 2 + 1 < limit) {
      const left  = curr * 2 + 1;
      const right = left + 1;
      let worst   = curr;

      // Is the left child worse than the current root?
      comparisons++;
      if (compare(arr[left], arr[worst]) > 0) worst = left;

      // Is the right child even worse?
      if (right < limit) {
        comparisons++;
        if (compare(arr[right], arr[worst]) > 0) worst = right;
      }

      // If neither child is worse, the heap property is satisfied
      if (worst === curr) break;

      _swap(curr, worst);
      curr = worst;
    }
  }

  // --- Phase 1: Build a max-heap bottom-up in O(n) ---
  // Start from the last non-leaf and sift each node down
  for (let i = Math.floor(n / 2) - 1; i >= 0; i--) {
    _siftDown(i, n);
    onStep?.({ phase: `Heapified root ${i}`, entries: [...arr], comparisons });
  }

  // --- Phase 2: Extract the worst entry to the end, shrink the heap ---
  // Each iteration places the worst remaining racer one position closer to the end
  for (let end = n - 1; end > 0; end--) {
    _swap(0, end);         // move worst (root) to its final sorted position
    _siftDown(0, end);     // restore heap property in the reduced heap
    onStep?.({ phase: `Extracted to ${end}`, entries: [...arr], comparisons });
  }

  return { sorted: arr, comparisons, swaps };
}
