import { mapVertexWatermark, type TrackMapData } from './map-model';

interface Box { left: number; right: number; top: number; bottom: number }
interface Watermark { id: number; text: string; x: number; y: number; box: Box }
const cache = new Map<string, Watermark[]>();

/** Find clear ground near each node; place names must not disappear under asphalt. */
export function layoutMapWatermarks(track: TrackMapData, fontSize = 24): Watermark[] {
  const key = JSON.stringify([fontSize, track.vertices.map(vertex => [vertex.id, vertex.x, vertex.y, mapVertexWatermark(vertex)]),
    track.roads.map(road => [road.from, road.to])]);
  const cached = cache.get(key);
  if (cached) return cached;
  const vertices = new Map(track.vertices.map(vertex => [vertex.id, vertex]));
  const placed: Box[] = [];
  const crossesRoad = (box: Box, road: TrackMapData['roads'][number]) => {
    const a = vertices.get(road.from), b = vertices.get(road.to);
    if (!a || !b) return false;
    let enter = 0, leave = 1;
    for (const [start, delta, low, high] of [
      [a.x, b.x - a.x, box.left - 30, box.right + 30],
      [a.y, b.y - a.y, box.top - 30, box.bottom + 30],
    ]) {
      if (Math.abs(delta) < 1e-9) { if (start < low || start > high) return false; }
      else {
        const first = (low - start) / delta, last = (high - start) / delta;
        enter = Math.max(enter, Math.min(first, last));
        leave = Math.min(leave, Math.max(first, last));
        if (enter > leave) return false;
      }
    }
    return true;
  };
  const result = track.vertices.map(vertex => {
    const text = mapVertexWatermark(vertex), width = text.length * fontSize * 0.68;
    const candidates = [64, 96, 136, 184].flatMap(radius =>
      [[0, 1], [1, 0], [-1, 0], [0, -1], [0.71, 0.71], [-0.71, 0.71], [0.71, -0.71], [-0.71, -0.71]]
        .map(([dx, dy]) => {
          const x = vertex.x + dx * radius, y = vertex.y + dy * radius;
          const box = { left: x - width / 2 - 4, right: x + width / 2 + 4, top: y - fontSize / 2 - 4, bottom: y + fontSize / 2 + 4 };
          const roads = track.roads.filter(road => crossesRoad(box, road)).length;
          const labels = placed.filter(other => box.left < other.right + 6 && box.right > other.left - 6
            && box.top < other.bottom + 6 && box.bottom > other.top - 6).length;
          const nodes = track.vertices.filter(node => node.x > box.left - 24 && node.x < box.right + 24
            && node.y > box.top - 24 && node.y < box.bottom + 24).length;
          return { x, y, box, score: roads * 10000 + labels * 1000 + nodes * 1000 + radius };
        }));
    candidates.sort((a, b) => a.score - b.score);
    const chosen = candidates[0];
    placed.push(chosen.box);
    return { id: vertex.id, text, x: chosen.x, y: chosen.y, box: chosen.box };
  });
  cache.set(key, result);
  if (cache.size > 16) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  return result;
}
