/** Verify the actual app provider and Python service together, without mocks. */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pythonRaceSetupProvider, productionChampionshipProvider } from '../src/adapters';
import { PythonRaceEngine } from '../src/adapters/python-race';
import { RaceEngine, type EngineSetup } from '../src/core/engine/RaceEngine';
import { captureSessionResult } from '../src/ui/adapters/session-results';
import type { RaceDriver } from '../src/ui/adapters/race-view';

const server = spawn(process.env.PYTHON ?? 'python', ['-m', 'python.racing', 'serve', '--port', '0'], { windowsHide: true, stdio: 'pipe' });
server.stdin.end();
const originalFetch = globalThis.fetch;

async function finish(driver: RaceDriver) {
  await driver.start();
  for (let seconds = 0; seconds < 610 && driver.getState().phase !== 'finished'; seconds += 5) {
    await driver.step(5);
  }
  const state = driver.getState();
  assert.equal(state.phase, 'finished');
  assert.ok(state.cars.every(car => car.status === 'finished'), state.track.name);
  captureSessionResult(state, driver.kind, 'http-check', new Date().toISOString());
  return state;
}

try {
  const baseUrl = await new Promise<string>((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Python startup timed out.')), 10000);
    let output = '';
    server.once('error', reject);
    server.once('exit', code => reject(new Error(`Python exited (${code}).`)));
    server.stdout.on('data', chunk => {
      output += String(chunk);
      const match = output.match(/http:\/\/127\.0\.0\.1:\d+/);
      if (match) { clearTimeout(timeout); resolve(match[0]); }
    });
  });
  globalThis.fetch = (input, options) => originalFetch(`${baseUrl}${String(input).replace(/^\/python-api/, '')}`, options);

  // Compare complete physics snapshots against the existing reference engine.
  for (const name of ['grand-prix', 'desert-canyon', 'city-grid', 'route-divide']) {
    const track = JSON.parse(readFileSync(`src/data/tracks/circuit-${name}.json`, 'utf8')) as EngineSetup & { name: string };
    const setup: EngineSetup = { ...track, trackName: track.name, startVertexId: track.vertices.find(vertex => vertex.type === 'Start')!.id, laps: 1, carId: 'ferrari-sf24' };
    const native = new RaceEngine(setup);
    const python = await PythonRaceEngine.create(setup);
    native.start(); await python.start();
    for (let index = 0; index < 20; index++) {
      native.step(1); await python.step(1);
      const expected = native.getState();
      const actual = python.getState();
      assert.equal(actual.phase, expected.phase);
      for (const car of expected.cars) {
        const other = actual.cars.find(candidate => candidate.id === car.id)!;
        assert.equal(other.edgeId, car.edgeId, `${name}, car ${car.id}`);
        assert.equal(other.checkpoint, car.checkpoint);
        assert.ok(Math.abs(other.progress - car.progress) < 1e-8);
        assert.ok(Math.abs(other.fuel - car.fuel) < 1e-8);
      }
    }
    python.dispose();
    console.log(`Python/reference movement: ${name} passed.`);
  }

  const generated = pythonRaceSetupProvider.generateCircuit!(42);
  for (const circuitId of ['circuit-route-divide', generated.id]) {
    const driver = await pythonRaceSetupProvider.createRace({ circuitId, mode: 'quick', laps: 2, initialNitro: 3, eventsEnabled: true, carId: 'ferrari-sf24' });
    assert.equal(driver.runtime, 'python');
    await driver.start(); await driver.step(4); await driver.activateNitro?.();
    assert.equal(driver.getState().cars.find(car => car.isHuman)?.nitro, 2);
    await driver.restart();
    assert.equal(driver.getState().phase, 'ready');
    const state = await finish(driver);
    assert.ok(state.cars.some(car => car.routeChanges?.length), 'Closures must produce visible route changes.');
    driver.dispose?.();
    console.log(`Python app race + results: ${circuitId} passed.`);
  }

  for (const circuitId of ['circuit-grand-prix', 'circuit-desert-canyon', 'circuit-city-grid']) {
    const driver = await pythonRaceSetupProvider.createRace({ circuitId, mode: 'championship', laps: 2, initialNitro: 3, eventsEnabled: false });
    await finish(driver);
    await driver.step(1); // Finished snapshots must not score a round twice.
    driver.dispose?.();
  }
  assert.equal(pythonRaceSetupProvider.championshipComplete, true);
  assert.equal(productionChampionshipProvider.races.length, 3);
  console.log('Python championship: all three rounds scored exactly once.');

  const response = await globalThis.fetch('/python-api/race', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'step', sessionId: 'missing', seconds: 1 }) });
  assert.equal(response.status, 400);
  console.log('Python race HTTP/provider checks passed.');
} finally {
  globalThis.fetch = originalFetch;
  server.kill();
}
