import { describe, expect, it, vi } from 'vitest';
import { RaceEngine } from '../../src/core/engine/RaceEngine';
import type { Edge, Vertex } from '../../src/core/types';
import { productionRaceSetupProvider as provider } from '../../src/adapters';
import raw from '../../src/data/tracks/circuit-route-divide.json';

const make = (roadblockSeed?: number, laps = 2) => new RaceEngine({
  trackName: raw.name, vertices: raw.vertices as Vertex[], edges: raw.edges as Edge[],
  startVertexId: 0, mainRoute: raw.mainRoute, laps, roadblockSeed,
});

describe('random race road closures', () => {
  it('blocks an occupied road, brakes before the barrier, turns back, and reopens it', () => {
    const engine = make(42);
    engine.start();
    let blocked: string | undefined;
    let reopened = false;
    let rerouted = false;
    let turnedBack = false;
    let targeted = 0;
    for (let tick = 0; tick < 180; tick++) {
      const before = engine.getState();
      engine.step(0.25);
      const state = engine.getState();
      const closure = state.edges.find(edge => edge.status === 'Blocked');
      if (!blocked && closure) {
        blocked = closure.id;
        targeted = before.cars.findIndex(car => car.edgeId === blocked && car.progress > 0 && car.progress < 1);
        expect(targeted).toBeGreaterThanOrEqual(0);
        expect(blocked).not.toBe('rd-start-straight');
        expect(state.clock).toBeGreaterThanOrEqual(6);
        expect(state.clock).toBeLessThan(30);
      }
      if (blocked && state.cars[targeted].edgeId === blocked && state.cars[targeted].reverse) turnedBack = true;
      if (blocked && closure?.id === blocked && state.events.some(event => event.message.startsWith(`${state.cars[targeted].name}: Route recalculated`))) {
        rerouted = true;
        expect(state.cars[targeted].routeEdgeIds.slice(state.cars[targeted].routeIndex)).not.toContain(blocked);
      }
      if (blocked && state.edges.find(edge => edge.id === blocked)?.status === 'Open') reopened = true;
      for (const car of state.cars) {
        if (car.status === 'racing' && car.progress < 1) {
          if (state.edges.find(edge => edge.id === car.edgeId)?.status === 'Blocked') {
            expect(state.events.some(event => event.message.startsWith(`${car.name}: Braking before the road barrier`)
              || event.message.startsWith(`${car.name}: Road blocked ahead; turning back`))).toBe(true);
          }
        }
      }
    }
    expect(blocked).toBeDefined();
    expect(rerouted).toBe(true);
    expect(turnedBack).toBe(true);
    expect(reopened).toBe(true);
  });

  it.each([0, 42, 1234])('targets all four strategies over a three-lap race with seed %i', seed => {
    const engine = make(seed, 3);
    const names = engine.getState().cars.map(car => car.name);
    const targets = new Set<string>();
    engine.start();
    for (let tick = 0; tick < 2400 && engine.getState().phase !== 'finished'; tick++) {
      engine.step(0.25);
      for (const event of engine.getState().events) {
        for (const name of names) if (event.message.startsWith(`Race Control: Closure on ${name}'s route`)) targets.add(name);
      }
    }
    expect(targets).toEqual(new Set(names));
  });

  it('replays the same closures on restart and with different step sizes', () => {
    const engine = make(42);
    engine.start(); engine.step(45);
    const first = engine.getState();
    engine.restart(); engine.start();
    for (let tick = 0; tick < 180; tick++) engine.step(0.25);
    expect(engine.getState()).toEqual(first);
    const other = make(1234);
    other.start(); other.step(45);
    expect(other.getState().events.filter(event => event.message.includes('random-road-block-')))
      .not.toEqual(first.events.filter(event => event.message.includes('random-road-block-')));
  });

  it.each([0, 42, 1234, 4294967295])('keeps a complete race feasible with seed %i', seed => {
    const engine = make(seed);
    engine.start(); engine.step(600);
    expect(engine.getState().cars.every(car => car.status === 'finished')).toBe(true);
    expect(engine.getState().events.some(event => event.message.includes('random-road-block-'))).toBe(true);
  });

  it('enables random closures in production races only when events are enabled', () => {
    const random = vi.spyOn(Math, 'random').mockReturnValue(42 / 0x100000000);
    try {
      for (const enabled of [false, true]) {
        const driver = provider.createRace({ circuitId: raw.id, mode: 'quick', laps: 2, initialNitro: 3, eventsEnabled: enabled });
        driver.start(); driver.step(23);
        expect(driver.getState().track.roads.some(road => road.status === 'blocked')).toBe(enabled);
      }
    } finally { random.mockRestore(); }
  });

  it.each(Array.from({ length: 16 }, (_, seed) => seed))('finishes a three-lap race with seed %i', seed => {
    const engine = make(seed, 3);
    engine.start(); engine.step(600);
    const state = engine.getState();
    expect(state.cars.map(car => ({ status: car.status, lap: car.completedLaps, vertex: car.currentVertex, reason: car.reason })))
      .toEqual(state.cars.map(car => ({ status: 'finished', lap: 3, vertex: 0, reason: car.reason })));
  });
});
