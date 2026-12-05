"""Five reproducible studies of the exact Python functions used by the app/Lab.

Run: python -m python.racing.experiments --experiment all
Generation, correctness oracles, rendering and file I/O are outside timing.
Public function allocations and operation counters remain inside timing.
"""
import argparse
import csv
import json
import os
import platform
import statistics
import sys
from collections import deque, defaultdict
from datetime import datetime, timezone
from pathlib import Path
from time import perf_counter

from .common import Recorder
from .graph import Graph
from .exploration import breadth_first_search, depth_first_search, connected_components
from .routing import shortest_path
from .resources import resources
from .ranking import championship_compare, select_top_k
from .application import sorted_entries
from .structures import EventQueue


class Random:
    def __init__(self,seed):self.state=seed&0xffffffff
    def next(self):self.state=(1664525*self.state+1013904223)&0xffffffff;return self.state/4294967296
    def integer(self,maximum):return int(self.next()*maximum)


def edge(name,source,target,distance=10):
    return dict(id=name,**{'from':source,'to':target},distance=distance,baseTime=distance/15,fuelCost=max(.1,distance/40),difficulty=1,status='Open',isShortcut=False,directed=False)


def graph_data(size,family,seed):
    random=Random(seed)
    vertices=[dict(id=i,x=(i%16)*10,y=(i//16)*10,type='Intersection',active=True) for i in range(size)]
    edges=[];pairs=set()
    def add(a,b):
        pair=(min(a,b),max(a,b))
        if a==b or pair in pairs:return
        pairs.add(pair)
        first,last=vertices[a],vertices[b]
        distance=((first['x']-last['x'])**2+(first['y']-last['y'])**2)**.5
        edges.append(edge(f'e-{len(edges)}',a,b,max(1,distance)))
    for i in range(1,size):
        if family=='disconnected' and i==size//2:continue
        add(i-1,i)
    if family in ('cyclic','dense','proximity') and size>2:add(0,2)
    if family in ('dense','proximity'):
        for a in range(size):
            for b in range(a+2,size):
                if random.next()<(.12 if family=='dense' else .2):add(a,b)
    elif family=='grid':
        for i in range(size-16):add(i,i+16)
    return Graph(vertices,edges)


def timed(function):
    start=perf_counter();result=function();return result,(perf_counter()-start)*1000


def sample(case,family,size,seed,algorithm,run,runtime,counters,phase='run',selected=None):
    result=dict(caseId=case,family=family,size=size,seed=seed,algorithm=algorithm,phase=phase,run=run,runtimeMs=runtime,counters=counters)
    if selected is not None:result['selectedItems']=selected
    return result


def exploration(sizes,seed,runs,warmups):
    samples=[];checks=[]
    for size in sizes:
        for index,family in enumerate(('sparse','cyclic','dense','disconnected')):
            case_seed=(seed^size*2654435761^index)&0xffffffff;case=f'{family}-{size}';graph=graph_data(size,family,case_seed)
            expected_components=2 if family=='disconnected' else 1
            assert len(connected_components(graph))==expected_components
            order,parents,_,_=breadth_first_search(graph,0,Recorder())
            depths={0:0}
            for vertex in order[1:]:depths[vertex]=depths[parents[vertex]]+1
            assert all(depths[e['to']]<=depths[v]+1 for v in order for e in graph.neighbors(v))
            assert depth_first_search(graph,0,Recorder())[3]==(family in ('cyclic','dense') and size>2)
            checks.append(dict(caseId=case,passed=True,description='BFS depth certificate, reachable counters, cycle and component oracle.'))
            algorithms=[('BFS',breadth_first_search),('DFS',depth_first_search)]
            for run in range(-warmups+1,runs+1):
                for name,function in algorithms if run%2 else list(reversed(algorithms)):
                    recorder=Recorder();result,ms=timed(lambda:function(graph,0,recorder))
                    assert len(result[0])==len(order)
                    assert recorder.counters['examinedEdges']==sum(len(graph.neighbors(v)) for v in order)
                    if run>0:samples.append(sample(case,family,size,case_seed,name,run,ms,dict(recorder.counters)))
    return samples,checks


def routing(sizes,seed,runs,warmups):
    samples=[];checks=[]
    for size in sizes:
        for index,family in enumerate(('grid','proximity','corridor')):
            case_seed=(seed^size*2654435761^index)&0xffffffff;case=f'{family}-{size}';graph=graph_data(size,family,case_seed)
            a=shortest_path(graph,0,size-1,'Balanced',[],Recorder())
            b=shortest_path(graph,0,size-1,'Balanced',[],Recorder(),True)
            assert a and b and abs(a['scalarCost']-b['scalarCost'])<1e-8
            checks.append(dict(caseId=case,passed=True,description='Identical optimal costs under a checked geometric lower bound.'))
            for run in range(-warmups+1,runs+1):
                for astar in ([False,True] if run%2 else [True,False]):
                    recorder=Recorder();result,ms=timed(lambda:shortest_path(graph,0,size-1,'Balanced',[],recorder,astar))
                    if run>0:samples.append(sample(case,family,size,case_seed,'A*' if astar else 'Dijkstra',run,ms,dict(recorder.counters,scalarCost=result['scalarCost'],distance=result['distance'],pathLength=len(result['path']))))
    return samples,checks


def resource_data(size,family,random):
    examples={'assignment':([(6,30),(5,24),(5,24)],10),'team-trap':([(51,60),(50,55),(50,55)],100),'team-granularity':([(7,14),(6,11),(6,11)],12)}
    if family in examples:
        values,budget=examples[family];values=values+[(budget+1,0)]*max(0,size-len(values))
    else:
        budget=max(10,size*3);values=[(0 if family=='zero-cost' and i%5==0 else 1+random.integer(20),1+random.integer(50)) for i in range(size)]
    return [dict(id=f'item-{i:04}',label=f'Item {i}',cost=cost,benefit=benefit) for i,(cost,benefit) in enumerate(values)],budget


def knapsack(sizes,seed,runs,warmups):
    samples=[];checks=[]
    for size in sizes:
        for index,family in enumerate(('assignment','team-trap','team-granularity','random','zero-cost','mixed')):
            case_seed=(seed^size*2246822519^index)&0xffffffff;case=f'{family}-{size}'
            items,budget=resource_data(size,family,Random(case_seed))
            dp=resources(dict(algorithm='knapsack',items=items,budget=budget),Recorder());greedy=resources(dict(algorithm='greedy',items=items,budget=budget),Recorder())
            assert dp['totalBenefit']>=greedy['totalBenefit'] and dp['totalCost']<=budget and greedy['totalCost']<=budget
            if family in ('assignment','team-trap','team-granularity'):assert dp['totalBenefit']>greedy['totalBenefit']
            if size<=10:
                oracle=max(sum(item['benefit'] for i,item in enumerate(items) if mask>>i&1) for mask in range(1<<len(items)) if sum(item['cost'] for i,item in enumerate(items) if mask>>i&1)<=budget)
                assert dp['totalBenefit']==oracle
            checks.append(dict(caseId=case,passed=True,description='Budget feasibility; strict fixed counterexamples; exhaustive oracle for small cases.'))
            for run in range(-warmups+1,runs+1):
                for algorithm in (['knapsack','greedy'] if run%2 else ['greedy','knapsack']):
                    recorder=Recorder();result,ms=timed(lambda:resources(dict(algorithm=algorithm,items=items,budget=budget),recorder))
                    if run>0:samples.append(sample(case,family,size,case_seed,'0/1 Knapsack DP' if algorithm=='knapsack' else 'Greedy Knapsack',run,ms,dict(recorder.counters,totalBenefit=result['totalBenefit'],totalCost=result['totalCost'],budget=budget,dpStateCount=result['dpStateCount']),selected=result['selectedIds']))
    return samples,checks


def events(sizes,seed,runs,warmups):
    samples=[];checks=[]
    for size in sizes:
        for index,family in enumerate(('mixed','ties','cancellation')):
            case_seed=(seed^size^index)&0xffffffff;random=Random(case_seed);case=f'{family}-{size}'
            entries=[(2 if family=='ties' else random.integer(100),3 if family=='ties' else 1+random.integer(6),i,f'event-{i}',None) for i in range(size)]
            cancelled={e[3] for i,e in enumerate(entries) if family=='cancellation' and i%4==0}
            expected=[e[3] for e in sorted(entries,key=lambda e:e[:3]) if e[3] not in cancelled]
            for run in range(-warmups+1,runs+1):
                recorder=Recorder();queue=EventQueue(recorder)
                before=dict(recorder.counters)
                _,ms=timed(lambda:[queue.push(e) for e in entries]);deltas={k:v-before[k] for k,v in recorder.counters.items()}
                if run>0:samples.append(sample(case,family,size,case_seed,'Event queue',run,ms,deltas,'insert'))
                before=dict(recorder.counters)
                _,ms=timed(lambda:[queue.cancel(key) for key in cancelled]);deltas={k:v-before[k] for k,v in recorder.counters.items()}
                if run>0 and cancelled:samples.append(sample(case,family,size,case_seed,'Event queue',run,ms,deltas,'cancel'))
                def drain():
                    output=[]
                    while queue:output.append(queue.pop()[3])
                    return output
                before=dict(recorder.counters);output,ms=timed(drain);deltas={k:v-before[k] for k,v in recorder.counters.items()}
                assert output==expected and not queue.heap.data
                if run>0:samples.append(sample(case,family,size,case_seed,'Event queue',run,ms,deltas,'extract'))
            checks.append(dict(caseId=case,passed=True,description='Exact time/priority/sequence order and lazy-cancellation certificate.'))
    return samples,checks


def ranking(sizes,seed,runs,warmups):
    samples=[];checks=[]
    for size in sizes:
        for index,family in enumerate(('random','sorted','nearly-sorted','reverse-sorted','duplicates')):
            case_seed=(seed^size^index)&0xffffffff;random=Random(case_seed);case=f'{family}-{size}'
            entries=[dict(racerId=str(i+1),totalPoints=10 if family=='duplicates' else random.integer(200),wins=0 if family=='duplicates' else random.integer(5),sumOfFinishPositions=0 if family=='duplicates' else random.integer(50),bestFastestLap=None) for i in range(size)]
            oracle=lambda e:(-e['totalPoints'],-e['wins'],e['sumOfFinishPositions'],e['bestFastestLap'] if e['bestFastestLap'] is not None else float('inf'),int(e['racerId']))
            expected=sorted(entries,key=oracle)
            if family in ('sorted','nearly-sorted'):entries=list(expected)
            if family=='nearly-sorted' and size>1:entries[0],entries[1]=entries[1],entries[0]
            if family=='reverse-sorted':entries=list(reversed(expected))
            ks=list(dict.fromkeys([1,min(5,size),max(1,size-1)]))
            for run in range(-warmups+1,runs+1):
                for method,k in [(m,size) for m in ('merge','quick','heap')]+[('top-k',k) for k in ks]:
                    def execute():
                        if method!='top-k':return sorted_entries(entries,method)
                        recorder=Recorder()
                        def compare(a,b):recorder.count('comparisons');return championship_compare(a,b)
                        return select_top_k(entries,k,compare,recorder),recorder
                    (output,recorder),ms=timed(execute)
                    assert output==expected[:k]
                    if run>0:samples.append(sample(case,family,size,case_seed,{'merge':'Merge Sort','quick':'Quick Sort','heap':'Heap Sort'}.get(method,f'Top-K (k={k})'),run,ms,dict(recorder.counters,k=k,inputEntries=size,outputEntries=len(output))))
            checks.append(dict(caseId=case,passed=True,description='Every complete ranking/top-k matches independent five-tier numeric-ID oracle.'))
    return samples,checks


def write_bundle(bundle,directory):
    directory.mkdir(parents=True,exist_ok=True);prefix=directory/f"experiment-{bundle['experiment']}"
    prefix.with_suffix('.json').write_text(json.dumps(bundle,indent=2))
    keys=list(dict.fromkeys(key for row in bundle['samples'] for key in row['counters']))
    fields=['caseId','family','size','seed','algorithm','phase','run','runtimeMs','selectedItems']+keys
    with open(str(prefix)+'.raw.csv','w',newline='',encoding='utf-8') as output:
        writer=csv.DictWriter(output,fieldnames=fields);writer.writeheader()
        for row in bundle['samples']:writer.writerow({**{k:v for k,v in row.items() if k!='counters'},**row['counters']})
    groups=defaultdict(list)
    for row in bundle['samples']:groups[(row['family'],row['size'],row['algorithm'],row['phase'])].append(row)
    summaries=[]
    for (family,size,algorithm,phase),rows in groups.items():
        values=[row['runtimeMs'] for row in rows]
        summaries.append(dict(family=family,size=size,algorithm=algorithm,phase=phase,runs=len(rows),meanMs=statistics.mean(values),medianMs=statistics.median(values),stddevMs=statistics.pstdev(values),minMs=min(values),maxMs=max(values)))
    with open(str(prefix)+'.summary.csv','w',newline='',encoding='utf-8') as output:
        writer=csv.DictWriter(output,fieldnames=list(summaries[0]));writer.writeheader();writer.writerows(summaries)
    table=['| Family | Size | Algorithm | Phase | Mean ms | Median ms | SD ms |','|---|---:|---|---|---:|---:|---:|']+[f"|{r['family']}|{r['size']}|{r['algorithm']}|{r['phase']}|{r['meanMs']:.6f}|{r['medianMs']:.6f}|{r['stddevMs']:.6f}|" for r in summaries]
    interpretation={1:'Visited/examined counts support O(V+E); dense edge counts grow quadratically. Alternative enumeration is excluded.',2:'A* costs match Dijkstra. Compare expansion counts rather than claiming a universal speedup; zero fallback can make counts equal.',3:'DP is pseudo-polynomial in budget. The supplied and two team-created examples demonstrate strict greedy failures; exhaustive subsets validate small cases.',4:'Heap insertion/extraction are logarithmic per operation. Cancel marks a tombstone; retained memory is released at extraction. Live expiry/effect semantics are additionally covered by backend tests.',5:'Complete orders match. Small k avoids a full sort, while k near n offers less advantage. Quick Sort retains an O(n²) worst case.'}[bundle['experiment']]
    report=f"# Experiment {bundle['experiment']}: {bundle['title']}\n\n## Objective and procedure\n\n"+'\n\n'.join(bundle['methodology'])+'\n\n## Hardware/software environment\n\n'+json.dumps(bundle['environment'],indent=2)+f"\n\n## Inputs and reproduction\n\nSeed {bundle['config']['seed']}; sizes {bundle['config']['sizes']}; {bundle['config']['warmups']} warm-ups and {bundle['config']['runs']} measured runs.\n\n`python -m python.racing.experiments --experiment {bundle['experiment']}`\n\n## Results\n\n"+'\n'.join(table)+'\n\n## Interpretation\n\n'+interpretation+'\n\n## Limitations\n\nMeasured runtime is not a complexity proof. JIT is absent in Python but allocation, interpreter overhead, timer resolution, system load and GC still affect measurements. Initialization policy is stated above. Raw JSON/CSV is retained.\n\n## Conclusion\n\nAll recorded correctness certificates passed for these inputs. No universal algorithm speed winner is claimed.\n'
    Path(str(prefix)+'.report.md').write_text(report,encoding='utf-8')


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--experiment',choices=['all','1','2','3','4','5'],default='all');parser.add_argument('--seed',type=int,default=20261117)
    parser.add_argument('--runs',type=int,default=5);parser.add_argument('--warmups',type=int,default=2);parser.add_argument('--sizes');parser.add_argument('--output',type=Path,default=Path('experiments/results'))
    options=parser.parse_args()
    if not 5<=options.runs<=30 or not 1<=options.warmups<=10 or not 0<=options.seed<=0xffffffff:parser.error('Use 5–30 runs, 1–10 warm-ups and a uint32 seed.')
    defaults={1:[64,256,1024],2:[16,64,128,256],3:[10,20,50,100],4:[100,1000,10000],5:[10,50,100,500]}
    functions={1:exploration,2:routing,3:knapsack,4:events,5:ranking};titles={1:'BFS and DFS',2:'Dijkstra and A*',3:'DP and Greedy resources',4:'Event priority queue',5:'Sorting and top-k'}
    for number in range(1,6) if options.experiment=='all' else [int(options.experiment)]:
        sizes=list(map(int,options.sizes.split(','))) if options.sizes else defaults[number]
        if not 2<=len(sizes)<=8 or len(set(sizes))!=len(sizes) or any(s<3 or s>(100000 if number==4 else 2000) for s in sizes):parser.error('Use 2–8 distinct sizes between 3 and the study limit.')
        samples,checks=functions[number](sizes,options.seed,options.runs,options.warmups)
        bundle=dict(schemaVersion=1,experiment=number,title=titles[number],generatedAt=datetime.now(timezone.utc).isoformat(),environment=dict(runtime=f'Python {platform.python_version()}',platform=platform.platform(),architecture=platform.machine(),cpu=platform.processor(),logicalCpus=os.cpu_count(),execution='CPython, one process, same backend functions as gameplay and Lab'),config=dict(seed=options.seed,runs=options.runs,warmups=options.warmups,sizes=sizes),samples=samples,checks=checks,counterDescriptions={key:key for row in samples for key in row['counters']},methodology=['Deterministic datasets and identical inputs are shared between competing algorithms.','Correctness checks and dataset generation are outside timing; rendering, file I/O and artificial delays are excluded.','Timing includes public-function allocations and counters; graph construction is excluded. Event-queue construction is outside insertion/extraction intervals.','Warm-ups precede measured runs. Competing search/resource algorithm order alternates; repeated runs publish mean, median and population standard deviation.'])
        write_bundle(bundle,options.output);print(f"Experiment {number}: {len(samples)} samples; {len(checks)} correctness groups passed.")


if __name__=='__main__':main()
