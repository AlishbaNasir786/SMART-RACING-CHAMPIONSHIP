"""Exercise real race rules, not just the HTTP request format."""

from copy import deepcopy
import json
from pathlib import Path
import unittest

from python.racing.engine import FIXED_STEP, RaceEngine
from python.racing.sessions import RaceSessions


TRACKS = Path(__file__).resolve().parents[2] / "src/data/tracks"


def circuit_setup(name="route-divide", laps=2, events=False):
    data = json.loads((TRACKS / f"circuit-{name}.json").read_text())
    setup = {
        "trackName": data["name"],
        "vertices": data["vertices"],
        "edges": data["edges"],
        "startVertexId": next(
            vertex["id"] for vertex in data["vertices"] if vertex["type"] == "Start"
        ),
        "laps": laps,
        "carId": "ferrari-sf24",
    }
    if "mainRoute" in data:
        setup["mainRoute"] = data["mainRoute"]
    if events:
        setup["roadblockSeed"] = 42
    return setup


def finish(engine):
    engine.start()
    engine.step(600)
    if engine.phase != "finished":
        engine.step(3)


class RaceTests(unittest.TestCase):
    def test_all_circuits_finish_two_and_three_laps_with_closures(self):
        targeted = set()
        for name in ("route-divide", "grand-prix", "city-grid", "desert-canyon"):
            for laps in (2, 3):
                with self.subTest(circuit=name, laps=laps):
                    engine = RaceEngine(circuit_setup(name, laps, events=True))
                    finish(engine)
                    self.assertEqual(engine.phase, "finished")
                    self.assertTrue(
                        all(car["status"] == "finished" for car in engine.cars)
                    )
                    self.assertTrue(
                        all(car["completedLaps"] == laps for car in engine.cars)
                    )
                    self.assertTrue(
                        all(edge["directed"] for edge in engine.graph.original_edges)
                    )
                    self.assertFalse(
                        any(edge_id.endswith("~rev") for edge_id in engine.graph.edges)
                    )
                    for car in engine.cars:
                        for road in car["routeHistory"]:
                            if not road["retreat"]:
                                edge = engine.graph.edges[road["edgeId"]]
                                self.assertEqual(
                                    (road["from"], road["to"]),
                                    (edge["from"], edge["to"]),
                                )
                    self.assertEqual(
                        sorted(result["finishPosition"] for result in engine.results),
                        [1, 2, 3, 4],
                    )
                    self.assertTrue(all(0 <= car["fuel"] <= 100 for car in engine.cars))
                    targeted.update(engine.closure_counts)
                    self.assertTrue(any(car["routeChanges"] for car in engine.cars))
        self.assertEqual(targeted, {1, 2, 3, 4})

    def test_countdown_nitro_restart_and_snapshot_isolation(self):
        engine = RaceEngine(circuit_setup())
        initial = engine.get_state()
        engine.step(5)
        self.assertEqual(engine.get_state(), initial)
        engine.activate_nitro()
        self.assertEqual(engine.cars[0]["nitro"], 3)
        engine.start()
        engine.step(2)
        self.assertEqual(engine.phase, "countdown")
        engine.step(2)
        engine.activate_nitro()
        self.assertEqual(engine.cars[0]["nitro"], 2)
        engine.activate_nitro()
        self.assertEqual(engine.cars[0]["nitro"], 2)
        state = engine.get_state()
        state["cars"][0]["fuel"] = -1
        state["edges"][0]["status"] = "Blocked"
        self.assertNotEqual(engine.cars[0]["fuel"], -1)
        engine.restart()
        self.assertEqual(engine.get_state(), initial)

    def test_fixed_steps_and_seed_are_deterministic(self):
        setup = circuit_setup(events=True)
        first = RaceEngine(setup)
        second = RaceEngine(setup)
        first.start()
        second.start()
        first.step(45)
        for _index in range(450):
            second.step(0.1)
        self.assertEqual(first.get_state(), second.get_state())

    def test_occupied_closure_brakes_with_gap_then_returns_and_records_detour(self):
        engine = RaceEngine(circuit_setup())
        engine.start()
        # Find an occupied road with a legal detour from its entrance.
        for _index in range(400):
            engine.step(0.1)
            car = engine.cars[0]
            if car["id"] in engine.at_vertex or not 0.2 < car["progress"] < 0.5:
                continue
            edge_id = car["edgeId"]
            from python.racing.graph import Graph

            graph = Graph(
                list(engine.graph.vertices.values()),
                engine.graph.original_edges,
                [edge_id],
            )
            if engine.can_reach_goals(car, graph, car["currentVertex"]):
                break
        else:
            self.fail("No suitable occupied detour road found.")

        original = list(car["routeEdgeIds"][car["routeIndex"] :])
        engine.block_edge(edge_id)
        barrier = engine.roadblocks[edge_id]
        stopped = False
        returned = False
        for _index in range(12000):
            engine.step(FIXED_STEP)
            if car["id"] in engine.closure_stops:
                canonical_progress = (
                    1 - car["progress"] if car["reverse"] else car["progress"]
                )
                self.assertGreater(abs(canonical_progress - barrier), 0.001)
                stopped = stopped or car["speed"] == 0
            returned = returned or car["id"] in engine.retreating
            if car["routeChanges"]:
                break
        self.assertTrue(stopped)
        self.assertTrue(returned)
        self.assertTrue(any(road["retreat"] for road in car["routeHistory"]))
        change = car["routeChanges"][0]
        self.assertEqual(change["originalEdges"], original)
        self.assertIn(edge_id, change["blockedEdges"])
        self.assertNotIn(
            edge_id, [edge.removesuffix("~rev") for edge in change["alternativeEdges"]]
        )

    def test_temporary_hazards_overlap_and_restore_both_directions(self):
        # A deliberate two-way test fixture checks generic graph support.
        # The actual racing circuits are all one-way.
        setup = circuit_setup()
        setup["edges"][0]["directed"] = False
        engine = RaceEngine(setup)
        edge = next(
            edge for edge in engine.graph.original_edges if not edge["directed"]
        )
        original = deepcopy(edge)
        for event_id, penalty, duration, cap in (
            ("oil-a", 1, 3, 40),
            ("oil-b", 2, 5, 30),
        ):
            engine.events.schedule(
                {
                    "eventId": event_id,
                    "triggerTime": 0,
                    "effect": {
                        "type": "oil-spill",
                        "edgeId": edge["id"],
                        "difficultyPenalty": penalty,
                        "duration": duration,
                        "speedCap": cap,
                    },
                }
            )
        engine.start()
        engine.step(4)
        self.assertEqual(edge["speedCap"], 30)
        self.assertEqual(edge["difficulty"], min(5, original["difficulty"] + 2))
        engine.step(5)
        self.assertEqual(edge, original)
        self.assertEqual(
            engine.graph.edges[edge["id"] + "~rev"]["status"], original["status"]
        )

    def test_refuelling_boundary_and_stop_are_shared(self):
        engine = RaceEngine(circuit_setup())
        station = next(
            vertex
            for vertex in engine.graph.vertices.values()
            if vertex["type"] == "FuelStation" and vertex["active"]
        )
        for car in engine.cars:
            car.update(currentVertex=station["id"], fuel=25)
            self.assertFalse(engine.refuel_car(car, 0))
            car["fuel"] = 24
            self.assertTrue(engine.refuel_car(car, 0))
            self.assertEqual(car["fuel"], 64)
            self.assertEqual(car["stoppingUntil"], 2)
            self.assertFalse(engine.refuel_car(car, 1))

    def test_unreachable_cars_wait_until_reopening(self):
        engine = RaceEngine(circuit_setup())
        outgoing = list(engine.graph.adjacency[engine.start_id])
        for edge in outgoing:
            engine.block_edge(edge["id"])
        engine.start()
        engine.step(4)
        self.assertTrue(all(car["status"] == "waiting" for car in engine.cars))
        for edge in outgoing:
            engine.block_edge(edge["id"], False)
        engine.step(1)
        self.assertTrue(all(car["status"] == "racing" for car in engine.cars))

    def test_session_commands_are_isolated_and_explicitly_closed(self):
        sessions = RaceSessions()
        first = sessions.execute({"action": "create", "setup": circuit_setup()})
        second = sessions.execute({"action": "create", "setup": circuit_setup()})
        session_id = first["sessionId"]
        sessions.execute({"action": "start", "sessionId": session_id})
        running = sessions.execute(
            {"action": "step", "sessionId": session_id, "seconds": 4}
        )
        self.assertEqual(running["state"]["phase"], "running")
        untouched = sessions.execute(
            {"action": "state", "sessionId": second["sessionId"]}
        )
        self.assertEqual(untouched["state"]["phase"], "ready")
        sessions.execute({"action": "close", "sessionId": session_id})
        with self.assertRaises(ValueError):
            sessions.execute({"action": "state", "sessionId": session_id})

    def test_invalid_controls_and_setup_are_rejected(self):
        for change in (
            {"laps": 4},
            {"initialFuel": 101},
            {"initialNitro": -1},
            {"roadblockSeed": -1},
            {"mainRoute": [999]},
        ):
            with self.subTest(change=change), self.assertRaises(ValueError):
                RaceEngine({**circuit_setup(), **change})
        engine = RaceEngine(circuit_setup())
        for seconds in (-1, float("nan"), 601):
            with self.assertRaises(ValueError):
                engine.step(seconds)


if __name__ == "__main__":
    unittest.main()
