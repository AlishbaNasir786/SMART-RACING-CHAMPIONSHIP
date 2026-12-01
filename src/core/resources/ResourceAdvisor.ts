/**
 * ResourceAdvisor — Alishba (Milestone 4).
 *
 * Bridges the core resource algorithms (knapsackDP, greedyKnapsack) with the
 * UI's RaceSetupProvider interface.  Returns both a DP plan and a Greedy plan
 * as ResourcePlanView objects so the UI can let the player choose.
 *
 * Rules (AGENTS.md): No UI/DOM/React imports; pure core logic only.
 * The adapter layer (RaceEngineAdapter.ts) is what imports from src/ui.
 */

import { knapsackDP }     from '../algorithms/resources/knapsackDP';
import { greedyKnapsack } from '../algorithms/resources/greedyKnapsack';
import type { ResourceItem } from '../types';
import { MAX_FUEL, RESOURCE_UNIT } from '../config';
import type { CostPreset } from '../types';
import type { TrackGraph } from '../graph/TrackGraph';
import { dijkstra } from '../algorithms/routing/dijkstra';
import { planFuelJourney } from './FuelJourney';
import { raceWaypoints } from './raceWaypoints';

// ---------------------------------------------------------------------------
// Public interface (kept in src/core — no ui import)
// ---------------------------------------------------------------------------

export interface ResourceRequest {
  /**
   * Candidate items derived from the selected circuit (fuel stops, nitro pickups).
   * Cost is in discrete RESOURCE_UNIT increments.
   */
  items: readonly ResourceItem[];
  /**
   * Total discrete budget (integer).  Defaults to MAX_FUEL × RESOURCE_UNIT.
   */
  budget?: number;
}

export interface ResourcePlanSummary {
  id: string;
  label: string;
  method: 'dp' | 'greedy';
  feasible: boolean;
  explanation: string;
  selectedIds: string[];
  totalCost: number;
  totalBenefit: number;
  budget: number;
  budgetLabel: string;
}

export interface ResourceAdviceSummary {
  required: boolean;
  plans: ResourcePlanSummary[];
}

// ---------------------------------------------------------------------------
// ResourceAdvisor
// ---------------------------------------------------------------------------

export class ResourceAdvisor {
  recommendForRace(graph: TrackGraph, start: number, checkpoints: readonly number[], laps: number, initialNitro: number, preset: CostPreset = 'Balanced'): ResourceAdviceSummary {
    const items: ResourceItem[] = [];
    const candidates = new Map<string, number>();
    const lap = [start, ...checkpoints, start];
    for (const vertex of graph.getVertices()) {
      if (!vertex.active || vertex.type !== 'FuelStation' && vertex.type !== 'NitroPickup' || vertex.type === 'NitroPickup' && initialNitro >= 3) continue;
      let penalty = Infinity;
      for (let i = 0; i < lap.length - 1; i++) {
        const direct = dijkstra(graph, lap[i], lap[i + 1], preset);
        const first = dijkstra(graph, lap[i], vertex.id, preset), last = dijkstra(graph, vertex.id, lap[i + 1], preset);
        if (direct && first && last) penalty = Math.min(penalty, Math.max(0, first.time + last.time - direct.time));
      }
      if (!Number.isFinite(penalty)) continue;
      const id = `${vertex.type === 'FuelStation' ? 'fuel' : 'nitro'}-${vertex.id}`;
      candidates.set(id, vertex.id);
      items.push({ id, label: `${vertex.type} at vertex ${vertex.id}`, cost: Math.ceil(penalty * RESOURCE_UNIT), benefit: vertex.type === 'FuelStation' ? 45 : 35 });
    }
    const advice = this.getRecommendations({ items, budget: 20 * RESOURCE_UNIT });
    for (const plan of advice.plans) {
      const selected = plan.selectedIds.map(id => candidates.get(id)!);
      plan.feasible = plan.feasible && planFuelJourney(graph, start, raceWaypoints(graph, start, checkpoints, laps, selected), MAX_FUEL, preset) !== null;
      plan.budgetLabel = 'tenths of a second of estimated detour penalty';
      plan.explanation += plan.feasible
        ? ' Selected vertices are reachable and a complete fuel-feasible race plan exists; starting fuel and nitro are unchanged.'
        : ' No physical race plan exists for this selection.';
    }
    return advice;
  }
  /**
   * Compute both DP-optimal and Greedy resource plans for a race setup.
   *
   * @param request - Items and optional budget.
   * @returns Two ResourcePlanSummary entries (dp, greedy).  Never infeasible plans.
   */
  getRecommendations(request: ResourceRequest): ResourceAdviceSummary {
    const budget = request.budget ?? MAX_FUEL * RESOURCE_UNIT;
    const items  = request.items;

    const dpPlan      = knapsackDP(items, budget);
    const greedyPlan  = greedyKnapsack(items, budget);

    const budgetLabel = 'discrete detour penalty units';

    const dpSummary: ResourcePlanSummary = {
      id: 'dp',
      label: 'Optimal (DP)',
      method: 'dp',
      feasible: dpPlan.feasible,
      explanation:
        `Dynamic programming guarantees the globally optimal selection ` +
        `(benefit ${dpPlan.totalBenefit.toFixed(2)}, cost ${dpPlan.totalCost} units). ` +
        `Filled ${dpPlan.dpStateCount.toLocaleString()} DP states.`,
      selectedIds: dpPlan.selectedIds,
      totalCost: dpPlan.totalCost,
      totalBenefit: dpPlan.totalBenefit,
      budget,
      budgetLabel,
    };

    const greedySummary: ResourcePlanSummary = {
      id: 'greedy',
      label: 'Greedy (Fast)',
      method: 'greedy',
      feasible: greedyPlan.feasible,
      explanation:
        `Greedy selection by benefit-to-cost ratio — fast O(n log n) but ` +
        `may not be globally optimal ` +
        `(benefit ${greedyPlan.totalBenefit.toFixed(2)}, cost ${greedyPlan.totalCost} units).`,
      selectedIds: greedyPlan.selectedIds,
      totalCost: greedyPlan.totalCost,
      totalBenefit: greedyPlan.totalBenefit,
      budget,
      budgetLabel,
    };

    return {
      required: items.length > 0,
      plans: [dpSummary, greedySummary],
    };
  }
}
