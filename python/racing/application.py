"""Authoritative application services. React receives views, never runs algorithms."""
from copy import deepcopy
import json
import math
from pathlib import Path
from threading import RLock

from .common import Recorder, PRESETS, NORMALIZATION, validate_integer, FUEL_CAPACITY
from .graph import Graph
from .exploration import analyze, breadth_first_search, alternative_routes
from .routing import shortest_path
from .resources import resources
from .journey import fuel_journey
from .opponents import race_waypoints
from .generation import mst, placement
from .ranking import merge_sort, quick_sort, heap_sort, select_top_k, championship_compare
from .sessions import race_sessions

ROOT = Path(__file__).resolve().parents[2]
COLORS = ['#ef3340', '#ff8700', '#51d8ef', '#9067ee', '#efb52f', '#56cb8d', '#ff72b6', '#7896c8']
NAMES = {1:'You', 2:'Main Apex', 3:'Shortcut Phantom', 4:'Metric Shadow'}
CALENDAR = ['circuit-grand-prix', 'circuit-desert-canyon', 'circuit-city-grid']
KINDS = {'Start':'start', 'Finish':'finish', 'Checkpoint':'checkpoint', 'FuelStation':'fuel', 'NitroPickup':'nitro', 'DeadEnd':'dead-end'}


def track_view(data):
    vertices = []
    for vertex in data['vertices']:
        kind = KINDS.get(vertex['type'], 'intersection')
        label = ('Start / finish' if kind == 'start' else f"Checkpoint {vertex['checkpointOrder']:02}" if kind == 'checkpoint'
                 else f"{vertex['type']} (V{vertex['id']})")
        vertices.append(dict(id=vertex['id'], x=vertex['x'], y=vertex['y'], kind=kind, label=label,
                             coreType=vertex['type'], active=vertex.get('active',False),
                             **({'checkpointOrder':vertex['checkpointOrder']} if 'checkpointOrder' in vertex else {})))
    roads = [dict(id=edge['id'], **{'from':edge['from'],'to':edge['to']}, status=edge['status'].lower(),
                  shortcut=edge['isShortcut'], directed=edge['directed'],
                  routing={key:edge[key] for key in ('distance','baseTime','fuelCost','difficulty','speedCap') if key in edge}) for edge in data['edges']]
    return {'name':data['name'],'vertices':vertices,'roads':roads}


def circuit_view(data):
    return dict(id=data['id'],title=data['name'],description=data.get('description','Seeded circuit: Prim, backtracking and physical validation.'),
                kind='live',track=track_view(data),lapOptions=[2,3],defaultLaps=2,initialFuel=FUEL_CAPACITY,nitroCapacity=3,defaultNitro=3,
                presets=['balanced','speed','economy','safety'],eventsConfigurable=True)


def goals_for(data):
    return [v['id'] for v in merge_sort([v for v in data['vertices'] if v['type']=='Checkpoint'],lambda a,b:a['checkpointOrder']-b['checkpointOrder'])]


def validate_track(data):
    errors=[]
    try:
        graph=Graph(data['vertices'],data['edges'])
        starts=[v['id'] for v in data['vertices'] if v['type']=='Start']
        checkpoints=goals_for(data)
        if len(starts)!=1: errors.append('Exactly one Start is required.')
        if len(checkpoints)<10: errors.append('At least ten mandatory checkpoints are required.')
        orders=[graph.vertices[v].get('checkpointOrder') for v in checkpoints]
        if orders!=list(range(1,len(orders)+1)): errors.append('Checkpoint orders must be contiguous.')
        if sum(e['isShortcut'] for e in data['edges'])<2: errors.append('At least two shortcut roads are required.')
        if not any(v['type']=='DeadEnd' for v in data['vertices']): errors.append('A dead end is required.')
        for kind in ('FuelStation','NitroPickup'):
            if not any(v['type']==kind and v.get('active') for v in data['vertices']): errors.append(f'An active {kind} is required.')
        if errors: return {'valid':False,'errors':errors}
        start=starts[0]
        if len(breadth_first_search(graph,start,Recorder())[0])!=len(graph.vertices): errors.append('Every vertex must be reachable from Start.')
        for vertex in data['vertices']:
            if vertex['type']=='DeadEnd' and any(e['directed'] and shortest_path(graph,e['to'],start,'Balanced',[],Recorder()) for e in graph.neighbors(vertex['id'])):
                errors.append(f"Vertex {vertex['id']} is not a physical dead end.")
        current=start
        for goal in checkpoints+[start]:
            if shortest_path(graph,current,goal,'Balanced',[],Recorder()) is None: errors.append(f'Unreachable mandatory leg {current} to {goal}.')
            current=goal
        primary=shortest_path(graph,start,checkpoints[-1],'Balanced',[],Recorder())
        if primary and not alternative_routes(graph,start,checkpoints[-1],primary['edgeIds'],max_routes=1)['routes']: errors.append('A second simple route is required.')
        if fuel_journey(graph,start,(checkpoints+[start])*3,FUEL_CAPACITY) is None: errors.append('No feasible three-lap fuel plan exists.')
    except (ValueError,KeyError,TypeError) as error:
        errors.append(str(error))
    return {'valid':not errors,'errors':errors}


def generate_track(seed):
    """Connected undirected candidates -> Prim -> extra roads -> placement -> directions -> validation."""
    state=validate_integer(seed,'seed',0,0xffffffff)
    def random():
        nonlocal state
        state=(state*1664525+1013904223)&0xffffffff
        return state/4294967296
    for attempt in range(10):
        count=18
        vertices=[]
        for index in range(count):
            angle=index/count*math.tau
            radius=.9+.2*random()
            vertices.append(dict(id=index,x=round(500+380*math.cos(angle)*radius),y=round(400+300*math.sin(angle)*radius),type='Intersection',active=True))
        vertices.append(dict(id=count,x=vertices[2]['x']+70,y=vertices[2]['y']+70,type='DeadEnd',active=True))
        edges=[]
        def road(name,source,target,shortcut=False):
            distance=math.ceil(math.dist((vertices[source]['x'],vertices[source]['y']),(vertices[target]['x'],vertices[target]['y'])))
            return dict(id=name,**{'from':source,'to':target},distance=distance,baseTime=max(1,distance/(22 if shortcut else 15)),
                        fuelCost=max(1,distance/45),difficulty=4 if shortcut else 2,status='Open',directed=False,isShortcut=shortcut)
        for index in range(count): edges.append(road(f'road-{index+1}',index,(index+1)%count))
        edges.append(road('spur',2,count))
        tree=mst({'vertices':vertices,'edges':edges},Recorder())['mstEdges']
        if len(tree)!=len(vertices)-1: continue
        used={e['id'].removesuffix('~rev') for e in tree}
        backbone=[deepcopy(e) for e in edges if e['id'] in used]
        backbone.extend(deepcopy(e) for e in edges if e['id'] not in used)
        backbone.extend([road('shortcut-1',1,7,True),road('shortcut-2',10,16,True)])
        assigned=placement({'vertices':vertices,'edges':backbone,'constraints':dict(minCheckpointCount=10,minFuelStations=2,minNitroPickups=2,minStationSpacing=100,minObstacleCount=2,minObstacleSpacing=80)},Recorder())
        if not assigned['success']: continue
        vertices=assigned['vertices']
        for edge in backbone: edge['directed']=True
        # Shared forward bypasses provide legal recovery and fuel access without
        # changing the mandatory checkpoint sequence or removing the MST roads.
        for index in range(1,count-1,3):
            original=edges[index]
            a,b=vertices[original['from']],vertices[original['to']]
            length=max(1,math.hypot(b['x']-a['x'],b['y']-a['y']))
            junction=dict(id=len(vertices),x=round((a['x']+b['x'])/2-(b['y']-a['y'])/length*40),y=round((a['y']+b['y'])/2+(b['x']-a['x'])/length*40),type='FuelStation',active=True)
            vertices.append(junction)
            for part,source,target in [(0,a,junction),(1,junction,b)]:
                distance=math.ceil(math.hypot(target['x']-source['x'],target['y']-source['y']))
                backbone.append(dict(original,id=f'bypass-{index}-{part}',**{'from':source['id'],'to':target['id']},distance=distance,baseTime=distance/15,fuelCost=original['fuelCost']*distance/max(1,original['distance']),directed=True))
        data=dict(id=f'generated-{seed}',name=f'Generated circuit {seed}',vertices=vertices,edges=backbone,obstacleEdges=assigned['obstacleEdges'],generation=dict(seed=seed,attempt=attempt+1,mstEdges=len(tree),backtracks=assigned['backtracks']))
        validation=validate_track(data)
        if validation['valid']: return data
    raise ValueError('Failed to generate a valid circuit after ten attempts.')


def resource_advice(data, request):
    graph=Graph(data['vertices'],data['edges'])
    start=next(v['id'] for v in data['vertices'] if v['type']=='Start')
    checkpoints=goals_for(data)
    preset=request.get('preset','balanced').capitalize()
    lap=[start]+checkpoints+[start]
    items=[]; candidates={}
    for vertex in data['vertices']:
        if not vertex.get('active') or vertex['type'] not in ('FuelStation','NitroPickup') or vertex['type']=='NitroPickup' and request['initialNitro']>=3: continue
        penalty=math.inf
        for source,target in zip(lap,lap[1:]):
            direct=shortest_path(graph,source,target,preset,[],Recorder())
            first=shortest_path(graph,source,vertex['id'],preset,[],Recorder())
            last=shortest_path(graph,vertex['id'],target,preset,[],Recorder())
            if direct and first and last: penalty=min(penalty,max(0,first['time']+last['time']-direct['time']))
        if not math.isfinite(penalty): continue
        key=('fuel' if vertex['type']=='FuelStation' else 'nitro')+f"-{vertex['id']}"
        candidates[key]=vertex['id']
        items.append(dict(id=key,label=f"{vertex['type']} at vertex {vertex['id']}",cost=math.ceil(penalty*10),benefit=45 if vertex['type']=='FuelStation' else 35))
    plans=[]
    for algorithm in ('knapsack','greedy'):
        plan=resources(dict(algorithm=algorithm,items=items,budget=200),Recorder())
        goals=race_waypoints(graph,start,checkpoints,request['laps'],[candidates[key] for key in plan['selectedIds']])
        feasible=fuel_journey(graph,start,goals,FUEL_CAPACITY,preset,allow_early_refuel=True) is not None
        plans.append(dict(id=plan['method'],label='Optimal (DP)' if algorithm=='knapsack' else 'Greedy (Fast)',method=plan['method'],feasible=feasible,
                          explanation=f"{'Dynamic programming maximizes' if algorithm=='knapsack' else 'Greedy approximates'} resource utility under the detour budget. Benefit {plan['totalBenefit']}; selected stations are checked against a complete physical fuel plan.",
                          items=plan['selectedIds'],cost=plan['totalCost'],budget=200,budgetLabel='tenths of a second of estimated detour penalty'))
    return {'required':True,'plans':plans}


def sorted_entries(entries,method,trace=False):
    recorder=Recorder(trace,2000)
    def compare(left,right):
        recorder.count('comparisons');return championship_compare(left,right)
    function={'merge':merge_sort,'quick':quick_sort,'heap':heap_sort}[method]
    output=function(entries,compare,recorder)
    return output,recorder


def standing(entry):
    racer=int(entry['racerId'])
    return dict(racerId=racer,name=NAMES.get(racer,f'Racer {racer}'),color=COLORS[(racer-1)%len(COLORS)],points=entry['totalPoints'],wins=entry['wins'],sumOfPositions=entry['sumOfFinishPositions'],fastestLap=entry['bestFastestLap'])


def sorting_trace(entries,method,metadata=None):
    start=list(reversed(sorted_entries(entries,'merge')[0]))
    ordered,recorder=sorted_entries(start,method,True)
    def view(entry): return dict(metadata[str(entry['racerId'])]) if metadata else standing(entry)
    frames=[dict(phase='Starting order',entries=[view(e) for e in start],comparisons=0,activeIds=[])]
    for step in recorder.steps:
        if 'array' not in step: continue
        snapshot=[view(e) for e in step['array']]
        previous=frames[-1]['entries']
        frames.append(dict(phase={'merge':'Merging sorted groups','quick':'Partitioning around pivot','heap':'Extracting heap root'}[method],entries=snapshot,comparisons=step['counters']['comparisons'],activeIds=[e['racerId'] for i,e in enumerate(snapshot) if e['racerId']!=previous[i]['racerId']]))
    frames.append(dict(phase='Sorting complete',entries=[view(e) for e in ordered],comparisons=recorder.counters['comparisons'],activeIds=[]))
    return {'frames':frames,'comparisons':recorder.counters['comparisons']}


PRACTICE=[dict(racerId=str(i+1),totalPoints=points,wins=wins,sumOfFinishPositions=position,bestFastestLap=lap) for i,(points,wins,position,lap) in enumerate([(18,0,5,48),(40,1,4,45),(12,0,8,50),(40,2,3,46),(25,1,6,47),(18,0,5,48),(33,1,5,44),(8,0,9,None)])]
PRACTICE_METADATA={entry['racerId']:dict(standing(entry),name=f"Racer {entry['racerId']}") for entry in PRACTICE}


class Application:
    def __init__(self):
        self.lock=RLock()
        self.circuits={path.stem:json.loads(path.read_text()) for path in (ROOT/'src/data/tracks').glob('circuit-*.json')}
        self.generation=0;self.attempt=0;self.prepared={}
        self.reset()

    def reset(self):
        self.generation+=1;self.attempt+=1;self.races=[];self.prepared={}
        self.entries=[dict(racerId=str(i),totalPoints=0,wins=0,sumOfFinishPositions=0,bestFastestLap=None) for i in NAMES]

    def season(self):
        rankings={method:[standing(e) for e in sorted_entries(self.entries,method)[0]] for method in ('merge','quick','heap')}
        top={str(k):[standing(e) for e in select_top_k(self.entries,k,championship_compare,Recorder())] for k in range(len(self.entries)+1)}
        total={key:0 for key in NAMES};history=[]
        for index,race in enumerate(self.races):
            for result in race['results']:total[result['racerId']]+=result['points']
            history.append(dict(race=f'Race {index+1}',**{f'racer{key}':value for key,value in total.items()}))
        return dict(complete=len(self.races)==len(CALENDAR),nextCircuitId=CALENDAR[len(self.races)] if len(self.races)<len(CALENDAR) else None,
                    races=deepcopy(self.races),rankings=rankings,topK=top,pointsHistory=history,
                    traces={method:sorting_trace(self.entries,method) for method in ('merge','quick','heap')},
                    practiceTraces={method:sorting_trace(PRACTICE,method,PRACTICE_METADATA) for method in ('merge','quick','heap')})

    def observe(self,reply):
        with self.lock:
            prepared=self.prepared.get(reply.get('sessionId'))
            if reply.get('state',{}).get('phase')!='finished' or not prepared: return reply
            generation,attempt,round_index,circuit_id=prepared
            if generation!=self.generation or attempt!=self.attempt or round_index!=len(self.races): return reply
            results=reply['results']
            if {int(r['racerId']) for r in results}!=set(NAMES): raise ValueError('Invalid championship racer set.')
            for entry in self.entries:
                result=next(r for r in results if r['racerId']==entry['racerId'])
                entry['totalPoints']+=result['pointsAwarded'];entry['sumOfFinishPositions']+=result['finishPosition']
                entry['wins']+=int(result['finishPosition']==1 and result['finishTime'] is not None)
                if result['fastestLap'] is not None:entry['bestFastestLap']=min(entry['bestFastestLap'] if entry['bestFastestLap'] is not None else math.inf,result['fastestLap'])
            self.races.append(dict(id=f'season-{self.generation}-round-{round_index+1}',name=self.circuits[circuit_id]['name'],results=[dict(racerId=int(r['racerId']),name=NAMES[int(r['racerId'])],position=r['finishPosition'],status='finished' if r['finishTime'] is not None else 'dnf',finishTime=r['finishTime'],fastestLap=r['fastestLap'],points=r['pointsAwarded']) for r in results]))
            self.prepared.pop(reply['sessionId'],None)
            reply['championship']=self.season()
            return reply

    def validate_request(self,request):
        if not isinstance(request,dict):raise ValueError('Race request must be an object.')
        circuit=self.circuits.get(request.get('circuitId'))
        if circuit is None:raise ValueError('Unknown circuit.')
        validate_integer(request.get('laps'),'laps',2,3);validate_integer(request.get('initialNitro'),'initialNitro',0,3)
        if not isinstance(request.get('eventsEnabled'),bool):raise ValueError('eventsEnabled must be boolean.')
        if request.get('preset','balanced').capitalize() not in PRESETS:raise ValueError('Unknown preset.')
        if request.get('mode') not in ('quick','championship'):raise ValueError('Unknown race mode.')
        if request['mode']=='championship' and (len(self.races)>=len(CALENDAR) or request['circuitId']!=CALENDAR[len(self.races)]):raise ValueError('Use the next championship circuit.')
        return circuit

    def execute(self,request):
        with self.lock:
            action=request.get('action')
            if action=='bootstrap':return dict(circuits=[circuit_view(self.circuits[key]) for key in CALENDAR+['circuit-route-divide']]+[circuit_view(v) for k,v in self.circuits.items() if k.startswith('generated-')],championship=self.season(),presets=PRESETS,normalization=NORMALIZATION)
            if action=='reset-season':self.reset();return self.season()
            if action=='generate':
                data=generate_track(request.get('seed'));self.circuits[data['id']]=data;return circuit_view(data)
            if action=='validate-track':return validate_track(request['track'])
            if action=='explore':return analyze(Graph(request['vertices'],request['edges']),request['source'],request['target'],request.get('limits'))
            if action=='compare':
                graph=Graph(request['vertices'],request['edges']);output=[]
                for preset in PRESETS:
                    route=shortest_path(graph,request['source'],request['target'],preset,[],Recorder())
                    output.append(dict(preset=preset.lower(),status='available' if route else 'unreachable',vertices=route['path'] if route else [],edges=[e.removesuffix('~rev') for e in route['edgeIds']] if route else [],metrics=dict(distance=route['distance'],time=route['time'],cost=route['scalarCost']) if route else None,weights=PRESETS[preset]))
                return output
            if action=='sorting-trace':return sorting_trace(request['entries'],request.get('method','merge'),request.get('metadata'))
            data=self.validate_request(request.get('request'))
            settings=request['request']
            if action=='advice':return resource_advice(data,settings)
            if action=='prepare':
                advice=resource_advice(data,settings)
                plan=next((p for p in advice['plans'] if p['id']==settings.get('resourcePlanId') and p['feasible']),None)
                if plan is None:raise ValueError('Select a feasible resource recommendation before preparing the race.')
                services=[int(key.rsplit('-',1)[1]) for key in plan['items']]
                hazards=[]
                if settings['eventsEnabled']:
                    ordinary=[e for e in data['edges'] if not e['isShortcut'] and e['status']=='Open']
                    hazards.append(dict(eventId='speed-restriction-sector',triggerTime=12,effect=dict(type='speed-restriction',edgeId=ordinary[0]['id'],duration=15,speedCap=45)))
                    obstacles=data.get('obstacleEdges',[ordinary[min(2,len(ordinary)-1)]['id']])
                    for index,edge_id in enumerate(obstacles):hazards.append(dict(eventId=f'oil-spill-{index}',triggerTime=24+index,effect=dict(type='oil-spill',edgeId=edge_id,duration=20,difficultyPenalty=2,speedCap=40)))
                setup=dict(trackName=data['name'],vertices=data['vertices'],edges=data['edges'],startVertexId=next(v['id'] for v in data['vertices'] if v['type']=='Start'),laps=settings['laps'],initialFuel=FUEL_CAPACITY,initialNitro=settings['initialNitro'],selectedServices=services,preset=settings.get('preset','balanced').capitalize(),events=hazards,interactiveRefueling=True)
                if settings.get('carId'):setup['carId']=settings['carId']
                if data.get('mainRoute'):setup['mainRoute']=data['mainRoute']
                if settings['eventsEnabled']:setup['roadblockSeed']=validate_integer(settings.get('roadblockSeed',42),'roadblockSeed',0,0xffffffff)
                reply=race_sessions.execute(dict(action='create',setup=setup))
                if settings['mode']=='championship':
                    self.attempt+=1;self.prepared[reply['sessionId']]=(self.generation,self.attempt,len(self.races),data['id'])
                return reply
            raise ValueError('Unknown application action.')


application=Application()
