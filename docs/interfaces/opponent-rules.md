# Opponent rules

Implements Project.pdf sections 4.3–4.4. Existing tank capacity, purchase amount, stop duration, difficulty fuel multiplier, nitro rules and race deadline are unchanged.

| Opponent | Normal route | Closure response | Refuelling |
| --- | --- | --- | --- |
| Fixed main route | Circuit-authored loop; otherwise a Balanced loop through ordered checkpoints on non-shortcut roads, stored before the race | Fixed baseline detour around the blocked main edge, followed by common recovery if unavailable | First active station on the chosen route reached below 25% fuel |
| Shortcut | First available, fuel-legal shortcut opportunity along the leg; subsequent opportunities are checked too | Stored main route, including a fixed rejoin when already off the main road; common recovery if unavailable | First active station on the chosen route reached below 25% fuel |
| Shortest distance | Distance-only Dijkstra to each next checkpoint | Recompute on the live graph | Nearest reachable active station on that ordered route, below 25% fuel |

The shortcut and fixed-route opponents share the same stored main loop. Main-road detours are computed using a snapshot of the initial non-shortcut road graph with the affected main road excluded. Rejoin paths are computed on that same snapshot. These deterministic paths are cached, and every traversal is validated against current closures. Later cost changes do not silently replace a fixed detour. Shortcut candidates must be open, simple and fuel-feasible; a closed shortcut does not invoke an unrelated Speed route as the normal fallback. This is checked with a fixture where Speed actively prefers a different road from the stored main road.

Refuelling is based on route order, not on whichever station happens to be closest outside that route. Since edge distances are non-negative, the first reachable station along a distance-minimal route has the minimum remaining route distance among eligible stations ahead. Availability, required checkpoint order and actual fuel reachability are respected. An inactive station is skipped; at exactly 25 units no purchase occurs. The common 1e-8 fuel tolerance suppresses floating-point drift at that boundary in prediction, fuel certificates and live physics.

Each opponent leg ends at the requested checkpoint rather than returning a station-only path that could break route concatenation. Its `refuelling` forecast records station IDs, path positions, route distance, arrival fuel, purchase amounts, final fuel and feasibility. `RaceEngine` starts with the car's actual fuel and carries projected fuel and legal purchases through future legs; it does not pass a fictitious full tank to each call.

Live station service is identical for humans and opponents: only at the current fuel-station vertex, only while active, only below the threshold, at most 40 units, capped by tank capacity, and a full two-second stop for a positive purchase. The first qualifying station is serviced immediately on arrival. A car waiting at a station can also buy fuel if the station reactivates. Replanning follows the stop using the updated fuel.

## Common recovery

If ordinary strategy planning cannot produce a complete fuel-feasible race plan, every racer uses the existing deterministic fuel-state planner with the remaining ordered waypoints. It uses that racer's cost objective and stored-main-road preference where applicable; eligibility, capacity and stop rules remain identical. This documented recovery can use a service detour outside the ordinary route. It is not the ordinary low-fuel station-selection rule.

If remaining ordered waypoints cannot be reached ahead but can be reached from an earlier junction, physically retreat along the recorded incoming roads and replan there. This emergency return can reverse a previously entered one-way road and consumes fuel; it preserves checkpoint order and map position. If no earlier junction has an escape, wait at the current vertex; elapsed time continues toward the shared 600-second deadline. Reopening events trigger a new plan. Reachability checks include later checkpoints, so a future closure is not incorrectly labelled fuel exhaustion. If all remaining waypoint legs are reachable but no complete fuel-feasible plan is possible, mark DNF. When an occupied edge closes and an escape exists behind, brake before the barrier, pause at a standstill, then turn around and return to its entrance. Barrier placement and the stop position share the same core coordinates. If no escape exists behind, complete the occupied edge to seek a route ahead. Blocked roads are never newly entered for forward travel; emergency retreat uses only the current road or recorded incoming roads. All rules, fixed baseline paths and event state reset deterministically on restart.

## Verification

`tests/unit/opponent-rules.test.ts` covers shortcut fallback/reopening, faster alternatives that must not replace the main fallback, interior shortcut opportunities, off-route station rejection, inactive stations, exact fuel thresholds, unreachable stations and fixed detour validation.

`tests/integration/opponent-rules.test.ts` verifies actual/projected fuel reaches the bots, real purchases and full stop duration, inactive/reactivated stations, junction and mid-edge closures, valid main-road rejoining and the same wait/reopening/DNF policy for every racer. Existing complete-race tests cover two/three laps, all production circuits, generated circuits, events, route continuity, restart and repeated route separation.
