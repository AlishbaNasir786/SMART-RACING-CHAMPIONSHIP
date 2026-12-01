import type { ResourceItem } from '../../types';

export function validateResources(items: readonly ResourceItem[], budget: number): void {
  if (!Number.isSafeInteger(budget) || budget < 0) throw new Error('Budget must be a nonnegative integer.');
  const ids = new Set<string>();
  for (const item of items) {
    if (!item.id || ids.has(item.id) || !Number.isSafeInteger(item.cost) || item.cost < 0 || !Number.isFinite(item.benefit) || item.benefit < 0) throw new Error('Resource items require unique IDs, nonnegative integer costs and finite nonnegative benefits.');
    ids.add(item.id);
  }
}
