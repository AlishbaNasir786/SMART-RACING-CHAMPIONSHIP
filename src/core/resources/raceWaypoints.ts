import type { TrackGraph } from '../graph/TrackGraph';
import { dijkstra } from '../algorithms/routing/dijkstra';

/** Insert each selected service once, at the smallest distance detour in lap one. */
export function raceWaypoints(graph: TrackGraph, start: number, checkpoints: readonly number[], laps: number, services: readonly number[] = []): number[] {
  const lap = [...checkpoints, start];
  const buckets = lap.map(() => [] as number[]);
  for (const service of [...new Set(services)]) {
    let best = Infinity, insertion = -1;
    for (let index = 0; index < lap.length; index++) {
      const from = index ? lap[index - 1] : start, to = lap[index];
      const first = dijkstra(graph, from, service, 'Balanced'), second = dijkstra(graph, service, to, 'Balanced');
      const direct = dijkstra(graph, from, to, 'Balanced');
      if (first && second && direct && first.distance + second.distance - direct.distance < best) {
        best = first.distance + second.distance - direct.distance; insertion = index;
      }
    }
    if (insertion < 0) throw new Error(`Selected service ${service} is unreachable.`);
    buckets[insertion].push(service);
  }
  const firstLap = lap.flatMap((vertex, index) => [...buckets[index], vertex]);
  return [...firstLap, ...Array.from({ length: laps - 1 }, () => lap).flat()];
}
