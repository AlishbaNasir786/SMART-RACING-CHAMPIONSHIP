"""Regression and integration coverage for the Python-only architecture."""
import json
import math
from pathlib import Path
import unittest

from python.racing.application import Application, generate_track, validate_track, resource_advice, sorted_entries, sorting_trace
from python.racing.common import Recorder
from python.racing.api import execute
from python.racing.graph import Graph, edge_cost
from python.racing.exploration import connected_components, alternative_routes
from python.racing.ranking import championship_compare, select_top_k
from python.racing.race_events import RaceEvents
from python.racing.structures import EventQueue, MinHeap
from python.racing.journey import fuel_journey
from python.racing.engine import RaceEngine
from python.racing.experiments import Random, graph_data, resource_data
from python.racing.resources import resources
from python.racing.routing import shortest_path
from python.racing.sessions import race_sessions
from python.tests.test_races import circuit_setup


def finish(engine):
    engine.start()
    for _ in range(1000):
        engine.step(5)
        if engine.pending_refuel:
            pending=engine.pending_refuel
            engine.choose_refuel(pending['stationId'],pending['eligible'])
        if engine.phase=='finished':return
    raise AssertionError('Race did not terminate')


class AuditRegressionTests(unittest.TestCase):
    def test_frontend_contains_no_game_algorithm_implementations(self):
        root=Path(__file__).resolve().parents[2]
        self.assertEqual({p.name for p in (root/'src/core').iterdir()},{'types.ts','cars.ts'})
        forbidden=('core/algorithms/','core/engine/','core/events/','core/structures/','core/generation/','core/championship/','core/resources/','core/graph/')
        for path in (root/'src').rglob('*.ts*'):
            text=path.read_text(encoding='utf-8')
            self.assertFalse(any(pattern in text for pattern in forbidden),str(path))

    def test_false_fuel_dnf_is_fixed_for_every_circuit_and_lap_count(self):
        for name in ('grand-prix','desert-canyon','city-grid','route-divide'):
            for laps in (2,3):
                with self.subTest(circuit=name,laps=laps):
                    setup=circuit_setup(name,laps,True);setup['interactiveRefueling']=True
                    engine=RaceEngine(setup);finish(engine)
                    self.assertTrue(all(c['status']=='finished' for c in engine.cars),[(c['name'],c.get('reason')) for c in engine.cars])

    def test_numeric_ids_are_consistent_across_all_rankers_and_top_k(self):
        values=[dict(racerId=str(i),totalPoints=0,wins=0,sumOfFinishPositions=0,bestFastestLap=None) for i in range(20,0,-1)]
        expected=[str(i) for i in range(1,21)]
        for method in ('merge','quick','heap'):
            self.assertEqual([e['racerId'] for e in sorted_entries(values,method)[0]],expected)
        self.assertEqual([e['racerId'] for e in select_top_k(values,10,championship_compare,Recorder())],expected[:10])

    def test_mixed_graph_dfs_excludes_only_the_actual_reverse_arrival(self):
        vertices=[dict(id=i,x=i*10,y=0,type='Intersection',active=True) for i in range(3)]
        edges=[dict(id='a',**{'from':0,'to':1},distance=10,baseTime=1,fuelCost=1,difficulty=1,status='Open',isShortcut=False,directed=False),dict(id='b',**{'from':1,'to':2},distance=10,baseTime=1,fuelCost=1,difficulty=1,status='Open',isShortcut=False,directed=True)]
        request=dict(algorithm='dfs',vertices=vertices,edges=edges,source=0,target=2)
        result=execute(request)['result']
        self.assertFalse(result['hasCycle']);self.assertEqual(len(result['components']),1)
        self.assertIn('deadEnds',result);self.assertIn('alternatives',result)
        edges.append(dict(edges[1],id='c',**{'from':2,'to':0}))
        self.assertTrue(execute(request)['result']['hasCycle'])

    def test_live_cancellation_is_lazy_and_ids_cannot_be_reused(self):
        engine=RaceEngine(circuit_setup());events=engine.events
        road=engine.graph.original_edges[0]['id']
        entry=dict(eventId='cancelled-test',triggerTime=2,effect=dict(type='road-blockage',edgeId=road,blocked=True))
        events.schedule(entry);storage=len(events.frontier.heap.data)
        self.assertTrue(events.cancel(entry['eventId']))
        self.assertEqual(len(events.frontier.heap.data),storage)
        events.advance(3)
        self.assertNotEqual(engine.graph.edges[road]['status'],'Blocked')
        with self.assertRaises(ValueError):events.schedule(dict(entry,triggerTime=4))

    def test_live_scheduler_rejects_wrong_targets_and_missing_or_wrong_fields(self):
        engine=RaceEngine(circuit_setup());events=engine.events
        nitro=next(v['id'] for v in engine.graph.vertices.values() if v['type']=='NitroPickup')
        road=engine.graph.original_edges[0]['id']
        invalid=[dict(type='oil-spill',vertexId=nitro,duration=2,difficultyPenalty=1),dict(type='speed-restriction',edgeId=road,duration=2),dict(type='road-blockage',edgeId=road,blocked='yes'),dict(type='fuel-availability',vertexId=nitro,duration=2,active=False)]
        before=len(events.frontier.heap.data)
        for index,effect in enumerate(invalid):
            with self.subTest(effect=effect),self.assertRaises(ValueError):events.schedule(dict(eventId=f'invalid-{index}',triggerTime=1,effect=effect))
        self.assertEqual(len(events.frontier.heap.data),before)

    def test_public_tracks_are_exactly_the_canonical_inputs(self):
        root=Path(__file__).resolve().parents[2]
        for source in (root/'src/data/tracks').glob('*.json'):
            self.assertEqual(json.loads(source.read_text()),json.loads((root/'public/tracks'/source.name).read_text()))


class ApplicationTests(unittest.TestCase):
    def setUp(self):self.app=Application()
    def request(self,circuit='circuit-route-divide',mode='quick',laps=2):
        return dict(circuitId=circuit,mode=mode,laps=laps,initialNitro=3,eventsEnabled=False,resourcePlanId='dp')

    def test_bootstrap_exposes_complete_catalogue_and_backend_rankings(self):
        data=self.app.execute(dict(action='bootstrap'))
        self.assertEqual(len(data['circuits']),4)
        season=data['championship']
        for method in ('merge','quick','heap'):
            self.assertEqual([e['racerId'] for e in season['rankings'][method]],[1,2,3,4])
            self.assertEqual([e['racerId'] for e in season['traces'][method]['frames'][0]['entries']],[4,3,2,1])
            self.assertEqual([e['racerId'] for e in season['practiceTraces'][method]['frames'][-1]['entries']],[4,2,7,5,1,6,3,8])

    def test_advice_is_generated_by_the_same_python_resource_functions(self):
        for circuit in self.app.circuits.values():
            request=self.request(circuit['id'])
            advice=self.app.execute(dict(action='advice',request=request))
            self.assertTrue(advice['required'])
            self.assertTrue(any(p['feasible'] for p in advice['plans']))
            for plan in advice['plans']:
                self.assertLessEqual(plan['cost'],plan['budget'])
                self.assertEqual(len(plan['items']),len(set(plan['items'])))

    def test_unavailable_services_are_not_recommended(self):
        data=self.app.circuits['circuit-route-divide']
        for vertex in data['vertices']:
            if vertex['type']=='FuelStation':vertex['active']=False
        advice=resource_advice(data,self.request())
        self.assertTrue(all(not any(key.startswith('fuel-') for key in p['items']) for p in advice['plans']))

    def test_preparation_requires_a_feasible_choice_and_valid_settings(self):
        for change in ({'resourcePlanId':'missing'},{'initialNitro':4},{'laps':1},{'preset':'invalid'},{'eventsEnabled':'yes'}):
            with self.subTest(change=change),self.assertRaises(ValueError):self.app.execute(dict(action='prepare',request=dict(self.request(),**change)))

    def test_championship_scores_real_finished_sessions_once(self):
        for circuit in ('circuit-grand-prix','circuit-desert-canyon','circuit-city-grid'):
            reply=self.app.execute(dict(action='prepare',request=self.request(circuit,'championship')))
            session=reply['sessionId'];engine=race_sessions.sessions[session][0];finish(engine)
            result=self.app.observe(race_sessions.execute(dict(action='state',sessionId=session)))
            self.assertIn('championship',result)
            self.app.observe(race_sessions.execute(dict(action='state',sessionId=session)))
            race_sessions.execute(dict(action='close',sessionId=session))
        season=self.app.season();self.assertTrue(season['complete']);self.assertEqual(len(season['races']),3)
        self.assertEqual(sum(e['points'] for e in season['rankings']['merge']),3*(25+18+15+12))
        self.assertEqual(season['topK']['3'],season['rankings']['merge'][:3])

    def test_reset_invalidates_stale_prepared_grids(self):
        reply=self.app.execute(dict(action='prepare',request=self.request('circuit-grand-prix','championship')))
        engine=race_sessions.sessions[reply['sessionId']][0]
        self.app.reset();finish(engine)
        self.app.observe(race_sessions.execute(dict(action='state',sessionId=reply['sessionId'])))
        self.assertEqual(self.app.races,[])
        race_sessions.execute(dict(action='close',sessionId=reply['sessionId']))

    def test_later_preparation_invalidates_an_abandoned_championship_grid(self):
        first=self.app.execute(dict(action='prepare',request=self.request('circuit-grand-prix','championship')))
        second=self.app.execute(dict(action='prepare',request=self.request('circuit-grand-prix','championship')))
        finish(race_sessions.sessions[first['sessionId']][0]);self.app.observe(race_sessions.execute(dict(action='state',sessionId=first['sessionId'])))
        self.assertFalse(self.app.races)
        for reply in (first,second):race_sessions.execute(dict(action='close',sessionId=reply['sessionId']))

    def test_explorer_and_presets_recompute_after_a_road_change(self):
        data=self.app.circuits['circuit-grand-prix'];request=dict(vertices=data['vertices'],edges=data['edges'],source=0,target=2)
        comparison=self.app.execute(dict(action='compare',**request));self.assertEqual(len(comparison),4)
        self.assertGreater(len({tuple(r['edges']) for r in comparison}),1)
        explored=self.app.execute(dict(action='explore',**request));self.assertIsNotNone(explored['main'])
        for edge in request['edges']:
            if edge['from']==0:edge['status']='Blocked'
        blocked=self.app.execute(dict(action='explore',**request));self.assertIsNone(blocked['main'])


class MigratedAlgorithmCoverage(unittest.TestCase):
    def test_heaps_match_an_independent_order_for_all_input_families(self):
        for size in (0,1,10,100):
            random=Random(size+42);values=[random.integer(20)-10 for _ in range(size)]
            for values in (values,list(reversed(values)),[3]*size):
                heap=MinHeap(Recorder(),values=values)
                self.assertEqual([heap.pop() for _ in range(size)],sorted(values));self.assertIsNone(heap.pop())

    def test_bfs_dfs_components_and_alternative_bounds(self):
        for family in ('sparse','cyclic','dense','disconnected'):
            graph=graph_data(12,family,42)
            self.assertEqual(len(connected_components(graph)),2 if family=='disconnected' else 1)
            result=execute(dict(algorithm='dfs',vertices=list(graph.vertices.values()),edges=graph.original_edges,source=0,target=11))['result']
            self.assertEqual(result['hasCycle'],family in ('cyclic','dense'))
            alternatives=alternative_routes(graph,0,11,max_routes=2,max_edges=11,max_expansions=20)
            self.assertLessEqual(len(alternatives['routes']),2);self.assertLessEqual(alternatives['expansions'],20)
            for route in alternatives['routes']:self.assertEqual(len(route['vertices']),len(set(route['vertices'])))

    def test_routing_matches_bellman_ford_oracle_on_seeded_nonnegative_graphs(self):
        for seed in range(15):
            graph=graph_data(12,'dense',seed)
            expected={v:math.inf for v in graph.vertices};expected[0]=0
            for _ in range(len(graph.vertices)-1):
                for edge in graph.edges.values():expected[edge['to']]=min(expected[edge['to']],expected[edge['from']]+edge_cost(edge,'Balanced'))
            for astar in (False,True):
                result=shortest_path(graph,0,11,'Balanced',[],Recorder(),astar)
                self.assertAlmostEqual(result['scalarCost'],expected[11])

    def test_knapsack_matches_exhaustive_search_with_zero_costs_and_strict_examples(self):
        for seed in range(10):
            items,budget=resource_data(8,'zero-cost',Random(seed));dp=resources(dict(algorithm='knapsack',items=items,budget=budget),Recorder())
            expected=max(sum(item['benefit'] for i,item in enumerate(items) if mask>>i&1) for mask in range(1<<len(items)) if sum(item['cost'] for i,item in enumerate(items) if mask>>i&1)<=budget)
            self.assertEqual(dp['totalBenefit'],expected)
        for family in ('assignment','team-trap','team-granularity'):
            items,budget=resource_data(3,family,Random(42))
            dp=resources(dict(algorithm='knapsack',items=items,budget=budget),Recorder());greedy=resources(dict(algorithm='greedy',items=items,budget=budget),Recorder())
            self.assertGreater(dp['totalBenefit'],greedy['totalBenefit'])

    def test_all_sorts_and_top_k_match_independent_total_order(self):
        for size in (0,1,10,100):
            random=Random(size+42)
            entries=[dict(racerId=str(i+1),totalPoints=random.integer(5),wins=random.integer(3),sumOfFinishPositions=random.integer(10),bestFastestLap=None if i%2 else 40+random.next()) for i in range(size)]
            oracle=lambda e:(-e['totalPoints'],-e['wins'],e['sumOfFinishPositions'],e['bestFastestLap'] if e['bestFastestLap'] is not None else math.inf,int(e['racerId']))
            expected=sorted(entries,key=oracle)
            for values in (entries,expected,list(reversed(expected))):
                for method in ('merge','quick','heap'):self.assertEqual(sorted_entries(values,method)[0],expected)
                for k in (0,1,3,max(0,size-1),size):self.assertEqual(select_top_k(values,k,championship_compare,Recorder()),expected[:k])

    def test_generator_uses_backtracking_obstacles_and_validation_deterministically(self):
        for seed in (0,1,42,123,20261117):
            data=generate_track(seed)
            self.assertTrue(validate_track(data)['valid']);self.assertGreaterEqual(len(data['obstacleEdges']),2)
            self.assertEqual(data,generate_track(seed))
            self.assertEqual(data['generation']['mstEdges'],18)
        invalid=generate_track(42);invalid['edges']=[]
        self.assertFalse(validate_track(invalid)['valid'])

    def test_optional_fixed_route_refueling_dp(self):
        from python.racing.resources import refueling_dp
        self.assertFalse(refueling_dp([1001], 1000)['feasible'])
        self.assertEqual(refueling_dp([200, 200], 1000)['minStopTime'], 0)
        result = refueling_dp([600, 700], 1000)
        self.assertTrue(result['feasible'])
        self.assertEqual(result['minStopTime'], 2)
        self.assertGreaterEqual(result['buyAmounts'][0], 300)
        self.assertLessEqual(result['buyAmounts'][0], 400)
        self.assertFalse(refueling_dp([100, 1400], 1000)['feasible'])

    def test_event_queue_exact_ties_and_cancellation_use_the_shared_live_class(self):
        recorder=Recorder();queue=EventQueue(recorder)
        for entry in [(2,3,0,'a',None),(2,1,1,'b',None),(2,3,2,'c',None),(1,1,3,'cancel',None)]:queue.push(entry)
        self.assertTrue(queue.cancel('cancel'));self.assertFalse(queue.cancel('cancel'))
        output=[]
        while queue:output.append(queue.pop()[3])
        self.assertEqual(output,['b','a','c']);self.assertFalse(queue.heap.data)


if __name__=='__main__':unittest.main()
