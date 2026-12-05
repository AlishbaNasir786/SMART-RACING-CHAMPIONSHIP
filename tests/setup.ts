import '@testing-library/jest-dom/vitest';
import { afterEach, beforeAll, afterAll } from 'vitest';
import { startPythonTestServer } from '../scripts/python-test-server';
import { cleanup } from '@testing-library/react';

afterEach(() => cleanup());

// Exercise the same Python HTTP boundary as the browser, rather than restoring
// deleted TypeScript algorithms as test-only fallbacks.
const nativeFetch = globalThis.fetch;
let backend: Awaited<ReturnType<typeof startPythonTestServer>>;
beforeAll(async () => {
  backend = await startPythonTestServer();
  const { url } = backend;
  globalThis.fetch = (input, options) => typeof input === 'string' && input.startsWith('/python-api/')
    ? nativeFetch(url + input.replace('/python-api', ''), options) : nativeFetch(input, options);
  const { initializeBackend } = await import('../src/adapters');
  await initializeBackend();
}, 20000);
afterAll(() => { globalThis.fetch = nativeFetch; backend?.stop(); });

// jsdom has no media playback. Leave default play requests pending; dedicated
// music tests inject an audio fake to exercise success and autoplay rejection.
if (typeof HTMLMediaElement !== 'undefined') {
  HTMLMediaElement.prototype.play = () => new Promise<void>(() => {});
  HTMLMediaElement.prototype.pause = () => {};
  HTMLMediaElement.prototype.load = () => {};
}
