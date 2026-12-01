import { requireVertex, vertexIds } from './contracts';
import type { ExplorationGraph } from './contracts';

// =============================================================================
// Alternative Routes — Exploration (Jibran)
// =============================================================================
// Enumerates simple paths (no repeated vertices) from `start` to `finish`
// that differ from the supplied main edge sequence.
//
// Uses an iterative DFS with an explicit stack to avoid call-stack overflow.
// Exploration is bounded by three configurable limits so it cannot run forever
// on large or densely-connected graphs.
//
// Limits:
//   maxRoutes     — stop once this many distinct alternatives are collected
//   maxEdges      — prune any path that grows longer than this
//   maxExpansions — hard cap on total neighbour expansions (global budget)
// =============================================================================

export interface SimpleRoute {
  vertices: number[];   // ordered vertex IDs of the path
  edges:    string[];   // ordered edge IDs of the path (length = vertices.length - 1)
}

export interface RouteLimits {
  maxRoutes:     number;   // maximum number of alternative paths to return
  maxEdges:      number;   // maximum path length (in edges)
  maxExpansions: number;   // global expansion budget (prevents runaway search)
}

/**
 * Enumerate bounded simple paths from `start` to `finish`, excluding the main route.
 *
 * @param graph   - The exploration graph (may be directed or undirected).
 * @param start   - Source vertex id.
 * @param finish  - Destination vertex id.
 * @param main    - Ordered edge IDs of the main (reference) path to exclude.
 * @param limits  - Search budget configuration.
 * @returns Object containing found routes, total expansions, and a truncation flag.
 */
export function alternativeRoutes(
  graph:  ExplorationGraph,
  start:  number,
  finish: number,
  main:   readonly string[],
  limits: RouteLimits,
) {

  // --- Validate inputs ---
  const ids = vertexIds(graph);
  requireVertex(ids, start);
  requireVertex(ids, finish);

  for (const [name, value] of Object.entries(limits)) {
    const min = name === 'maxEdges' ? 0 : 1;
    if (!Number.isSafeInteger(value) || value < min) {
      throw new Error(`Invalid ${name}.`);
    }
  }

  // --- State ---
  const routes:   SimpleRoute[] = [];    // collected alternative paths
  const vertices: number[]      = [start];
  const edges:    string[]      = [];
  const seen      = new Set([start]);    // vertices on the current path (cycle prevention)

  // Stack frames track which vertex we're at and how far through its neighbour list we are
  const stack = [{ vertex: start, next: 0, neighbors: graph.getNeighbors(start) }];

  let expansions = 0;
  let truncated  = false;

  // Helper: undo the last step (backtrack one level)
  const backtrack = () => {
    stack.pop();
    seen.delete(vertices.pop()!);
    edges.pop();
  };

  // --- Main iterative DFS loop ---
  while (stack.length) {
    const frame = stack[stack.length - 1];

    // --- We have reached the finish ---
    if (frame.vertex === finish) {
      // Only record if this path differs from the main route
      const isMainRoute = edges.length === main.length &&
                          edges.every((edge, index) => edge === main[index]);

      if (!isMainRoute) {
        routes.push({ vertices: [...vertices], edges: [...edges] });
      }

      backtrack();

      // Stop if we have collected enough alternatives
      if (routes.length >= limits.maxRoutes) {
        truncated = stack.length > 0;
        break;
      }

      continue;
    }

    // --- All neighbours of this vertex have been explored — backtrack ---
    if (frame.next >= frame.neighbors.length) {
      backtrack();
      continue;
    }

    // --- Path is already at the edge limit — prune this branch ---
    if (edges.length >= limits.maxEdges) {
      truncated = true;
      backtrack();
      continue;
    }

    // --- Global expansion budget exhausted — stop entirely ---
    if (expansions >= limits.maxExpansions) {
      truncated = true;
      break;
    }

    // --- Advance to the next neighbour ---
    const next = frame.neighbors[frame.next++];
    requireVertex(ids, next.vertex);
    expansions++;

    // Skip vertices already on the current path (simple-path constraint)
    if (seen.has(next.vertex)) continue;

    // Push the neighbour onto the DFS stack and continue from there
    seen.add(next.vertex);
    vertices.push(next.vertex);
    edges.push(next.edge);
    stack.push({ vertex: next.vertex, next: 0, neighbors: graph.getNeighbors(next.vertex) });
  }

  return { routes, expansions, truncated, limits: { ...limits } };
}
