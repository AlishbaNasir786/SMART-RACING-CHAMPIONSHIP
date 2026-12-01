import { fuelMultiplier } from '../../config';

// =============================================================================
// A* (A-Star) Shortest-Path Algorithm — Alishba (Milestone 3)
// =============================================================================
// Finds the shortest path from `source` to `target` using a heuristic function:
//   f(v) = g(v) + h(v)
// where:
//   g(v) = exact cost from source to vertex v
//   h(v) = estimated cost from vertex v to target (Euclidean distance × minCostPerMetre)
//
// The Euclidean heuristic is admissible (never overestimates) and consistent
// (satisfies the triangle inequality), ensuring optimal shortest paths in O((V + E) log V).
// If the geometric bounds check fails, it safely falls back to h(v) = 0 (standard Dijkstra).
//
// Rules (AGENTS.md):
//  - No UI/DOM/React imports.
//  - Deterministic tie-breaking by monotonic sequence number.
//  - Implemented by hand using MinHeap.
// =============================================================================

import { MinHeap } from '../../structures/MinHeap';
import { computeEdgeCost } from '../../graph/cost';
import type { ActiveEffect } from '../../graph/TrackGraph';
import type { TrackGraph } from '../../graph/TrackGraph';
import type { CostPreset, CostWeights, RouteResult, OperationCounters, TraceStepType } from '../../types';

// ---------------------------------------------------------------------------
// Internal heap entry
// ---------------------------------------------------------------------------

interface AStarEntry {
  vertexId: number;
  f:        number;   // f = g + h
  g:        number;   // known cost from source
  seq:      number;   // insertion order tie-breaker
}

function entryComparator(a: AStarEntry, b: AStarEntry): number {
  if (a.f !== b.f) return a.f - b.f;
  return a.seq - b.seq;
}

// ---------------------------------------------------------------------------
// Trace step (emitted for Algorithm Lab visualization)
// ---------------------------------------------------------------------------

export interface AStarStep {
  readonly type:      TraceStepType;
  readonly vertex?:   number;
  readonly edge?:     string;
  readonly g?:        number;
  readonly h?:        number;
  readonly f?:        number;
  readonly counters:  OperationCounters;
}

export type OnAStarStep = (step: AStarStep) => void;

// ---------------------------------------------------------------------------
// Heuristic calculation helpers
// ---------------------------------------------------------------------------

/**
 * Compute minCostPerMetre across all non-blocked edges for the given cost preset.
 * Returns 0 if no valid ratio exists.
 */
function buildMinCostPerMetre(graph: TrackGraph, preset: CostPreset | CostWeights): number {
  let min = Infinity;

  for (const edge of graph.getEdges()) {
    if (edge.status === 'Blocked') continue;
    if (edge.distance <= 0) continue;

    const cost = computeEdgeCost(edge, preset);
    const ratio = cost / edge.distance;
    if (ratio < min) min = ratio;
  }

  return isFinite(min) ? min : 0;
}

/** Euclidean straight-line distance between two vertices based on (x, y) coordinates. */
function euclidean(graph: TrackGraph, u: number, v: number): number {
  const vu = graph.getVertex(u);
  const vv = graph.getVertex(v);
  if (!vu || !vv) return 0;

  const dx = vu.x - vv.x;
  const dy = vu.y - vv.y;
  return Math.sqrt(dx * dx + dy * dy);
}

/**
 * Validates that Euclidean distance never exceeds real edge distance.
 * If any edge is shorter than the straight-line distance between its endpoints,
 * the heuristic is inadmissible, so A* must safely fall back to h = 0.
 */
function isEuclideanAdmissible(graph: TrackGraph): boolean {
  for (const edge of graph.getEdges()) {
    if (edge.status === 'Blocked') continue;

    const euclidDist = euclidean(graph, edge.from, edge.to);
    if (edge.distance + 1e-12 < euclidDist) {
      return false;
    }
  }

  return true;
}

// ---------------------------------------------------------------------------
// Main A* function
// ---------------------------------------------------------------------------

/**
 * Run A* search from `source` to `target`.
 *
 * @param graph         - TrackGraph instance.
 * @param source        - Start vertex ID.
 * @param target        - Destination vertex ID.
 * @param preset        - Cost preset or custom weights.
 * @param activeEffects - Active track effects (oil slick, speed trap, etc.).
 * @param onStep        - Optional trace step listener for Algorithm Lab.
 * @returns RouteResult if a path is found; null if unreachable.
 */
export function astar(
  graph:         TrackGraph,
  source:        number,
  target:        number,
  preset:        CostPreset | CostWeights,
  activeEffects: readonly ActiveEffect[] = [],
  onStep?:       OnAStarStep,
): RouteResult | null {

  if (!graph.getVertex(source) || !graph.getVertex(target)) return null;

  // Track algorithm operation counters
  const counters: OperationCounters = {
    expandedVertices: 0,
    relaxedEdges:     0,
    heapOps:          0,
    comparisons:      0,
  };

  // Check admissibility: fallback to h = 0 if straight-line assumption is violated
  const euclideanValid = isEuclideanAdmissible(graph);
  const minCPM         = euclideanValid ? buildMinCostPerMetre(graph, preset) : 0;

  // Admissible heuristic function h(u)
  function h(u: number): number {
    if (minCPM === 0) return 0;
    return euclidean(graph, u, target) * minCPM;
  }

  // g-score: shortest known distance from source to vertex v
  const g      = new Map<number, number>();
  const parent = new Map<number, { vertex: number; edgeId: string }>();
  const closed = new Set<number>();

  let seq = 0;
  const heap = new MinHeap<AStarEntry>(entryComparator);

  // Initialize source vertex
  g.set(source, 0);
  const hSource = h(source);
  heap.push({ vertexId: source, f: hSource, g: 0, seq: seq++ });
  counters.heapOps++;

  if (onStep) {
    onStep({
      type:     'push',
      vertex:   source,
      g:        0,
      h:        hSource,
      f:        hSource,
      counters: { ...counters },
    });
  }

  // --- Main search loop ---
  while (!heap.isEmpty) {
    const entry = heap.pop()!;
    counters.heapOps++;

    // Lazy deletion: skip stale entries
    counters.comparisons++;
    if ((g.get(entry.vertexId) ?? Infinity) < entry.g) continue;
    if (closed.has(entry.vertexId)) continue;

    closed.add(entry.vertexId);
    counters.expandedVertices++;

    if (onStep) {
      onStep({
        type:     'pop',
        vertex:   entry.vertexId,
        g:        entry.g,
        h:        entry.f - entry.g,
        f:        entry.f,
        counters: { ...counters },
      });
    }

    // Goal reached
    if (entry.vertexId === target) break;

    // Explore outgoing edges
    for (const edge of graph.getNeighbors(entry.vertexId)) {
      if (closed.has(edge.to)) continue;

      const edgeCost = computeEdgeCost(edge, preset, activeEffects);
      counters.relaxedEdges++;
      const newG = entry.g + edgeCost;
      counters.comparisons++;

      const bestG = g.get(edge.to) ?? Infinity;
      counters.comparisons++;

      if (newG < bestG) {
        g.set(edge.to, newG);
        parent.set(edge.to, { vertex: entry.vertexId, edgeId: edge.id });

        const hTo = h(edge.to);
        heap.push({ vertexId: edge.to, f: newG + hTo, g: newG, seq: seq++ });
        counters.heapOps++;

        if (onStep) {
          onStep({
            type:     'relax',
            vertex:   edge.to,
            edge:     edge.id,
            g:        newG,
            h:        hTo,
            f:        newG + hTo,
            counters: { ...counters },
          });
        }
      }
    }
  }

  // Merge heap counters
  const hc = heap.counters;
  counters.heapOps    = hc.heapOps;
  counters.comparisons += hc.comparisons;

  if (onStep) {
    onStep({ type: 'done', counters: { ...counters } });
  }

  if (!closed.has(target)) return null;

  return {
    ..._reconstruct(graph, source, target, parent, g.get(target)!),
    counters: { ...counters },
  };
}

// ---------------------------------------------------------------------------
// Path reconstruction helper
// ---------------------------------------------------------------------------

function _reconstruct(
  graph:      TrackGraph,
  source:     number,
  target:     number,
  parent:     Map<number, { vertex: number; edgeId: string }>,
  scalarCost: number,
): RouteResult {

  const pathVertices: number[] = [];
  const edgeIds:      string[] = [];
  let cur = target;

  while (cur !== source) {
    pathVertices.push(cur);
    const p = parent.get(cur)!;
    edgeIds.push(p.edgeId);
    cur = p.vertex;
  }

  pathVertices.push(source);
  pathVertices.reverse();
  edgeIds.reverse();

  let distance   = 0;
  let time       = 0;
  let fuelNeeded = 0;

  for (const eid of edgeIds) {
    const edge = graph.getEdge(eid);
    if (!edge) continue;

    const realEdge = eid.endsWith('~rev') ? graph.getEdge(eid.slice(0, -4)) ?? edge : edge;
    distance   += realEdge.distance;
    time       += realEdge.speedCap
      ? Math.max(realEdge.baseTime, realEdge.distance / realEdge.speedCap)
      : realEdge.baseTime;
    fuelNeeded += realEdge.fuelCost * fuelMultiplier(realEdge.difficulty);
  }

  return { path: pathVertices, edgeIds, distance, time, scalarCost, fuelNeeded };
}
