import { describe, expect, it } from 'vitest';
import { carPosesOverlap, layoutRaceCars, raceBounds } from '../../src/ui/components/racing/race-layout';
import type { RaceViewState } from '../../src/ui/adapters/race-view';
import { productionRaceSetupProvider } from '../../src/adapters';
import { drawRaceScene } from '../../src/ui/components/racing/race-renderer';

function pack(progress = 0.5): RaceViewState {
  return {
    phase: 'running', clock: 1, totalLaps: 2, checkpointCount: 10, events: [], routeEdges: ['road'],
    track: { name: 'Straight', vertices: [{ id: 0, x: 0, y: 0, kind: 'start', label: 'Start' }, { id: 1, x: 200, y: 0, kind: 'checkpoint', label: 'CP', checkpointOrder: 1 }], roads: [{ id: 'road', from: 0, to: 1, status: 'open', directed: false }] },
    cars: [1, 2, 3, 4].map(id => ({ id, label: `Racer ${id}`, color: '#ffffff', location: { edge: 'road', progress },
      isHuman: id === 1, position: id, status: 'racing', fuel: 100, fuelCapacity: 100, nitro: 3, nitroCapacity: 3, lap: 0, checkpoint: 0 })),
  };
}

describe('Race visibility and direction', () => {
  it('keeps every crowded sprite behind the barrier with room for its nose', () => {
    const state = pack(0.44);
    state.track = { ...state.track, roads: [{ ...state.track.roads[0], status: 'blocked', closureProgress: 0.6 }] };
    const poses = layoutRaceCars(state);
    for (const pose of poses) expect(pose.x + 22 * pose.scale + 6).toBeLessThanOrEqual(120);
    for (const [index, pose] of poses.entries()) for (const other of poses.slice(index + 1)) expect(carPosesOverlap(pose, other)).toBe(false);
  });
  it('keeps a refueling car fixed while traffic passes and separates multiple parked cars', () => {
    const state = pack(1);
    state.cars = state.cars.map(car => ({ ...car, refueling: car.id === 4 }));
    const parked = layoutRaceCars(state).find(pose => pose.car.id === 4)!;
    for (const progress of [0, 0.5, 0.8, 0.95, 1]) {
      const moving = { ...state, cars: state.cars.map(car => car.refueling ? car : { ...car, location: { edge: 'road', progress } }) };
      const poses = layoutRaceCars(moving);
      const still = poses.find(pose => pose.car.id === 4)!;
      expect({ x: still.x, y: still.y, angle: still.angle }).toEqual({ x: parked.x, y: parked.y, angle: parked.angle });
      for (const other of poses.filter(pose => pose.car.id !== 4)) expect(carPosesOverlap(still, other)).toBe(false);
    }
    const pit = layoutRaceCars({ ...state, cars: state.cars.map(car => ({ ...car, refueling: true })) });
    for (const [index, pose] of pit.entries()) for (const other of pit.slice(index + 1)) expect(carPosesOverlap(pose, other)).toBe(false);
  });
  it('separates all four coincident cars at the start, mid-road and finish without changing simulation positions', () => {
    for (const progress of [0, 0.5, 1]) {
      const state = pack(progress), original = structuredClone(state);
      const poses = layoutRaceCars(state);
      expect(poses).toHaveLength(4);
      for (const [index, pose] of poses.entries()) for (const other of poses.slice(index + 1)) expect(carPosesOverlap(pose, other)).toBe(false);
      expect(poses.every(pose => pose.x >= 0 && pose.x <= 200 && Math.abs(pose.y) <= 10)).toBe(true);
      expect(state).toEqual(original);
    }
  });

  it('keeps opposing legal travel directions correctly oriented and visible on separate lanes', () => {
    const state = pack();
    state.cars = state.cars.slice(0, 2).map((car, index) => ({ ...car, location: { edge: 'road', progress: 0.5, reverse: index === 1 } }));
    const poses = layoutRaceCars(state);
    expect(poses[0].angle).toBe(0); expect(poses[1].angle).toBe(180);
    expect(poses[0].y * poses[1].y).toBeLessThan(0);
    expect(carPosesOverlap(poses[0], poses[1])).toBe(false);
  });

  it('fits every official circuit, including Desert Canyon, inside its dynamic overview bounds', () => {
    for (const circuit of productionRaceSetupProvider.circuits) {
      const bounds = raceBounds(circuit.track);
      for (const vertex of circuit.track.vertices) {
        expect(vertex.x).toBeGreaterThan(bounds.minX);
        expect(vertex.x).toBeLessThan(bounds.minX + bounds.width);
        expect(vertex.y).toBeGreaterThan(bounds.minY);
        expect(vertex.y).toBeLessThan(bounds.minY + bounds.height);
      }
    }
  });

  it('has a visible fallback for a junction too short to fit a pack', () => {
    const state = pack(0);
    state.track = { ...state.track, vertices: state.track.vertices.map(vertex => ({ ...vertex, x: 0 })) };
    const poses = layoutRaceCars(state);
    expect(poses).toHaveLength(4);
    for (const [index, pose] of poses.entries()) for (const other of poses.slice(index + 1)) expect(carPosesOverlap(pose, other)).toBe(false);

  });

  it('draws every car identity, balances canvas transforms and snaps a reversal to its real heading', () => {
    const state = pack();
    state.cars = state.cars.map(car => ({ ...car, location: { edge: 'road', progress: 0.5, reverse: car.id === 2 } }));
    state.track = { ...state.track, vertices: [...state.track.vertices, { id: 100, x: 100, y: 100, kind: 'intersection', label: 'Intersection (V100)' }] };
    const texts: string[] = [];
    const strokeColors: string[] = [];
    let depth = 0;
    const context = new Proxy({}, {
      get: (_target, key) => {
        if (key === 'createLinearGradient') return () => ({ addColorStop: () => {} });
        if (key === 'save') return () => { depth++; };
        if (key === 'restore') return () => { expect(--depth).toBeGreaterThanOrEqual(0); };
        if (key === 'fillText') return (text: string) => texts.push(text);
        return (...args: unknown[]) => { for (const value of args) if (typeof value === 'number') expect(Number.isFinite(value)).toBe(true); };
      },
      set: (_target, key, value) => { if (key === 'strokeStyle') strokeColors.push(String(value)); return true; },
    }) as CanvasRenderingContext2D;
    const cache = { angles: new Map([[2, 0]]), time: 0.95 };
    drawRaceScene(context, 900, 560, state, { mode: 'overview', carId: 1, zoom: 1, labels: true, reducedMotion: false }, cache);
    expect(depth).toBe(0);
    expect(strokeColors).not.toContain('#ffffff99');
    expect(strokeColors).not.toContain('#ffffff');
    for (const car of state.cars) expect(texts).toContain(car.label);
    expect(texts).toContain('START');
    expect(texts).toContain('CP1');
    expect(texts).toContain('J100');
    expect(texts).not.toContain('Junction 100');
    expect(texts.indexOf('J100')).toBeLessThan(texts.indexOf(state.cars[0].label));
    expect(texts.some(text => state.cars.some(car => car.label === text))).toBe(true);
    expect(texts.some(text => text.startsWith('#'))).toBe(false);
    texts.length = 0;
    drawRaceScene(context, 900, 560, state, { mode: 'overview', carId: 1, zoom: 1, labels: false, reducedMotion: false }, cache);
    expect(texts.some(text => state.cars.some(car => car.label === text))).toBe(true);
    expect(cache.angles.get(2)).toBe(180);
    expect(texts).not.toContain('J100');
    texts.length = 0;
    drawRaceScene(context, 900, 560, state, { mode: 'follow', carId: 1, zoom: 1, labels: true, reducedMotion: false }, cache);
    for (const car of state.cars) expect(texts).toContain(car.label);
    expect(depth).toBe(0);
  });
});
