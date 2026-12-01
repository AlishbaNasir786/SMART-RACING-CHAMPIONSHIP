import { emptyCounters, requireVertex, vertexIds } from './contracts';
import type { ExplorationGraph, ExplorationNeighbor, ExplorationResult, ExplorationStep, OnExplorationStep } from './contracts';

// =============================================================================
// Depth-First Search (DFS)
// =============================================================================
// Explores each branch as deep as possible before backtracking.
// Implemented iteratively to avoid JavaScript call-stack overflow on large graphs.
//
// Time:  O(V + E)
// Space: O(V)   — explicit stack + colour map
//
// Also provides:
//   connectedComponents()  — weak/ordinary component labelling
//   analyzeDeadEnds()      — identifies vertices with no route to the finish
// =============================================================================

/** Iterative colour DFS. Returns visit order, parent map, and cycle detection. */
export function dfs(
  graph: ExplorationGraph,
  start: number,
  onStep?: OnExplorationStep,
): ExplorationResult & { hasCycle: boolean } {

  // --- Setup ---
  const ids = vertexIds(graph);
  requireVertex(ids, start);

  // 'gray'  = in-progress (on the current DFS path)
  // 'black' = finished (all descendants processed)
  const colors      = new Map<number, 'gray' | 'black'>();
  const parents     = new Map<number, number>();
  const parentEdges = new Map<number, string>();
  const order:      number[] = [];   // DFS pre-order
  const counters    = emptyCounters();
  let hasCycle      = false;

  // Each stack frame tracks the vertex being explored and where we are in its neighbour list
  const stack: { vertex: number; neighbors: readonly ExplorationNeighbor[]; next: number }[] = [];

  // Helper: emit a trace step
  const emit = (type: ExplorationStep['type'], vertex?: number, edge?: string) => {
    if (onStep) {
      onStep({
        type,
        vertex,
        edge,
        counters: { ...counters },
        frontier: stack.map((frame) => frame.vertex),
        visited:  [...order],
      });
    }
  };

  // Push a vertex onto the DFS stack and mark it gray (in-progress)
  const enter = (vertex: number) => {
    colors.set(vertex, 'gray');
    counters.visitedVertices++;
    stack.push({ vertex, neighbors: graph.getNeighbors(vertex), next: 0 });
    emit('push', vertex);
    order.push(vertex);
    counters.expandedVertices++;
    emit('visit', vertex);
  };

  // --- Seed ---
  enter(start);

  // --- Main DFS loop ---
  while (stack.length > 0) {
    const frame = stack[stack.length - 1];

    // All neighbours of this vertex have been processed — pop and mark black
    if (frame.next >= frame.neighbors.length) {
      colors.set(frame.vertex, 'black');
      stack.pop();
      emit('pop', frame.vertex);
      continue;
    }

    // Advance to the next neighbour
    const neighbor = frame.neighbors[frame.next++];
    requireVertex(ids, neighbor.vertex);
    counters.examinedEdges++;
    counters.comparisons++;

    // Skip the edge we arrived on (for undirected graphs, avoids immediate backtrack)
    if (!graph.directed && neighbor.edge === parentEdges.get(frame.vertex)) continue;

    const color = colors.get(neighbor.vertex);

    // A gray neighbour means we found a back-edge → cycle detected
    if (color === 'gray') hasCycle = true;

    // Skip already-visited vertices (gray or black)
    if (color !== undefined) continue;

    // Record how we reached this neighbour, then recurse into it
    parents.set(neighbor.vertex, frame.vertex);
    parentEdges.set(neighbor.vertex, neighbor.edge);
    counters.relaxedEdges++;
    emit('relax', neighbor.vertex, neighbor.edge);
    enter(neighbor.vertex);
  }

  emit('done');

  return { order, parents, parentEdges, counters: { ...counters }, hasCycle };
}

// =============================================================================
// Connected Components
// =============================================================================
// Finds all weakly-connected components (directed) or ordinary components
// (undirected) using an iterative flood-fill from each unvisited vertex.
//
// Time: O(V + E)
// =============================================================================

/** Returns an array of vertex-id groups, one per connected component. */
export function connectedComponents(graph: ExplorationGraph): number[][] {
  const ids = vertexIds(graph);

  // Build a symmetric adjacency list (treat all edges as undirected)
  const adjacency = new Map([...ids].map((id) => [id, [] as number[]]));
  for (const id of ids) {
    for (const neighbor of graph.getNeighbors(id)) {
      requireVertex(ids, neighbor.vertex);
      adjacency.get(id)!.push(neighbor.vertex);
      adjacency.get(neighbor.vertex)!.push(id);
    }
  }

  const seen       = new Set<number>();
  const components: number[][] = [];

  for (const id of ids) {
    if (seen.has(id)) continue;   // already assigned to a component

    // BFS/DFS flood-fill from this unvisited seed
    const stack     = [id];
    const component: number[] = [];
    seen.add(id);

    while (stack.length) {
      const current = stack.pop()!;
      component.push(current);

      for (const next of adjacency.get(current)!) {
        if (!seen.has(next)) {
          seen.add(next);
          stack.push(next);
        }
      }
    }

    components.push(component);
  }

  return components;
}

// =============================================================================
// Dead-End Analysis
// =============================================================================
// A vertex is a "dead-end" if, after arriving along the DFS tree edge, there
// is no path forward to the finish without reversing that arrival edge.
//
// Time: O(V × (V + E)) — one BFS/DFS per candidate vertex
// =============================================================================

/**
 * Returns the IDs of all reachable, non-mandatory vertices that cannot reach
 * `finish` without reversing the edge used to enter them.
 */
export function analyzeDeadEnds(
  graph:     ExplorationGraph,
  traversal: ExplorationResult,
  finish:    number,
): number[] {
  const ids = vertexIds(graph);
  requireVertex(ids, finish);

  // Mandatory vertices (checkpoints, start, finish) are never considered dead-ends
  const mandatory = new Set(
    graph.getVertices()
      .filter((vertex) => vertex.mandatory)
      .map((vertex) => vertex.id),
  );

  return traversal.order.filter((start) => {
    // The finish itself and mandatory waypoints are never dead-ends
    if (start === finish || mandatory.has(start)) return false;

    // Try to reach finish without using the arrival edge
    const arrivalEdge = traversal.parentEdges.get(start);
    const seen        = new Set([start]);
    const stack       = [start];

    while (stack.length) {
      const current = stack.pop()!;

      // Found a path to finish → not a dead-end
      if (current === finish) return false;

      for (const neighbor of graph.getNeighbors(current)) {
        requireVertex(ids, neighbor.vertex);

        // Do not reverse the edge we arrived on
        if (neighbor.edge === arrivalEdge) continue;
        if (seen.has(neighbor.vertex))     continue;

        seen.add(neighbor.vertex);
        stack.push(neighbor.vertex);
      }
    }

    // No path to finish found — this vertex is a dead-end
    return true;
  });
}
