import { TrackGraph } from '../../graph/TrackGraph';
import { dijkstra } from '../../algorithms/routing/dijkstra';
import { routeFromEdges, withRefuelling } from './routePolicy';
import type { OpponentRoute } from './routePolicy';

const canonical = (id: string) => id.replace(/~rev$/, '');

/** Stored main loop, fixed baseline detours, then the engine's shared recovery.
 * Refuel at the first eligible station on this route; do not choose an off-route
 * station merely because it is closer to the car.
 */
export class MainRouteBot {
  private baseline?: TrackGraph;
  private readonly detours = new Map<string, readonly string[] | null>();
  private readonly rejoins = new Map<string, readonly string[] | null>();
  private readonly _defaultRoute: readonly number[];

  constructor(readonly id = 'bot-main', readonly name = 'Apex Cruiser', defaultRoute: readonly number[] = []) {
    this._defaultRoute = [...defaultRoute];
  }

  get defaultRoute(): readonly number[] { return this._defaultRoute; }

  /** Capture before race events; later closures cannot rewrite fixed detours. */
  prepare(graph: TrackGraph): void {
    if (this.baseline) return;
    const pairs = new Set(this._defaultRoute.slice(1).map((to, index) => `${this._defaultRoute[index]}:${to}`));
    this.baseline = new TrackGraph(graph.getVertices(), graph.getEdges().filter(edge => !edge.id.endsWith('~rev')
      && (!edge.isShortcut || pairs.has(`${edge.from}:${edge.to}`) || !edge.directed && pairs.has(`${edge.to}:${edge.from}`))));
  }

  planNextLeg(graph: TrackGraph, currentVertex: number, remainingCheckpoints: readonly number[], finishVertex: number, currentFuel: number): OpponentRoute | null {
    this.prepare(graph);
    const baseline = this.baseline!;
    const target = remainingCheckpoints[0] ?? finishVertex;
    if (currentVertex === target) return withRefuelling(graph, routeFromEdges(graph, currentVertex, []), currentFuel);
    const start = this._defaultRoute.indexOf(currentVertex);
    const end = start < 0 ? -1 : this._defaultRoute.indexOf(target, start + 1);
    const edges: string[] = [];
    if (start >= 0 && end > start) {
      for (let index = start; index < end; index++) {
        const edge = baseline.getAllNeighborEdges(this._defaultRoute[index]).find(item => item.to === this._defaultRoute[index + 1]);
        if (!edge) return null;
        if (graph.getEdge(edge.id)?.status !== 'Blocked') edges.push(edge.id);
        else {
          if (!this.detours.has(edge.id)) {
            const candidate = new TrackGraph(baseline.getVertices(), baseline.getEdges().filter(item => !item.id.endsWith('~rev')));
            candidate.blockEdge(canonical(edge.id));
            this.detours.set(edge.id, dijkstra(candidate, edge.from, edge.to, 'Balanced')?.edgeIds ?? null);
          }
          const detour = this.detours.get(edge.id);
          if (!detour) return null;
          edges.push(...detour);
        }
      }
    } else {
      // Rejoin from a shortcut using the fixed non-shortcut baseline path.
      // A blocked rejoin is rejected and left to the common recovery policy.
      const key = `${currentVertex}:${target}`;
      if (!this.rejoins.has(key)) this.rejoins.set(key, dijkstra(baseline, currentVertex, target, 'Balanced')?.edgeIds ?? null);
      const rejoin = this.rejoins.get(key);
      if (!rejoin) return null;
      edges.push(...rejoin);
    }
    return withRefuelling(graph, routeFromEdges(graph, currentVertex, edges), currentFuel);
  }
}
