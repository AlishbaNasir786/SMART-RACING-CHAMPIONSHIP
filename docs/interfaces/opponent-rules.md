# Deterministic Python opponents

Authoritative strategy code is `python/racing/opponents.py`; movement/recovery is in `engine.py`. All racers obey checkpoint order, graph direction, tank/nitro capacity and the same documented physical recovery rules.

| Opponent | Route policy | Fuel policy |
|---|---|---|
| Main Apex | Stored main loop, fixed baseline detour/rejoin after closure | First eligible active station below 25% |
| Shortcut Phantom | Open fuel-legal designated shortcuts along the leg, otherwise main-loop fallback | First eligible active station below 25% |
| Metric Shadow | Dijkstra with distance-only weights to the next checkpoint | Nearest eligible station on its ordered route below 25% |

If an ordinary complete plan is fuel-infeasible, the shared fuel-state search finds a legal service/recovery plan with the strategy's documented preference. Occupied-road closures brake to a safe gap and permit a logged emergency turnback/replan; normal racing remains directed. A legal route is replanned at a vertex. When no route is temporarily available, the car waits, and the clock continues. No permitted physical fuel/recovery plan means DNF. The common 600-second limit ends any remaining wait; DNF receives no points.

A fixed setup, road-event seed/sequence and control sequence produce deterministic behavior. Application preparation uses seed 42 by default; direct requests may specify another uint32 seed. Player fueling is a manual choice at every available station and is not restricted to the opponents' 25% trigger.

Route updates are encounter-driven: a track broadcast does not invalidate an active plan. Cars keep their committed path through intermediate junctions until the next road is blocked, or they physically meet a barrier on their occupied road and return safely. Waiting cars retry when availability changes. Cost changes and distant reopened roads do not trigger opportunistic reroutes. Map overlays show only the next mandatory checkpoint leg; detour evidence ends at the first rejoin with the committed path.
