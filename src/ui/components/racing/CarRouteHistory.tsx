import type { RaceViewState } from '../../adapters/race-view';
import { formatRaceTime } from '../../adapters/race-view';
import type { EngineRoadTraversal } from '../../../shared/race-contracts';
import { mapVertexName } from '../map/map-model';

/** Presents recorded engine movements and plans; never infers or calculates routes. */
export function CarRouteHistory({ state }: { state: RaceViewState }) {
  const vertexName = (id: number) => {
    const vertex = state.track.vertices.find(item => item.id === id);
    return vertex ? mapVertexName(vertex) : `Junction ${id}`;
  };
  const path = (ids: readonly string[]) => {
    const steps = ids.map(id => {
      const road = state.track.roads.find(item => item.id === id.replace(/~rev$/, ''));
      return road ? { from: id.endsWith('~rev') ? road.to : road.from, to: id.endsWith('~rev') ? road.from : road.to } : null;
    });
    if (!steps.length) return 'No route available.';
    return steps.map((step, index) => step ? `${index === 0 ? `${vertexName(step.from)} → ` : ''}${vertexName(step.to)}` : 'Unknown road').join(' → ');
  };
  const travelledPath = (roads: readonly EngineRoadTraversal[]) => roads.map((road, index) => {
    const lapStart = index === 0 || roads[index - 1].lap !== road.lap;
    const start = lapStart ? `${index ? ' | ' : ''}Lap ${road.lap}: ${vertexName(road.from)}` : '';
    return `${start}${road.retreat ? ' ↩ ' : ' → '}${road.interrupted ? `turn back before ${vertexName(road.to)}` : vertexName(road.to)}${!road.completed && !road.interrupted ? ' (in progress)' : ''}`;
  }).join('');
  return <section className="panel car-route-panel" aria-labelledby="car-route-title">
    <div className="panel-heading"><div><p className="eyebrow">ROUTE HISTORY</p><h2 id="car-route-title">Paths taken by each car</h2></div></div>
    <div className="car-route-cards">
      {state.cars.map(car => <article className="car-route-card" key={car.id} aria-label={`${car.label} route history`}>
        <h3><span className="racer-swatch" style={{ background: car.color }} />{car.label}</h3>
        <div className="car-route-row"><strong>Path taken</strong><p className="car-route-path" tabIndex={0} aria-label="Path taken">
          {car.routeHistory?.length ? travelledPath(car.routeHistory) : car.routeHistory ? 'Has not left the start.' : 'Route history is unavailable for this session.'}
        </p></div>
        {car.routeChanges?.length ? car.routeChanges.map((change, index) => {
          const taken = car.routeHistory?.filter(road => road.detourIndex === index && !road.retreat) ?? [];
          return <div className="car-route-row car-route-detour" key={index}>
            <strong title={`Lap ${change.lap} · ${formatRaceTime(change.time)} · Blocked: ${change.blockedEdges.join(', ')}`}>Alternative {index + 1}</strong>
            <p className="car-route-path" tabIndex={0} aria-label={`Alternative ${index + 1} taken`}>
              {taken.length ? travelledPath(taken) : 'Recalculated; has not entered the alternative yet.'}
            </p>
          </div>;
        }) : null}
        <details className="car-route-details"><summary>Planned routes and blockage details</summary>
          {car.plannedEdges?.length ? <div className="car-route-row"><strong>Next checkpoint leg</strong><p className="car-route-path" tabIndex={0}>{path(car.plannedEdges)}</p></div> : null}
          {car.routeChanges?.map((change, index) => <div key={index}>
            <p className="small-text">Alternative {index + 1} · Lap {change.lap} · {formatRaceTime(change.time)} · Blocked: {change.blockedEdges.join(', ')}</p>
            <div className="car-route-row"><strong>Original</strong><p className="car-route-path" tabIndex={0}>{path(change.originalSection ?? change.originalEdges)}</p></div>
            <div className="car-route-row"><strong>Planned detour</strong><p className="car-route-path" tabIndex={0}>{path(change.detourEdges ?? change.alternativeEdges)}</p></div>
            {change.rejoinVertex !== undefined && <p className="small-text">Rejoins at {vertexName(change.rejoinVertex)}.</p>}
          </div>)}
        </details>
      </article>)}
    </div>
  </section>;
}
