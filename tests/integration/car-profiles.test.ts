import { describe, expect, it } from 'vitest';
import { RaceEngine } from '../../src/core/engine/RaceEngine';
import type { CarId } from '../../src/core/cars';
import type { Edge, Vertex } from '../../src/core/types';
import { productionRaceSetupProvider } from '../../src/adapters';

function straight(carId: CarId, difficulty = 1, speedCap?: number) {
  const vertices: Vertex[] = [
    { id: 0, x: 0, y: 0, type: 'Start', active: true },
    { id: 1, x: 5000, y: 0, type: 'Checkpoint', checkpointOrder: 1, active: true },
  ];
  const edges: Edge[] = [{ id: 'straight', from: 0, to: 1, distance: 5000, baseTime: 60, fuelCost: 1, difficulty, status: speedCap ? 'Restricted' : 'Open', speedCap, directed: false, isShortcut: false }];
  const engine = new RaceEngine({ trackName: 'Profile test', vertices, edges, startVertexId: 0, laps: 1, racers: [{ id: 1, name: 'Player', isHuman: true, speed: 85, carId }] });
  engine.start(); engine.step(3);
  return engine;
}

describe('Chassis physics and production integration', () => {
  it('makes McLaren accelerate faster, Ferrari lead on an easy straight, and McLaren retain more speed on difficult roads', () => {
    const ferrari = straight('ferrari-sf24'), mclaren = straight('mclaren-mcl38');
    ferrari.step(1); mclaren.step(1);
    expect(mclaren.getState().cars[0].speed).toBeGreaterThan(ferrari.getState().cars[0].speed);
    ferrari.step(10); mclaren.step(10);
    expect(ferrari.getState().cars[0].speed).toBeGreaterThan(mclaren.getState().cars[0].speed);
    const roughFerrari = straight('ferrari-sf24', 5), roughMcLaren = straight('mclaren-mcl38', 5);
    roughFerrari.step(11); roughMcLaren.step(11);
    expect(roughMcLaren.getState().cars[0].speed).toBeGreaterThan(roughFerrari.getState().cars[0].speed);
    expect(ferrari.getState().cars[0].fuelCapacity).toBe(100);
    expect(mclaren.getState().cars[0].nitroCapacity).toBe(3);
  });

  it('respects speed restrictions even when a selected car activates nitro', () => {
    const engine = straight('ferrari-sf24', 1, 30);
    expect(engine.activateNitro()).toBe(true);
    engine.step(3);
    expect(engine.getState().cars[0].speed).toBeLessThanOrEqual(30);
    expect(engine.getState().cars[0].nitro).toBe(2);
  });

  it('retains chassis identity and deterministic physics across a production restart', () => {
    const driver = productionRaceSetupProvider.createRace({ mode: 'quick', circuitId: 'circuit-grand-prix', laps: 2, initialNitro: 3, eventsEnabled: false, carId: 'redbull-rb20' });
    expect(driver.getState().cars.find(car => car.isHuman)).toMatchObject({ carModel: 'RB20', color: '#3671c6' });
    driver.start(); driver.step(10);
    const first = driver.getState();
    driver.restart(); driver.start(); driver.step(10);
    expect(driver.getState()).toEqual(first);
  });
});
