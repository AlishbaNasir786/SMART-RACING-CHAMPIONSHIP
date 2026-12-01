import type { RaceViewState } from '../../adapters/race-view';
import { projectCar } from '../map/map-model';
import type { TrackMapData } from '../map/map-model';

export function raceBounds(track: TrackMapData, padding = 60) {
  const xs = track.vertices.map(vertex => vertex.x), ys = track.vertices.map(vertex => vertex.y);
  const left = Math.min(0, ...xs), top = Math.min(0, ...ys);
  const minX = (xs.length ? Math.min(...xs) : left) - padding;
  const minY = (ys.length ? Math.min(...ys) : top) - padding;
  const maxX = (xs.length ? Math.max(...xs) : 1) + padding;
  const maxY = (ys.length ? Math.max(...ys) : 1) + padding;
  return { minX, minY, width: Math.max(1, maxX - minX), height: Math.max(1, maxY - minY), cx: (minX + maxX) / 2, cy: (minY + maxY) / 2 };
}

export interface CarPose {
  car: RaceViewState['cars'][number];
  x: number; y: number; angle: number; scale: number;
  anchorX: number; anchorY: number;
}

/** Separating-axis check for the visible car bodies, including wheel clearance. */
export function carPosesOverlap(a: CarPose, b: CarPose): boolean {
  const axes = (pose: CarPose) => {
    const angle = pose.angle * Math.PI / 180;
    return [{ x: Math.cos(angle), y: Math.sin(angle) }, { x: -Math.sin(angle), y: Math.cos(angle) }];
  };
  const aa = axes(a), bb = axes(b);
  for (const axis of [...aa, ...bb]) {
    const radius = (pose: CarPose, local: typeof aa) =>
      Math.abs(axis.x * local[0].x + axis.y * local[0].y) * 22 * pose.scale
      + Math.abs(axis.x * local[1].x + axis.y * local[1].y) * 13 * pose.scale;
    if (Math.abs((b.x - a.x) * axis.x + (b.y - a.y) * axis.y) >= radius(a, aa) + radius(b, bb) + 1) return false;
  }
  return true;
}

/** Presentation only: never alter progress, route length, fuel or ranking.
 * Prefer road lanes, then stagger crowded sprites along the same segment.
 * Very short junctions spread sprites around the exact simulation position.
 */
export function layoutRaceCars(state: RaceViewState): CarPose[] {
  const result: CarPose[] = [];
  // Park service cars first so passing traffic moves around them, rather than
  // pushing a stationary sprite into a different lane on every frame.
  for (const car of [...state.cars].sort((a, b) => Number(Boolean(b.refueling)) - Number(Boolean(a.refueling)) || a.id - b.id)) {
    const anchor = projectCar(state.track, { ...car, laneOffset: 0 });
    if (!anchor) continue;
    const location = car.location;
    const road = 'edge' in location ? state.track.roads.find(road => road.id === location.edge) : undefined;
    const from = state.track.vertices.find(vertex => vertex.id === road?.from);
    const to = state.track.vertices.find(vertex => vertex.id === road?.to);
    const length = from && to ? Math.hypot(to.x - from.x, to.y - from.y) : 0;
    const heading = from && to ? Math.atan2(to.y - from.y, to.x - from.x) : anchor.angle * Math.PI / 180;
    const dx = Math.cos(heading), dy = Math.sin(heading);
    const progress = 'edge' in location ? location.progress : 0;
    const lane = road?.shortcut ? 7 : 10;
    const preferred = 'edge' in location && location.reverse ? -lane : lane;
    const scale = road?.shortcut ? 0.5 : 0.72;
    const base = { car, ...anchor, anchorX: anchor.x, anchorY: anchor.y, scale };
    const clearsBarrier = (candidate: CarPose) => {
      if (road?.status !== 'blocked' || !from || !to || !length) return true;
      const barrier = (road.closureProgress ?? 0.5) * length;
      const position = (candidate.x - from.x) * dx + (candidate.y - from.y) * dy;
      const side = progress * length <= barrier ? -1 : 1;
      return side * (position - barrier) >= 22 * scale + 6;
    };
    if (car.refueling) {
      const slot = ((car.id - 1) % 4 + 4) % 4;
      result.push({ ...base, x: anchor.x + slot % 2 * 38 - 19, y: anchor.y + 44 + Math.floor(slot / 2) * 30, angle: 0 });
      continue;
    }
    let chosen: CarPose | undefined;
    for (const shift of [0, -36, 36, -72, 72, -108, 108]) {
      const along = length ? Math.max(-length * progress, Math.min(shift, length * (1 - progress))) : 0;
      for (const offset of [preferred, -preferred]) {
        const candidate = { ...base, x: anchor.x + dx * along - dy * offset, y: anchor.y + dy * along + dx * offset };
        if (clearsBarrier(candidate) && result.every(other => !carPosesOverlap(candidate, other))) { chosen = candidate; break; }
      }
      if (chosen) break;
    }
    // A zero-length/short road cannot physically fit four sprites. Keep the
    // exact anchor for the minimap and spread sprites instead of hiding a racer.
    for (let ring = 1; !chosen; ring++) for (let slot = 0; slot < 8; slot++) {
      const angle = slot * Math.PI / 4;
      const candidate = { ...base, x: anchor.x + Math.cos(angle) * ring * 38, y: anchor.y + Math.sin(angle) * ring * 38 };
      if (clearsBarrier(candidate) && result.every(other => !carPosesOverlap(candidate, other))) { chosen = candidate; break; }
    }
    result.push(chosen);
  }
  return result;
}
