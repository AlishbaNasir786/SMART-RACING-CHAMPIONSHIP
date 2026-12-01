"""The four race strategies call the same routing functions as Algorithm Lab."""

from .common import Recorder
from .graph import Graph
from .journey import forecast_fuel
from .routing import shortest_path, route_metrics


DISTANCE_WEIGHTS = {"distance": 1, "time": 0, "fuel": 0, "difficulty": 0, "obstacle": 0}


def find_route(graph, source, target, preset="Balanced", astar=False):
    return shortest_path(graph, source, target, preset, [], Recorder(), astar)


def route_from_edges(graph, source, edge_ids):
    path = [source]
    for edge_id in edge_ids:
        edge = graph.edges.get(edge_id)
        if not edge or edge["status"] == "Blocked" or edge["from"] != path[-1]:
            return None
        path.append(edge["to"])
    # Reuse the normal route metrics rather than maintaining a second formula.
    return route_metrics(graph, path, list(edge_ids))


class Opponents:
    def __init__(self, graph, start, checkpoints, main_route=None):
        self.main = list(main_route or [start])
        if main_route is None:
            ordinary = Graph(
                list(graph.vertices.values()),
                [edge for edge in graph.original_edges if not edge["isShortcut"]],
            )
            current = start
            for goal in checkpoints + [start]:
                route = find_route(ordinary, current, goal)
                if not route:
                    self.main = []
                    break
                self.main.extend(route["path"][1:])
                current = goal

        pairs = set(zip(self.main, self.main[1:]))
        baseline_edges = [
            edge
            for edge in graph.original_edges
            if not edge["isShortcut"]
            or (edge["from"], edge["to"]) in pairs
            or (not edge["directed"] and (edge["to"], edge["from"]) in pairs)
        ]
        self.baseline = Graph(list(graph.vertices.values()), baseline_edges)
        self.detours = {}
        self.rejoins = {}

    def fixed_route(self, graph, source, target):
        if source == target:
            return route_from_edges(graph, source, [])
        start = self.main.index(source) if source in self.main else -1
        end = (
            next(
                (
                    index
                    for index in range(start + 1, len(self.main))
                    if self.main[index] == target
                ),
                -1,
            )
            if start >= 0
            else -1
        )
        edge_ids = []
        if start >= 0 and end > start:
            for index in range(start, end):
                edge = next(
                    (
                        edge
                        for edge in self.baseline.adjacency[self.main[index]]
                        if edge["to"] == self.main[index + 1]
                    ),
                    None,
                )
                if edge is None:
                    return None
                if graph.edges[edge["id"]]["status"] != "Blocked":
                    edge_ids.append(edge["id"])
                    continue
                if edge["id"] not in self.detours:
                    candidate = Graph(
                        list(self.baseline.vertices.values()),
                        self.baseline.original_edges,
                        [edge["id"].removesuffix("~rev")],
                    )
                    detour = find_route(candidate, edge["from"], edge["to"])
                    self.detours[edge["id"]] = detour["edgeIds"] if detour else None
                detour = self.detours[edge["id"]]
                if detour is None:
                    return None
                edge_ids.extend(detour)
        else:
            key = (source, target)
            if key not in self.rejoins:
                route = find_route(self.baseline, source, target)
                self.rejoins[key] = route["edgeIds"] if route else None
            if self.rejoins[key] is None:
                return None
            edge_ids = self.rejoins[key]
        return route_from_edges(graph, source, edge_ids)

    def shortcut_route(self, graph, source, target, fuel):
        def choose(vertex, prefix):
            best = None
            for edge in graph.neighbors(vertex):
                if not edge["isShortcut"] or edge["status"] != "Open":
                    continue
                onward = find_route(graph, edge["to"], target, "Speed")
                if onward is None:
                    continue
                candidate = route_from_edges(
                    graph, source, prefix + [edge["id"]] + onward["edgeIds"]
                )
                if (
                    candidate
                    and len(set(candidate["path"])) == len(candidate["path"])
                    and forecast_fuel(
                        graph, candidate["path"], candidate["edgeIds"], fuel
                    )
                    is not None
                ):
                    if best is None or candidate["time"] < best["time"]:
                        best = candidate
            return best

        route = self.fixed_route(graph, source, target) or choose(source, [])
        index = 0
        while route and index < len(route["edgeIds"]):
            edge = graph.edges[route["edgeIds"][index]]
            if not (edge["isShortcut"] and edge["status"] == "Open"):
                route = choose(route["path"][index], route["edgeIds"][:index]) or route
            index += 1
        return route

    def plan(self, graph, definition, source, target, fuel, preset):
        strategy = definition.get(
            "strategy", "player" if definition["isHuman"] else "main-route"
        )
        if strategy == "player":
            return find_route(graph, source, target, preset, astar=True)
        if strategy == "shortest-distance":
            return find_route(graph, source, target, DISTANCE_WEIGHTS)
        if strategy == "shortcut":
            return self.shortcut_route(graph, source, target, fuel)
        return self.fixed_route(graph, source, target)


def race_waypoints(graph, start, checkpoints, laps, services):
    lap = checkpoints + [start]
    buckets = [[] for _goal in lap]
    for service in dict.fromkeys(services):
        best = float("inf")
        insertion = None
        for index, goal in enumerate(lap):
            source = start if index == 0 else lap[index - 1]
            first = find_route(graph, source, service)
            second = find_route(graph, service, goal)
            direct = find_route(graph, source, goal)
            if first and second and direct:
                detour = first["distance"] + second["distance"] - direct["distance"]
                if detour < best:
                    best = detour
                    insertion = index
        if insertion is None:
            raise ValueError(f"Selected service {service} is unreachable.")
        buckets[insertion].append(service)
    first_lap = []
    for bucket, goal in zip(buckets, lap):
        first_lap.extend(bucket + [goal])
    return first_lap + lap * (laps - 1)
