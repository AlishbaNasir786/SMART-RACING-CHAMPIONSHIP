import { MinHeap } from '../structures/MinHeap';
import type { TrackGraph } from '../graph/TrackGraph';
import { computeEdgeCost } from '../graph/cost';
import { MAX_FUEL, MAX_STATION_PURCHASE, REFUEL_THRESHOLD, REFUEL_STOP_SECONDS, RESOURCE_UNIT, fuelMultiplier } from '../config';
import type { CostPreset, CostWeights, Edge } from '../types';

export const edgeFuel = (edge: Edge): number => edge.fuelCost * fuelMultiplier(edge.difficulty);
/** Treat floating-point drift within the physics fuel tolerance as the boundary. */
export const belowRefuelThreshold = (fuel: number): boolean => fuel < MAX_FUEL * REFUEL_THRESHOLD - 1e-8;
export interface FuelJourney {
  path: number[];
  edgeIds: string[];
  /** Purchases keyed by index in path; each entry represents one station visit. */
  purchases: { pathIndex: number; amount: number }[];
  states: number;
}
interface Label { key: number; vertex: number; next: number; fuel: number; cost: number; sequence: number }

/** Shortest-path DP on (vertex, next waypoint, fuel in tenths).
 * Purchases are possible only at active stations below 25%, once per visit.
 * Rounding each edge burn up makes the certificate conservative by <0.1/edge.
 * Zero-cost cycles terminate because only strict improvements are enqueued.
 */
export function planFuelJourney(
  graph: TrackGraph, source: number, waypoints: readonly number[], startingFuel: number,
  preset: CostPreset | CostWeights = 'Balanced',
  edgePreference: (edge: Edge) => number = () => 1,
): FuelJourney | null {
  const vertices = graph.getVertices();
  const indices = new Map(vertices.map((vertex, index) => [vertex.id, index]));
  if (!indices.has(source) || waypoints.some((id) => !indices.has(id))) return null;
  const capacity = MAX_FUEL * RESOURCE_UNIT;
  const key = (vertex: number, next: number, fuel: number) => ((next * vertices.length + indices.get(vertex)!) * (capacity + 1) + fuel);
  const advance = (vertex: number, next: number) => { while (next < waypoints.length && waypoints[next] === vertex) next++; return next; };
  const fuel = Math.min(capacity, Math.max(0, Math.floor(startingFuel * RESOURCE_UNIT + 1e-8)));
  let sequence = 0;
  const initial = { key: key(source, advance(source, 0), fuel), vertex: source, next: advance(source, 0), fuel, cost: 0, sequence: sequence++ };
  const costs = new Map<number, number>([[initial.key, 0]]);
  const parents = new Map<number, { previous: number; edge?: string; buy?: number }>();
  // Exact relaxed distances ignore fuel and station stops, providing a consistent
  // lower bound for the product-state search without any geometric assumptions.
  const incoming = new Map<number, Edge[]>();
  const edgeCosts = new Map<string, number>();
  for (const edge of graph.getEdges()) if (edge.status !== 'Blocked') {
    const list = incoming.get(edge.to) ?? []; list.push(edge); incoming.set(edge.to, list);
    edgeCosts.set(edge.id, computeEdgeCost(edge, preset) * edgePreference(edge));
  }
  const bounds = new Map<number, Map<number, number>>();
  for (const goal of new Set(waypoints)) {
    const distances = new Map<number, number>([[goal, 0]]);
    const frontier = new MinHeap<{ vertex: number; cost: number }>((a, b) => a.cost - b.cost || a.vertex - b.vertex);
    frontier.push({ vertex: goal, cost: 0 });
    while (!frontier.isEmpty) {
      const item = frontier.pop()!;
      if (item.cost !== distances.get(item.vertex)) continue;
      for (const edge of incoming.get(item.vertex) ?? []) {
        const candidate = item.cost + edgeCosts.get(edge.id)!;
        if (candidate < (distances.get(edge.from) ?? Infinity)) { distances.set(edge.from, candidate); frontier.push({ vertex: edge.from, cost: candidate }); }
      }
    }
    bounds.set(goal, distances);
  }
  const suffix = new Array<number>(waypoints.length + 1).fill(0);
  for (let index = waypoints.length - 2; index >= 0; index--) suffix[index] = suffix[index + 1] + (bounds.get(waypoints[index + 1])!.get(waypoints[index]) ?? Infinity);
  const estimate = (label: Label) => label.next === waypoints.length ? 0 : (bounds.get(waypoints[label.next])!.get(label.vertex) ?? Infinity) + suffix[label.next];
  if (!Number.isFinite(estimate(initial))) return null;
  const heap = new MinHeap<Label>((a, b) => a.cost + estimate(a) - b.cost - estimate(b) || b.next - a.next || a.sequence - b.sequence);
  heap.push(initial);
  let terminal: Label | undefined;
  while (!heap.isEmpty) {
    const current = heap.pop()!;
    if (current.cost !== costs.get(current.key)) continue;
    if (current.next === waypoints.length) { terminal = current; break; }
    const enqueue = (vertex: number, next: number, nextFuel: number, increment: number, edge?: string, buy?: number) => {
      const nextKey = key(vertex, next, nextFuel), cost = current.cost + increment;
      if (cost >= (costs.get(nextKey) ?? Infinity)) return;
      costs.set(nextKey, cost); parents.set(nextKey, { previous: current.key, edge, buy });
      heap.push({ key: nextKey, vertex, next, fuel: nextFuel, cost, sequence: sequence++ });
    };
    const station = graph.getVertex(current.vertex);
    if (station?.type === 'FuelStation' && station.active && belowRefuelThreshold(current.fuel / RESOURCE_UNIT)) {
      const amount = Math.min(MAX_STATION_PURCHASE * RESOURCE_UNIT, capacity - current.fuel);
      enqueue(current.vertex, current.next, current.fuel + amount, REFUEL_STOP_SECONDS / 60, undefined, amount / RESOURCE_UNIT);
    }
    for (const edge of graph.getNeighbors(current.vertex)) {
      const burn = Math.ceil(edgeFuel(edge) * RESOURCE_UNIT - 1e-8);
      if (burn > current.fuel) continue;
      enqueue(edge.to, advance(edge.to, current.next), current.fuel - burn, edgeCosts.get(edge.id)!, edge.id);
    }
  }
  if (!terminal) return null;
  const actions: { edge?: string; buy?: number }[] = [];
  for (let cursor = terminal.key; cursor !== initial.key;) {
    const parent = parents.get(cursor)!; actions.push(parent); cursor = parent.previous;
  }
  actions.reverse();
  const path = [source], edgeIds: string[] = [], purchases: FuelJourney['purchases'] = [];
  for (const action of actions) {
    if (action.edge) { edgeIds.push(action.edge); path.push(graph.getEdge(action.edge)!.to); }
    if (action.buy) purchases.push({ pathIndex: path.length - 1, amount: action.buy });
  }
  // Check the reconstructed certificate against continuous physics too. Rounding
  // down fuel can otherwise make a station appear eligible just below 25% when
  // the real arrival fuel is still above the threshold.
  let actualFuel = startingFuel;
  for (let index = 0; index < path.length; index++) {
    for (const purchase of purchases.filter(item => item.pathIndex === index)) {
      const station = graph.getVertex(path[index]);
      if (station?.type !== 'FuelStation' || !station.active || !belowRefuelThreshold(actualFuel)
        || purchase.amount > MAX_STATION_PURCHASE || actualFuel + purchase.amount > MAX_FUEL) return null;
      actualFuel += purchase.amount;
    }
    if (index < edgeIds.length) actualFuel -= edgeFuel(graph.getEdge(edgeIds[index])!);
    if (actualFuel < -1e-8) return null;
  }
  return { path, edgeIds, purchases, states: costs.size };
}
