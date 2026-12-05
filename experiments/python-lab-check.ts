/** Run the real Python HTTP service through every Algorithm Workbench adapter. */
import assert from 'node:assert/strict';
import { startPythonTestServer } from '../scripts/python-test-server';
import { productionLabAlgorithms, productionRaceSetupProvider } from '../src/adapters';
import { builtinLabAlgorithms } from '../src/ui/adapters/builtin-lab-algorithms';
import { defaultLabInputs, executeLabAlgorithm } from '../src/ui/adapters/algorithm-lab';
import { pythonLabAlgorithm } from '../src/ui/adapters/python-lab';

async function checkHttpResponses(baseUrl: string, fetch: typeof globalThis.fetch) {
  const health = await fetch(`${baseUrl}/health`);
  assert.equal(health.status, 200);

  const metadata = await health.json() as { algorithms: string[] };
  assert.equal(metadata.algorithms.length, 14);

  const invalidRequests = [
    '{"algorithm":"invalid"}',
    '{broken JSON',
    '{"algorithm":"min-heap","values":[NaN]}',
  ];

  for (const body of invalidRequests) {
    const response = await fetch(`${baseUrl}/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
    });

    assert.equal(response.status, 400);
    assert.match(await response.text(), /invalid_request/);
  }

  const missingPage = await fetch(`${baseUrl}/missing`);
  assert.equal(missingPage.status, 404);
}

const server = await startPythonTestServer();

const originalFetch = globalThis.fetch;

try {
  const baseUrl = server.url;
  await checkHttpResponses(baseUrl, originalFetch);

  // Reproduce Vite's proxy without needing a second web server for this check.
  globalThis.fetch = (input, options) => {
    assert.equal(typeof input, 'string');
    const path = String(input).replace(/^\/python-api/, '');
    return originalFetch(`${baseUrl}${path}`, options);
  };

  const circuit = productionRaceSetupProvider.circuits.find(
    item => item.id === 'circuit-route-divide',
  );
  assert.ok(circuit, 'Route Divide must be present in the circuit catalogue.');

  const algorithms = [...builtinLabAlgorithms, ...productionLabAlgorithms];

  for (const algorithm of algorithms) {
    const pythonAlgorithm = pythonLabAlgorithm(algorithm);
    const inputs = defaultLabInputs(algorithm, circuit.track);
    const controller = new AbortController();
    const trace = await executeLabAlgorithm(
      pythonAlgorithm,
      inputs,
      circuit.track,
      controller.signal,
    );

    assert.equal(trace.summary.runtime, 'Python', algorithm.id);
    assert.ok(trace.steps.length > 0, algorithm.id);
    assert.equal(trace.steps.at(-1)?.type, 'done', algorithm.id);

    console.log(
      `Python HTTP + Lab trace: ${algorithm.id} passed (${trace.steps.length} steps).`,
    );
  }

  console.log('All 14 Python algorithms passed the real HTTP service and Lab trace validator.');
} finally {
  globalThis.fetch = originalFetch;
  server.stop();
}
