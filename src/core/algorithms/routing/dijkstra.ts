import { fuelMultiplier } from '../../config';

// =============================================================================
// Dijkstra's Shortest-Path Algorithm — Alishba (Milestone 3)
// =============================================================================
// Finds the least-cost path from `source` to `target` on a weighted graph.
// Uses a lazy-deletion MinHeap so we never need a decrease-key operation.
//
// Time:  O((V + E) log V)
// Space: O(V)
//
// Rules (AGENTS.md): No UI/DOM/React imports; deterministic tie-break;
//                    algorithm implemented by hand.
// =============================================================================

import { MinHeap } from '../../structures/MinHeap';
import { computeEdgeCost } from '../../graph/cost';
import type { ActiveEffect } from '../../graph/TrackGraph';
import type { TrackGraph } from '../../graph/TrackGraph';
import type { CostPreset, CostWeights, RouteResult, OperationCounters, TraceStep, TraceStepType } from '../../types';

// ---------------------------------------------------------------------------
// Internal heap entry
// ---------------------------------------------------------------------------

interface DijkstraEntry {
  vertexId: number;
  cost:     number;
  /** Monotonically increasing insertion counter — breaks cost ties deterministically. */
  seq:      number;
}

function entryComparator(a: DijkstraEntry, b: DijkstraEntry): number {
  if (a.cost !== b.cost) return a.cost - b.cost;
  return a.seq - b.seq;   // tie-break by insertion order
}

// ---------------------------------------------------------------------------
// Trace step (emitted to the Algorithm Lab)
// ---------------------------------------------------------------------------

export interface DijkstraStep extends TraceStep {
  readonly type:          TraceStepType;
  readonly vertex?:       number;
  readonly edge?:         string;
  readonly tentativeCost?: number;
}

export type OnDijkstraStep = (step: DijkstraStep) => void;

// ---------------------------------------------------------------------------
// dijkstra()
// ---------------------------------------------------------------------------

/**
 * Run Dijkstra from `source` to `target` on the given graph.
 *
 * @param graph         - The track graph (live edge state).
 * @param source        - Start vertex id.
 * @param target        - Goal vertex id.
 * @param preset        - Cost profile used for edge weights.
 * @param activeEffects - In-flight event effects (oil spills, speed cams …).
 * @param onStep        - Optional step callback for the Algorithm Lab trace.
 * @returns RouteResult on success, null if target is unreachable.
 */
export function dijkstra(
  graph:         TrackGraph,
  source:        number,
  target:        number,
  preset:        CostPreset | CostWeights,
  activeEffects: readonly ActiveEffect[] = [],
  onStep?:       OnDijkstraStep,
): RouteResult | null {

  // Reject invalid endpoints immediately
  if (!graph.getVertex(source) || !graph.getVertex(target)) return null;

  // --- Operation counters (exposed to the Lab) ---
  const counters: OperationCounters = {
    expandedVertices: 0,
    relaxedEdges:     0,
    heapOps:          0,
    comparisons:      0,
  };

  // dist[v] = best cost found so far to reach v from source
  const dist   = new Map<number, number>();
  // parent[v] = {vertex, edgeId} — used to reconstruct the final path
  const parent = new Map<number, { vertex: number; edgeId: string }>();
  // Closed set — vertices whose shortest distance is now finalised
  const closed = new Set<number>();

  let seq = 0;
  const heap = new MinHeap<DijkstraEntry>(entryComparator);

  // --- Seed: push the source with cost 0 ---
  dist.set(source, 0);
  heap.push({ vertexId: source, cost: 0, seq: seq++ });
  counters.heapOps++;

  if (onStep) {
    onStep({ type: 'push', vertex: source, tentativeCost: 0, counters: { ...counters } });
  }

  // --- Main loop ---
  while (!heap.isEmpty) {
    const entry = heap.pop()!;
    counters.heapOps++;

    // Lazy deletion: if we have already found a better path to this vertex, skip this stale entry
    counters.comparisons++;
    if ((dist.get(entry.vertexId) ?? Infinity) < entry.cost) continue;
    if (closed.has(entry.vertexId)) continue;

    // Finalise this vertex
    closed.add(entry.vertexId);
    counters.expandedVertices++;

    if (onStep) {
      onStep({ type: 'pop', vertex: entry.vertexId, tentativeCost: entry.cost, counters: { ...counters } });
    }

    // Stop early once the target is dequeued — its distance is now optimal
    if (entry.vertexId === target) break;

    // --- Relax all outgoing edges ---
    for (const edge of graph.getNeighbors(entry.vertexId)) {
      if (closed.has(edge.to)) continue;

      const edgeCost = computeEdgeCost(edge, preset, activeEffects);
      counters.comparisons++;
      const newCost = entry.cost + edgeCost;
      counters.relaxedEdges++;

      const bestSoFar = dist.get(edge.to) ?? Infinity;
      counters.comparisons++;

      // Only push if this path is strictly better than what we already have
      if (newCost < bestSoFar) {
        dist.set(edge.to, newCost);
        parent.set(edge.to, { vertex: entry.vertexId, edgeId: edge.id });
        heap.push({ vertexId: edge.to, cost: newCost, seq: seq++ });
        counters.heapOps++;

        if (onStep) {
          onStep({ type: 'relax', vertex: edge.to, edge: edge.id, tentativeCost: newCost, counters: { ...counters } });
        }
      }
    }
  }

  // Merge final heap counters (the heap tracks its own totals)
  const hc = heap.counters;
  counters.heapOps    = hc.heapOps;
  counters.comparisons += hc.comparisons;

  if (onStep) {
    onStep({ type: 'done', counters: { ...counters } });
  }

  // Target was never finalised → no path exists
  if (!closed.has(target)) return null;

  return { ..._reconstruct(graph, source, target, parent, dist.get(target)!), counters: { ...counters } };
}

// ---------------------------------------------------------------------------
// Path reconstruction helper
// ---------------------------------------------------------------------------

/**
 * Walk the parent map backwards from `target` to `source` and compute
 * the physical distance, estimated time, and fuel needed along the path.
 */
function _reconstruct(
  graph:       TrackGraph,
  source:      number,
  target:      number,
  parent:      Map<number, { vertex: number; edgeId: string }>,
  scalarCost:  number,
): RouteResult {

  const pathVertices: number[] = [];
  const edgeIds:      string[] = [];
  let cur = target;

  // Trace backwards from target to source
  while (cur !== source) {
    pathVertices.push(cur);
    const p = parent.get(cur)!;
    edgeIds.push(p.edgeId);
    cur = p.vertex;
  }
  pathVertices.push(source);

  // Reverse so the path reads source → … → target
  pathVertices.reverse();
  edgeIds.reverse();

  // Accumulate physical metrics along the reconstructed path
  let distance   = 0;
  let time       = 0;
  let fuelNeeded = 0;

  for (const eid of edgeIds) {
    const edge = graph.getEdge(eid);
    if (!edge) continue;

    // Reverse edges have a '~rev' suffix — strip it to get the real edge data
    const realEdge = eid.endsWith('~rev') ? graph.getEdge(eid.slice(0, -4)) ?? edge : edge;

    distance   += realEdge.distance;
    time       += realEdge.speedCap
      ? Math.max(realEdge.baseTime, realEdge.distance / realEdge.speedCap)
      : realEdge.baseTime;
    fuelNeeded += realEdge.fuelCost * fuelMultiplier(realEdge.difficulty);
  }

  return { path: pathVertices, edgeIds, distance, time, scalarCost, fuelNeeded };
}
