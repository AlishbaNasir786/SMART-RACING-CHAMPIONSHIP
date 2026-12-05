"""The adjacency graph and the same normalized costs used by TypeScript."""

from copy import deepcopy
import math

from .common import (
    NORMALIZATION,
    PRESETS,
    compare_values,
    validate_integer,
    validate_list,
    validate_number,
)
from .ranking import merge_sort


def compare_edge_ids(left, right):
    return compare_values(left["id"], right["id"])


class Graph:
    """Store outgoing roads in input order and in deterministic edge-ID order."""

    def __init__(self, vertices, edges, blocked=()):
        self.vertices = {}
        self.edges = {}
        self.original_edges = []
        self.adjacency = {}
        self.directed = False

        self._add_vertices(vertices)
        self._add_edges(edges, set(blocked))

        self.ordered_adjacency = {}
        for vertex_id, neighbors in self.adjacency.items():
            self.ordered_adjacency[vertex_id] = merge_sort(neighbors, compare_edge_ids)

    def _add_vertices(self, vertices):
        for vertex in validate_list(vertices, "vertices", 2000):
            if not isinstance(vertex, dict):
                raise ValueError("Each vertex must be an object.")

            vertex_id = validate_integer(vertex.get("id"), "vertex id", -(2**53 - 1))
            if vertex_id in self.vertices:
                raise ValueError("Vertex IDs must be unique.")

            validate_number(vertex.get("x"), "x", -float("inf"))
            validate_number(vertex.get("y"), "y", -float("inf"))
            self.vertices[vertex_id] = deepcopy(vertex)
            self.adjacency[vertex_id] = []

    def _add_edges(self, edges, blocked_ids):
        for edge in validate_list(edges, "edges", 2_000_000):
            self._validate_edge(edge)
            saved_edge = deepcopy(edge)
            edge_id = saved_edge["id"]

            if edge_id in blocked_ids:
                saved_edge["status"] = "Blocked"

            self.original_edges.append(saved_edge)
            self.edges[edge_id] = saved_edge
            self.adjacency[saved_edge["from"]].append(saved_edge)

            if saved_edge["directed"]:
                self.directed = True
            else:
                # Two-way roads get a second outgoing arc in the reverse direction.
                reverse_edge = dict(saved_edge)
                reverse_edge["id"] = edge_id + "~rev"
                reverse_edge["from"] = saved_edge["to"]
                reverse_edge["to"] = saved_edge["from"]
                self.edges[reverse_edge["id"]] = reverse_edge
                self.adjacency[reverse_edge["from"]].append(reverse_edge)

        original_ids = {edge["id"] for edge in self.original_edges}
        if blocked_ids - original_ids:
            raise ValueError("A blocked edge does not exist.")

    def _validate_edge(self, edge):
        if not isinstance(edge, dict):
            raise ValueError("Each edge must be an object.")

        edge_id = edge.get("id")
        if not isinstance(edge_id, str) or not edge_id:
            raise ValueError("Each edge needs a nonempty string ID.")
        if edge_id.endswith("~rev") or edge_id in self.edges:
            raise ValueError("Edge IDs must be unique and cannot end in ~rev.")

        for endpoint in ("from", "to"):
            vertex_id = validate_integer(edge.get(endpoint), endpoint, -(2**53 - 1))
            if vertex_id not in self.vertices:
                raise ValueError("Edge endpoints must refer to known vertex IDs.")

        for field in ("distance", "baseTime", "fuelCost"):
            validate_number(edge.get(field), field)

        validate_integer(edge.get("difficulty"), "difficulty", 1, 5)
        if edge.get("status") not in ("Open", "Restricted", "Blocked"):
            raise ValueError("Invalid edge status.")

        for field in ("directed", "isShortcut"):
            if not isinstance(edge.get(field), bool):
                raise ValueError(f"{field} must be boolean.")

        if edge.get("speedCap") is not None:
            validate_number(edge["speedCap"], "speedCap", 1e-12)

    def neighbors(self, vertex_id, ordered=True):
        """Blocked roads are excluded from all searches."""
        adjacency = self.ordered_adjacency if ordered else self.adjacency
        available = []

        for edge in adjacency.get(vertex_id, []):
            if edge["status"] != "Blocked":
                available.append(edge)

        return available

    def distance(self, start, end):
        start_vertex = self.vertices[start]
        end_vertex = self.vertices[end]
        difference_x = start_vertex["x"] - end_vertex["x"]
        difference_y = start_vertex["y"] - end_vertex["y"]
        return math.sqrt(difference_x**2 + difference_y**2)


def weights(preset):
    if isinstance(preset, str):
        selected = PRESETS.get(preset)
    else:
        selected = preset

    if not isinstance(selected, dict):
        raise ValueError("Use a named preset or all five nonnegative cost weights.")
    if set(selected) != set(PRESETS["Balanced"]):
        raise ValueError("Use all five cost weights.")

    for name, value in selected.items():
        validate_number(value, f"weight {name}")

    return selected


def validate_effects(effects, graph):
    for effect in validate_list(effects, "effects", 1000):
        if not isinstance(effect, dict) or effect.get("edgeId") not in graph.edges:
            raise ValueError("Effects must target an existing edge.")

        if "difficultyPenalty" in effect:
            validate_number(effect["difficultyPenalty"], "difficultyPenalty")
        if "speedCap" in effect:
            validate_number(effect["speedCap"], "speedCap", 1e-12)


def edge_cost(edge, preset="Balanced", effects=()):
    """Normalize distance, time, fuel, difficulty and obstacle costs before adding."""
    selected_weights = weights(preset)
    if edge["status"] == "Blocked":
        raise ValueError("Blocked edges cannot be costed for traversal.")

    difficulty_penalty = 0
    speed_cap = edge.get("speedCap") or float("inf")

    for effect in effects:
        matches_forward = effect["edgeId"] == edge["id"]
        matches_reverse = effect["edgeId"] + "~rev" == edge["id"]
        if not matches_forward and not matches_reverse:
            continue

        # Overlapping effects use the greatest penalty and the lowest speed cap.
        difficulty_penalty = max(difficulty_penalty, effect.get("difficultyPenalty", 0))
        speed_cap = min(speed_cap, effect.get("speedCap", float("inf")))

    difficulty = min(5, max(1, edge["difficulty"] + difficulty_penalty))
    travel_time = max(edge["baseTime"], edge["distance"] / speed_cap)
    fuel_needed = edge["fuelCost"] * (1 + 0.1 * (difficulty - 1))

    distance_cost = selected_weights["distance"] * (
        edge["distance"] / NORMALIZATION["distance"]
    )
    time_cost = selected_weights["time"] * (travel_time / NORMALIZATION["time"])
    fuel_cost = selected_weights["fuel"] * (fuel_needed / NORMALIZATION["fuel"])
    difficulty_cost = selected_weights["difficulty"] * (
        difficulty / NORMALIZATION["difficulty"]
    )
    obstacle_cost = selected_weights["obstacle"] * (
        difficulty / NORMALIZATION["difficulty"]
    )

    return distance_cost + time_cost + fuel_cost + difficulty_cost + obstacle_cost
