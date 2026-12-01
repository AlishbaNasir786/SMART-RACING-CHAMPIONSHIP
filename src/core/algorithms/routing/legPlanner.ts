// =============================================================================
// Checkpoint Leg Planner — Alishba (Milestone 3)
// =============================================================================
// Plans a multi-leg championship or quick race route passing through an ordered
// sequence of mandatory checkpoints:
//   source → checkpoint[0] → checkpoint[1] → … → finish
//
// On road closure or rerouting events, `recalculate` plans remaining unvisited legs
// starting from the racer's current location.
//
// Rules (AGENTS.md):
//  - Pure core logic; no UI/DOM/React imports.
//  - Strict checkpoint visit order is preserved.
//  - Returns one RouteResult per leg (or null if any leg is unreachable).
// =============================================================================

import { dijkstra } from './dijkstra';
import type { TrackGraph } from '../../graph/TrackGraph';
import type { ActiveEffect } from '../../graph/TrackGraph';
import type { CostPreset, RouteResult } from '../../types';

export interface RacerPlanState {
  /** Vertex the racer is currently located at or approaching. */
  currentVertex:  number;
  /** Next mandatory checkpoint order number to visit (1-based). */
  nextCheckpoint: number;
}

/**
 * Plan a complete multi-leg route:
 *   source → checkpoint[0] → checkpoint[1] → … → finish
 *
 * @param graph       - Live TrackGraph instance.
 * @param source      - Start vertex ID.
 * @param checkpoints - Ordered checkpoint vertex IDs.
 * @param finish      - Finish line vertex ID.
 * @param preset      - Cost preset (Balanced, Speed, Economy, Safety).
 * @param effects     - Active in-game effects (hazards, weather, speed limits).
 * @returns Array of RouteResult per leg; subsequent legs are null if any leg fails.
 */
export function planRoute(
  graph:       TrackGraph,
  source:      number,
  checkpoints: readonly number[],
  finish:      number,
  preset:      CostPreset,
  effects:     readonly ActiveEffect[] = [],
): (RouteResult | null)[] {

  const waypoints = [...checkpoints, finish];
  const legs: (RouteResult | null)[] = [];
  let current = source;

  // Plan each leg sequentially from waypoint to waypoint
  for (const wp of waypoints) {
    const result = dijkstra(graph, current, wp, preset, effects);
    legs.push(result);

    if (result) {
      current = wp;
    } else {
      // If any intermediate checkpoint is unreachable, fill remaining legs with null
      for (let i = legs.length; i < waypoints.length; i++) {
        legs.push(null);
      }
      return legs;
    }
  }

  return legs;
}

/**
 * Recalculate remaining legs after a road closure or unexpected racer reroute.
 *
 * @param graph                - Live TrackGraph instance with updated edge statuses.
 * @param state                - Current racer position and next target checkpoint.
 * @param remainingCheckpoints - Unvisited checkpoints in mandatory order.
 * @param finish               - Finish vertex ID.
 * @param preset               - Active cost profile.
 * @param effects              - Active race effects.
 * @returns Updated route legs from racer position forward.
 */
export function recalculate(
  graph:                TrackGraph,
  state:                RacerPlanState,
  remainingCheckpoints: readonly number[],
  finish:               number,
  preset:               CostPreset,
  effects:              readonly ActiveEffect[] = [],
): (RouteResult | null)[] {

  return planRoute(graph, state.currentVertex, remainingCheckpoints, finish, preset, effects);
}
