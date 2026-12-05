/** Real UI transport -> Python services -> race and championship, without mocks. */
import assert from 'node:assert/strict';
import { startPythonTestServer } from '../scripts/python-test-server';
import { initializeBackend, pythonRaceSetupProvider as provider, productionChampionshipProvider as season, productionPresetProvider } from '../src/adapters';
import type { RaceDriver } from '../src/ui/adapters/race-view';
const server = await startPythonTestServer();
const nativeFetch = globalThis.fetch;
async function finish(driver: RaceDriver) {
  await driver.start();
  for (let index = 0; index < 1000 && driver.getState().phase !== 'finished'; index++) {
    await driver.step(5);
    const pending = driver.getState().pendingRefuel;
    if (pending) await driver.chooseRefuel?.(pending.stationId, pending.eligible);
  }
  assert.equal(driver.getState().phase, 'finished');
  assert.ok(driver.getState().cars.every(car => car.status === 'finished'), JSON.stringify(driver.getState().cars.map(car => ({ id: car.id, reason: car.statusReason }))));
}
try {
  const url = server.url;
  globalThis.fetch = (input, options) => nativeFetch(`${url}${String(input).replace('/python-api', '')}`, options);
  await initializeBackend(); await season.reset?.();
  const generated = await provider.generateCircuit!(42);
  for (const circuit of [...provider.circuits.filter(c => c.id !== generated.id), generated]) {
    const compare = await productionPresetProvider.compare({ source: circuit.track.vertices[0].id, target: circuit.track.vertices.find(v => v.checkpointOrder === 2)!.id, track: circuit.track });
    assert.equal(compare.length, 4);
    for (const laps of [2, 3]) {
      const request = { circuitId: circuit.id, mode: 'quick' as const, laps, initialNitro: 3, eventsEnabled: true };
      const advice = await provider.getRecommendations!(request);
      const plan = advice.plans.find(plan => plan.feasible); assert.ok(plan);
      const driver = await provider.createRace({ ...request, resourcePlanId: plan.id });
      await finish(driver); driver.dispose?.(); console.log(`Python UI/provider race passed: ${circuit.id}, ${laps} laps.`);
    }
  }
  for (let round = 0; round < 3; round++) {
    const request = { circuitId: provider.championshipCircuitId!, mode: 'championship' as const, laps: 2, initialNitro: 3, eventsEnabled: false, resourcePlanId: 'dp' };
    const driver = await provider.createRace(request); await finish(driver); await driver.step(1); driver.dispose?.();
  }
  assert.equal(season.complete, true); assert.equal(season.races.length, 3);
  assert.deepEqual(season.getTopK(3), season.getRanking('merge').slice(0, 3));
  console.log('Python championship, exact-once scoring, ranking and top-k passed.');
} finally { globalThis.fetch = nativeFetch; server.stop(); }
