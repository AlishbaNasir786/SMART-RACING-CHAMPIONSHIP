import { describe, expect, it } from 'vitest';
import { RaceEngine } from '../../src/core/engine/RaceEngine';
import { TrackValidator } from '../../src/core/generation/TrackValidator';
import type { Edge, Vertex } from '../../src/core/types';
import { productionRaceSetupProvider as provider } from '../../src/adapters';
import { projectCar } from '../../src/ui/components/map/map-model';
import raw from '../../src/data/tracks/circuit-route-divide.json';

const setup = { trackName: raw.name, vertices: raw.vertices as Vertex[], edges: raw.edges as Edge[], startVertexId: 0, mainRoute: raw.mainRoute };

describe('Route Divide circuit', () => {
  it('meets the circuit requirements and is the suggested quick race', () => {
    expect(TrackValidator.validate(setup.vertices, setup.edges)).toEqual({ valid: true, errors: [] });
    expect(provider.defaultQuickCircuitId).toBe(raw.id);
  });

  it('starts every car on the same straight road before the branching districts', () => {
    const driver = provider.createRace({ circuitId: raw.id, mode: 'quick', laps: 2, initialNitro: 3, eventsEnabled: false });
    const initial = driver.getState();
    expect(initial.cars.map(car => car.plannedEdges?.[0])).toEqual(Array(4).fill('rd-start-straight'));
    expect(setup.edges.filter(edge => edge.from === 0).map(edge => edge.to)).toEqual([1]);
    expect(setup.vertices.find(vertex => vertex.id === 0)?.y).toBe(setup.vertices.find(vertex => vertex.id === 1)?.y);
    expect(raw.mainRoute.slice(0, 3)).toEqual([0, 1, 2]);
    driver.start(); driver.step(4); // One second on track, after the countdown.
    const state = driver.getState();
    const poses = state.cars.map(car => projectCar(state.track, car)!);
    expect(poses.every(Boolean)).toBe(true);
    expect(state.cars.every(car => 'edge' in car.location && car.location.edge === 'rd-start-straight')).toBe(true);
    poses.forEach((pose, index) => {
      expect(pose.y).toBe(300 + (state.cars[index].laneOffset ?? 0));
      expect(pose.x).toBeGreaterThan(90);
      expect(pose.x).toBeLessThan(700);
    });
  });

  it('drives different district roads throughout every lap, not just at the opening', () => {
    const engine = new RaceEngine({ ...setup, laps: 3 });
    const districts = ['east-', 'south-', 'west-'];
    const strategies = ['balanced', 'main', 'shortcut', 'distance'];
    const traversed = new Set<string>();
    engine.start();
    for (let tick = 0; tick < 1200; tick++) {
      engine.step(0.5);
      const state = engine.getState();
      if (state.phase === 'running') for (const car of state.cars) {
        for (const district of districts) if (car.edgeId === `rd-${district}${strategies[car.id - 1]}-1`) {
          traversed.add(`${car.id}:${car.completedLaps}:${district}`);
        }
      }
      if (state.phase === 'finished') break;
    }
    for (let id = 1; id <= 4; id++) for (let lap = 0; lap < 3; lap++) for (const district of districts) {
      expect(traversed.has(`${id}:${lap}:${district}`), `Car ${id}, lap ${lap + 1}, ${district} district`).toBe(true);
    }
    expect(engine.getState().cars.every(car => car.status === 'finished')).toBe(true);
  });

  it.each([2, 3])('finishes every car after %i laps with hazards enabled', laps => {
    const driver = provider.createRace({ circuitId: raw.id, mode: 'quick', laps, initialNitro: 3, eventsEnabled: true });
    driver.start(); driver.step(600);
    const state = driver.getState();
    expect(state.phase).toBe('finished');
    expect(state.cars.every(car => car.status === 'finished' && car.checkpoint === 10 && car.lap === laps)).toBe(true);
  });

  it('reroutes around a closed branch and repeats the same opening choices on restart', () => {
    const engine = new RaceEngine(setup);
    const opening = engine.getState().cars.map(car => car.routeEdgeIds[0]);
    engine.blockEdge('rd-east-balanced-0'); engine.start();
    for (let tick = 0; tick < 100 && engine.getState().cars[0].checkpoint < 2; tick++) engine.step(0.5);
    const player = engine.getState().cars[0];
    expect(player.checkpoint).toBeGreaterThanOrEqual(2);
    expect(player.edgeId).not.toBe('rd-east-balanced-0');
    expect(player.routeEdgeIds).not.toContain('rd-east-balanced-0');
    engine.restart();
    expect(engine.getState().cars.map(car => car.routeEdgeIds[0])).toEqual(opening);
  });

  it('rejects a main loop that skips a checkpoint or uses a nonexistent road', () => {
    expect(() => new RaceEngine({ ...setup, mainRoute: [0, 1, 0] })).toThrow(/main route/);
    expect(() => new RaceEngine({ ...setup, mainRoute: [0, 2, ...raw.mainRoute.slice(3)] })).toThrow(/main route/);
  });
});
