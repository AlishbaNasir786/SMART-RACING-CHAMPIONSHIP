import { describe, expect, it } from 'vitest';
import { runRouting } from '../../experiments/02-routing/run';
import { runResources } from '../../experiments/03-resources/run';
import { runRanking } from '../../experiments/05-ranking/run';
import { parseOptions } from '../../experiments/shared/options';
import { productionLabAlgorithms, productionRaceSetupProvider } from '../../src/adapters';
import { defaultLabInputs, executeLabAlgorithm } from '../../src/ui/adapters/algorithm-lab';

describe('Assignment experiment evidence and actual step traces', () => {
  const options = { experiment: 'all' as const, sizes: [4, 8], seed: 12, runs: 5, warmups: 1 };
  it('exports actual routing counters and all selected resource IDs', () => {
    const routing = runRouting(options);
    for (const row of routing.samples) {
      expect(row.counters.expandedVertices).toBeGreaterThan(0);
      expect(row.counters.relaxedEdges).toBeGreaterThan(0);
      expect(row.counters.heapOps).toBeGreaterThan(0);
    }
    const resources = runResources(options);
    expect(resources.samples.some(row => row.family === 'assignment' && row.counters.totalBenefit === 48)).toBe(true);
    for (const row of resources.samples) expect(row.selectedItems).toHaveLength(row.counters.itemsSelected);
    expect(resources.checks.every(check => check.passed)).toBe(true);
  });
  it('compares sorted data and k close to n, and accepts each experiment from the CLI', () => {
    const ranking = runRanking(options);
    expect(ranking.samples.some(row => row.family === 'sorted')).toBe(true);
    expect(ranking.samples.some(row => row.algorithm.startsWith('Top-K') && row.counters.k === row.size - 1)).toBe(true);
    for (const id of ['1', '2', '3', '4', '5']) expect(parseOptions(['--experiment', id])?.experiment).toBe(id);
  });
  it('records intermediate states from every production algorithm, rather than only start/end cards', async () => {
    const track = productionRaceSetupProvider.circuits[0].track;
    for (const algorithm of productionLabAlgorithms) {
      const trace = await executeLabAlgorithm(algorithm, defaultLabInputs(algorithm, track), track, new AbortController().signal);
      expect(trace.steps.length, algorithm.id).toBeGreaterThan(2);
      expect(trace.steps.at(-1)?.type).toBe('done');
    }
  });
});
