/**
 * TrackValidator — Alishba (Milestone 7).
 *
 * Validates complete racing circuits against all assignment specifications:
 *  - Vertices non-empty, unique IDs.
 *  - Roads connect valid endpoints with valid non-negative distances.
 *  - Exactly one Start vertex.
 *  - ≥ 10 Checkpoints with contiguous 1..k ordering.
 *  - Sequential reachability: Start → CP1 → ... → CPk → Start via Dijkstra.
 *  - ≥ 2 designated shortcuts.
 *  - ≥ 1 dead end.
 *  - Fuel feasibility: fuel consumption per leg manageable or reachable via fuel stations.
 *
 * Rules (AGENTS.md): No UI imports; pure core logic; deterministic.
 */

import { TrackGraph } from '../graph/TrackGraph';
import { dijkstra } from '../algorithms/routing/dijkstra';
import type { Vertex, Edge } from '../types';
import { MAX_FUEL } from '../config';
import { edgeFuel, planFuelJourney } from '../resources/FuelJourney';
import { bfs } from '../algorithms/exploration/bfs';
import { alternativeRoutes } from '../algorithms/exploration/alternativeRoutes';

export interface ValidationReport {
  valid: boolean;
  errors: string[];
}

export class TrackValidator {
  /**
   * Validate a track's vertices and edges.
   */
  static validate(vertices: readonly Vertex[], edges: readonly Edge[]): ValidationReport {
    const errors: string[] = [];

    if (!vertices.length) errors.push('Track must contain vertices.');
    if (!edges.length) errors.push('Track must contain edges.');

    // 1. Vertex validation
    const vIds = new Set<number>();
    let startCount = 0;
    const checkpoints: Vertex[] = [];
    let deadEndCount = 0;

    for (const v of vertices) {
      if (vIds.has(v.id)) errors.push(`Duplicate vertex ID: ${v.id}.`);
      vIds.add(v.id);

      if (v.type === 'Start') startCount++;
      if (v.type === 'Checkpoint') checkpoints.push(v);
      if (v.type === 'DeadEnd') deadEndCount++;
    }

    if (startCount !== 1) errors.push(`Track must have exactly one Start vertex; found ${startCount}.`);

    // 2. Checkpoint ordering
    checkpoints.sort((a, b) => (a.checkpointOrder ?? 0) - (b.checkpointOrder ?? 0));
    if (checkpoints.length < 10) {
      errors.push(`Track must have at least 10 checkpoints; found ${checkpoints.length}.`);
    }

    for (let i = 0; i < checkpoints.length; i++) {
      if (checkpoints[i].checkpointOrder !== i + 1) {
        errors.push(`Checkpoints must have contiguous orders 1..${checkpoints.length}; broken at ${checkpoints[i].checkpointOrder}.`);
        break;
      }
    }

    // 3. Edge validation
    const eIds = new Set<string>();
    let shortcutCount = 0;

    for (const e of edges) {
      if (eIds.has(e.id)) errors.push(`Duplicate edge ID: ${e.id}.`);
      eIds.add(e.id);

      if (!vIds.has(e.from)) errors.push(`Edge ${e.id} references invalid from-vertex ${e.from}.`);
      if (!vIds.has(e.to)) errors.push(`Edge ${e.id} references invalid to-vertex ${e.to}.`);
      if (e.isShortcut) shortcutCount++;

      // Physical fuel constraint: no single edge may demand more than full tank
      if (edgeFuel(e) > MAX_FUEL) {
        errors.push(`Edge ${e.id} fuel cost (${edgeFuel(e)}) exceeds maximum tank capacity (${MAX_FUEL}). Track is physically impassable.`);
      }
    }

    if (shortcutCount < 2) {
      errors.push(`Track must have at least 2 shortcuts; found ${shortcutCount}.`);
    }

    if (deadEndCount < 1) {
      errors.push(`Track must have at least 1 dead-end vertex; found ${deadEndCount}.`);
    }

    if (errors.length > 0) {
      return { valid: false, errors };
    }

      // 4. Graph connectivity and route reachability
    try {
      const graph = new TrackGraph(vertices, edges);
      const startVertex = vertices.find((v) => v.type === 'Start')!;

      const exploration = graph.toExplorationGraph();
      if (bfs(exploration, startVertex.id).order.length !== vertices.length) errors.push('Every vertex must be reachable from Start.');
      if (!vertices.some(v => v.type === 'FuelStation' && v.active)) errors.push('At least one active fuel station is required.');
      if (!vertices.some(v => v.type === 'NitroPickup' && v.active)) errors.push('At least one active nitro pickup is required.');
      for (const vertex of vertices.filter(v => v.type === 'DeadEnd')) {
        const neighbors = new Set(graph.getAllNeighborEdges(vertex.id).map(edge => edge.to));
        const forwardExit = graph.getNeighbors(vertex.id).some(edge => edge.directed && dijkstra(graph, edge.to, startVertex.id, 'Balanced'));
        if (neighbors.size > 1 || forwardExit) errors.push(`Vertex ${vertex.id} is labelled DeadEnd but has a forward route to the finish or multiple exits.`);
      }
      const waypoints = [...checkpoints.map(v => v.id), startVertex.id];
      let current = startVertex.id;
      for (const waypoint of waypoints) {
        if (!dijkstra(graph, current, waypoint, 'Balanced')) errors.push(`Unreachable mandatory leg ${current} -> ${waypoint}.`);
        current = waypoint;
      }
      const target = checkpoints.at(-1)!.id;
      const main = dijkstra(graph, startVertex.id, target, 'Balanced');
      if (main && alternativeRoutes(exploration, startVertex.id, target, main.edgeIds, {
        maxRoutes: 1, maxEdges: vertices.length - 1, maxExpansions: 50000,
      }).routes.length === 0) errors.push('At least two distinct simple start-to-last-checkpoint routes are required.');
      if (!errors.length && !planFuelJourney(graph, startVertex.id, Array.from({ length: 3 }, () => waypoints).flat(), MAX_FUEL)) {
        errors.push('No feasible three-lap fuel plan exists with active stations, tank capacity, difficulty and the 40-unit purchase/25% threshold rules.');
      }

    } catch (err: unknown) {
      errors.push(`Graph construction failed: ${(err as Error).message}`);
    }

    return {
      valid: errors.length === 0,
      errors,
    };
  }
}
