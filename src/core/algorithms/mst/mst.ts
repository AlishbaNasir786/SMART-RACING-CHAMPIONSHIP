// =============================================================================
// Prim's Minimum Spanning Tree (MST) Algorithm — Alishba (Milestone 7)
// =============================================================================
// Computes an undirected Minimum Spanning Tree backbone for procedurally generated
// race tracks to ensure full vertex reachability and structural connectivity.
//
// Time:  O(E log V)
// Space: O(V + E)
//
// Reuses Jibran's generic MinHeap from src/core/structures/MinHeap.ts.
//
// Rules (AGENTS.md):
//  - Pure core logic; no UI/DOM/React imports.
//  - Deterministic tie-breaking by edge insertion sequence.
// =============================================================================

import { MinHeap } from '../../structures/MinHeap';
import type { Vertex, Edge, OperationCounters } from '../../types';

export interface MSTResult {
  mstEdges:    Edge[];
  totalWeight: number;
  counters:    OperationCounters;
}

interface MSTHeapEntry {
  edge:   Edge;
  weight: number;
  seq:    number;
}

/**
 * Compute the Minimum Spanning Tree over candidate edges using Prim's algorithm.
 *
 * @param vertices       - List of track vertices to connect.
 * @param candidateEdges - Undirected candidate connections.
 * @param onStep         - Optional step callback for visualization.
 */
export function primMST(
  vertices:       readonly Vertex[],
  candidateEdges: readonly Edge[],
  onStep?:        (step: { edgeIds: string[]; vertex: number; counters: OperationCounters }) => void,
): MSTResult {

  const counters: OperationCounters = {
    expandedVertices: 0,
    relaxedEdges:     0,
    heapOps:          0,
    comparisons:      0,
  };

  // Trivial base case: 0 or 1 vertex requires 0 edges
  if (vertices.length <= 1) {
    return { mstEdges: [], totalWeight: 0, counters };
  }

  // --- Build symmetric adjacency lookup ---
  const adj = new Map<number, Edge[]>();
  for (const v of vertices) {
    adj.set(v.id, []);
  }

  for (const e of candidateEdges) {
    adj.get(e.from)?.push(e);
    adj.get(e.to)?.push({
      ...e,
      id:   `${e.id}~rev`,
      from: e.to,
      to:   e.from,
    });
  }

  // Priority queue ordered by edge distance with deterministic tie-breaking
  let seq = 0;
  const heap = new MinHeap<MSTHeapEntry>((a, b) => {
    counters.comparisons++;
    if (a.weight !== b.weight) return a.weight - b.weight;
    return a.seq - b.seq;
  });

  const visited     = new Set<number>();
  const mstEdges:   Edge[] = [];
  let totalWeight   = 0;

  // --- Seed Prim's with the initial vertex ---
  const startVertex = vertices[0].id;
  visited.add(startVertex);
  counters.expandedVertices++;

  for (const edge of adj.get(startVertex) ?? []) {
    heap.push({ edge, weight: edge.distance, seq: seq++ });
    counters.heapOps++;
  }

  // --- Main Prim's expansion loop ---
  while (!heap.isEmpty && visited.size < vertices.length) {
    const entry = heap.pop()!;
    counters.heapOps++;

    const { edge } = entry;
    const dest = edge.to;

    // Already in tree
    if (visited.has(dest)) continue;

    // Add destination vertex and edge to MST
    visited.add(dest);
    mstEdges.push(edge);
    totalWeight += edge.distance;
    counters.expandedVertices++;

    onStep?.({
      edgeIds:  mstEdges.map((e) => e.id),
      vertex:   dest,
      counters: { ...counters },
    });

    // Relax all edges incident to the newly added vertex
    for (const nextEdge of adj.get(dest) ?? []) {
      if (!visited.has(nextEdge.to)) {
        heap.push({ edge: nextEdge, weight: nextEdge.distance, seq: seq++ });
        counters.heapOps++;
        counters.relaxedEdges++;
      }
    }
  }

  const hc = heap.counters;
  counters.heapOps = hc.heapOps;

  if (visited.size !== vertices.length) {
    throw new Error('MST candidate graph must be connected.');
  }

  return { mstEdges, totalWeight, counters };
}
