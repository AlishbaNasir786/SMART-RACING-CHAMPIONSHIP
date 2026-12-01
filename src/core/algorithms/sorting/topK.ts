import type { OnRankingStep } from '../trace';

// =============================================================================
// Top-K Selection for ChampionshipEntry — Alishba (Milestone 5)
// =============================================================================
// Retrieves the k best-ranking entries from a larger list without fully sorting it.
//
// Strategy: maintain a min-heap of size k where the ROOT holds the WORST entry
// currently in the top-k candidate set.  For each new entry:
//   • If it is better than the root, evict the root and insert the new entry.
//   • Otherwise, discard the new entry.
//
// Time:  O(n log k)   — far better than O(n log n) full sort when k << n
// Space: O(k)         — only the heap
//
// Reuses Jibran's generic MinHeap from src/core/structures/MinHeap.ts.
// Returns the top-k entries sorted from 1st to kth place.
//
// Rules (AGENTS.md): No UI; hand-implemented; deterministic.
// =============================================================================

import { MinHeap } from '../../structures/MinHeap';
import type { ChampionshipEntry } from '../../types';
import { compare } from '../../championship/comparator';

export interface TopKResult {
  topK:        ChampionshipEntry[];
  comparisons: number;
  heapOps:     number;
}

/**
 * Retrieve the top-k championship entries.
 *
 * @param entries - Full list of championship entries.
 * @param k       - Number of top entries to return (integer ≥ 0).
 */
export function topK(
  entries: readonly ChampionshipEntry[],
  k:       number,
  onStep?: OnRankingStep,
): TopKResult {

  // Clamp k to a valid range
  const boundedK = Math.max(0, Math.floor(k));

  if (boundedK === 0 || entries.length === 0) {
    return { topK: [], comparisons: 0, heapOps: 0 };
  }

  const targetK    = Math.min(boundedK, entries.length);
  let comparisons  = 0;

  // Comparator for the heap:
  // We want the WORST entry (lowest ranking) at the root so we can easily
  // evict it when a better candidate arrives.  Negating `compare` achieves this:
  //   compare(a, b) < 0  →  a is better  →  -compare(a,b) > 0  →  b extracted first (b is "smaller" in this heap)
  const rootIsWorst = (a: ChampionshipEntry, b: ChampionshipEntry): number => {
    comparisons++;
    return -compare(a, b);   // flip: worst entry floats to the top
  };

  const heap = new MinHeap<ChampionshipEntry>(rootIsWorst);

  // --- Phase 1: fill the heap with the first targetK entries ---
  for (let i = 0; i < targetK; i++) {
    heap.push(entries[i]);
    onStep?.({ phase: `Inserted candidate ${i + 1}`, entries: heap.toArray(), comparisons });
  }

  // --- Phase 2: scan the remaining entries and replace the heap root if better ---
  for (let i = targetK; i < entries.length; i++) {
    const candidate   = entries[i];
    const worstInTopK = heap.peek()!;

    comparisons++;
    if (compare(candidate, worstInTopK) < 0) {
      // `candidate` ranks better than the current worst top-k entry — swap it in
      heap.pop();
      heap.push(candidate);
    }

    onStep?.({ phase: `Considered candidate ${i + 1}`, entries: heap.toArray(), comparisons });
  }

  // --- Phase 3: extract all elements (comes out worst-first from this heap) ---
  const result: ChampionshipEntry[] = [];
  while (!heap.isEmpty) {
    result.push(heap.pop()!);
  }

  // Reverse to produce rank-1 (best) at index 0
  result.reverse();

  const hc = heap.counters;

  return { topK: result, comparisons, heapOps: hc.heapOps };
}
