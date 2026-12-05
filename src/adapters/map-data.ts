import type { Vertex, Edge } from '../core/types';
import type { TrackMapData, MapVertex } from '../ui/components/map/map-model';
function toMapVertexKind(type: Vertex['type']): MapVertex['kind'] {
  switch (type) {
    case 'Start': return 'start';
    case 'Finish': return 'finish';
    case 'Checkpoint': return 'checkpoint';
    case 'FuelStation': return 'fuel';
    case 'NitroPickup': return 'nitro';
    case 'DeadEnd': return 'dead-end';
    default: return 'intersection';
  }
}
export function toTrackMapData(
  name: string,
  vertices: readonly Vertex[],
  edges: readonly Edge[],
): TrackMapData {
  return {
    name,
    vertices: vertices.map((v) => ({
      id: v.id,
      x: v.x,
      y: v.y,
      label: v.type === 'Start'
        ? 'Start / finish'
        : v.type === 'Checkpoint'
        ? `Checkpoint ${String(v.checkpointOrder ?? v.id).padStart(2, '0')}`
        : v.type === 'FuelStation'
        ? `Fuel station (V${v.id})`
        : v.type === 'NitroPickup'
        ? `Nitro pickup (V${v.id})`
        : v.type === 'DeadEnd'
        ? `Dead end (V${v.id})`
        : `Intersection (V${v.id})`,
      kind: toMapVertexKind(v.type),
      checkpointOrder: v.checkpointOrder,
      active: v.active,
      coreType: v.type,
    })),
    roads: edges.map((e) => ({
      id: e.id,
      from: e.from,
      to: e.to,
      status: e.status === 'Blocked' ? 'blocked' : e.status === 'Restricted' ? 'restricted' : 'open',
      shortcut: e.isShortcut,
      directed: e.directed,
      routing: { distance: e.distance, baseTime: e.baseTime, fuelCost: e.fuelCost, difficulty: e.difficulty, speedCap: e.speedCap },
    })),
  };
}
