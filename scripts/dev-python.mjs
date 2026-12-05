// Start both local services and stop them together when this command exits.
import { spawn } from 'node:child_process';
import console from 'node:console';
import process from 'node:process';
import { setTimeout, clearTimeout } from 'node:timers';
import { fileURLToPath, URL } from 'node:url';
import { createServer } from 'node:net';

let python;
let vite;
let stopping = false;
let timeout;
let pythonPort = 8765;
const pythonAddress = () => `http://127.0.0.1:${pythonPort}`;

function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  clearTimeout(timeout);
  python?.kill();
  vite?.kill();
  process.exitCode = code;
}

function startVite() {
  if (vite || stopping) return;
  clearTimeout(timeout);
  const entry = fileURLToPath(new URL('../node_modules/vite/bin/vite.js', import.meta.url));
  vite = spawn(process.execPath, [entry, ...process.argv.slice(2)], { windowsHide: true, stdio: 'inherit', env: { ...process.env, PYTHON_API_URL: pythonAddress() } });
  vite.on('error', error => { console.error(error.message); stop(1); });
  vite.on('exit', code => stop(code ?? 0));
}

// Reuse an already running project service; leave it running when Vite exits.
let health;
try {
  const response = await globalThis.fetch('http://127.0.0.1:8765/health', { signal: globalThis.AbortSignal.timeout(1000) });
  health = await response.json();
} catch { /* No running service: start our own below. */ }

if (health?.runtime === 'python' && health.races === true && health.application === true && health.schemaVersion >= 2) {
    console.log('Using the running Python race service on port 8765.');
    startVite();
} else {
  if (health) {
    // Leave another/older service running, and connect this UI to a fresh engine.
    pythonPort = await new Promise((resolve, reject) => {
      const reservation = createServer();
      reservation.once('error', reject);
      reservation.listen(0, '127.0.0.1', () => {
        const address = reservation.address();
        const port = typeof address === 'object' && address ? address.port : 0;
        reservation.close(error => error ? reject(error) : resolve(port));
      });
    });
    console.log(`An older service is using port 8765. Starting the current Python engine on port ${pythonPort}.`);
  }
  python = spawn(process.env.PYTHON ?? 'python', ['-m', 'python.racing', 'serve', '--port', String(pythonPort)], {
    windowsHide: true, stdio: 'inherit',
  });
  timeout = setTimeout(() => {
    console.error(`Python did not start. Check Python 3.10+ and port ${pythonPort}.`);
    stop(1);
  }, 10000);
  python.on('error', error => { console.error(error.message); stop(1); });
  python.on('exit', code => stop(code ?? 1));
  void (async () => {
    while (!vite && !stopping) {
      try {
        const response = await globalThis.fetch(`${pythonAddress()}/health`, { signal: globalThis.AbortSignal.timeout(1000) });
        const status = await response.json();
        if (status.application === true && status.schemaVersion >= 2) { startVite(); return; }
      } catch { /* Wait until this Python process has bound the port. */ }
      await new Promise(resolve => setTimeout(resolve, 100));
    }
  })();
}
process.on('SIGINT', () => stop());
process.on('SIGTERM', () => stop());
