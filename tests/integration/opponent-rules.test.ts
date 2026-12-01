import { afterEach, describe, expect, it, vi } from 'vitest';
import { RaceEngine } from '../../src/core/engine/RaceEngine';
import { MainRouteBot } from '../../src/core/engine/opponents/MainRouteBot';
import { REFUEL_STOP_SECONDS } from '../../src/core/config';
import type { Edge, Vertex } from '../../src/core/types';
import type { EngineSetup } from '../../src/core/engine/RaceEngine';

const vertices: Vertex[] = Array.from({ length: 7 }, (_, id) => ({ id, x: id * 100, y: 0,
  type: id === 0 ? 'Start' : id === 3 ? 'Checkpoint' : [1, 2, 4].includes(id) ? 'FuelStation' : 'Intersection',
  active: true, ...(id === 3 ? { checkpointOrder: 1 } : {}),
}));
const edge = (id: string, from: number, to: number, distance = 100, baseTime = 10, isShortcut = false): Edge => ({ id, from, to, distance, baseTime, fuelCost: 1, difficulty: 1, status: 'Open', directed: true, isShortcut });
const edges = [edge('main-a', 0, 1), edge('main-b', 1, 2), edge('main-c', 2, 3), edge('return', 3, 0, 400),
  edge('fast-a', 0, 5, 400, 0.1), edge('fast-b', 5, 3, 400, 0.1),
  edge('shortcut-a', 0, 6, 200, 1, true), edge('shortcut-b', 6, 3, 200, 1, true),
  edge('rejoin', 6, 1, 100, 20), edge('off-route', 0, 4, 1), edge('off-route-exit', 4, 3, 1000, 100),
];
const make = (fuel = 20, extras: Partial<EngineSetup> = {}) => new RaceEngine({ trackName: 'Opponent policies', vertices, edges,
  startVertexId: 0, mainRoute: [0, 1, 2, 3, 0], laps: 1,
  racers: [
    { id: 1, name: 'Player', isHuman: true, speed: 85, fuel },
    { id: 2, name: 'Main', isHuman: false, strategy: 'main-route', speed: 85, fuel },
    { id: 3, name: 'Shortcut', isHuman: false, strategy: 'shortcut', speed: 85, fuel },
    { id: 4, name: 'Distance', isHuman: false, strategy: 'shortest-distance', speed: 85, fuel },
  ], ...extras,
});

afterEach(() => vi.restoreAllMocks());

describe('opponent policies in the live engine', () => {
  it('passes projected fuel rather than a full tank to opponent planning', () => {
    const plan = vi.spyOn(MainRouteBot.prototype, 'planNextLeg');
    make(20);
    expect(plan.mock.calls.some(call => call[4] === 20)).toBe(true);
    expect(plan.mock.calls.every(call => call[4] < 100)).toBe(true);
  });

  it.each([20, 26])('uses on-route fuel stations and the complete stop time with %i starting fuel', fuel => {
    const engine = make(fuel); engine.blockEdge('shortcut-a'); engine.start();
    const expectedStation = fuel === 20 ? 1 : 2;
    for (let tick = 0; tick < 2400 && engine.getState().cars[1].stoppingUntil === 0; tick++) engine.step(1 / 120);
    const state = engine.getState();
    for (const car of state.cars.filter(car => !car.isHuman)) {
      expect(car.currentVertex).toBe(expectedStation);
      expect(car.fuel).toBeCloseTo(fuel === 20 ? 59 : 64, 5);
      expect(car.stoppingUntil - state.clock).toBeCloseTo(REFUEL_STOP_SECONDS, 5);
    }
    engine.step(REFUEL_STOP_SECONDS - 1 / 120);
    expect(engine.getState().cars[1].currentVertex).toBe(expectedStation);
    engine.step(600);
    expect(engine.getState().cars.every(car => car.status === 'finished')).toBe(true);
  });

  it('falls back to the authored main road rather than the faster alternative after a junction closure', () => {
    const engine = make(100); engine.blockEdge('shortcut-a'); engine.start(); engine.step(3.1);
    const car = engine.getState().cars.find(car => car.strategy === 'shortcut')!;
    expect(car.edgeId).toBe('main-a'); expect(car.route).toEqual([0, 1, 2, 3, 0]);
    engine.step(600); expect(engine.getState().cars.every(car => car.status === 'finished')).toBe(true);
  });

  it('skips an inactive first station and stops at the next eligible station', () => {
    const engine = make(20, { vertices: vertices.map(vertex => vertex.id === 1 ? { ...vertex, active: false } : vertex) });
    engine.blockEdge('shortcut-a'); engine.start();
    for (let tick = 0; tick < 2400 && engine.getState().cars[1].stoppingUntil === 0; tick++) engine.step(1 / 120);
    for (const car of engine.getState().cars.filter(car => !car.isHuman)) {
      expect(car.currentVertex).toBe(2); expect(car.fuel).toBeCloseTo(58, 5);
    }
  });

  it('refuels at a station that reactivates while the car is waiting there', () => {
    const engine = make(20, { edges: edges.filter(edge => edge.id.startsWith('main-') || edge.id === 'return'),
      vertices: vertices.map(vertex => vertex.id === 1 ? { ...vertex, active: false } : vertex), events: [
      { eventId: 'station-opens', triggerTime: 6, effect: { type: 'fuel-availability', vertexId: 1, active: true, duration: 30 } },
      { eventId: 'road-opens', triggerTime: 9, effect: { type: 'road-blockage', edgeId: 'main-b', blocked: false } },
    ] });
    engine.start(); engine.step(3.5); engine.blockEdge('main-b'); engine.step(5.5);
    for (const car of engine.getState().cars.filter(car => !car.isHuman)) {
      expect(car.currentVertex).toBe(1); expect(car.fuel).toBeCloseTo(19, 5);
    }
    engine.step(0.1);
    for (const car of engine.getState().cars.filter(car => !car.isHuman)) {
      expect(car.fuel).toBeCloseTo(59, 5); expect(car.stoppingUntil).toBeGreaterThan(engine.getState().clock);
    }
    engine.step(600); expect(engine.getState().cars.every(car => car.status === 'finished')).toBe(true);
  });

  it('finishes an occupied shortcut, then rejoins the main route when its onward shortcut closes', () => {
    const engine = make(100); engine.start(); engine.step(3.5);
    const car = () => engine.getState().cars[2];
    expect(car().edgeId).toBe('shortcut-a'); expect(car().progress).toBeGreaterThan(0);
    engine.blockEdge('shortcut-b');
    engine.step(0.1); expect(car().edgeId).toBe('shortcut-a');
    for (let tick = 0; tick < 1000 && car().edgeId !== 'rejoin'; tick++) engine.step(0.025);
    expect(car().edgeId).toBe('rejoin'); expect(car().currentVertex).toBe(6);
    expect(car().route).toEqual([6, 1, 2, 3, 0]);
    engine.step(600); expect(car().status).toBe('finished'); expect(car().checkpoint).toBe(1);
  });

  it('turns the shortcut opponent back when its occupied road closes, then takes the main road', () => {
    const engine = make(100); engine.start(); engine.step(3.5);
    const car = () => engine.getState().cars[2];
    const before = car();
    expect(before.edgeId).toBe('shortcut-a');
    engine.blockEdge('shortcut-a'); engine.blockEdge('shortcut-b');
    engine.step(1 / 120);
    expect(car().braking).toBe(true);
    expect(car().speed).toBeLessThan(before.speed);
    for (let tick = 0; tick < 1000 && !car().reverse; tick++) engine.step(1 / 120);
    expect(car().reverse).toBe(true);
    expect(car().speed).toBe(0);
    for (let tick = 0; tick < 1000 && car().edgeId !== 'main-a'; tick++) engine.step(0.025);
    expect(car().edgeId).toBe('main-a');
    expect(car().currentVertex).toBe(0);
    engine.step(600);
    expect(car().status).toBe('finished');
  });

  it('applies the same wait, reopening and fuel-exhaustion policy to every racer', () => {
    const engine = make(20, { events: [
      ...['main-a', 'fast-a', 'shortcut-a', 'off-route'].map(id => ({ eventId: `close-${id}`, triggerTime: 0,
        effect: { type: 'road-blockage' as const, edgeId: id, blocked: true } })),
      { eventId: 'reopen-main', triggerTime: 2, effect: { type: 'road-blockage', edgeId: 'main-a', blocked: false } },
    ] });
    engine.start(); engine.step(4);
    expect(engine.getState().cars.every(car => car.status === 'waiting' && car.distance === 0 && car.fuel === 20)).toBe(true);
    engine.step(2);
    expect(engine.getState().cars.every(car => car.status === 'racing' && car.distance > 0)).toBe(true);
    const exhausted = make(0.5); exhausted.start(); exhausted.step(3.1);
    expect(exhausted.getState().cars.every(car => car.status === 'dnf' && car.reason === 'Fuel exhausted.')).toBe(true);
  });

  it('waits for a later checkpoint closure instead of incorrectly reporting fuel exhaustion', () => {
    const engine = make(20, { vertices: vertices.map(vertex => vertex.id === 1 ? { ...vertex, type: 'Checkpoint', checkpointOrder: 1 }
      : vertex.id === 3 ? { ...vertex, checkpointOrder: 2 } : vertex), events: [
      ...['main-c', 'fast-b', 'shortcut-b', 'off-route-exit'].map(id => ({ eventId: `close-${id}`, triggerTime: 0,
        effect: { type: 'road-blockage' as const, edgeId: id, blocked: true } })),
      { eventId: 'later-checkpoint-reopens', triggerTime: 2, effect: { type: 'road-blockage', edgeId: 'main-c', blocked: false } },
    ] });
    engine.start(); engine.step(4);
    expect(engine.getState().cars.every(car => car.status === 'waiting' && car.fuel === 20)).toBe(true);
    engine.step(600);
    expect(engine.getState().cars.every(car => car.status === 'finished' && car.checkpoint === 2)).toBe(true);
  });
});
