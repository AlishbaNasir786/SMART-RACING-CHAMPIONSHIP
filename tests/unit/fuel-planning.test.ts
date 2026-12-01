import { describe, expect, it } from 'vitest';
import { TrackGraph } from '../../src/core/graph/TrackGraph';
import { TrackValidator } from '../../src/core/generation/TrackValidator';
import { planFuelJourney } from '../../src/core/resources/FuelJourney';
import { ResourceAdvisor } from '../../src/core/resources/ResourceAdvisor';
import { knapsackDP } from '../../src/core/algorithms/resources/knapsackDP';
import { greedyKnapsack } from '../../src/core/algorithms/resources/greedyKnapsack';
import { refuellingDP } from '../../src/core/algorithms/resources/refuelingDP';
import type { Vertex, Edge } from '../../src/core/types';
import gp from '../../src/data/tracks/circuit-grand-prix.json';

describe('Physical fuel certificates', () => {
  it('rejects difficulty-adjusted fuel above capacity, unavailable stations and false dead-end labels', () => {
    expect(TrackValidator.validate(gp.vertices as Vertex[], gp.edges.map(edge => ({ ...edge, fuelCost: 90, difficulty: 5 })) as Edge[]).valid).toBe(false);
    const unavailable = gp.vertices.map(vertex => ({ ...vertex, active: vertex.type !== 'FuelStation' }));
    expect(TrackValidator.validate(unavailable as Vertex[], gp.edges as Edge[]).valid).toBe(false);
    const falseDeadEnd = gp.vertices.map(vertex => ({ ...vertex, type: vertex.id === 11 ? 'DeadEnd' : vertex.type }));
    expect(TrackValidator.validate(falseDeadEnd as Vertex[], gp.edges as Edge[]).valid).toBe(false);
  });

  it('reconstructs purchases and never invents fuel or station availability', () => {
    const vertices: Vertex[] = [
      { id: 0, x: 0, y: 0, type: 'Start', active: true },
      { id: 1, x: 1, y: 0, type: 'FuelStation', active: true },
      { id: 2, x: 2, y: 0, type: 'Finish', active: true },
    ];
    const edges: Edge[] = [
      { id: 'a', from: 0, to: 1, distance: 10, baseTime: 1, fuelCost: 80, difficulty: 1, status: 'Open', directed: true, isShortcut: false },
      { id: 'b', from: 1, to: 2, distance: 10, baseTime: 1, fuelCost: 50, difficulty: 1, status: 'Open', directed: true, isShortcut: false },
    ];
    const graph = new TrackGraph(vertices, edges);
    const journey = planFuelJourney(graph, 0, [2], 100)!;
    expect(journey.path).toEqual([0, 1, 2]);
    expect(journey.purchases).toEqual([{ pathIndex: 1, amount: 40 }]);
    graph.setStationActive(1, false);
    expect(planFuelJourney(graph, 0, [2], 100)).toBeNull();
    const advice = new ResourceAdvisor().recommendForRace(graph, 0, [2], 1, 3);
    expect(advice.plans.every(plan => !plan.feasible)).toBe(true);
  });

  it('accounts for every fixed-route leg and prohibits purchases at the start or destination', () => {
    expect(refuellingDP(1, [1100, 0], 1000).feasible).toBe(false);
    expect(refuellingDP(1, [800, 700], 1000).feasible).toBe(false);
    const plan = refuellingDP(1, [800, 500], 1000);
    expect(plan.feasible).toBe(true); expect(plan.minStopTime).toBe(2); expect(plan.buyAmounts[0]).toBeGreaterThanOrEqual(300);
    expect(() => refuellingDP(2, [100], 1000)).toThrow();
  });

  it('includes free positive-benefit items at zero budget and rejects invalid discrete input', () => {
    const items = [{ id: 'free', label: 'Free pickup', cost: 0, benefit: 7 }, { id: 'empty', label: 'Empty pickup', cost: 0, benefit: 0 }];
    for (const algorithm of [knapsackDP, greedyKnapsack]) {
      expect(algorithm(items, 0).selectedIds).toEqual(['free']);
      expect(() => algorithm([{ ...items[0], cost: -1 }], 3)).toThrow();
      expect(() => algorithm(items, 0.5)).toThrow();
    }
  });
});
