// Start both local services and stop them together when this command exits.
import { spawn } from 'node:child_process';
import console from 'node:console';
import process from 'node:process';
import { setTimeout, clearTimeout } from 'node:timers';
import { fileURLToPath, URL } from 'node:url';

let python;
let vite;
let stopping = false;
let timeout;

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
  vite = spawn(process.execPath, [entry, ...process.argv.slice(2)], { windowsHide: true, stdio: 'inherit' });
  vite.on('error', error => { console.error(error.message); stop(1); });
  vite.on('exit', code => stop(code ?? 0));
}

// Reuse an already running project service; leave it running when Vite exits.
let health;
try {
  const response = await globalThis.fetch('http://127.0.0.1:8765/health', { signal: globalThis.AbortSignal.timeout(1000) });
  health = await response.json();
} catch { /* No running service: start our own below. */ }

if (health) {
  if (health.runtime === 'python' && health.races === true) {
    console.log('Using the running Python race service on port 8765.');
    startVite();
  } else {
    console.error('Port 8765 has an older service. Stop it and run this command again.');
    stop(1);
  }
} else {
  python = spawn(process.env.PYTHON ?? 'python', ['-m', 'python.racing', 'serve'], {
    windowsHide: true, stdio: ['ignore', 'pipe', 'inherit'],
  });
  timeout = setTimeout(() => {
    console.error('Python did not start. Check Python 3.10+ and port 8765.');
    stop(1);
  }, 10000);
  python.on('error', error => { console.error(error.message); stop(1); });
  python.on('exit', code => stop(code ?? 1));
  python.stdout.on('data', chunk => {
    process.stdout.write(chunk);
    if (String(chunk).includes('http://127.0.0.1:8765')) startVite();
  });
}
process.on('SIGINT', () => stop());
process.on('SIGTERM', () => stop());
