import { describe, expect, it } from 'vitest';
import { RaceEngine } from '../../src/core/engine/RaceEngine';
import type { Edge, Vertex } from '../../src/core/types';

const vertices: Vertex[] = [
  { id: 0, x: 0, y: 0, type: 'Start', active: true },
  { id: 1, x: 100, y: 0, type: 'Intersection', active: true },
  { id: 2, x: 200, y: 0, type: 'Intersection', active: true },
  { id: 3, x: 300, y: 0, type: 'Checkpoint', checkpointOrder: 1, active: true },
  { id: 4, x: 150, y: 200, type: 'Intersection', active: true },
];
const edges: Edge[] = [[0, 1, 100], [1, 2, 100], [2, 3, 100], [0, 4, 400], [4, 3, 400], [3, 0, 300]]
  .map(([from, to, distance]) => ({ id: `road-${from}-${to}`, from, to, distance,
    baseTime: distance / 70, fuelCost: 1, difficulty: 1, directed: true, status: 'Open', isShortcut: false }));
const make = () => new RaceEngine({ trackName: 'Retreat', vertices, edges, startVertexId: 0, laps: 1,
  racers: [{ id: 1, name: 'Player', isHuman: true, speed: 85 }] });

describe('physical retreat around road closures', () => {
  it('brakes to a complete stop with a visible gap before turning around', () => {
    const engine = make(); engine.start();
    for (let tick = 0; tick < 2000; tick++) {
      engine.step(1 / 120);
      const car = engine.getState().cars[0];
      if (car.edgeId === 'road-1-2' && car.progress > 0.3) break;
    }
    engine.blockEdge('road-1-2');
    const barrier = engine.getState().roadblocks.find(block => block.edgeId === 'road-1-2')!.progress;
    let speed = engine.getState().cars[0].speed;
    let stoppedFrames = 0;
    let reversed = false;
    for (let tick = 0; tick < 1000; tick++) {
      engine.step(1 / 120);
      const car = engine.getState().cars[0];
      const position = car.reverse ? 1 - car.progress : car.progress;
      expect((barrier - position) * 100).toBeGreaterThanOrEqual(31.99);
      if (car.reverse) { reversed = true; break; }
      expect(car.speed).toBeLessThanOrEqual(speed);
      if (car.speed === 0) stoppedFrames++;
      speed = car.speed;
    }
    expect(reversed).toBe(true);
    expect(stoppedFrames).toBeGreaterThanOrEqual(40);
  });
  it.each(['road-1-2', 'road-2-3'])('backs out of a trapped branch when %s closes', blocked => {
    const engine = make(); engine.start();
    for (let tick = 0; tick < 2000; tick++) {
      engine.step(1 / 120);
      const car = engine.getState().cars[0];
      if (car.edgeId === 'road-1-2' && car.progress > 0.3) break;
    }
    const before = engine.getState().cars[0];
    expect(before.edgeId).toBe('road-1-2');
    engine.blockEdge(blocked);
    const returned = new Set<string>();
    let tookDetour = false;
    let previousX = 100 + before.progress * 100;
    let previousY = 0;
    let previousFuel = before.fuel;
    for (let tick = 0; tick < 10000 && engine.getState().phase !== 'finished'; tick++) {
      engine.step(1 / 120);
      const state = engine.getState(), car = state.cars[0];
      const edge = edges.find(edge => edge.id === car.edgeId)!;
      const from = vertices[edge.from], to = vertices[edge.to];
      const fraction = car.reverse ? 1 - car.progress : car.progress;
      const x = from.x + (to.x - from.x) * fraction;
      const y = from.y + (to.y - from.y) * fraction;
      expect(Math.hypot(x - previousX, y - previousY)).toBeLessThan(2);
      expect(car.fuel).toBeLessThanOrEqual(previousFuel);
      previousX = x; previousY = y; previousFuel = car.fuel;
      if (car.reverse) returned.add(car.edgeId);
      if (car.edgeId === 'road-0-4') tookDetour = true;
    }
    expect(returned).toEqual(new Set(['road-1-2', 'road-0-1']));
    expect(tookDetour).toBe(true);
    const final = engine.getState();
    expect(final.cars[0]).toMatchObject({ status: 'finished', completedLaps: 1, checkpoint: 1 });
    expect(final.cars[0].fuel).toBeLessThan(before.fuel);
    expect(final.events.some(event => event.message.includes('turning back'))).toBe(true);
    const recorded = final.cars[0];
    expect(recorded.routeHistory.some(road => road.edgeId === 'road-1-2' && road.interrupted)).toBe(blocked === 'road-1-2');
    expect(recorded.routeHistory.some(road => road.retreat && road.completed)).toBe(true);
    expect(recorded.routeChanges).toHaveLength(1);
    expect(recorded.routeChanges[0].blockedEdges).toContain(blocked);
    expect(recorded.routeChanges[0].originalEdges).toContain(blocked);
    expect(recorded.routeChanges[0].alternativeEdges).not.toContain(blocked);
    expect(recorded.routeHistory.filter(road => road.detourIndex === 0).map(road => road.edgeId))
      .toEqual(['road-0-4', 'road-4-3', 'road-3-0']);
    // Consumers cannot mutate the engine's retained evidence.
    recorded.routeChanges[0].originalEdges.length = 0;
    recorded.routeHistory[0].edgeId = 'changed-by-view';
    expect(engine.getState().cars[0].routeChanges[0].originalEdges).toContain(blocked);
    expect(engine.getState().cars[0].routeHistory[0].edgeId).toBe('road-0-1');
  });

  it('resets retreat history and direction on restart', () => {
    const engine = make();
    const original = engine.getState();
    engine.start(); engine.step(7); engine.blockEdge('road-1-2'); engine.step(2);
    engine.restart();
    expect(engine.getState()).toEqual(original);
  });
});
