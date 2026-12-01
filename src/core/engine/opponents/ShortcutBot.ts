import type { TrackGraph } from '../../graph/TrackGraph';
import { dijkstra } from '../../algorithms/routing/dijkstra';
import { MainRouteBot } from './MainRouteBot';
import { routeFromEdges, withRefuelling } from './routePolicy';
import type { OpponentRoute } from './routePolicy';

/** Prefer an open, fuel-legal shortcut; otherwise follow the stored main route.
 * Refuelling uses the first eligible station along the chosen route.
 */
export class ShortcutBot {
  constructor(readonly id = 'bot-shortcut', readonly name = 'Shortcut Phantom', private readonly main = new MainRouteBot()) {}

  get defaultRoute(): readonly number[] { return this.main.defaultRoute; }

  planNextLeg(graph: TrackGraph, currentVertex: number, remainingCheckpoints: readonly number[], finishVertex: number, currentFuel: number): OpponentRoute | null {
    this.main.prepare(graph);
    const target = remainingCheckpoints[0] ?? finishVertex;
    const choose = (vertex: number, prefix: readonly string[]): OpponentRoute | null => {
      let best: OpponentRoute | null = null;
      for (const edge of graph.getNeighbors(vertex)) {
        if (!edge.isShortcut || edge.status !== 'Open') continue;
        const onward = dijkstra(graph, edge.to, target, 'Speed');
        if (!onward) continue;
        const route = withRefuelling(graph, routeFromEdges(graph, currentVertex, [...prefix, edge.id, ...onward.edgeIds], 'Speed'), currentFuel);
        if (route?.refuelling.feasible && new Set(route.path).size === route.path.length && (!best || route.time < best.time)) best = route;
      }
      return best;
    };
    let route = this.main.planNextLeg(graph, currentVertex, remainingCheckpoints, finishVertex, currentFuel) ?? choose(currentVertex, []);
    if (!route) return null;
    // Look along the leg as well as its starting checkpoint. Each replacement
    // remains a simple, fuel-legal path; advancing the cursor bounds this walk.
    for (let index = 0; index < route.edgeIds.length; index++) {
      const edge = graph.getEdge(route.edgeIds[index])!;
      if (edge.isShortcut && edge.status === 'Open') continue;
      route = choose(route.path[index], route.edgeIds.slice(0, index)) ?? route;
    }
    return route;
  }
}
