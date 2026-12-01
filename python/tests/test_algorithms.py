"""Correctness tests with small examples and independent reference answers."""

import copy
from itertools import combinations
import json
import math
from pathlib import Path
import random
import unittest

from python.racing.api import execute
from python.racing.common import ALGORITHMS


ROOT = Path(__file__).resolve().parents[2]


def edge(edge_id, start, end, distance=1, directed=True):
    return {
        "id": edge_id,
        "from": start,
        "to": end,
        "distance": distance,
        "baseTime": distance,
        "fuelCost": 1,
        "difficulty": 1,
        "status": "Open",
        "directed": directed,
        "isShortcut": False,
    }


def graph_request(algorithm, vertices=None, edges=None, **options):
    """A direct road has fewer edges, but the three-road detour is shorter."""
    if vertices is None:
        vertices = []
        for vertex_id in range(4):
            vertices.append(
                {
                    "id": vertex_id,
                    "x": vertex_id,
                    "y": 0,
                    "type": "Intersection",
                    "active": True,
                }
            )

    if edges is None:
        edges = [
            edge("direct", 0, 3, 10),
            edge("a", 0, 1, 2),
            edge("b", 1, 2, 2),
            edge("c", 2, 3, 2),
        ]

    request = {
        "algorithm": algorithm,
        "vertices": vertices,
        "edges": edges,
        "source": 0,
        "target": 3,
    }
    request.update(options)
    return request


def exhaustive_best_benefit(items, budget):
    """For a small test, try every subset rather than reusing the DP algorithm."""
    best_benefit = 0
    for subset_size in range(len(items) + 1):
        for subset in combinations(items, subset_size):
            total_cost = sum(item["cost"] for item in subset)
            if total_cost <= budget:
                benefit = sum(item["benefit"] for item in subset)
                best_benefit = max(best_benefit, benefit)

    return best_benefit


def placement_request(**options):
    vertices = []
    roads = []
    for vertex_id in range(7):
        vertices.append(
            {
                "id": vertex_id,
                "x": vertex_id * 100,
                "y": 0,
                "type": "Intersection",
                "active": True,
            }
        )
        roads.append(edge(str(vertex_id), vertex_id, (vertex_id + 1) % 7, 100, False))

    request = {
        "algorithm": "backtracking",
        "vertices": vertices,
        "edges": roads,
        "constraints": {
            "minCheckpointCount": 3,
            "minFuelStations": 1,
            "minNitroPickups": 1,
            "minStationSpacing": 100,
        },
    }
    request.update(options)
    return request


class AlgorithmTests(unittest.TestCase):
    def test_bfs_minimizes_edges_and_dijkstra_minimizes_distance(self):
        distance_only = {
            "distance": 1,
            "time": 0,
            "fuel": 0,
            "difficulty": 0,
            "obstacle": 0,
        }
        bfs_result = execute(graph_request("bfs"))["result"]
        route_request = graph_request("dijkstra", preset=distance_only)
        route = execute(route_request)["result"]

        self.assertEqual(bfs_result["path"]["edges"], ["direct"])
        self.assertEqual(route["edgeIds"], ["a", "b", "c"])

    def test_dfs_distinguishes_an_undirected_tree_from_a_cycle(self):
        roads = [
            edge("a", 0, 1, directed=False),
            edge("b", 1, 2, directed=False),
            edge("c", 2, 3, directed=False),
        ]
        tree_result = execute(graph_request("dfs", edges=roads))["result"]
        self.assertFalse(tree_result["hasCycle"])

        roads.append(edge("cycle", 3, 0, directed=False))
        cycle_result = execute(graph_request("dfs", edges=roads))["result"]
        self.assertTrue(cycle_result["hasCycle"])

    def test_dfs_detects_a_directed_cycle(self):
        roads = [edge("a", 0, 1), edge("b", 1, 0)]
        result = execute(graph_request("dfs", edges=roads))["result"]
        self.assertTrue(result["hasCycle"])

    def test_routing_handles_the_start_as_destination(self):
        for algorithm in ("dijkstra", "astar"):
            with self.subTest(algorithm=algorithm):
                request = graph_request(algorithm)
                request["target"] = 0
                result = execute(request)["result"]
                self.assertEqual(result["path"], [0])

    def test_closures_can_make_a_destination_unreachable(self):
        for algorithm in ("dijkstra", "astar"):
            with self.subTest(algorithm=algorithm):
                request = graph_request(algorithm, blockedEdges=["direct", "c"])
                self.assertIsNone(execute(request)["result"])

    def test_routing_can_reverse_a_two_way_road(self):
        roads = [edge("two-way", 3, 0, directed=False)]
        for algorithm in ("dijkstra", "astar"):
            request = graph_request(algorithm, edges=roads)
            result = execute(request)["result"]
            self.assertEqual(result["edgeIds"], ["two-way~rev"])

    def test_astar_falls_back_safely_when_geometry_or_weights_require_it(self):
        zero_weights = {
            "distance": 0,
            "time": 0,
            "fuel": 0,
            "difficulty": 0,
            "obstacle": 0,
        }
        for preset in ("Balanced", zero_weights):
            request = graph_request("dijkstra", preset=preset)
            request["vertices"][3]["x"] = 10000
            dijkstra_result = execute(request)["result"]

            request["algorithm"] = "astar"
            astar_result = execute(request)["result"]
            self.assertEqual(dijkstra_result, astar_result)

    def test_all_circuits_support_ordered_checkpoint_legs_for_each_preset(self):
        for path in (ROOT / "src/data/tracks").glob("*.json"):
            circuit = json.loads(path.read_text(encoding="utf-8"))
            checkpoints = []
            start = None
            for vertex in circuit["vertices"]:
                if vertex["type"] == "Checkpoint":
                    checkpoints.append(vertex)
                if vertex["type"] == "Start":
                    start = vertex["id"]

            checkpoints.sort(key=lambda vertex: vertex["checkpointOrder"])
            goals = [vertex["id"] for vertex in checkpoints]

            for preset in ("Balanced", "Speed", "Economy", "Safety"):
                with self.subTest(circuit=path.name, preset=preset):
                    request = {
                        "algorithm": "dijkstra",
                        "vertices": circuit["vertices"],
                        "edges": circuit["edges"],
                        "source": start,
                        "target": start,
                        "checkpoints": goals,
                        "preset": preset,
                    }
                    dijkstra_result = execute(request)["result"]
                    request["algorithm"] = "astar"
                    astar_result = execute(request)["result"]

                    self.assertIsNotNone(dijkstra_result)
                    self.assertIsNotNone(astar_result)
                    self.assertAlmostEqual(
                        dijkstra_result["scalarCost"], astar_result["scalarCost"]
                    )
                    self.assertEqual(len(dijkstra_result["legs"]), len(goals) + 1)

    def test_dp_matches_exhaustive_subsets(self):
        generator = random.Random(1234)
        for trial in range(15):
            items = []
            for item_id in range(8):
                items.append(
                    {
                        "id": str(item_id),
                        "cost": generator.randrange(0, 9),
                        "benefit": generator.randrange(0, 15),
                    }
                )
            budget = generator.randrange(0, 15)
            expected = exhaustive_best_benefit(items, budget)
            request = {"algorithm": "knapsack", "items": items, "budget": budget}
            result = execute(request)["result"]

            with self.subTest(trial=trial):
                self.assertEqual(result["totalBenefit"], expected)
                self.assertLessEqual(result["totalCost"], budget)

    def test_dp_beats_greedy_on_the_known_counterexample(self):
        items = [
            {"id": "A", "cost": 10, "benefit": 60},
            {"id": "B", "cost": 20, "benefit": 100},
            {"id": "C", "cost": 30, "benefit": 120},
        ]
        request = {"algorithm": "greedy", "items": items, "budget": 50}
        greedy_result = execute(request)["result"]
        request["algorithm"] = "knapsack"
        dp_result = execute(request)["result"]

        self.assertEqual(greedy_result["totalBenefit"], 160)
        self.assertEqual(dp_result["totalBenefit"], 220)

    def test_dp_accepts_integer_valued_json_numbers_without_mutating_items(self):
        request = {
            "algorithm": "knapsack",
            "items": [{"id": "A", "cost": 2.0, "benefit": 5}],
            "budget": 2.0,
        }
        original = copy.deepcopy(request)
        result = execute(request)["result"]

        self.assertEqual(result["selectedIds"], ["A"])
        self.assertEqual(request, original)

    def test_sorts_and_top_k_match_reference_order(self):
        generator = random.Random(91)
        random_values = [generator.randrange(-10, 11) for _ in range(100)]
        examples = [
            [],
            [1],
            [2] * 50,
            list(range(50)),
            list(range(50, -1, -1)),
            random_values,
        ]
        for values in examples:
            expected = sorted(values)
            for algorithm in ("merge-sort", "quick-sort", "heap-sort"):
                result = execute({"algorithm": algorithm, "values": values})["result"]
                self.assertEqual(result["sorted"], expected)

            for k in (0, 1, 4, 200):
                request = {"algorithm": "top-k", "values": values, "k": k}
                result = execute(request)["result"]
                self.assertEqual(result["topK"], expected[:k])

    def test_ranking_puts_missing_laps_last_and_breaks_other_ties_by_id(self):
        entries = []
        for racer_id in range(4):
            lap = 40
            if racer_id == 0:
                lap = None
            entries.append(
                {
                    "racerId": str(racer_id),
                    "totalPoints": 10,
                    "wins": 1,
                    "sumOfFinishPositions": 3,
                    "bestFastestLap": lap,
                }
            )

        for algorithm in ("merge-sort", "quick-sort", "heap-sort", "top-k"):
            request = {
                "algorithm": algorithm,
                "mode": "championship",
                "values": entries,
                "k": 4,
            }
            result = execute(request)["result"]
            ranked = result.get("sorted", result.get("topK"))
            racer_ids = [entry["racerId"] for entry in ranked]
            self.assertEqual(racer_ids, ["1", "2", "3", "0"])

    def test_heapify_and_repeated_insertion_produce_the_same_order(self):
        for construction in ("insert", "heapify"):
            request = {
                "algorithm": "min-heap",
                "values": [8, 1, -3, 1, 2],
                "construction": construction,
            }
            response = execute(request)
            self.assertEqual(response["result"]["extracted"], [-3, 1, 1, 2, 8])
            self.assertGreater(response["counters"]["heapOps"], 0)

    def test_event_queue_respects_priority_insertion_order_and_cancellation(self):
        events = [
            {"id": "a", "time": 2, "priority": 3},
            {"id": "b", "time": 2, "priority": 1},
            {"id": "c", "time": 2, "priority": 3},
            {"id": "d", "time": 1, "priority": 0, "cancel": True},
        ]
        result = execute({"algorithm": "event-queue", "events": events})["result"]
        self.assertEqual(result["order"], ["b", "a", "c"])

    def test_mst_weight_and_disconnected_graph_rejection(self):
        roads = [
            edge("a", 0, 1),
            edge("b", 1, 2),
            edge("c", 2, 3),
            edge("d", 0, 3, 10),
        ]
        request = graph_request("mst", edges=roads)
        result = execute(request)["result"]
        self.assertEqual(result["totalWeight"], 3)

        request["edges"] = [edge("a", 0, 1)]
        with self.assertRaisesRegex(ValueError, "connected"):
            execute(request)

    def test_placement_assigns_ordered_checkpoints_and_required_services(self):
        result = execute(placement_request())["result"]
        self.assertTrue(result["success"])
        checkpoint_orders = []
        roles = []
        for vertex in result["vertices"]:
            roles.append(vertex["type"])
            if vertex["type"] == "Checkpoint":
                checkpoint_orders.append(vertex["checkpointOrder"])

        self.assertEqual(checkpoint_orders, [1, 2, 3])
        self.assertIn("FuelStation", roles)
        self.assertIn("NitroPickup", roles)
        stations = [
            vertex for vertex in result["vertices"] if vertex["type"] == "FuelStation"
        ]
        for first, second in combinations(stations, 2):
            distance = math.hypot(first["x"] - second["x"], first["y"] - second["y"])
            self.assertGreaterEqual(distance, 100)

    def test_placement_stops_at_the_assignment_limit(self):
        request = placement_request(maxAssignments=1)
        original = copy.deepcopy(request)
        with self.assertRaisesRegex(ValueError, "maxAssignments"):
            execute(request)

        self.assertEqual(request, original)

    def test_results_counters_and_trace_snapshots_are_deterministic(self):
        request = graph_request("astar", trace=True, traceLimit=3)
        original = copy.deepcopy(request)
        first = execute(request)
        second = execute(request)

        self.assertEqual(first, second)
        self.assertEqual(request, original)
        self.assertTrue(first["traceTruncated"])
        self.assertEqual(len(first["trace"]), 3)
        self.assertEqual(first["trace"][0]["counters"]["expandedVertices"], 0)
        self.assertGreater(first["counters"]["expandedVertices"], 0)

    def test_malformed_inputs_fail_with_clear_validation_errors(self):
        negative_road = graph_request("dijkstra")
        negative_road["edges"][0]["distance"] = -1
        examples = [
            {"algorithm": "missing"},
            graph_request("dijkstra", preset="missing"),
            {"algorithm": "knapsack", "items": [], "budget": -1},
            {"algorithm": "min-heap", "values": [True]},
            {"algorithm": "merge-sort", "values": [], "mode": "misspelled"},
            {
                "algorithm": "greedy",
                "items": [{"id": "A", "cost": 0.1, "benefit": 1}],
                "budget": 3,
            },
            negative_road,
        ]
        for request in examples:
            with self.subTest(request=request):
                with self.assertRaises(ValueError):
                    execute(request)

        self.assertEqual(len(ALGORITHMS), 14)


if __name__ == "__main__":
    unittest.main()
