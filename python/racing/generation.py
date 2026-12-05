"""Prim's road backbone and backtracking placement of circuit features."""

from copy import deepcopy
import math

from .common import compare_values, validate_integer, validate_number
from .graph import Graph
from .structures import MinHeap


DEFAULT_CONSTRAINTS = {
    "minCheckpointCount": 10,
    "minFuelStations": 2,
    "minNitroPickups": 2,
    "minStationSpacing": 150,
    "minObstacleCount": 0,
    "minObstacleSpacing": 80,
}

ROLE_REQUIREMENTS = {
    "Checkpoint": "minCheckpointCount",
    "FuelStation": "minFuelStations",
    "NitroPickup": "minNitroPickups",
}


def compare_mst_entries(left, right):
    comparison = compare_values(left["weight"], right["weight"])
    if comparison != 0:
        return comparison

    return compare_values(left["sequence"], right["sequence"])


def mst(request, recorder):
    """Grow one tree by repeatedly taking the shortest edge to a new vertex."""
    graph = Graph(request.get("vertices"), request.get("edges"))
    if len(graph.vertices) < 2:
        return {"mstEdges": [], "totalWeight": 0}

    # MST candidates are undirected, regardless of their original road direction.
    adjacency = {vertex_id: [] for vertex_id in graph.vertices}
    for edge in graph.original_edges:
        adjacency[edge["from"]].append(edge)
        reverse_edge = dict(edge)
        reverse_edge["id"] = edge["id"] + "~rev"
        reverse_edge["from"] = edge["to"]
        reverse_edge["to"] = edge["from"]
        adjacency[edge["to"]].append(reverse_edge)

    heap = MinHeap(recorder, compare_mst_entries)
    visited = set()
    chosen_edges = []
    total_weight = 0
    sequence = 0

    def add_vertex(vertex_id):
        nonlocal sequence
        visited.add(vertex_id)
        recorder.count("expandedVertices")

        for edge in adjacency[vertex_id]:
            if edge["to"] in visited:
                continue

            heap.push(
                {
                    "weight": edge["distance"],
                    "sequence": sequence,
                    "edge": edge,
                }
            )
            sequence += 1
            recorder.count("relaxedEdges")

    first_vertex = next(iter(graph.vertices))
    add_vertex(first_vertex)

    while heap and len(visited) < len(graph.vertices):
        edge = heap.pop()["edge"]
        destination = edge["to"]
        if destination in visited:
            continue

        chosen_edges.append(dict(edge))
        total_weight += edge["distance"]
        add_vertex(destination)
        recorder.record_step(
            "choose",
            vertex=destination,
            edge=edge["id"],
            edgeIds=[chosen["id"] for chosen in chosen_edges],
        )

    if len(visited) != len(graph.vertices):
        raise ValueError("MST candidate graph must be connected.")

    return {"mstEdges": chosen_edges, "totalWeight": total_weight}


def read_constraints(request):
    supplied = request.get("constraints", {})
    if not isinstance(supplied, dict):
        raise ValueError("Placement constraints must be an object.")
    if set(supplied) - set(DEFAULT_CONSTRAINTS):
        raise ValueError("Unknown placement constraints.")

    constraints = dict(DEFAULT_CONSTRAINTS)
    constraints.update(supplied)

    for name in ROLE_REQUIREMENTS.values():
        constraints[name] = validate_integer(constraints[name], name, 0, 50)

    validate_number(constraints["minStationSpacing"], "minStationSpacing")
    validate_integer(constraints['minObstacleCount'], 'minObstacleCount', 0, 10)
    validate_number(constraints['minObstacleSpacing'], 'minObstacleSpacing')
    return constraints


def placement(request, recorder):
    """Try a role, search the next vertex, and undo the role if that branch fails."""
    graph = Graph(request.get("vertices"), request.get("edges"))
    vertices = deepcopy(list(graph.vertices.values()))
    if not vertices or len(vertices) > 50:
        raise ValueError("Placement requires 1 to 50 vertices.")

    constraints = read_constraints(request)
    assignment_limit = validate_integer(
        request.get("maxAssignments", 50000), "maxAssignments", 1, 100000
    )
    vertices[0]["type"] = "Start"
    vertices[0]["active"] = True
    vertices[0].pop("checkpointOrder", None)
    station_ids = []
    obstacle_edges = []
    next_checkpoint_order = 1
    # Role placement uses incident roads; routing still respects their directions.
    degree = dict.fromkeys(graph.vertices, 0)
    for edge in graph.original_edges:
        degree[edge["from"]] += 1
        degree[edge["to"]] += 1

    def requirements_met():
        for role, setting in ROLE_REQUIREMENTS.items():
            count = sum(vertex["type"] == role for vertex in vertices)
            if count < constraints[setting]:
                return False
        return True

    def station_too_close(vertex):
        for other in vertices:
            if other["id"] not in station_ids:
                continue

            distance = math.hypot(vertex["x"] - other["x"], vertex["y"] - other["y"])
            if distance < constraints["minStationSpacing"]:
                return True
        return False

    def search(index):
        nonlocal next_checkpoint_order
        if index == len(vertices):
            return requirements_met() and place_obstacles(0)

        vertex = vertices[index]
        if degree[vertex["id"]] == 1:
            roles = ["DeadEnd"]
        else:
            roles = []
            if next_checkpoint_order <= constraints["minCheckpointCount"]:
                roles.append("Checkpoint")
            roles.extend(["FuelStation", "NitroPickup", "Intersection"])

        for role in roles:
            if role == "FuelStation" and station_too_close(vertex):
                recorder.count("pruned")
                continue

            if recorder.counters["assignments"] >= assignment_limit:
                raise ValueError(
                    "Placement exceeded maxAssignments; reduce the input or constraints."
                )

            # Save the complete previous state so backtracking restores it exactly.
            previous = dict(vertex)
            vertex["type"] = role
            vertex.pop("checkpointOrder", None)

            if role == "Checkpoint":
                vertex["checkpointOrder"] = next_checkpoint_order
                next_checkpoint_order += 1
            if role == "FuelStation":
                station_ids.append(vertex["id"])

            recorder.count("assignments")
            recorder.record_step("choose", vertex=vertex["id"], role=role,vertices=deepcopy(vertices) if recorder.enabled else [])
            if search(index + 1):
                return True

            # This choice failed. Undo it before trying the next role.
            if role == "Checkpoint":
                next_checkpoint_order -= 1
            if role == "FuelStation":
                station_ids.pop()

            vertex.clear()
            vertex.update(previous)
            recorder.count("backtracks")
            recorder.record_step("reject", vertex=vertex["id"],vertices=deepcopy(vertices) if recorder.enabled else [])

        return False

    def place_obstacles(index):
        if len(obstacle_edges) >= constraints['minObstacleCount']:
            return True
        if len(graph.original_edges) - index < constraints['minObstacleCount'] - len(obstacle_edges):
            recorder.count('pruned')
            return False
        for candidate in range(index, len(graph.original_edges)):
            edge = graph.original_edges[candidate]
            midpoint = tuple((graph.vertices[edge['from']][axis] + graph.vertices[edge['to']][axis]) / 2 for axis in ('x','y'))
            if any(math.dist(midpoint, chosen[1]) < constraints['minObstacleSpacing'] for chosen in obstacle_edges):
                recorder.count('pruned')
                continue
            # Never choose a bridge: removing this road must preserve all
            # reachability from Start. This is conservative for later hazards.
            seen, pending = {vertices[0]['id']}, [vertices[0]['id']]
            while pending:
                vertex = pending.pop()
                for neighbor in graph.neighbors(vertex):
                    if neighbor['id'].removesuffix('~rev') == edge['id'] or neighbor['to'] in seen:
                        continue
                    seen.add(neighbor['to']); pending.append(neighbor['to'])
            if len(seen) != len(vertices):
                recorder.count('pruned')
                continue
            if recorder.counters['assignments'] >= assignment_limit:
                raise ValueError('Placement exceeded maxAssignments.')
            obstacle_edges.append((edge['id'], midpoint))
            recorder.count('assignments')
            recorder.record_step('choose', edge=edge['id'], role='Obstacle')
            if place_obstacles(candidate + 1):
                return True
            obstacle_edges.pop(); recorder.count('backtracks')
            recorder.record_step('reject', edge=edge['id'])
        return False

    required_vertices = sum(constraints[name] for name in ROLE_REQUIREMENTS.values())
    success = False
    if required_vertices <= len(vertices) - 1:
        success = search(1)

    return {
        "vertices": vertices,
        "success": success,
        "backtracks": recorder.counters["backtracks"],
        "assignments": recorder.counters["assignments"],
        "obstacleEdges": [edge_id for edge_id, _ in obstacle_edges],
    }
