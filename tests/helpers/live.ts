import { productionRaceSetupProvider as provider } from '../../src/adapters';
import type { RaceDriver } from '../../src/ui/adapters/race-view';
import type { RaceSetupRequest } from '../../src/ui/adapters/race-setup';
export async function prepareLive(overrides: Partial<RaceSetupRequest> = {}): Promise<RaceDriver> {
  const request: RaceSetupRequest = { circuitId: 'circuit-route-divide', mode: 'quick', laps: 2, initialNitro: 3, eventsEnabled: false, ...overrides };
  const advice = await provider.getRecommendations!(request);
  const plan = advice.plans.find(plan => plan.feasible);
  if (!plan) throw new Error('No feasible backend plan for the test.');
  return provider.createRace({ ...request, resourcePlanId: plan.id });
}
export async function finishLive(driver: RaceDriver): Promise<void> {
  await driver.start();
  for (let step = 0; step < 1000 && driver.getState().phase !== 'finished'; step++) {
    await driver.step(5);
    const pending = driver.getState().pendingRefuel;
    if (pending) await driver.chooseRefuel?.(pending.stationId, pending.eligible);
  }
  if (driver.getState().phase !== 'finished') throw new Error('Backend race did not finish.');
}
