import type { OnRankingStep } from '../trace';

// =============================================================================
// Merge Sort for ChampionshipEntry — Alishba (Milestone 5)
// =============================================================================
// Stable, divide-and-conquer sort.
// Divides the array in half recursively, then merges the two sorted halves.
//
// Time:  O(n log n)   — all cases
// Space: O(n)         — auxiliary arrays for merging
//
// Stability means entries with the same comparator value keep their original
// relative order (left side wins ties in the merge step).
//
// Rules (AGENTS.md): No UI; hand-implemented; deterministic.
// =============================================================================

import type { ChampionshipEntry } from '../../types';
import { compare } from '../../championship/comparator';

export interface MergeSortResult {
  sorted:      ChampionshipEntry[];
  comparisons: number;
}

/**
 * Sort championship entries using stable Merge Sort.
 *
 * @param entries - Input array (not mutated).
 */
export function mergeSort(
  entries: readonly ChampionshipEntry[],
  onStep?: OnRankingStep,
): MergeSortResult {

  let comparisons = 0;
  const arr       = entries.slice();   // working copy — input is never modified

  _mergeSort(arr, 0, arr.length - 1);

  return { sorted: arr, comparisons };

  // ---------------------------------------------------------------------------

  /** Recursively divide and sort the sub-array a[lo..hi]. */
  function _mergeSort(a: ChampionshipEntry[], lo: number, hi: number): void {
    if (lo >= hi) return;   // base case: 0 or 1 element is already sorted

    const mid = (lo + hi) >>> 1;   // unsigned right-shift avoids overflow for large indices

    _mergeSort(a, lo, mid);       // sort left half
    _mergeSort(a, mid + 1, hi);   // sort right half
    _merge(a, lo, mid, hi);       // merge the two sorted halves back together
  }

  /**
   * Merge a[lo..mid] and a[mid+1..hi] into sorted order in-place.
   * Both halves are assumed to already be sorted.
   */
  function _merge(a: ChampionshipEntry[], lo: number, mid: number, hi: number): void {
    // Copy both halves into separate auxiliary arrays
    const left  = a.slice(lo, mid + 1);
    const right = a.slice(mid + 1, hi + 1);

    let i = 0;   // pointer into left
    let j = 0;   // pointer into right
    let k = lo;  // write position in the original array

    // Compare and copy the smaller element back into a[]
    while (i < left.length && j < right.length) {
      comparisons++;
      // compare ≤ 0 → left[i] ranks equal or better: take it (preserves stability)
      if (compare(left[i], right[j]) <= 0) {
        a[k++] = left[i++];
      } else {
        a[k++] = right[j++];
      }
    }

    // Copy any remaining elements from whichever half is not exhausted
    while (i < left.length)  a[k++] = left[i++];
    while (j < right.length) a[k++] = right[j++];

    onStep?.({ phase: `Merged ${lo}..${hi}`, entries: [...a], comparisons });
  }
}
