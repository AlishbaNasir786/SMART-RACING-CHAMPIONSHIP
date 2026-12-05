# Route Divide

Additional Quick Race and Algorithm Lab circuit. The three-round championship keeps its existing order. Quick Race initially selects Route Divide with the normal Balanced preset and event settings. This implements the request for visible route separation without changing algorithm weights, racer speeds or resource rules.

The layout starts with a single straight road from Start to checkpoint 1, followed by the existing straight connector to checkpoint 2. All cars share this opening before choosing roads in three branching districts around the lap:

| District | Mandatory leg | Route choices |
| --- | --- | --- |
| North | Start to checkpoint 1 | One shared straight road |
| East | Checkpoint 2 to checkpoint 3 | Outer main road, balanced street, direct technical road, inner shortcut |
| South | Checkpoint 5 to checkpoint 6 | Outer main road, balanced street, direct technical road, inner shortcut |
| West | Checkpoint 8 to checkpoint 9 | Outer main road, balanced street, direct technical road, inner shortcut |

Cars rejoin at mandatory checkpoints and split again in the next district. Short connecting streets carry the other checkpoints, fuel and nitro services. One-way side streets connect main, balanced and technical roads inside each branching district in their authored from-to direction. A one-way service spur ends at a dead end. All roads in every supplied circuit, generated circuit and the driving demo now use directed normal travel; emergency turnback on a previously entered road remains a closure-recovery exception. The map contains 40 vertices and 61 physical edges; there are no overlapping parallel edges between identical endpoints.

Each district has three-edge alternatives with these circuit costs:

| Road | Difficulty | Fuel per edge | Routing base time |
| --- | --- | --- | --- |
| Fixed main | 1 | 4 | distance / 65 |
| Designated shortcut | 2 | 6 | distance / 90 |
| Direct technical | 5 | 2.4 | distance / 30 |
| Balanced street | 1 | 4 | distance / 70 |

Connecting side streets have difficulty 3, fuel cost 1.6 and base time distance / 40. Checkpoint connectors, including the shared starting straight, have difficulty 1, fuel cost 2.0 and base time distance / 70. Distances are Euclidean lengths rounded to two decimals; base times are rounded to three decimals. Fuel costs keep every strategy physically feasible over three laps. These are circuit inputs to the existing normalized cost function. No global weights, engine physics, racer speeds or ranking rules change. Routing base time is a cost attribute, not a guarantee of actual finish time.

With default Balanced settings, A* chooses each district's balanced street. The circuit supplies an explicit vertex `mainRoute` to the fixed-route opponent. The engine validates that this is a legal loop through every checkpoint in order. Shortcut priority chooses the legal shortcut, and distance-only Dijkstra chooses the direct technical road. Existing detour and fuel recovery logic still applies. Other player presets may share an opponent's route, and closures or service selections may change choices. The layout does not force a winner.

Presentation keeps the normal follow-car camera, racing-car sprites, cockpit instruments, scenery and minimap. Route overlays are off initially and can be enabled; Compare routes opens the full map. Car labels, camera options, running order and race-feed prefixes identify the actual strategy: `A* (Balanced)`, `Fixed Route`, `Dijkstra (Shortcuts)` and `Dijkstra (Distance)`. The player label follows the selected preset. There is no car legend or numeric marker system. Algorithm identities remain visible when optional map labels are hidden. The preview fits its actual vertex bounds.

With race events enabled, new races receive a random closure seed outside the core. The engine uses a deterministic LCG so restarting repeats the same closures. The first attempt occurs after 6–10 race seconds; subsequent attempts are 28–40 seconds apart. A selected road reopens after 18–24 seconds. Closures consider all four strategies equally. Cars with fewer targeted closures are considered first, with seeded random tie-breaking. Occupied roads are preferred, followed by upcoming roads after the first closure. A candidate requires enough distance to brake, a detour from the road entrance for occupants, and a fuel-feasible ordered route for every car. This excludes mandatory connectors and reserves fuel for braking, returning and reaching the detour. If no detour is available, the engine retries after two seconds. The starting straight cannot close because no detour exists. Existing event processing invalidates routes. Cars on a closed road brake to a complete stop before turning back when an escape exists behind them; a car trapped farther along a branch retreats through its recorded incoming roads to a junction with a legal detour. Emergency retreat may reverse a one-way road already entered and consumes normal fuel over the actual return distance. Map position remains continuous, retreat reduces race distance, and returning across a checkpoint does not award progress again. If no escape exists behind, an occupied road can still be completed to seek a route ahead; otherwise the car waits for reopening. Restart clears retreat state and history. The race feed reports closures, recalculations and reopenings. Disabling events disables these closures and the surface hazards.

`tests/integration/route-divide.test.ts` checks assignment validation, a shared straight opening for all cars, actual traversal of the distinct district roads by all four cars on all three laps, complete two- and three-lap races with hazards, closure handling, deterministic restart, and invalid main-loop rejection. The JSON in `public/tracks` mirrors `src/data/tracks` for export.

The core supplies each live barrier's exact road fraction to both the race renderer and overview map. Placement accounts for braking distance and a 32-map-unit centre clearance (capped at 40% of short road lengths). Cars decelerate at 45 units/s^2, or more for a late manual closure, hold still for 0.35 seconds, then turn. Rendering keeps crowded sprites on their own side of the barrier, including their noses; it cannot stagger a car through the barrier.

Below the race event feed, Paths taken by each car uses the full panel width. Each car's travelled route is a single horizontal arrow chain; each blockage alternative has its own horizontal line. Long paths scroll horizontally without wrapping. Lap boundaries, interrupted segments and return arrows remain visible inline. Planned routes and blockage metadata are available in a collapsed details section. Each blockage replan retains the blocked roads, original remaining route and replacement plan; alternatives list only roads actually entered after that replan. Planned and travelled routes are labelled separately. These records survive reopening and the feed's 100-message limit, reset on restart, and are copied in state snapshots so views cannot mutate the simulation. Demo/replay sources without these records show an unavailable message rather than inferred history.

Shared fuel stations 33 and 34 split checkpoint connector roads 1?2 and 7?8 without changing their total costs. A Balanced lap consumes approximately 56 units before nitro. The player can buy fuel at any active station with tank space; the 25% threshold is an opponent strategy only. All algorithms and racing now execute in Python.
