import { describe, expect, it } from 'vitest';
import { RaceEngine } from '../../src/core/engine/RaceEngine';
import type { Edge, Vertex } from '../../src/core/types';
import type { RaceEventInput } from '../../src/core/events/EventProcessor';
import { productionRaceSetupProvider as provider } from '../../src/adapters';
import { validatePreparedRace } from '../../src/ui/adapters/race-setup';
import gp from '../../src/data/tracks/circuit-grand-prix.json';
import dc from '../../src/data/tracks/circuit-desert-canyon.json';
import cg from '../../src/data/tracks/circuit-city-grid.json';
import { REFUEL_STOP_SECONDS } from '../../src/core/config';

const make = (raw = gp, laps = 2, events: RaceEventInput[] = []) => new RaceEngine({
  trackName: raw.name, vertices: raw.vertices as Vertex[], edges: raw.edges as Edge[], startVertexId: 0, laps, events,
});

describe('Physical race regressions', () => {
  it('holds the car stationary for the complete fuel stop and drives away afterward', () => {
    const vertices: Vertex[] = [
      { id: 0, x: 0, y: 0, type: 'Start', active: true },
      { id: 1, x: 100, y: 0, type: 'FuelStation', active: true },
      { id: 2, x: 200, y: 0, type: 'Checkpoint', active: true, checkpointOrder: 1 },
    ];
    const edges: Edge[] = [[0, 1], [1, 2], [2, 0]].map(([from, to], index) => ({ id: `pit-${index}`, from, to, distance: 100, baseTime: 2, fuelCost: 2, difficulty: 1, directed: true, status: 'Open', isShortcut: false }));
    const engine = new RaceEngine({ trackName: 'Pit test', vertices, edges, startVertexId: 0, laps: 1, initialFuel: 20, racers: [{ id: 1, name: 'Player', isHuman: true, speed: 85 }], selectedServices: [1] });
    engine.start();
    for (let tick = 0; tick < 1200 && engine.getState().cars[0].stoppingUntil === 0; tick++) engine.step(1 / 120);
    const stopped = engine.getState();
    const car = stopped.cars[0];
    expect(car.stoppingUntil - stopped.clock).toBeCloseTo(REFUEL_STOP_SECONDS, 5);
    expect(car.currentVertex).toBe(1);
    const charges = car.nitro;
    expect(engine.activateNitro()).toBe(false);
    for (let tick = 0; tick < REFUEL_STOP_SECONDS * 120 - 1; tick++) {
      engine.step(1 / 120);
      expect(engine.getState().cars[0]).toMatchObject({ currentVertex: 1, edgeId: car.edgeId, progress: car.progress, distance: car.distance, speed: 0, fuel: car.fuel, nitro: charges });
    }
    engine.step(0.1);
    expect(engine.getState().cars[0].distance).toBeGreaterThan(car.distance);
  });
  it.each([gp, dc, cg])('$name finishes every racer at two and three laps, with and without hazards', raw => {
    for (const laps of [2, 3]) for (const hazards of [false, true]) {
      const engine = make(raw as typeof gp, laps, hazards ? [
        { eventId: 'oil', triggerTime: 5, effect: { type: 'oil-spill', edgeId: raw.edges[2].id, duration: 10, difficultyPenalty: 1 } },
        { eventId: 'cap', triggerTime: 10, effect: { type: 'speed-restriction', edgeId: raw.edges[0].id, duration: 5, speedCap: 30 } },
      ] : []);
      engine.start(); engine.step(600);
      expect(engine.getState().phase).toBe('finished');
      expect(engine.getState().cars.every(car => car.status === 'finished' && car.completedLaps === laps && car.checkpoint === 10)).toBe(true);
      expect(engine.getResults().every(result => result.finishTime !== null)).toBe(true);
    }
  }, 30000);

  it('restart exactly restores the grid, graph, pickups, events and subsequent deterministic results', () => {
    const engine = make(gp, 2, [{ eventId: 'cap', triggerTime: 8, effect: { type: 'speed-restriction', edgeId: gp.edges[0].id, duration: 200, speedCap: 40 } }]);
    const original = engine.getState();
    engine.start(); engine.step(600); const first = engine.getResults();
    engine.restart();
    expect(engine.getState()).toEqual(original);
    engine.start(); engine.step(600);
    expect(engine.getResults()).toEqual(first);
  }, 15000);

  it('takes an available closure detour and preserves legal vertex continuity', () => {
    const engine = make(); engine.blockEdge('gp-1-2'); engine.start();
    for (let tick = 0; tick < 1600 && engine.getState().phase !== 'finished'; tick++) {
      engine.step(0.25);
      const state = engine.getState();
      for (const car of state.cars) {
        const edge = state.edges.find(edge => edge.id === car.edgeId)!;
        if (state.phase === 'running' && car.status === 'racing' && car.progress < 1) {
          expect(car.currentVertex).toBe(car.reverse ? edge.to : edge.from);
          expect(edge.status).not.toBe('Blocked');
        }
      }
    }
    expect(engine.getState().cars.every(car => car.status === 'finished')).toBe(true);
  }, 15000);

  it('waits for a reopening rather than teleporting; temporary effects restore original attributes', () => {
    const events: RaceEventInput[] = gp.edges.filter(edge => edge.from === 0 || edge.to === 0).flatMap(edge => [
      { eventId: `close-${edge.id}`, triggerTime: 0, effect: { type: 'road-blockage', edgeId: edge.id, blocked: true } },
      { eventId: `open-${edge.id}`, triggerTime: 2, effect: { type: 'road-blockage', edgeId: edge.id, blocked: false } },
    ] as RaceEventInput[]);
    const engine = make(gp, 2, events); engine.start(); engine.step(4);
    expect(engine.getState().cars.every(car => car.currentVertex === 0 && car.distance === 0)).toBe(true);
    engine.step(600); expect(engine.getState().cars.every(car => car.status === 'finished')).toBe(true);
  }, 15000);

  it('resource choices select actual service visits, preserve starting allocations, and reject unknown plans', () => {
    const request = { mode: 'quick' as const, circuitId: 'circuit-grand-prix', laps: 2, initialNitro: 0, eventsEnabled: false };
    const circuit = provider.circuits.find(circuit => circuit.id === request.circuitId)!;
    const advice = provider.getRecommendations!(request);
    const selected = advice.plans.find(plan => plan.id === 'dp')!;
    const driver = provider.createRace({ ...request, resourcePlanId: selected.id });
    validatePreparedRace(driver, circuit, request);
    expect(driver.getState().cars.every(car => car.nitro === 0 && car.fuel === 100)).toBe(true);
    const plain = provider.createRace(request);
    expect(driver.getState().routeEdges).not.toEqual(plain.getState().routeEdges);
    driver.start(); driver.step(600);
    expect(driver.getState().cars.every(car => car.status === 'finished')).toBe(true);
    expect(() => provider.createRace({ ...request, resourcePlanId: 'unknown' })).toThrow(/feasible resource plan/);
  }, 15000);

  it('generated tracks are reproducible playable quick-race circuits', () => {
    const circuit = provider.generateCircuit!(101);
    expect(provider.generateCircuit!(101)).toBe(circuit);
    const driver = provider.createRace({ mode: 'quick', circuitId: circuit.id, laps: 2, initialNitro: 3, eventsEnabled: false });
    driver.start(); driver.step(600);
    expect(driver.getState().cars.every(car => car.status === 'finished' && car.lap === 2)).toBe(true);
  }, 15000);
});
