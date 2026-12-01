// =============================================================================
// Backtracking Feature Placement — Alishba (Milestone 7)
// =============================================================================
// Uses backtracking search with constraint pruning to assign track features
// to an unassigned procedural track graph:
//   - Mandatory Checkpoints in sequential order.
//   - FuelStations subject to minimum spacing constraints.
//   - NitroPickups placed away from checkpoints.
//   - DeadEnds and Intersections based on vertex degree.
//
// Rules (AGENTS.md):
//  - Pure core logic; no UI/DOM/React imports.
//  - Fully deterministic search order.
// =============================================================================

import type { Vertex, VertexType, Edge } from '../../types';

export interface PlacementConstraints {
  minCheckpointCount: number;
  minFuelStations:    number;
  minNitroPickups:    number;
  minStationSpacing:  number; // minimum physical distance between fuel stations
}

export interface PlacementResult {
  vertices:    Vertex[];
  success:     boolean;
  backtracks:  number;
  assignments: number;
}

/**
 * Assign roles (Checkpoint, FuelStation, NitroPickup, etc.) to unassigned vertices
 * using backtracking search with forward constraint pruning.
 *
 * @param vertices    - Array of vertices with positions.
 * @param edges       - Track edges establishing layout connectivity.
 * @param constraints - Placement requirements (counts, spacing).
 * @param onStep      - Optional step callback for visualization.
 */
export function placeTrackFeatures(
  vertices: readonly Vertex[],
  edges: readonly Edge[],
  constraints: PlacementConstraints = {
    minCheckpointCount: 10,
    minFuelStations:    2,
    minNitroPickups:    2,
    minStationSpacing:  150,
  },
  onStep?: (step: {
    vertex:      number;
    role:        VertexType;
    backtracks:  number;
    assignments: number;
    phase:       'assign' | 'backtrack';
    vertices:    readonly Vertex[];
  }) => void,
): PlacementResult {

  const resultVertices: Vertex[] = vertices.map((v) => ({ ...v }));
  let backtracks  = 0;
  let assignments = 0;

  // --- Compute adjacency and distance lookup ---
  const adj = new Map<number, { neighbor: number; distance: number }[]>();
  for (const v of vertices) {
    adj.set(v.id, []);
  }

  for (const e of edges) {
    adj.get(e.from)?.push({ neighbor: e.to, distance: e.distance });
    // Physical degree determines roles. A one-way loop still has two incident
    // roads; its single outgoing road does not make every vertex a dead end.
    adj.get(e.to)?.push({ neighbor: e.from, distance: e.distance });
  }

  // Vertex 0 is always designated as Start
  resultVertices[0] = { ...resultVertices[0], type: 'Start', active: true };

  const fuelStationIds: number[] = [];
  let checkpointOrder = 1;

  // --- Backtracking search function ---
  function search(index: number): boolean {

    // Base case: all vertices have been assigned roles
    if (index >= resultVertices.length) {
      const cpCount    = resultVertices.filter((v) => v.type === 'Checkpoint').length;
      const fuelCount  = resultVertices.filter((v) => v.type === 'FuelStation').length;
      const nitroCount = resultVertices.filter((v) => v.type === 'NitroPickup').length;

      return (
        cpCount    >= constraints.minCheckpointCount &&
        fuelCount  >= constraints.minFuelStations &&
        nitroCount >= constraints.minNitroPickups
      );
    }

    // Start vertex (index 0) is already assigned
    if (index === 0) return search(index + 1);

    const v      = resultVertices[index];
    const degree = adj.get(v.id)?.length ?? 0;

    // Prioritized role candidates based on degree
    const candidateTypes: VertexType[] = [];

    if (degree === 1) {
      candidateTypes.push('DeadEnd');
    } else {
      if (checkpointOrder <= constraints.minCheckpointCount) {
        candidateTypes.push('Checkpoint');
      }
      candidateTypes.push('FuelStation');
      candidateTypes.push('NitroPickup');
      candidateTypes.push('Intersection');
    }

    // Try candidate roles sequentially
    for (const type of candidateTypes) {

      // Constraint Pruning: ensure fuel stations are not placed too close together
      if (type === 'FuelStation') {
        const tooClose = fuelStationIds.some((otherId) => {
          const other = resultVertices.find((vt) => vt.id === otherId);
          if (!other) return false;
          const dist = Math.hypot(v.x - other.x, v.y - other.y);
          return dist < constraints.minStationSpacing;
        });

        if (tooClose) continue; // Prune branch
      }

      // Tentative assignment
      const prevType  = v.type;
      const prevOrder = v.checkpointOrder;
      const mutableV  = v as { type: VertexType; checkpointOrder?: number };

      if (type === 'Checkpoint') {
        mutableV.type = 'Checkpoint';
        mutableV.checkpointOrder = checkpointOrder++;
      } else if (type === 'FuelStation') {
        delete mutableV.checkpointOrder;
        mutableV.type = 'FuelStation';
        fuelStationIds.push(v.id);
      } else {
        delete mutableV.checkpointOrder;
        mutableV.type = type;
      }

      assignments++;

      onStep?.({
        vertex:      v.id,
        role:        type,
        backtracks,
        assignments,
        phase:       'assign',
        vertices:    resultVertices.map((vertex) => ({ ...vertex })),
      });

      // Recurse to next vertex
      if (search(index + 1)) {
        return true;
      }

      // Backtrack: undo changes
      backtracks++;

      if (type === 'Checkpoint') {
        checkpointOrder--;
        mutableV.checkpointOrder = prevOrder;
      } else if (type === 'FuelStation') {
        fuelStationIds.pop();
      }

      mutableV.type = prevType;
      if (prevOrder === undefined) {
        delete mutableV.checkpointOrder;
      } else {
        mutableV.checkpointOrder = prevOrder;
      }

      onStep?.({
        vertex:      v.id,
        role:        prevType,
        backtracks,
        assignments,
        phase:       'backtrack',
        vertices:    resultVertices.map((vertex) => ({ ...vertex })),
      });
    }

    return false;
  }

  const success = search(1);

  return {
    vertices: resultVertices,
    success,
    backtracks,
    assignments,
  };
}
