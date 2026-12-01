"""Plan a fuel-safe route through checkpoints, in their required order."""

import math

from .common import Recorder
from .graph import edge_cost
from .structures import MinHeap


def edge_fuel(edge):
    return edge["fuelCost"] * (1 + 0.1 * (edge["difficulty"] - 1))


def below_threshold(fuel):
    return fuel < 25 - 1e-8


def forecast_fuel(graph, path, edge_ids, fuel):
    """Follow the route and buy fuel only at an eligible station visit."""
    for index, vertex_id in enumerate(path):
        vertex = graph.vertices[vertex_id]
        if (
            vertex["type"] == "FuelStation"
            and vertex.get("active")
            and below_threshold(fuel)
        ):
            fuel += min(40, 100 - fuel)

        if index < len(edge_ids):
            edge = graph.edges.get(edge_ids[index])
            if not edge or edge["status"] == "Blocked":
                return None
            if edge["from"] != vertex_id or edge["to"] != path[index + 1]:
                return None
            fuel -= edge_fuel(edge)
            if fuel < -1e-8:
                return None

    return max(0, fuel)


def fuel_journey(
    graph, source, goals, starting_fuel, preset="Balanced", preference=None
):
    """Dijkstra on (vertex, next checkpoint, fuel), with a safe cost estimate.

    Fuel is counted in tenths. Rounding road consumption up keeps plans safe.
    The parent dictionary lets us reconstruct the chosen route at the end.
    """
    if preference is None:

        def preference(edge):
            return 1

    def advance(vertex, next_goal):
        while next_goal < len(goals) and vertex == goals[next_goal]:
            next_goal += 1
        return next_goal

    # Compute relaxed distances backwards from each checkpoint, ignoring fuel.
    incoming = {vertex: [] for vertex in graph.vertices}
    road_costs = {}
    for edge in graph.edges.values():
        if edge["status"] != "Blocked":
            incoming[edge["to"]].append(edge)
            road_costs[edge["id"]] = edge_cost(edge, preset) * preference(edge)

    bounds = {}
    for goal in dict.fromkeys(goals):
        distances = {goal: 0}
        frontier = MinHeap(Recorder())
        frontier.push((0, goal))
        while frontier:
            cost, vertex = frontier.pop()
            if cost != distances[vertex]:
                continue
            for edge in incoming[vertex]:
                candidate = cost + road_costs[edge["id"]]
                neighbor = edge["from"]
                if candidate < distances.get(neighbor, math.inf):
                    distances[neighbor] = candidate
                    frontier.push((candidate, neighbor))
        bounds[goal] = distances

    suffix = [0] * (len(goals) + 1)
    for index in range(len(goals) - 2, -1, -1):
        suffix[index] = suffix[index + 1] + bounds[goals[index + 1]].get(
            goals[index], math.inf
        )

    def estimate(state):
        vertex, next_goal, _fuel = state
        if next_goal == len(goals):
            return 0
        return bounds[goals[next_goal]].get(vertex, math.inf) + suffix[next_goal]

    initial = (
        source,
        advance(source, 0),
        min(1000, max(0, math.floor(starting_fuel * 10 + 1e-8))),
    )
    if not math.isfinite(estimate(initial)):
        return None

    # Priority, checkpoint tie-break, insertion order, cost, and state.
    frontier = MinHeap(Recorder())
    frontier.push((estimate(initial), -initial[1], 0, 0, initial))
    best_cost = {initial: 0}
    parent = {}
    sequence = 0
    terminal = None

    while frontier:
        _priority, _next, _sequence, cost, state = frontier.pop()
        if cost != best_cost[state]:
            continue
        vertex, next_goal, fuel = state
        if next_goal == len(goals):
            terminal = state
            break

        choices = []
        station = graph.vertices[vertex]
        if (
            station["type"] == "FuelStation"
            and station.get("active")
            and below_threshold(fuel / 10)
        ):
            amount = min(400, 1000 - fuel)
            choices.append(
                ((vertex, next_goal, fuel + amount), 2 / 60, None, amount / 10)
            )

        for edge in graph.neighbors(vertex):
            burn = math.ceil(edge_fuel(edge) * 10 - 1e-8)
            if burn <= fuel:
                neighbor = edge["to"]
                next_state = (neighbor, advance(neighbor, next_goal), fuel - burn)
                choices.append((next_state, road_costs[edge["id"]], edge["id"], None))

        for next_state, increment, edge_id, purchase in choices:
            new_cost = cost + increment
            if new_cost >= best_cost.get(next_state, math.inf):
                continue
            best_cost[next_state] = new_cost
            parent[next_state] = (state, edge_id, purchase)
            sequence += 1
            frontier.push(
                (
                    new_cost + estimate(next_state),
                    -next_state[1],
                    sequence,
                    new_cost,
                    next_state,
                )
            )

    if terminal is None:
        return None

    # Reconstruct the solution, then check it against continuous fuel values.
    actions = []
    current = terminal
    while current != initial:
        previous, edge_id, purchase = parent[current]
        actions.append((edge_id, purchase))
        current = previous
    actions.reverse()

    path = [source]
    edge_ids = []
    actual_fuel = starting_fuel
    for edge_id, purchase in actions:
        if purchase is not None:
            if not below_threshold(actual_fuel) or actual_fuel + purchase > 100:
                return None
            actual_fuel += purchase
        else:
            edge = graph.edges[edge_id]
            actual_fuel -= edge_fuel(edge)
            if actual_fuel < -1e-8:
                return None
            edge_ids.append(edge_id)
            path.append(edge["to"])

    return {"path": path, "edgeIds": edge_ids, "states": len(best_cost)}
