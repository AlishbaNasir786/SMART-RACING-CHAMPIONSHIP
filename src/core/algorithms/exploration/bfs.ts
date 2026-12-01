import { emptyCounters, requireVertex, vertexIds } from './contracts';
import type { ExplorationGraph, ExplorationResult, OnExplorationStep, ExplorationStep } from './contracts';

// =============================================================================
// Breadth-First Search (BFS)
// =============================================================================
// Explores every vertex reachable from `start` in level-order (closest first).
// Time:  O(V + E)
// Space: O(V)   — queue + discovered set
// Returns: visit order, parent map, operation counters.
// =============================================================================

/** Full reachable-component traversal using BFS. */
export function bfs(
  graph: ExplorationGraph,
  start: number,
  onStep?: OnExplorationStep,
): ExplorationResult {

  // --- Setup ---
  const ids = vertexIds(graph);
  requireVertex(ids, start);

  // Queue implemented as a plain array; `head` avoids O(n) shift() calls.
  const queue = [start];
  let head = 0;

  const discovered = new Set([start]);   // vertices seen so far
  const order:       number[] = [];       // BFS visit order
  const parents      = new Map<number, number>();      // parent[v] = who discovered v
  const parentEdges  = new Map<number, string>();      // edge used to discover v

  const counters = emptyCounters();
  counters.visitedVertices = 1;           // start vertex is immediately discovered

  // Helper: emit a trace step to the optional callback
  const emit = (type: ExplorationStep['type'], vertex?: number, edge?: string) => {
    if (onStep) {
      onStep({
        type,
        vertex,
        edge,
        counters:  { ...counters },
        frontier:  queue.slice(head),    // vertices still waiting in the queue
        visited:   [...order],           // vertices already fully processed
      });
    }
  };

  // --- Seed the queue ---
  emit('push', start);

  // --- Main BFS loop ---
  while (head < queue.length) {

    // Dequeue the front vertex
    const current = queue[head++];
    emit('pop', current);

    order.push(current);
    counters.expandedVertices++;
    emit('visit', current);

    // Examine every neighbour of `current`
    for (const neighbor of graph.getNeighbors(current)) {
      requireVertex(ids, neighbor.vertex);
      counters.examinedEdges++;
      counters.comparisons++;

      // Skip vertices we have already discovered
      if (discovered.has(neighbor.vertex)) continue;

      // Mark as discovered and record how we got here
      discovered.add(neighbor.vertex);
      parents.set(neighbor.vertex, current);
      parentEdges.set(neighbor.vertex, neighbor.edge);
      counters.visitedVertices++;
      counters.relaxedEdges++;

      emit('relax', neighbor.vertex, neighbor.edge);

      // Enqueue the newly discovered vertex for later processing
      queue.push(neighbor.vertex);
      emit('push', neighbor.vertex, neighbor.edge);
    }
  }

  emit('done');

  return { order, parents, parentEdges, counters: { ...counters } };
}
