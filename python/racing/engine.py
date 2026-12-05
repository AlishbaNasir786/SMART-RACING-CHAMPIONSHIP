"""The live race simulation. React only sends controls and displays snapshots.

Each method handles one task: plan a route, drive a road, stop, or apply an event.
The fixed timestep makes the same setup and controls produce the same race.
"""

from copy import deepcopy
import math
import re

from .common import validate_integer, validate_number, FUEL_CAPACITY, REFUEL_LIMIT, REFUEL_SECONDS
from .graph import Graph
from .journey import below_threshold, edge_fuel, forecast_fuel, fuel_journey
from .opponents import DISTANCE_WEIGHTS, Opponents, find_route, race_waypoints
from .race_events import RaceEvents
from .ranking import merge_sort


FIXED_STEP = 1 / 120
PROFILES = {
    "ferrari-sf24": (89, 13, 0.09),
    "mclaren-mcl38": (85, 16, 0.055),
    "redbull-rb20": (87, 14.5, 0.07),
}
POINTS = [25, 18, 15, 12, 10, 8, 6, 4, 2, 1]


def canonical(edge_id):
    return edge_id.removesuffix("~rev")


class RaceEngine:
    def __init__(self, setup):
        self.setup = deepcopy(setup)
        self.start_id = validate_integer(
            setup["startVertexId"], "startVertexId", -(2**53 - 1)
        )
        self.laps = validate_integer(setup.get("laps", 2), "laps", 1, 3)
        self.initial_fuel = validate_number(
            setup.get("initialFuel", FUEL_CAPACITY), "initialFuel"
        )
        self.initial_nitro = validate_integer(
            setup.get("initialNitro", 3), "initialNitro", 0, 3
        )
        if not isinstance(setup.get("interactiveRefueling", False), bool):
            raise ValueError("interactiveRefueling must be boolean.")
        if not 0 < self.initial_fuel <= FUEL_CAPACITY:
            raise ValueError("Starting fuel must be between zero and 100.")
        if "roadblockSeed" in setup:
            validate_integer(setup["roadblockSeed"], "roadblockSeed", 0, 0xFFFFFFFF)
        self.restart()

    def restart(self):
        self.graph = Graph(self.setup["vertices"], self.setup["edges"])
        if self.start_id not in self.graph.vertices:
            raise ValueError("Start vertex does not exist.")
        self.checkpoints = [
            vertex["id"]
            for vertex in merge_sort(
                [
                    vertex
                    for vertex in self.graph.vertices.values()
                    if vertex["type"] == "Checkpoint"
                ],
                lambda a, b: a["checkpointOrder"] - b["checkpointOrder"],
            )
        ]
        main = self.setup.get("mainRoute")
        if main is not None:
            valid = (
                len(main) >= 2
                and main[0] == self.start_id
                and main[-1] == self.start_id
            )
            valid = (
                valid
                and [vertex for vertex in main if vertex in self.checkpoints]
                == self.checkpoints
            )
            valid = valid and all(
                any(
                    edge["to"] == target
                    for edge in self.graph.adjacency.get(source, [])
                )
                for source, target in zip(main, main[1:])
            )
            if not valid:
                raise ValueError(
                    "Main route must be a connected loop through the ordered checkpoints."
                )
        self.opponents = Opponents(self.graph, self.start_id, self.checkpoints, main)
        self.phase = "ready"
        self.time = -3
        self.accumulator = 0
        self.pending_refuel = None
        self.refuel_decided = set()
        self.feed = []
        self.sequence = 0
        self.results = []
        self.cars = []
        self.definitions = {}
        self.goals = {}
        self.at_vertex = set()
        self.dirty = set()
        self.retreating = set()
        self.history = {}
        self.roadblocks = {}
        self.closure_stops = {}
        self.closure_counts = {}
        self.pending_closures = {}
        self.detour_remaining = {}
        self.random_state = self.setup.get("roadblockSeed", 0)
        self.roadblock_sequence = 0
        self.next_roadblock = (
            6 + self.random_value() * 4 if "roadblockSeed" in self.setup else math.inf
        )
        selected_car = self.setup.get("carId")
        definitions = self.setup.get(
            "racers",
            [
                {
                    "id": 1,
                    "name": "Player",
                    "isHuman": True,
                    "speed": 85,
                    "carId": selected_car,
                },
                {
                    "id": 2,
                    "name": "Main Apex",
                    "isHuman": False,
                    "speed": 88,
                    "strategy": "main-route",
                    "carId": "redbull-rb20" if selected_car else None,
                },
                {
                    "id": 3,
                    "name": "Shortcut Phantom",
                    "isHuman": False,
                    "speed": 83,
                    "strategy": "shortcut",
                    "carId": "mclaren-mcl38" if selected_car else None,
                },
                {
                    "id": 4,
                    "name": "Metric Shadow",
                    "isHuman": False,
                    "speed": 86,
                    "strategy": "shortest-distance",
                    "carId": "ferrari-sf24" if selected_car else None,
                },
            ],
        )
        if not definitions or len(definitions) > 20:
            raise ValueError("A race needs between one and twenty cars.")
        for index, definition in enumerate(definitions):
            racer_id = validate_integer(definition["id"], "racer id", 1)
            validate_number(definition["speed"], "racer speed")
            fuel = validate_number(
                definition.get("fuel", self.initial_fuel), "racer fuel"
            )
            if racer_id in self.definitions or fuel > FUEL_CAPACITY:
                raise ValueError("Duplicate racer ID or invalid fuel.")
            if definition.get("carId") and definition["carId"] not in PROFILES:
                raise ValueError("Unknown car profile.")
            definition = dict(definition)
            definition.setdefault(
                "strategy", "player" if definition["isHuman"] else "main-route"
            )
            self.definitions[racer_id] = definition
            services = (
                self.setup.get("selectedServices", []) if definition["isHuman"] else []
            )
            self.goals[racer_id] = race_waypoints(
                self.graph, self.start_id, self.checkpoints, self.laps, services
            )
            car = {
                "id": racer_id,
                "name": definition["name"],
                "isHuman": definition["isHuman"],
                "position": index + 1,
                "currentVertex": self.start_id,
                "status": "racing",
                "route": [self.start_id],
                "routeEdgeIds": [],
                "routeIndex": 0,
                "edgeId": canonical(self.graph.adjacency[self.start_id][0]["id"])
                if self.graph.adjacency[self.start_id]
                else "",
                "progress": 0,
                "reverse": False,
                "speed": 0,
                "fuel": fuel,
                "fuelCapacity": FUEL_CAPACITY,
                "nitro": self.initial_nitro,
                "nitroCapacity": 3,
                "nitroUntil": -1,
                "completedLaps": 0,
                "checkpoint": 0,
                "distance": 0,
                "finishTime": None,
                "stoppingUntil": 0,
                "braking": False,
                "lapStartTime": 0,
                "fastestLap": None,
                "elapsedTime": 0,
                "routeHistory": [],
                "routeChanges": [],
            }
            self.cars.append(car)
            self.history[racer_id] = []
            self.at_vertex.add(racer_id)
            self.dirty.add(racer_id)
            self.plan_car(car)
        self.events = RaceEvents(self.graph, self.log, self.track_changed)
        for event in self.setup.get("events", []):
            self.events.schedule(event)

    def preset(self, car):
        return self.definitions[car["id"]].get(
            "preset", self.setup.get("preset", "Balanced")
        )

    def start(self):
        if self.phase == "ready":
            self.phase = "countdown"

    def activate_nitro(self):
        car = next((car for car in self.cars if car["isHuman"]), None)
        if (
            not car
            or self.pending_refuel is not None
            or self.phase != "running"
            or car["status"] != "racing"
            or car["stoppingUntil"] > self.time
            or car["nitro"] <= 0
            or car["nitroUntil"] > self.time
        ):
            return
        car["nitro"] -= 1
        car["nitroUntil"] = self.time + 4
        self.log(f'{car["name"]}: Nitro engaged!')

    def log(self, message):
        self.feed.append(
            {
                "id": f"msg-{self.sequence}",
                "time": max(0, self.time),
                "message": message,
            }
        )
        self.sequence += 1
        self.feed = self.feed[-100:]

    def invalidate_routes(self):
        # Broadcasts update the map, not the cars' committed plans. Only cars
        # already waiting for a route need waking when a road/service changes.
        for car in self.cars:
            if car["status"] == "waiting":
                self.dirty.add(car["id"])

    def encounter_blockage(self, car, edge_id):
        """Record an actual blocked exit/occupied road, never a distant alert."""
        pending = self.pending_closures.setdefault(car["id"], {
            "blockedEdges": [],
            "originalEdges": list(car["routeEdgeIds"][car["routeIndex"]:]),
        })
        edge_id = canonical(edge_id)
        if edge_id not in pending["blockedEdges"]:
            pending["blockedEdges"].append(edge_id)

    def track_changed(self, edge_id):
        self.invalidate_routes()
        if edge_id is None:
            return
        if self.graph.edges[edge_id]["status"] == "Blocked":
            self.place_roadblock(edge_id)
            self.log(
                f"Race Control: Road {edge_id} blocked. Cars will respond when they encounter the barrier."
            )
        else:
            self.roadblocks.pop(edge_id, None)

    def block_edge(self, edge_id, blocked=True):
        edge_id = canonical(edge_id)
        self.events.schedule(
            {
                "eventId": f"manual-{self.sequence}",
                "triggerTime": max(0, self.time),
                "effect": {
                    "type": "road-blockage",
                    "edgeId": edge_id,
                    "blocked": blocked,
                },
            }
        )
        self.events.advance(max(0, self.time))

    def can_reach_goals(self, car, graph, source):
        for goal in self.goals[car["id"]]:
            if find_route(graph, source, goal) is None:
                return False
            source = goal
        return True

    def can_retreat(self, car, graph):
        for edge_id, reverse in self.history[car["id"]]:
            edge = self.graph.edges[edge_id]
            if self.can_reach_goals(
                car, graph, edge["to"] if reverse else edge["from"]
            ):
                return True
        return False

    def plan_car(self, car):
        racer_id = car["id"]
        self.dirty.discard(racer_id)
        goals = self.goals[racer_id]
        while goals and goals[0] == car["currentVertex"]:
            goals.pop(0)
        path = [car["currentVertex"]]
        edge_ids = []
        current = car["currentVertex"]
        fuel = car["fuel"]
        ordinary = True
        definition = self.definitions[racer_id]
        for goal in goals:
            route = self.opponents.plan(
                self.graph, definition, current, goal, fuel, self.preset(car)
            )
            next_fuel = (
                forecast_fuel(self.graph, route["path"], route["edgeIds"], fuel,
                              skip_source_refuel=current == car["currentVertex"] and car["id"] in self.refuel_decided)
                if route
                else None
            )
            if next_fuel is None:
                ordinary = False
                break
            fuel = next_fuel
            path.extend(route["path"][1:])
            edge_ids.extend(route["edgeIds"])
            current = goal
        journey = {"path": path, "edgeIds": edge_ids} if ordinary else None
        if journey is None:
            strategy = definition["strategy"]
            preset = (
                DISTANCE_WEIGHTS
                if strategy == "shortest-distance"
                else "Speed"
                if strategy == "shortcut"
                else self.preset(car)
            )
            main_edges = set()
            if strategy in ("main-route", "shortcut"):
                for source, target in zip(self.opponents.main, self.opponents.main[1:]):
                    for edge in self.graph.neighbors(source):
                        if edge["to"] == target:
                            main_edges.add(canonical(edge["id"]))

            def preference(edge):
                if main_edges:
                    return 1 if canonical(edge["id"]) in main_edges else 5
                return 0.5 if strategy == "shortcut" and edge["isShortcut"] else 1

            journey = fuel_journey(
                self.graph, car["currentVertex"], goals, car["fuel"], preset, preference,
                allow_early_refuel=car["isHuman"] and self.setup.get("interactiveRefueling", False),
                initial_purchase_used=car["id"] in self.refuel_decided,
            )

        car["route"] = journey["path"] if journey else [car["currentVertex"]]
        car["routeEdgeIds"] = journey["edgeIds"] if journey else []
        car["routeIndex"] = 0
        if journey and journey["edgeIds"]:
            pending = self.pending_closures.pop(racer_id, None)
            if pending and any(
                self.graph.edges[item]["status"] == "Blocked"
                for item in pending["blockedEdges"]
            ):
                original = pending["originalEdges"]
                old_positions = {}
                for index, edge_id in enumerate(original, start=1):
                    old_positions.setdefault(self.graph.edges[edge_id]["to"], index)
                new_end, old_end = len(journey["edgeIds"]), len(original)
                for index, vertex in enumerate(journey["path"][1:], start=1):
                    if vertex in old_positions:
                        new_end, old_end = index, old_positions[vertex]
                        break
                detour = list(journey["edgeIds"][:new_end])
                car["routeChanges"].append(
                    {
                        "time": max(0, self.time),
                        "lap": car["completedLaps"] + 1,
                        "from": car["currentVertex"],
                        **deepcopy(pending),
                        "alternativeEdges": list(journey["edgeIds"]),
                        "detourEdges": detour,
                        "originalSection": list(original[:old_end]),
                        "rejoinVertex": journey["path"][new_end],
                    }
                )
                self.detour_remaining[racer_id] = detour.copy()
                self.log(f'{car["name"]}: Route recalculated to avoid a blocked road.')
            first = self.graph.edges[journey["edgeIds"][0]]
            car.update(
                edgeId=canonical(first["id"]),
                reverse=first["id"].endswith("~rev"),
                progress=0,
                status="racing",
            )
            car.pop("reason", None)
        elif goals:
            if self.can_reach_goals(car, self.graph, car["currentVertex"]):
                self.dnf(car, "Fuel exhausted.")
            elif self.can_retreat(car, self.graph):
                previous_id, reverse = self.history[racer_id].pop()
                car.update(edgeId=previous_id, reverse=not reverse, progress=0)
                self.begin_retreat(car)
            else:
                car.update(
                    status="waiting",
                    reason="Waiting for a legal route to reopen.",
                    speed=0,
                )

    def step(self, seconds):
        seconds = validate_number(seconds, "seconds")
        if seconds > 600:
            raise ValueError("A race update cannot exceed 600 seconds.")
        if self.phase in ("ready", "finished") or self.pending_refuel is not None:
            return
        self.accumulator += seconds
        while self.accumulator + 1e-10 >= FIXED_STEP and self.phase != "finished":
            self.accumulator = max(0, self.accumulator - FIXED_STEP)
            if self.time < 0:
                self.time = min(0, self.time + FIXED_STEP)
                if self.time > -1e-9:
                    self.time = 0
                    self.phase = "running"
                    self.log("Lights out! Race underway!")
                    self.apply_events()
                    for car in self.cars:
                        if car["id"] in self.dirty and car["id"] in self.at_vertex:
                            self.plan_car(car)
                continue
            remaining = FIXED_STEP
            while remaining > 1e-9:
                self.apply_events()
                next_event = min(self.events.next_time(), self.next_roadblock)
                dt = min(remaining, max(0, next_event - self.time))
                if dt <= 1e-9:
                    self.time = next_event
                    self.apply_events()
                    continue
                for car in self.cars:
                    self.advance_car(car, dt)
                self.time += dt
                remaining -= dt
                self.apply_events()
                if self.pending_refuel is not None:
                    # Discard buffered wall time so answering never fast-forwards.
                    self.accumulator = 0
                    return
            if self.time >= 600:
                for car in self.cars:
                    if car["status"] not in ("finished", "dnf"):
                        self.dnf(car, "Race time limit reached.")
            if all(car["status"] in ("finished", "dnf") for car in self.cars):
                self.phase = "finished"
                self.finalize_results()
                self.log("Race completed! All positions finalized.")

    def advance_car(self, car, dt):
        if car["status"] in ("finished", "dnf"):
            return
        racer_id = car["id"]
        car["elapsedTime"] = self.time + dt
        if car["stoppingUntil"] > self.time:
            car.update(speed=0, braking=False)
            return
        if (
            racer_id not in self.at_vertex
            and racer_id not in self.retreating
            and self.graph.edges[car["edgeId"]]["status"] == "Blocked"
        ):
            self.place_roadblock(car["edgeId"])
            barrier = self.roadblocks[car["edgeId"]]
            ahead = 1 - barrier if car["reverse"] else barrier
            if racer_id in self.closure_stops or ahead >= car["progress"] - 1e-9:
                self.encounter_blockage(car, car["edgeId"])
                self.stop_before_roadblock(car, dt)
                return
        self.closure_stops.pop(racer_id, None)
        if racer_id in self.at_vertex:
            if self.refuel_car(car, self.time):
                return
            if racer_id in self.dirty:
                self.plan_car(car)
            if car["status"] != "racing":
                return
            if racer_id not in self.at_vertex:
                self.advance_car(car, dt)
                return
            edge_ids = car["routeEdgeIds"]
            edge = (
                self.graph.edges.get(edge_ids[car["routeIndex"]])
                if car["routeIndex"] < len(edge_ids)
                else None
            )
            if edge is None or edge["status"] == "Blocked":
                if edge is not None:
                    self.encounter_blockage(car, edge["id"])
                self.plan_car(car)
                edge = (
                    self.graph.edges.get(car["routeEdgeIds"][0])
                    if car["routeEdgeIds"]
                    else None
                )
            if edge is None or car["status"] != "racing":
                return
            if edge["from"] != car["currentVertex"]:
                raise ValueError("Route does not depart from the current junction.")
            if edge_fuel(edge) > car["fuel"] + 1e-8:
                self.dnf(car, "Fuel exhausted.")
                return
            car.update(
                edgeId=canonical(edge["id"]),
                reverse=edge["id"].endswith("~rev"),
                progress=0,
            )
            self.at_vertex.remove(racer_id)
            self.refuel_decided.discard(racer_id)
            self.record_traversal(car, False)

        edge = self.graph.edges[car["edgeId"]]
        boosted = car["nitroUntil"] > self.time
        multiplier = 1.5 if boosted else 1
        definition = self.definitions[racer_id]
        speed, acceleration, penalty = PROFILES.get(
            definition.get("carId"), (definition["speed"], 14, 0.08)
        )
        remaining = edge["distance"] * (1 - car["progress"])
        target = min(
            speed * multiplier / (1 + penalty * (edge["difficulty"] - 1)),
            math.sqrt(400 + 90 * remaining),
            edge.get("speedCap", math.inf),
        )
        car["braking"] = car["speed"] > target + 1
        car["speed"] = max(
            0,
            car["speed"]
            + max(-45 * dt, min(acceleration * multiplier * dt, target - car["speed"])),
        )
        car["speed"] = min(car["speed"], edge.get("speedCap", math.inf))
        travel = min(remaining, car["speed"] * dt) if edge["distance"] else 0
        burn = (
            travel / edge["distance"] * edge_fuel(edge) * (2 if boosted else 1)
            if edge["distance"]
            else edge_fuel(edge)
        )
        if burn > car["fuel"] + 1e-8:
            self.dnf(car, "Fuel exhausted.")
            return
        car["fuel"] = max(0, car["fuel"] - burn)
        car["distance"] += -travel if racer_id in self.retreating else travel
        car["progress"] = (
            min(1, car["progress"] + travel / edge["distance"])
            if edge["distance"]
            else 1
        )
        if car["progress"] < 1 - 1e-9:
            return

        # Arriving backwards must never award a checkpoint or complete a lap.
        car["currentVertex"] = edge["from"] if car["reverse"] else edge["to"]
        self.at_vertex.add(racer_id)
        if car["routeHistory"]:
            car["routeHistory"][-1]["completed"] = True
        if racer_id in self.retreating:
            self.retreating.remove(racer_id)
            self.dirty.add(racer_id)
            self.log(
                f'{car["name"]}: Returned to junction {car["currentVertex"]}; recalculating route.'
            )
            return
        self.history[racer_id].append((car["edgeId"], car["reverse"]))
        goals = self.goals[racer_id]
        while goals and goals[0] == car["currentVertex"]:
            goals.pop(0)
        if (
            car["checkpoint"] < len(self.checkpoints)
            and car["currentVertex"] == self.checkpoints[car["checkpoint"]]
        ):
            car["checkpoint"] += 1
            self.log(f'{car["name"]}: Checkpoint {car["checkpoint"]} reached.')
        if car["currentVertex"] == self.start_id and car["checkpoint"] == len(
            self.checkpoints
        ):
            car["completedLaps"] += 1
            duration = self.time + dt - car["lapStartTime"]
            car["lapStartTime"] = self.time + dt
            car["fastestLap"] = min(
                car["fastestLap"] if car["fastestLap"] is not None else math.inf,
                duration,
            )
            self.log(
                f'{car["name"]}: Lap {car["completedLaps"]} finished in {duration:.2f}s.'
            )
            if car["completedLaps"] >= self.laps:
                car.update(status="finished", speed=0, finishTime=self.time + dt)
                return
            car["checkpoint"] = 0
        self.refuel_car(car, self.time + dt)
        vertex = self.graph.vertices[car["currentVertex"]]
        if (
            vertex["type"] == "NitroPickup"
            and car["nitro"] < 3
            and self.events.collect_nitro(vertex["id"])
        ):
            car["nitro"] += 1
            self.log(f'{car["name"]}: Nitro charge collected!')
        car["routeIndex"] += 1
        if car["routeIndex"] >= len(car["routeEdgeIds"]) and goals:
            self.dirty.add(racer_id)

    def refuel_car(self, car, arrival):
        vertex = self.graph.vertices[car["currentVertex"]]
        if (
            car["status"] in ("finished", "dnf")
            or car["stoppingUntil"] > arrival
            or vertex["type"] != "FuelStation"
            or not vertex.get("active")
        ):
            return False
        if car["isHuman"] and self.setup.get("interactiveRefueling", False):
            if car["id"] in self.refuel_decided:
                return False
            self.pending_refuel = {
                "racerId": car["id"],
                "stationId": car["currentVertex"],
                "fuel": car["fuel"],
                "eligible": car["fuel"] < FUEL_CAPACITY - 1e-8,
                "amount": min(REFUEL_LIMIT, FUEL_CAPACITY - car["fuel"]),
                "stopSeconds": REFUEL_SECONDS,
            }
            return True
        if not below_threshold(car["fuel"]):
            return False
        self.purchase_fuel(car, arrival)
        return True

    def choose_refuel(self, station_id, refuel):
        if not isinstance(refuel, bool):
            raise ValueError("refuel must be boolean.")
        pending = self.pending_refuel
        if pending is None or station_id != pending["stationId"]:
            raise ValueError("No refueling decision is pending at this station.")
        if refuel and not pending["eligible"]:
            raise ValueError("The fuel tank is already full.")
        car = next(car for car in self.cars if car["id"] == pending["racerId"])
        self.refuel_decided.add(car["id"])
        self.pending_refuel = None
        self.accumulator = 0
        if refuel:
            self.purchase_fuel(car, self.time)
        else:
            self.log(f'{car["name"]}: Skipped refueling at station {station_id}.')

    def purchase_fuel(self, car, arrival):
        amount = min(REFUEL_LIMIT, FUEL_CAPACITY - car["fuel"])
        car["fuel"] += amount
        car.update(stoppingUntil=arrival + REFUEL_SECONDS, speed=0, braking=False)
        self.log(f'{car["name"]}: Pit stop refuelling (+{amount:.1f} fuel).')
        return True

    def record_traversal(self, car, retreat):
        edge = self.graph.edges[car["edgeId"]]
        traversal = {
            "edgeId": car["edgeId"],
            "from": edge["to"] if car["reverse"] else edge["from"],
            "to": edge["from"] if car["reverse"] else edge["to"],
            "lap": car["completedLaps"] + 1,
            "time": max(0, self.time),
            "retreat": retreat,
            "completed": False,
            "interrupted": False,
        }
        remaining = self.detour_remaining.get(car["id"], [])
        if not retreat and remaining:
            edge_id = car["edgeId"] + ("~rev" if car["reverse"] else "")
            if edge_id == remaining[0]:
                traversal["detourIndex"] = len(car["routeChanges"]) - 1
                remaining.pop(0)
            else:
                self.detour_remaining.pop(car["id"], None)
        car["routeHistory"].append(traversal)

    def begin_retreat(self, car):
        if car["routeHistory"] and not car["routeHistory"][-1]["completed"]:
            car["routeHistory"][-1]["interrupted"] = True
        self.retreating.add(car["id"])
        self.at_vertex.discard(car["id"])
        self.dirty.add(car["id"])
        car.update(status="racing", speed=0, braking=True)
        car.pop("reason", None)
        self.record_traversal(car, True)
        self.log(
            f'{car["name"]}: Road blocked ahead; turning back to find another path.'
        )

    def roadblock_gap(self, edge):
        return edge["distance"] * min(
            0.4, 32 / max(1, self.graph.distance(edge["from"], edge["to"]))
        )

    def place_roadblock(self, edge_id):
        if edge_id in self.roadblocks:
            return
        edge = self.graph.edges[edge_id]
        occupants = [
            car
            for car in self.cars
            if car["edgeId"] == edge_id
            and car["id"] not in self.at_vertex
            and car["id"] not in self.retreating
            and car["status"] == "racing"
        ]
        lead = max(occupants, key=lambda car: car["progress"], default=None)
        if lead is None or edge["distance"] == 0:
            self.roadblocks[edge_id] = 0.5
            return
        gap = self.roadblock_gap(edge)
        ahead = max(
            car["progress"]
            + (car["speed"] ** 2 / 90 + car["speed"] * FIXED_STEP + gap)
            / edge["distance"]
            for car in occupants
            if car["reverse"] == lead["reverse"]
        )
        progress = min(1, ahead)
        self.roadblocks[edge_id] = 1 - progress if lead["reverse"] else progress

    def stop_before_roadblock(self, car, dt):
        edge = self.graph.edges[car["edgeId"]]
        self.place_roadblock(car["edgeId"])
        stop = self.closure_stops.get(car["id"])
        if stop is None:
            barrier = self.roadblocks[car["edgeId"]]
            ahead = 1 - barrier if car["reverse"] else barrier
            progress = max(
                car["progress"],
                ahead - self.roadblock_gap(edge) / max(1, edge["distance"]),
            )
            distance = (progress - car["progress"]) * edge["distance"]
            stop = {
                "progress": progress,
                "deceleration": max(45, car["speed"] ** 2 / max(0.001, 2 * distance)),
            }
            self.closure_stops[car["id"]] = stop
            self.log(f'{car["name"]}: Braking before the road barrier.')
        car["braking"] = True
        if "turnAt" in stop:
            if self.time + 1e-9 >= stop["turnAt"]:
                car["reverse"] = not car["reverse"]
                car["progress"] = 1 - car["progress"]
                car["currentVertex"] = edge["to"] if car["reverse"] else edge["from"]
                self.closure_stops.pop(car["id"], None)
                self.begin_retreat(car)
            return
        speed = max(0, car["speed"] - stop["deceleration"] * dt)
        travel = min(
            max(0, (stop["progress"] - car["progress"]) * edge["distance"]),
            (car["speed"] + speed) * 0.5 * dt,
        )
        burn = (
            travel
            / edge["distance"]
            * edge_fuel(edge)
            * (2 if car["nitroUntil"] > self.time else 1)
            if edge["distance"]
            else 0
        )
        if burn > car["fuel"] + 1e-8:
            self.dnf(car, "Fuel exhausted.")
            return
        car["fuel"] = max(0, car["fuel"] - burn)
        car["distance"] += travel
        car["progress"] += travel / edge["distance"] if edge["distance"] else 0
        car["speed"] = speed
        if speed < 0.01 or car["progress"] >= stop["progress"] - 1e-9:
            car["speed"] = 0
            stop["turnAt"] = self.time + dt + 0.35

    def random_value(self):
        self.random_state = (self.random_state * 1664525 + 1013904223) & 0xFFFFFFFF
        return self.random_state / 0x100000000

    def apply_events(self):
        if self.time + 1e-9 >= self.next_roadblock:
            self.schedule_random_roadblock()
        self.events.advance(self.time)

    def schedule_random_roadblock(self):
        self.next_roadblock = self.time + 28 + self.random_value() * 12
        active = [car for car in self.cars if car["status"] not in ("finished", "dnf")]
        order = [{"car": car, "tie": self.random_value()} for car in active]
        order = merge_sort(
            order,
            lambda a, b: self.closure_counts.get(a["car"]["id"], 0)
            - self.closure_counts.get(b["car"]["id"], 0)
            or a["tie"] - b["tie"],
        )
        groups = []
        for entry in order:
            car = entry["car"]
            occupied = (
                car["id"] not in self.at_vertex
                and car["id"] not in self.retreating
                and 0.12 <= car["progress"] <= 0.85
            )
            groups.append((car, [car["edgeId"]] if occupied else []))
        if self.roadblock_sequence:
            groups.extend(
                (
                    entry["car"],
                    [
                        canonical(item)
                        for item in entry["car"]["routeEdgeIds"][
                            entry["car"]["routeIndex"] : entry["car"]["routeIndex"] + 7
                        ]
                    ],
                )
                for entry in order
            )
        for targeted, ids in groups:
            candidates = [
                item
                for item in dict.fromkeys(ids)
                if self.graph.edges[item]["status"] == "Open"
            ]
            while candidates:
                edge_id = candidates.pop(
                    math.floor(self.random_value() * len(candidates))
                )
                detour = Graph(
                    list(self.graph.vertices.values()),
                    [
                        edge
                        for edge in self.graph.original_edges
                        if edge["id"] != edge_id
                    ],
                )
                if not all(self.safe_closure(car, detour, edge_id) for car in active):
                    continue
                sequence = self.roadblock_sequence
                self.roadblock_sequence += 1
                self.closure_counts[targeted["id"]] = (
                    self.closure_counts.get(targeted["id"], 0) + 1
                )
                self.log(
                    f'Race Control: Closure on {targeted["name"]}\'s route ({edge_id}).'
                )
                duration = 18 + self.random_value() * 6
                self.events.schedule(
                    {
                        "eventId": f"random-road-block-{sequence}",
                        "triggerTime": self.time,
                        "effect": {
                            "type": "road-blockage",
                            "edgeId": edge_id,
                            "blocked": True,
                        },
                    }
                )
                self.events.schedule(
                    {
                        "eventId": f"random-road-open-{sequence}",
                        "triggerTime": self.time + duration,
                        "effect": {
                            "type": "road-blockage",
                            "edgeId": edge_id,
                            "blocked": False,
                        },
                    }
                )
                return
        self.next_roadblock = self.time + 2

    def safe_closure(self, car, graph, edge_id):
        edge = self.graph.edges[car["edgeId"]]
        at_vertex = car["id"] in self.at_vertex
        occupied = car["edgeId"] == edge_id and not at_vertex
        source = (
            car["currentVertex"]
            if at_vertex or occupied
            else edge["from"]
            if car["reverse"]
            else edge["to"]
        )
        portion = (
            0 if at_vertex else car["progress"] if occupied else 1 - car["progress"]
        )
        braking_distance = car["speed"] ** 2 / 90 + car["speed"] * FIXED_STEP
        braking_portion = (
            2 * braking_distance / edge["distance"]
            if occupied and edge["distance"]
            else 0
        )
        reserve = (
            (portion + braking_portion)
            * edge_fuel(edge)
            * (2 if car["nitroUntil"] > self.time else 1)
        )
        if occupied and (1 - car["progress"]) * edge[
            "distance"
        ] < braking_distance + self.roadblock_gap(edge):
            return False
        remaining_goals = list(self.goals[car["id"]])
        initial_used = car["id"] in self.refuel_decided
        if not occupied:
            upcoming = car["routeEdgeIds"][car["routeIndex"] + (0 if at_vertex else 1):]
            hit = next((i for i, eid in enumerate(upcoming) if canonical(eid) == edge_id), None)
            if hit is not None:
                prefix = upcoming[:hit]
                for eid in prefix:
                    e = self.graph.edges[eid]
                    reserve += edge_fuel(e) * (2 if car["nitroUntil"] > self.time else 1)
                    source = e["to"]
                    while remaining_goals and remaining_goals[0] == source:
                        remaining_goals.pop(0)
                    initial_used = False
                if prefix and not self.can_reach_goals_list(graph, source, remaining_goals):
                    for eid in reversed(prefix):
                        e = self.graph.edges[eid]
                        reserve += edge_fuel(e) * (2 if car["nitroUntil"] > self.time else 1)
                        source = e["from"]
                        if self.can_reach_goals_list(graph, source, remaining_goals):
                            break
        return (
            car["fuel"] >= reserve
            and self.can_reach_goals_list(graph, source, remaining_goals)
            and fuel_journey(
                graph, source, remaining_goals, car["fuel"] - reserve,
                allow_early_refuel=car["isHuman"] and self.setup.get("interactiveRefueling", False),
                initial_purchase_used=initial_used,
            )
            is not None
        )

    def can_reach_goals_list(self, graph, source, goals):
        for goal in goals:
            if find_route(graph, source, goal) is None:
                return False
            source = goal
        return True

    def dnf(self, car, reason):
        car.update(status="dnf", reason=reason, speed=0)
        self.log(f'{car["name"]}: DNF ({reason})')

    def compare_cars(self, left, right):
        if left["status"] == "finished" or right["status"] == "finished":
            if left["status"] != "finished":
                return 1
            if right["status"] != "finished":
                return -1
            return left["finishTime"] - right["finishTime"] or left["id"] - right["id"]
        return (
            right["completedLaps"] - left["completedLaps"]
            or right["checkpoint"] - left["checkpoint"]
            or (
                left["elapsedTime"] - right["elapsedTime"]
                if self.phase == "finished"
                else right["distance"] - left["distance"]
            )
            or left["id"] - right["id"]
        )

    def finalize_results(self):
        ordered = merge_sort(self.cars, self.compare_cars)
        race_id = "race-" + re.sub(r"\s+", "-", self.setup["trackName"].lower())
        self.results = [
            {
                "raceId": race_id,
                "racerId": str(car["id"]),
                "finishPosition": index + 1,
                "finishTime": car["finishTime"],
                "fastestLap": car["fastestLap"],
                "bonusPoints": 0,
                "pointsAwarded": 0
                if car["status"] == "dnf"
                else POINTS[index]
                if index < len(POINTS)
                else 0,
                **({"dnfReason": car["reason"]} if "reason" in car else {}),
            }
            for index, car in enumerate(ordered)
        ]

    def get_state(self):
        for position, car in enumerate(
            merge_sort(self.cars, self.compare_cars), start=1
        ):
            car["position"] = position
        cars = deepcopy(self.cars)
        for car in cars:
            car["strategy"] = self.definitions[car["id"]]["strategy"]
            car["preset"] = self.preset(car)
            # Display the current leg, not the union of roads in every later lap.
            car["upcomingEdgeIds"] = []
            if car["status"] not in ("finished", "dnf") and car["id"] not in self.retreating:
                target = self.checkpoints[car["checkpoint"]] if car["checkpoint"] < len(self.checkpoints) else self.start_id
                for edge_id in car["routeEdgeIds"][car["routeIndex"]:]:
                    car["upcomingEdgeIds"].append(edge_id)
                    if self.graph.edges[edge_id]["to"] == target:
                        break
        human = next((car for car in cars if car["isHuman"]), None)
        return {
            "phase": self.phase,
            "pendingRefuel": deepcopy(self.pending_refuel),
            "clock": max(0, self.time),
            "countdown": max(1, math.ceil(-self.time - 1e-8))
            if self.phase == "countdown"
            else None,
            "totalLaps": self.laps,
            "checkpointCount": len(self.checkpoints),
            "cars": cars,
            "events": deepcopy(self.feed),
            "routeEdges": [canonical(item) for item in human["routeEdgeIds"]]
            if human
            else [],
            "roadblocks": [
                {"edgeId": key, "progress": value}
                for key, value in self.roadblocks.items()
            ],
            "vertices": deepcopy(list(self.graph.vertices.values())),
            "edges": deepcopy(self.graph.original_edges),
        }
