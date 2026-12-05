import type { Edge, Vertex, VertexType } from '../../core/types';
import type { MapRoad, MapVertex, TrackMapData } from '../components/map/map-model';

const vertexTypes: Record<MapVertex['kind'], VertexType> = {
  start: 'Start',
  finish: 'Finish',
  checkpoint: 'Checkpoint',
  fuel: 'FuelStation',
  nitro: 'NitroPickup',
  'dead-end': 'DeadEnd',
  intersection: 'Intersection',
};

function coreRoadStatus(status: MapRoad['status']): Edge['status'] {
  if (status === 'blocked') {
    return 'Blocked';
  }

  if (status === 'restricted') {
    return 'Restricted';
  }

  return 'Open';
}

/** Both runtimes receive the same graph and the same stored road costs. */
export function mapDataToCoreGraph(track: TrackMapData): { vertices: Vertex[]; edges: Edge[] } {
  const vertices: Vertex[] = track.vertices.map(vertex => ({
    id: vertex.id,
    x: vertex.x,
    y: vertex.y,
    type: vertex.coreType ?? vertexTypes[vertex.kind],
    checkpointOrder: vertex.checkpointOrder,
    active: vertex.active ?? true,
  }));

  const locations = new Map(track.vertices.map(vertex => [vertex.id, vertex]));

  const edges: Edge[] = track.roads.map(road => {
    const start = locations.get(road.from);
    const end = locations.get(road.to);

    if (!start || !end) {
      throw new Error('Road references an unknown vertex.');
    }

    // Only legacy demo maps lack costs. Official circuits use their source data.
    const geometricDistance = Math.hypot(end.x - start.x, end.y - start.y);
    const distance = road.routing?.distance ?? Math.max(10, Math.round(geometricDistance));

    return {
      id: road.id,
      from: road.from,
      to: road.to,
      distance,
      baseTime: road.routing?.baseTime ?? Math.max(2, Math.round(distance / 15)),
      fuelCost: road.routing?.fuelCost ?? Math.max(1, Math.round(distance / 40)),
      difficulty: road.routing?.difficulty ?? (road.shortcut ? 3 : 2),
      speedCap: road.routing?.speedCap,
      status: coreRoadStatus(road.status),
      isShortcut: Boolean(road.shortcut),
      directed: Boolean(road.directed),
    };
  });

  return { vertices, edges };
}
