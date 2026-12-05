"""Player decisions freeze the simulation and apply once per station visit."""
from copy import deepcopy
import unittest

from python.racing.engine import RaceEngine
from python.tests.test_races import circuit_setup
from python.racing.sessions import RaceSessions
from python.racing.graph import Graph
from python.racing.journey import fuel_journey


class RefuelingChoicesTests(unittest.TestCase):
    def station_visit(self, fuel=20):
        setup = circuit_setup()
        setup["interactiveRefueling"] = True
        engine = RaceEngine(setup)
        engine.start()
        engine.step(3)
        car = next(car for car in engine.cars if car["isHuman"])
        station = next(v for v in engine.graph.vertices.values()
                       if v["type"] == "FuelStation" and v.get("active"))
        car.update(currentVertex=station["id"], fuel=fuel)
        engine.at_vertex.add(car["id"])
        engine.refuel_car(car, engine.time)
        return engine, car, station["id"]

    def test_pending_choice_freezes_every_car_events_and_clock(self):
        engine, car, station = self.station_visit()
        before = deepcopy(engine.get_state())
        engine.step(600)
        engine.activate_nitro()
        self.assertEqual(engine.get_state(), before)
        engine.choose_refuel(station, True)
        self.assertEqual(car["fuel"], 60)
        self.assertEqual(car["stoppingUntil"], engine.time + 2)
        self.assertIsNone(engine.pending_refuel)
        self.assertFalse(engine.refuel_car(car, engine.time + 2))
        with self.assertRaises(ValueError):
            engine.choose_refuel(station, True)

    def test_skip_preserves_fuel_and_no_repeat_until_departure(self):
        engine, car, station = self.station_visit()
        engine.choose_refuel(station, False)
        self.assertEqual(car["fuel"], 20)
        self.assertEqual(car["stoppingUntil"], 0)
        self.assertFalse(engine.refuel_car(car, engine.time))
        engine.refuel_decided.discard(car["id"])
        self.assertTrue(engine.refuel_car(car, engine.time))
        self.assertIsNotNone(engine.pending_refuel)

    def test_player_can_refuel_above_threshold_without_overfilling(self):
        for fuel in (25, 60, 85, 99.9):
            with self.subTest(fuel=fuel):
                engine, car, station = self.station_visit(fuel)
                self.assertTrue(engine.pending_refuel["eligible"])
                engine.choose_refuel(station, True)
                self.assertAlmostEqual(car["fuel"], min(100, fuel + 40))
                self.assertEqual(car["stoppingUntil"], engine.time + 2)

    def test_full_tank_visit_offers_skip_and_validates_decision(self):
        engine, car, station = self.station_visit(100)
        self.assertFalse(engine.pending_refuel["eligible"])
        for target, choice in [(station + 10000, False), (station, True), (station, "yes")]:
            with self.assertRaises(ValueError):
                engine.choose_refuel(target, choice)
        engine.choose_refuel(station, False)
        self.assertEqual(car["fuel"], 100)

    def test_opponents_still_refuel_only_below_25_and_station_must_be_active(self):
        engine, _, station = self.station_visit()
        bot = next(car for car in engine.cars if not car["isHuman"])
        bot.update(currentVertex=station, fuel=25)
        self.assertFalse(engine.refuel_car(bot, engine.time))
        bot["fuel"] = 24
        self.assertTrue(engine.refuel_car(bot, engine.time))
        self.assertEqual(bot["fuel"], 64)
        engine.graph.vertices[station]["active"] = False
        engine.pending_refuel = None
        player = next(car for car in engine.cars if car["isHuman"])
        self.assertFalse(engine.refuel_car(player, engine.time))
        self.assertIsNone(engine.pending_refuel)

    def test_planner_supports_early_purchase_but_not_multiple_purchases_per_visit(self):
        vertices = [
            {"id": 0, "x": 0, "y": 0, "type": "Start", "active": True},
            {"id": 1, "x": 1, "y": 0, "type": "FuelStation", "active": True},
            {"id": 2, "x": 2, "y": 0, "type": "Intersection", "active": True},
        ]
        edges = [{"id": name, "from": source, "to": target, "distance": 10,
                  "baseTime": 1, "fuelCost": fuel, "difficulty": 1,
                  "status": "Open", "directed": True, "isShortcut": False}
                 for name, source, target, fuel in [("a", 0, 1, 40), ("b", 1, 2, 80)]]
        graph = Graph(vertices, edges)
        self.assertIsNone(fuel_journey(graph, 0, [2], 100))
        self.assertIsNotNone(fuel_journey(graph, 0, [2], 100, allow_early_refuel=True))
        self.assertIsNone(fuel_journey(graph, 1, [2], 60, allow_early_refuel=True, initial_purchase_used=True))
        edges[0]["fuelCost"], edges[1]["fuelCost"] = 50, 95
        self.assertIsNone(fuel_journey(Graph(vertices, edges), 0, [2], 100, allow_early_refuel=True))

    def test_restart_clears_pending_and_per_visit_decisions(self):
        engine, _, _ = self.station_visit()
        engine.restart()
        self.assertIsNone(engine.pending_refuel)
        self.assertFalse(engine.refuel_decided)

    def test_real_arrivals_pause_and_resume_to_finish(self):
        setup = circuit_setup(laps=2)
        setup["interactiveRefueling"] = True
        engine = RaceEngine(setup)
        engine.start()
        visits = 0
        for _ in range(500):
            engine.step(5)
            if engine.pending_refuel:
                pending = engine.pending_refuel
                before = deepcopy(engine.get_state())
                engine.step(5)
                self.assertEqual(engine.get_state(), before)
                engine.choose_refuel(pending["stationId"], pending["eligible"])
                visits += 1
            if engine.phase == "finished":
                break
        self.assertGreater(visits, 0)
        self.assertEqual(engine.phase, "finished")
        self.assertTrue(all(car["status"] == "finished" for car in engine.cars))

    def test_session_api_resolves_choice(self):
        sessions = RaceSessions()
        engine, car, station = self.station_visit()
        from time import monotonic
        sessions.sessions["test"] = (engine, monotonic())
        reply = sessions.execute({"sessionId": "test", "action": "refuel", "stationId": station, "refuel": True})
        self.assertIsNone(reply["state"]["pendingRefuel"])
        self.assertEqual(car["fuel"], 60)


if __name__ == "__main__":
    unittest.main()
