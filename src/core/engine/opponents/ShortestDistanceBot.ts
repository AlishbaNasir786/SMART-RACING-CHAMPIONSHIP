import type { TrackGraph } from '../../graph/TrackGraph';
import { dijkstra } from '../../algorithms/routing/dijkstra';
import type { CostWeights } from '../../types';
import { withRefuelling } from './routePolicy';
import type { OpponentRoute } from './routePolicy';

const DISTANCE_WEIGHTS: CostWeights = { distance: 1, time: 0, fuel: 0, difficulty: 0, obstacle: 0 };

/** Minimum distance to the next checkpoint. Refuel at the nearest reachable,
 * eligible station along that ordered route, excluding off-route stations.
 */
export class ShortestDistanceBot {
  constructor(readonly id = 'bot-distance', readonly name = 'Metric Shadow') {}

  planNextLeg(graph: TrackGraph, currentVertex: number, remainingCheckpoints: readonly number[], finishVertex: number, currentFuel: number): OpponentRoute | null {
    return withRefuelling(graph, dijkstra(graph, currentVertex, remainingCheckpoints[0] ?? finishVertex, DISTANCE_WEIGHTS), currentFuel);
  }
}
