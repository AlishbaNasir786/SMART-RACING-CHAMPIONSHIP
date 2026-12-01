// =============================================================================
// Opponent Route Policy & Fuel Forecasting — Alishba (Milestone 4)
// =============================================================================
// Simulates and forecasts exact fuel usage and pit-stop purchases along a path:
//   - Refuelling triggers at any active FuelStation when fuel drops below 25%.
//   - Purchases up to MAX_STATION_PURCHASE (40 units) per visit.
//   - Used by AI bot strategies (Main Route, Shortcut, Shortest Distance)
//     to verify route feasibility and anticipate refuelling stops.
// =============================================================================

import type { TrackGraph } from '../../graph/TrackGraph';
import { computeEdgeCost } from '../../graph/cost';
import { belowRefuelThreshold, edgeFuel } from '../../resources/FuelJourney';
import { MAX_FUEL, MAX_STATION_PURCHASE } from '../../config';
import type { CostPreset, RouteResult } from '../../types';

export interface RouteFuelForecast {
  feasible:      boolean;
  remainingFuel: number;
  stops: {
    vertex:      number;
    pathIndex:   number;
    distance:    number;
    arrivalFuel: number;
    amount:      number;
  }[];
}

export interface OpponentRoute extends RouteResult {
  refuelling: RouteFuelForecast;
}

/**
 * Forecast fuel purchases and verify physical feasibility along an ordered path.
 * Matches the actual simulation physics tick-for-tick.
 *
 * @param graph        - TrackGraph instance.
 * @param route        - Planned path of vertices and edge IDs.
 * @param startingFuel - Fuel units at departure.
 */
export function forecastRouteFuel(
  graph:        TrackGraph,
  route:        Pick<RouteResult, 'path' | 'edgeIds'>,
  startingFuel: number,
): RouteFuelForecast {

  const stops: RouteFuelForecast['stops'] = [];
  let fuel     = startingFuel;
  let distance = 0;

  const result = (feasible: boolean): RouteFuelForecast => ({
    feasible,
    remainingFuel: fuel,
    stops,
  });

  // Basic sanity check
  if (
    !Number.isFinite(fuel) ||
    fuel < 0 ||
    fuel > MAX_FUEL ||
    route.path.length !== route.edgeIds.length + 1
  ) {
    return result(false);
  }

  // Traverse each vertex and edge in the route
  for (let index = 0; index < route.path.length; index++) {
    const vertex = graph.getVertex(route.path[index]);
    if (!vertex) return result(false);

    // Refuel if at an active station and fuel is below the 25% threshold
    if (vertex.type === 'FuelStation' && vertex.active && belowRefuelThreshold(fuel)) {
      const amount = Math.min(MAX_STATION_PURCHASE, MAX_FUEL - fuel);

      stops.push({
        vertex:      vertex.id,
        pathIndex:   index,
        distance,
        arrivalFuel: fuel,
        amount,
      });

      fuel += amount;
    }

    // Stop at terminal vertex
    if (index === route.edgeIds.length) break;

    // Check edge traversability and fuel consumption
    const edge = graph.getEdge(route.edgeIds[index]);
    if (!edge || edge.status === 'Blocked' || edge.from !== vertex.id || edge.to !== route.path[index + 1]) {
      return result(false);
    }

    const burn = edgeFuel(edge);
    if (burn > fuel + 1e-8) {
      return result(false); // Fuel starvation
    }

    fuel = Math.max(0, fuel - burn);
    distance += edge.distance;
  }

  return result(true);
}

/**
 * Decorates a RouteResult with refuelling forecast information.
 */
export function withRefuelling(
  graph: TrackGraph,
  route: RouteResult | null,
  fuel:  number,
): OpponentRoute | null {
  return route ? { ...route, refuelling: forecastRouteFuel(graph, route, fuel) } : null;
}

/**
 * Reconstruct a complete RouteResult from an ordered array of edge IDs.
 */
export function routeFromEdges(
  graph:   TrackGraph,
  source:  number,
  edgeIds: readonly string[],
  preset:  CostPreset = 'Balanced',
): RouteResult | null {

  if (!graph.getVertex(source)) return null;

  const path = [source];
  let distance   = 0;
  let time       = 0;
  let fuelNeeded = 0;
  let scalarCost = 0;

  for (const id of edgeIds) {
    const edge = graph.getEdge(id);
    if (!edge || edge.status === 'Blocked' || edge.from !== path[path.length - 1]) {
      return null;
    }

    path.push(edge.to);
    distance   += edge.distance;
    fuelNeeded += edgeFuel(edge);
    time       += Math.max(edge.baseTime, edge.speedCap ? edge.distance / edge.speedCap : 0);
    scalarCost += computeEdgeCost(edge, preset);
  }

  return {
    path,
    edgeIds: [...edgeIds],
    distance,
    time,
    fuelNeeded,
    scalarCost,
  };
}
