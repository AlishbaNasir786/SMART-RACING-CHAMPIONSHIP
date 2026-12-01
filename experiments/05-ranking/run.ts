import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { mergeSort } from '../../src/core/algorithms/sorting/mergeSort';
import { quickSort } from '../../src/core/algorithms/sorting/quickSort';
import { heapSort } from '../../src/core/algorithms/sorting/heapSort';
import { topK } from '../../src/core/algorithms/sorting/topK';
import { compare } from '../../src/core/championship/comparator';
import type { ChampionshipEntry } from '../../src/core/types';
import type { ExperimentBundle, ExperimentSample } from '../../src/shared/experiment-results';
import type { ExperimentOptions } from '../shared/options';
import { rankingDataset, rankingFamilies } from './datasets';

export function runRanking(options: ExperimentOptions): Pick<ExperimentBundle, 'samples' | 'checks' | 'counterDescriptions' | 'methodology'> {
  const samples: ExperimentSample[] = [], checks: ExperimentBundle['checks'] = [];
  for (const size of options.sizes ?? [10, 50, 100, 500]) for (const [index, family] of rankingFamilies.entries()) {
    const seed = (options.seed ^ Math.imul(size, 2654435761) ^ index) >>> 0;
    const { entries } = rankingDataset(size, family, seed);
    const ks = [...new Set([1, Math.min(5, size), Math.max(1, size - 1)])];
    const algorithms: { name: string; k: number; run: () => { sorted: ChampionshipEntry[]; comparisons: number } }[] = [
      { name: 'Merge Sort', k: size, run: () => mergeSort(entries) },
      { name: 'Quick Sort', k: size, run: () => quickSort(entries) },
      { name: 'Heap Sort', k: size, run: () => heapSort(entries) },
      ...ks.map(k => ({ name: `Top-K (k=${k})`, k, run: () => { const result = topK(entries, k); return { sorted: result.topK, comparisons: result.comparisons }; } })),
    ];
    // Independent reference uses the native comparator sort only outside timing.
    const expected = [...entries].sort(compare).map(entry => entry.racerId);
    const caseId = `${family}-${size}`;
    for (const algorithm of algorithms) assert.deepEqual(algorithm.run().sorted.map(entry => entry.racerId), expected.slice(0, algorithm.k));
    checks.push({ caseId, description: `All full rankings match the total comparator; top-k prefixes checked for k=${ks.join(',')}.`, passed: true });
    for (let warmup = 0; warmup < options.warmups; warmup++) for (const algorithm of algorithms) algorithm.run();
    for (let run = 1; run <= options.runs; run++) for (const algorithm of run % 2 ? algorithms : [...algorithms].reverse()) {
      const start = performance.now(), result = algorithm.run(), runtimeMs = performance.now() - start;
      samples.push({ caseId, family, size, seed, algorithm: algorithm.name, phase: 'ranking', run, runtimeMs,
        counters: { comparisons: result.comparisons, inputEntries: size, outputEntries: result.sorted.length, k: algorithm.k } });
    }
  }
  return { samples, checks, counterDescriptions: {
    comparisons: 'Actual total-comparator evaluations.', inputEntries: 'Input record count.', outputEntries: 'Output record count.', k: 'Requested prefix length (n for a full ranking).',
  }, methodology: [
    'Compare random, sorted, nearly-sorted, reverse-sorted and duplicate-heavy records using the same inputs and comparator.',
    'Measure full Merge/Quick/Heap sorts against size-k heap retrieval at k=1, k=5 (bounded by n), and k=n-1.',
    'Timing includes the working copy allocated by each public algorithm. Dataset generation, correctness checks, rendering and I/O are excluded.',
    'Warm-up runs precede repeated measured runs. Algorithm order alternates. Native reference sorting occurs only in the untimed oracle.',
    'Quick Sort uses median-of-three three-way partitioning; it retains a quadratic worst case despite good behavior on many duplicate-heavy inputs.',
  ] };
}
