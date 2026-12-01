import { describe, expect, it } from 'vitest';
import { TrackGraph } from '../../src/core/graph/TrackGraph';
import { dijkstra } from '../../src/core/algorithms/routing/dijkstra';
import { MainRouteBot } from '../../src/core/engine/opponents/MainRouteBot';
import { ShortcutBot } from '../../src/core/engine/opponents/ShortcutBot';
import { ShortestDistanceBot } from '../../src/core/engine/opponents/ShortestDistanceBot';
import { forecastRouteFuel, routeFromEdges } from '../../src/core/engine/opponents/routePolicy';
import { belowRefuelThreshold } from '../../src/core/resources/FuelJourney';
import type { Vertex, Edge } from '../../src/core/types';

const vertices: Vertex[] = Array.from({ length: 7 }, (_, id) => ({ id, x: id * 100, y: 0,
  type: id === 0 ? 'Start' : id === 3 ? 'Checkpoint' : [1, 2, 4].includes(id) ? 'FuelStation' : 'Intersection',
  active: true, ...(id === 3 ? { checkpointOrder: 1 } : {}),
}));
const edge = (id: string, from: number, to: number, distance = 100, baseTime = 10, isShortcut = false): Edge => ({ id, from, to, distance, baseTime, fuelCost: 1, difficulty: 1, status: 'Open', directed: true, isShortcut });
const edges = [edge('main-a', 0, 1), edge('main-b', 1, 2), edge('main-c', 2, 3), edge('return', 3, 0, 400),
  edge('fast-a', 0, 5, 400, 0.1), edge('fast-b', 5, 3, 400, 0.1),
  edge('detour-to-main', 5, 1, 100, 100),
  edge('shortcut-a', 0, 6, 200, 1, true), edge('shortcut-b', 6, 3, 200, 1, true),
  edge('off-route', 0, 4, 1), edge('off-route-exit', 4, 3, 1000, 100),
];
const make = () => {
  const graph = new TrackGraph(vertices, edges);
  const main = new MainRouteBot('main', 'Main', [0, 1, 2, 3, 0]); main.prepare(graph);
  return { graph, main, shortcut: new ShortcutBot('shortcut', 'Shortcut', main), distance: new ShortestDistanceBot() };
};

describe('assignment opponent policies', () => {
  it('falls back to the stored main route when a shortcut closes, even when Speed prefers another road', () => {
    const { graph, shortcut } = make();
    expect(shortcut.planNextLeg(graph, 0, [3], 0, 100)!.edgeIds[0]).toBe('shortcut-a');
    graph.blockEdge('shortcut-a');
    expect(dijkstra(graph, 0, 3, 'Speed')!.edgeIds[0]).toBe('fast-a');
    expect(shortcut.planNextLeg(graph, 0, [3], 0, 100)!.edgeIds).toEqual(['main-a', 'main-b', 'main-c']);
    graph.unblockEdge('shortcut-a');
    expect(shortcut.planNextLeg(graph, 0, [3], 0, 100)!.edgeIds[0]).toBe('shortcut-a');
  });

  it.each(['main', 'shortcut'] as const)('%s refuels at the first eligible station along its chosen route', strategy => {
    const bots = make(); bots.graph.blockEdge('shortcut-a');
    const route = bots[strategy].planNextLeg(bots.graph, 0, [3], 0, 20)!;
    expect(route.path).toEqual([0, 1, 2, 3]);
    expect(route.refuelling.stops).toEqual([{ vertex: 1, pathIndex: 1, distance: 100, arrivalFuel: 19, amount: 40 }]);
    expect(route.refuelling.remainingFuel).toBe(57);
    expect(route.path).not.toContain(4); // Closer, but off the chosen route.
  });

  it('uses the nearest reachable station on the distance route, ignoring a closer off-route station', () => {
    const { graph, distance } = make();
    const route = distance.planNextLeg(graph, 0, [3], 0, 20)!;
    expect(route.path).toEqual([0, 1, 2, 3]);
    expect(route.refuelling.stops[0].vertex).toBe(1);
    expect(route.refuelling.feasible).toBe(true);
  });

  it('uses a legal shortcut that starts between checkpoints and returns to main when it closes', () => {
    const graph = new TrackGraph(vertices, [...edges, edge('interior-shortcut', 1, 6, 20, 1, true)]);
    const main = new MainRouteBot('main', 'Main', [0, 1, 2, 3, 0]); main.prepare(graph);
    const shortcut = new ShortcutBot('shortcut', 'Shortcut', main);
    graph.blockEdge('shortcut-a');
    expect(shortcut.planNextLeg(graph, 0, [3], 0, 20)!.path).toEqual([0, 1, 6, 3]);
    graph.blockEdge('interior-shortcut');
    expect(shortcut.planNextLeg(graph, 0, [3], 0, 20)!.path).toEqual([0, 1, 2, 3]);
  });

  it('skips unavailable stations and does not buy at exactly 25% fuel', () => {
    expect(belowRefuelThreshold(25)).toBe(false);
    expect(belowRefuelThreshold(25 - 1e-12)).toBe(false);
    expect(belowRefuelThreshold(24.9)).toBe(true);
    const { graph, main } = make();
    expect(main.planNextLeg(graph, 0, [3], 0, 26)!.refuelling.stops[0]).toMatchObject({ vertex: 2, arrivalFuel: 24 });
    graph.setStationActive(1, false);
    expect(main.planNextLeg(graph, 0, [3], 0, 20)!.refuelling.stops[0]).toMatchObject({ vertex: 2, arrivalFuel: 18 });
    expect(main.planNextLeg(graph, 0, [3], 0, 100)!.refuelling.stops).toEqual([]);
  });

  it('does not promise a station that cannot be reached with the available fuel', () => {
    const { graph } = make();
    const route = routeFromEdges(graph, 0, ['main-a', 'main-b', 'main-c'])!;
    const forecast = forecastRouteFuel(graph, route, 0.5);
    expect(forecast.feasible).toBe(false); expect(forecast.stops).toEqual([]);
  });

  it('uses the same fixed detour despite later cost changes, and rejects it if another road closes', () => {
    const { graph, main } = make();
    graph.blockEdge('main-a');
    const first = main.planNextLeg(graph, 0, [3], 0, 100);
    expect(first).not.toBeNull();
    graph.setEdgeRestriction('fast-a', 1);
    expect(main.planNextLeg(graph, 0, [3], 0, 100)!.edgeIds).toEqual(first!.edgeIds);
    graph.blockEdge(first!.edgeIds[0]);
    expect(main.planNextLeg(graph, 0, [3], 0, 100)).toBeNull();
  });
});
