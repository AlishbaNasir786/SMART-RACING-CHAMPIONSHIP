"""A distant broadcast must not let racers avoid an encounter in advance."""
import unittest
from python.racing.engine import RaceEngine


def setup():
    vertices = [dict(id=i, x=i*10, y=0, type='Start' if i == 0 else 'Checkpoint' if i in (3, 5) else 'Intersection',
                     **({'checkpointOrder': 1 if i == 3 else 2} if i in (3, 5) else {})) for i in range(6)]
    roads = [('a', 0, 1, 100), ('b', 1, 2, 100), ('c', 2, 3, 100), ('d', 3, 5, 100), ('e', 5, 0, 100),
             ('f', 2, 4, 150), ('g', 4, 3, 100), ('early', 1, 4, 160)]
    edges = [dict(id=name, **{'from': a, 'to': b}, distance=length, baseTime=length/20, fuelCost=1,
                  difficulty=1, status='Open', directed=True, isShortcut=False) for name, a, b, length in roads]
    return dict(trackName='Local encounter', vertices=vertices, edges=edges, startVertexId=0, laps=1,
                racers=[dict(id=1, name='Player', isHuman=True, speed=70)])


class LocalReroutingTests(unittest.TestCase):
    def test_distant_closure_keeps_the_plan_until_the_blocked_exit(self):
        engine = RaceEngine(setup()); engine.start(); engine.step(3.3)
        car = engine.cars[0]; original = list(car['routeEdgeIds'])
        self.assertEqual(original, ['a', 'b', 'c', 'd', 'e'])
        engine.block_edge('c')
        self.assertFalse(engine.dirty)
        passed_intermediate = False
        for _ in range(3000):
            engine.step(.01)
            if car['routeChanges']: break
            self.assertEqual(car['routeEdgeIds'], original)
            self.assertFalse(engine.pending_closures)
            passed_intermediate |= car['currentVertex'] == 1
        self.assertTrue(passed_intermediate)
        self.assertEqual(car['routeChanges'][0]['from'], 2)
        change = car['routeChanges'][0]
        self.assertEqual(change['blockedEdges'], ['c'])
        self.assertEqual(change['detourEdges'], ['f', 'g'])
        self.assertEqual(change['originalSection'], ['c'])
        self.assertEqual(change['rejoinVertex'], 3)
        engine.step(60)
        self.assertEqual(car['status'], 'finished')
        detour = [road['edgeId'] for road in car['routeHistory'] if 'detourIndex' in road]
        self.assertEqual(detour, ['f', 'g'])
        self.assertTrue(all('detourIndex' not in road for road in car['routeHistory'] if road['edgeId'] in ('d', 'e')))

    def test_distant_road_that_reopens_before_arrival_creates_no_detour(self):
        engine = RaceEngine(setup()); engine.start(); engine.step(3.3)
        original = list(engine.cars[0]['routeEdgeIds'])
        engine.block_edge('c'); engine.step(.2); engine.block_edge('c', False)
        engine.step(60)
        self.assertEqual(engine.cars[0]['status'], 'finished')
        self.assertEqual(engine.cars[0]['routeEdgeIds'], original)
        self.assertFalse(engine.cars[0]['routeChanges'])
        self.assertFalse(engine.pending_closures)

    def test_broadcast_cost_changes_do_not_replan_at_unrelated_junctions(self):
        engine = RaceEngine(setup()); engine.start(); engine.step(3.3)
        original = list(engine.cars[0]['routeEdgeIds'])
        engine.events.schedule(dict(eventId='distant-slow', triggerTime=engine.time,
                                    effect=dict(type='speed-restriction', edgeId='c', speedCap=1, duration=60)))
        engine.events.advance(engine.time)
        engine.step(2)
        self.assertEqual(engine.cars[0]['routeEdgeIds'], original)
        self.assertFalse(engine.cars[0]['routeChanges'])


if __name__ == '__main__': unittest.main()
