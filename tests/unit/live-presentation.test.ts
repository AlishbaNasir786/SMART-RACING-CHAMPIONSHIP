import { describe, expect, it } from 'vitest';
import { CAR_PROFILES } from '../../src/core/cars';
import { prepareLive } from '../helpers/live';

describe('live racer presentation', () => {
  it('keeps four distinct, stable liveries for every player chassis', async () => {
    for (const profile of CAR_PROFILES) {
      const driver = await prepareLive({ carId: profile.id });
      const before = driver.getState().cars;
      expect(new Set(before.map(car => car.color)).size).toBe(4);
      expect(before.find(car => car.isHuman)?.color).toBe(profile.color);
      await driver.start(); await driver.step(5);
      expect(driver.getState().cars.map(car => car.color)).toEqual(before.map(car => car.color));
      await driver.restart();
      expect(driver.getState().cars.map(car => car.color)).toEqual(before.map(car => car.color));
      driver.dispose?.();
    }
  });
  it('displays only the upcoming checkpoint leg instead of all remaining laps', async () => {
    const driver = await prepareLive();
    const state = driver.getState();
    for (const car of state.cars) {
      const last = car.plannedEdges?.at(-1);
      const road = state.track.roads.find(road => road.id === last?.replace(/~rev$/, ''));
      const target = state.track.vertices.find(vertex => vertex.id === (last?.endsWith('~rev') ? road?.from : road?.to));
      expect(target?.checkpointOrder).toBe(1);
    }
    driver.dispose?.();
  });
});
