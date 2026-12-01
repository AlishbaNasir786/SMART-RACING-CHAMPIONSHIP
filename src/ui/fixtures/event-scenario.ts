import { EventProcessor } from '../../core/events/EventProcessor';
import type { EventEdgeState, EventWorld, RaceEventInput } from '../../core/events/EventProcessor';
import { previewTrack } from './preview-track';
import type { TrackMapData } from '../components/map/map-model';

/** Isolated event sandbox on the selected circuit; never modifies app/race data. */
export function createEventScenario(input: TrackMapData = previewTrack) {
  const source = structuredClone(input);
  const normal = source.roads.filter(road => !road.shortcut && road.status !== 'blocked');
  const oilRoad = source.roads.find(road => road.id === 'road-5') ?? normal[0] ?? source.roads[0];
  const blockage = source.roads.find(road => road.id === 'road-2') ?? normal.find(road => road.id !== oilRoad?.id) ?? normal[0] ?? source.roads[0];
  const avoidable = source.roads.find(road => road.id === 'road-0') ?? normal.find(road => road.id !== blockage?.id && road.id !== oilRoad?.id) ?? normal[0] ?? source.roads[0];
  const shortcut = source.roads.find(road => road.shortcut);
  const station = source.vertices.find(vertex => vertex.kind === 'fuel');
  const nitro = source.vertices.find(vertex => vertex.kind === 'nitro');
  const targets = { oilRoadId: oilRoad?.id, blockageRoadId: blockage?.id, avoidableRoadId: avoidable?.id, shortcutId: shortcut?.id, stationId: station?.id, nitroId: nitro?.id };
  const edges = new Map(source.roads.map(road => [road.id, {
    status: road.status === 'blocked' ? 'Blocked' as const : road.status === 'restricted' ? 'Restricted' as const : 'Open' as const,
    difficulty: road.routing?.difficulty ?? 2,
    speedCap: road.routing?.speedCap,
    isShortcut: road.shortcut ?? false,
  }]));
  const vertices = new Map(source.vertices.map(vertex => [vertex.id, {
    type: vertex.kind === 'fuel' ? 'FuelStation' as const : vertex.kind === 'nitro' ? 'NitroPickup' as const : 'Other' as const,
    active: vertex.active ?? vertex.kind !== 'nitro',
  }]));
  const world: EventWorld = {
    getEdge: id => edges.get(id), getVertex: id => vertices.get(id),
    setEdgeState: (id, state: EventEdgeState) => edges.set(id, { ...edges.get(id)!, ...state }),
    setVertexActive: (id, active) => vertices.set(id, { ...vertices.get(id)!, active }),
  };
  const processor = new EventProcessor(world);
  const schedule: RaceEventInput[] = [];
  if (oilRoad) schedule.push({ eventId: 'mild-oil', triggerTime: 2, effect: { type: 'oil-spill', edgeId: oilRoad.id, difficultyPenalty: 1, duration: 20 } });
  if (blockage) schedule.push({ eventId: 'block-road', triggerTime: 5, effect: { type: 'road-blockage', edgeId: blockage.id, blocked: true } });
  if (shortcut) schedule.push({ eventId: 'close-shortcut', triggerTime: 5, effect: { type: 'shortcut', edgeId: shortcut.id, open: false } });
  if (oilRoad) schedule.push(
    { eventId: 'severe-oil', triggerTime: 5, effect: { type: 'oil-spill', edgeId: oilRoad.id, difficultyPenalty: 3, duration: 8 } },
    { eventId: 'speed-cap', triggerTime: 5, effect: { type: 'speed-restriction', edgeId: oilRoad.id, speedCap: 15, duration: 15 } },
  );
  if (station) schedule.push({ eventId: 'station-offline', triggerTime: 5, effect: { type: 'fuel-availability', vertexId: station.id, active: false, duration: 12 } });
  if (nitro) schedule.push({ eventId: 'nitro-ready', triggerTime: 5, effect: { type: 'nitro-booster', vertexId: nitro.id, duration: 10 } });
  if (avoidable) schedule.push({ eventId: 'avoidable', triggerTime: 10, effect: { type: 'road-blockage', edgeId: avoidable.id, blocked: true } });
  if (blockage) schedule.push({ eventId: 'clear-road', triggerTime: 18, effect: { type: 'road-blockage', edgeId: blockage.id, blocked: false } });
  if (shortcut) schedule.push({ eventId: 'open-shortcut', triggerTime: 25, effect: { type: 'shortcut', edgeId: shortcut.id, open: true } });
  schedule.forEach(event => processor.schedule(event));
  const track = (): TrackMapData => ({ ...source,
    roads: source.roads.map(road => {
      const current = edges.get(road.id)!;
      return { ...road, status: current.status.toLowerCase() as 'open' | 'blocked' | 'restricted',
        routing: road.routing ? { ...road.routing, difficulty: current.difficulty, speedCap: current.speedCap } : undefined };
    }),
    vertices: source.vertices.map(vertex => ({ ...vertex, active: vertices.get(vertex.id)!.active })),
  });
  const snapshot = () => ({
    time: processor.currentTime, nextTime: processor.nextTime, pending: processor.pendingCount,
    effects: processor.activeEffects, counters: processor.counters, track: track(),
    road: oilRoad ? { ...edges.get(oilRoad.id)! } : undefined,
    stationActive: station ? vertices.get(station.id)!.active : undefined,
    nitroActive: nitro ? vertices.get(nitro.id)!.active : undefined,
  });
  return { processor, snapshot, schedule, targets, eventTypeCount: new Set(schedule.map(event => event.effect.type)).size };
}
