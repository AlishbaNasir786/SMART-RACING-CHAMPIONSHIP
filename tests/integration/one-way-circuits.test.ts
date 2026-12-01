import { describe, expect, it } from 'vitest';
import { RaceEngine } from '../../src/core/engine/RaceEngine';
import { TrackGraph } from '../../src/core/graph/TrackGraph';
import { TrackGenerator } from '../../src/core/generation/TrackGenerator';
import { TrackValidator } from '../../src/core/generation/TrackValidator';
import type { Edge, Vertex } from '../../src/core/types';
import gp from '../../src/data/tracks/circuit-grand-prix.json';
import dc from '../../src/data/tracks/circuit-desert-canyon.json';
import cg from '../../src/data/tracks/circuit-city-grid.json';
import rd from '../../src/data/tracks/circuit-route-divide.json';
import { previewTrack } from '../../src/ui/fixtures/preview-track';

describe('one-way racing circuits', () => {
  for (const track of [gp, dc, cg, rd]) {
    it(`${track.name} has only forward roads and remains a valid three-lap circuit`, () => {
      const edges = track.edges as Edge[];
      const vertices = track.vertices as Vertex[];
      expect(edges.every(edge => edge.directed)).toBe(true);
      expect(TrackValidator.validate(vertices, edges)).toEqual({ valid: true, errors: [] });
      const graph = new TrackGraph(vertices, edges);
      expect(graph.getEdges()).toHaveLength(edges.length);
      expect(graph.getEdges().some(edge => edge.id.endsWith('~rev'))).toBe(false);
    });
  }

  for (const seed of [0, 42, 101]) {
    it(`generated seed ${seed} keeps forward detours, fuel access and legal race travel`, () => {
      const track = TrackGenerator.generate({ name: `One-way ${seed}`, seed, vertexCount: 16 });
      expect(track.edges.every(edge => edge.directed)).toBe(true);
      expect(track).toEqual(TrackGenerator.generate({ name: `One-way ${seed}`, seed, vertexCount: 16 }));
      const engine = new RaceEngine({ ...track, trackName: track.name, startVertexId: 0, laps: 3 });
      engine.blockEdge('road-2'); // Its forward bypass must preserve every checkpoint.
      engine.start(); engine.step(600); engine.step(3);
      const state = engine.getState();
      expect(state.phase).toBe('finished');
      for (const car of state.cars) {
        expect(car.status).toBe('finished');
        expect(car.completedLaps).toBe(3);
        expect(car.routeHistory.some(road => road.edgeId.startsWith('bypass-1-'))).toBe(true);
        for (const road of car.routeHistory) {
          if (road.retreat) continue;
          const edge = track.edges.find(edge => edge.id === road.edgeId)!;
          expect([road.from, road.to]).toEqual([edge.from, edge.to]);
        }
      }
    });
  }

  it('also marks the driving-demo and explorer layout roads one-way', () => {
    expect(previewTrack.roads.every(road => road.directed)).toBe(true);
  });
});
