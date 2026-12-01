import { lazy, Suspense, useState } from 'react';
import { HeapLab } from './HeapLab';
import { SearchLab } from './SearchLab';
import { EventLab } from './EventLab';
import { previewTrack } from '../../fixtures/preview-track';
import type { TrackMapData } from '../../components/map/map-model';
import { ExperimentLab } from './ExperimentLab';
import type { LabAlgorithm } from '../../adapters/algorithm-lab';
import type { CircuitChoice } from '../../adapters/race-setup';
const AlgorithmWorkbench = lazy(() => import('./AlgorithmWorkbench').then((module) => ({ default: module.AlgorithmWorkbench })));

export function AlgorithmLab({ showLabels = true, track = previewTrack, algorithms, circuits = [], onTrackChange }: {
  showLabels?: boolean; track?: TrackMapData; algorithms?: readonly LabAlgorithm[];
  circuits?: readonly Pick<CircuitChoice, 'id' | 'title' | 'track'>[];
  onTrackChange?: (track: TrackMapData) => void;
}) {
  const [workspace, setWorkspace] = useState('workbench');
  const selected = circuits.find(circuit => circuit.track.name === track.name);
  const trackKey = JSON.stringify(track);
  return <>
    <section className="panel lab-circuit-controls" aria-label="Lab circuit selection">
      <div className="field-group"><label htmlFor="lab-circuit">Circuit</label><select id="lab-circuit" value={selected?.id ?? ''} disabled={!onTrackChange || !circuits.length} onChange={event => {
        const circuit = circuits.find(item => item.id === event.target.value);
        if (circuit) onTrackChange?.(circuit.track);
      }}>{!selected && <option value="">{track.name}</option>}{circuits.map(circuit => <option key={circuit.id} value={circuit.id}>{circuit.title}</option>)}</select></div>
      <div><p>Current track: <strong>{track.name}</strong></p><p className="small-text">Changing circuits resets track-based inputs, event scenarios and replay.</p></div>
    </section>
    <div className="workspace-switch" role="group" aria-label="Lab workspace">
      <button aria-pressed={workspace === 'workbench'} onClick={() => setWorkspace('workbench')}>Algorithm workbench</button>
      <button aria-pressed={workspace === 'heap'} onClick={() => setWorkspace('heap')}>Binary heap</button>
      <button aria-pressed={workspace === 'search'} onClick={() => setWorkspace('search')}>BFS / DFS exploration</button>
      <button aria-pressed={workspace === 'events'} onClick={() => setWorkspace('events')}>Event simulation</button>
      <button aria-pressed={workspace === 'experiments'} onClick={() => setWorkspace('experiments')}>Experiment results</button>
    </div>
    {workspace === 'heap' && <HeapLab />}
    {workspace === 'search' && <SearchLab key={trackKey} showLabels={showLabels} track={track} />}
    {workspace === 'events' && <EventLab showLabels={showLabels} track={track} />}
    {workspace === 'experiments' && <ExperimentLab />}
    {workspace === 'workbench' && <Suspense fallback={<p className="lab-message">Loading algorithm workbench...</p>}><AlgorithmWorkbench key={trackKey} track={track} showLabels={showLabels} algorithms={algorithms} /></Suspense>}
  </>;
}
