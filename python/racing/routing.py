"""Dijkstra and A* share a search loop; A* adds a safe estimate to the priority."""

import math

from .common import compare_values, validate_integer, validate_list
from .graph import Graph, edge_cost, validate_effects, weights
from .structures import MinHeap


def compare_route_entries(left, right):
    comparison = compare_values(left["priority"], right["priority"])
    if comparison != 0:
        return comparison

    # Earlier insertions win equal-cost ties, just as in the TypeScript version.
    return compare_values(left["sequence"], right["sequence"])


def heuristic_ratio(graph, preset, use_astar):
    """Return zero when a straight-line estimate cannot be proved safe."""
    if not use_astar:
        return 0

    smallest_ratio = math.inf
    for edge in graph.edges.values():
        if edge["status"] == "Blocked":
            continue

        straight_line = graph.distance(edge["from"], edge["to"])
        if edge["distance"] + 1e-12 < straight_line:
            return 0

        if edge["distance"] > 0:
            ratio = edge_cost(edge, preset) / edge["distance"]
            smallest_ratio = min(smallest_ratio, ratio)

    if smallest_ratio == math.inf:
        return 0

    return smallest_ratio


def reconstruct_route(graph, source, target, parents, total_cost):
    """Walk parent links backward, then return the path in travel order."""
    path = [target]
    edge_ids = []
    current = target

    while current != source:
        previous_vertex, edge_id = parents[current]
        edge_ids.append(edge_id)
        path.append(previous_vertex)
        current = previous_vertex

    path.reverse()
    edge_ids.reverse()

    return route_metrics(graph, path, edge_ids, total_cost)


def route_metrics(graph, path, edge_ids, total_cost=0):
    """Describe either a searched route or an opponent's stored route."""

    distance = 0
    travel_time = 0
    fuel_needed = 0

    for edge_id in edge_ids:
        edge = graph.edges[edge_id]
        speed_cap = edge.get("speedCap") or math.inf
        distance += edge["distance"]
        travel_time += max(edge["baseTime"], edge["distance"] / speed_cap)
        fuel_needed += edge["fuelCost"] * (1 + 0.1 * (edge["difficulty"] - 1))

    return {
        "path": path,
        "edgeIds": edge_ids,
        "distance": distance,
        "time": travel_time,
        "scalarCost": total_cost,
        "fuelNeeded": fuel_needed,
    }


def shortest_path(graph, source, target, preset, effects, recorder, astar=False):
    if source not in graph.vertices or target not in graph.vertices:
        raise ValueError("Source and target must be existing vertices.")

    weights(preset)
    validate_effects(effects, graph)
    ratio = heuristic_ratio(graph, preset, astar)

    def estimate_remaining_cost(vertex_id):
        return graph.distance(vertex_id, target) * ratio

    heap = MinHeap(recorder, compare_route_entries)
    sequence = 0
    heap.push(
        {
            "priority": estimate_remaining_cost(source),
            "sequence": sequence,
            "vertex": source,
            "cost": 0,
        }
    )

    best_costs = {source: 0}
    parents = {}
    finished_vertices = set()
    recorder.record_step("push", vertex=source, cost=0)

    while heap:
        entry = heap.pop()
        current = entry["vertex"]
        current_cost = entry["cost"]
        recorder.count("comparisons")

        # Old heap entries can remain after a better route is discovered.
        if current in finished_vertices or current_cost > best_costs.get(
            current, math.inf
        ):
            continue

        finished_vertices.add(current)
        recorder.count("expandedVertices")
        recorder.record_step("pop", vertex=current, cost=current_cost)

        if current == target:
            break

        for edge in graph.neighbors(current):
            neighbor = edge["to"]
            if neighbor in finished_vertices:
                continue

            new_cost = current_cost + edge_cost(edge, preset, effects)
            recorder.count("relaxedEdges")
            recorder.count("comparisons", 2)

            if new_cost < best_costs.get(neighbor, math.inf):
                best_costs[neighbor] = new_cost
                parents[neighbor] = (current, edge["id"])
                sequence += 1

                heap.push(
                    {
                        "priority": new_cost + estimate_remaining_cost(neighbor),
                        "sequence": sequence,
                        "vertex": neighbor,
                        "cost": new_cost,
                    }
                )
                recorder.record_step(
                    "relax", vertex=neighbor, edge=edge["id"], cost=new_cost
                )

    if target not in finished_vertices:
        return None

    return reconstruct_route(graph, source, target, parents, best_costs[target])


def routing(request, recorder):
    graph = Graph(
        request.get("vertices"),
        request.get("edges"),
        request.get("blockedEdges", []),
    )
    source = validate_integer(request.get("source"), "source", -(2**53 - 1))
    target = validate_integer(request.get("target"), "target", -(2**53 - 1))
    preset = request.get("preset", "Balanced")
    effects = request.get("effects", [])
    use_astar = request["algorithm"] == "astar"

    if "checkpoints" not in request:
        return shortest_path(
            graph, source, target, preset, effects, recorder, use_astar
        )

    checkpoints = validate_list(request["checkpoints"], "checkpoints", 100)
    goals = list(checkpoints) + [target]
    for goal in goals:
        validate_integer(goal, "checkpoint ID", -(2**53 - 1))
        if goal not in graph.vertices:
            raise ValueError("Checkpoint IDs must refer to existing vertices.")

    # Plan one leg at a time so mandatory checkpoints stay in their given order.
    legs = []
    path = [source]
    edge_ids = []
    totals = {"distance": 0, "time": 0, "scalarCost": 0, "fuelNeeded": 0}

    for goal in goals:
        leg = shortest_path(graph, source, goal, preset, effects, recorder, use_astar)
        if leg is None:
            return None

        legs.append(leg)
        path.extend(leg["path"][1:])
        edge_ids.extend(leg["edgeIds"])
        for field in totals:
            totals[field] += leg[field]

        source = goal

    result = {"path": path, "edgeIds": edge_ids, "legs": legs}
    result.update(totals)
    return result
