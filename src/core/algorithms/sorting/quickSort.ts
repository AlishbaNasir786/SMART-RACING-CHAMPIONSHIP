import type { OnRankingStep } from '../trace';

// =============================================================================
// Quick Sort for ChampionshipEntry — Alishba (Milestone 5)
// =============================================================================
// In-place 3-way partitioning (Dutch National Flag) with a median-of-three pivot.
//
// Why 3-way?  When many entries share the same score, the equal partition (lt..gt)
// is handled in a single pass rather than triggering O(n²) behaviour.
//
// Why median-of-three?  Avoids worst-case O(n²) on already-sorted or reverse-sorted
// inputs by choosing a good pivot from the first, middle, and last elements.
//
// Time:  O(n log n) average / O(n²) worst case
// Space: O(log n)   — recursive call stack
//
// Returns a sorted COPY — the input array is never mutated.
// Tracks `comparisons` and `swaps` for the Algorithm Lab.
//
// Rules (AGENTS.md): No UI; hand-implemented; deterministic.
// =============================================================================

import type { ChampionshipEntry } from '../../types';
import { compare } from '../../championship/comparator';

export interface QuickSortResult {
  sorted:      ChampionshipEntry[];
  comparisons: number;
  swaps:       number;
}

/**
 * Sort championship entries using 3-way Quick Sort.
 *
 * @param entries - Input array (not mutated).
 */
export function quickSort(
  entries: readonly ChampionshipEntry[],
  onStep?: OnRankingStep,
): QuickSortResult {

  let comparisons = 0;
  let swaps       = 0;
  const arr       = entries.slice();   // working copy — input is never modified

  _quickSort(arr, 0, arr.length - 1);

  return { sorted: arr, comparisons, swaps };

  // ---------------------------------------------------------------------------

  /** Swap two elements and increment the swap counter. */
  function _swap(a: ChampionshipEntry[], i: number, j: number): void {
    if (i === j) return;
    const tmp = a[i];
    a[i]      = a[j];
    a[j]      = tmp;
    swaps++;
  }

  /**
   * Choose a pivot using the median of a[lo], a[mid], and a[hi].
   * Rearranges those three elements so that a[mid] holds the median.
   * Returns the index of the median (which will be used as the pivot).
   */
  function _medianOfThree(a: ChampionshipEntry[], lo: number, hi: number): number {
    const mid = (lo + hi) >>> 1;

    // Sort the three candidate elements: lo ≤ mid ≤ hi
    comparisons++;
    if (compare(a[mid], a[lo]) < 0) _swap(a, lo, mid);

    comparisons++;
    if (compare(a[hi], a[lo]) < 0)  _swap(a, lo, hi);

    comparisons++;
    if (compare(a[hi], a[mid]) < 0) _swap(a, mid, hi);

    return mid;   // a[mid] is now the median
  }

  /**
   * Recursively sort a[lo..hi] using 3-way partitioning.
   *
   * After partitioning:
   *   a[lo  .. lt-1] < pivot   (ranks better than pivot)
   *   a[lt  .. gt]  == pivot   (tied with pivot)
   *   a[gt+1 .. hi] > pivot   (ranks worse than pivot)
   */
  function _quickSort(a: ChampionshipEntry[], lo: number, hi: number): void {
    if (lo >= hi) return;   // base case: 0 or 1 element

    // Place the median-of-three pivot at index lo
    const pivotIdx = _medianOfThree(a, lo, hi);
    _swap(a, lo, pivotIdx);
    const pivot = a[lo];

    // 3-way partition pointers
    let lt = lo;        // boundary: everything before lt is < pivot
    let gt = hi;        // boundary: everything after gt is > pivot
    let i  = lo + 1;   // current element being examined

    while (i <= gt) {
      comparisons++;
      const cmp = compare(a[i], pivot);

      if (cmp < 0) {
        // a[i] < pivot → swap into the "better than pivot" region
        _swap(a, lt, i);
        lt++;
        i++;
      } else if (cmp > 0) {
        // a[i] > pivot → swap into the "worse than pivot" region
        _swap(a, i, gt);
        gt--;
        // do NOT advance i — we need to re-examine the swapped element
      } else {
        // a[i] == pivot → already in the equal region, just advance
        i++;
      }
    }

    onStep?.({ phase: `Partitioned ${lo}..${hi}`, entries: [...a], comparisons });

    // Recursively sort the two regions that are NOT equal to the pivot
    _quickSort(a, lo, lt - 1);
    _quickSort(a, gt + 1, hi);
  }
}
