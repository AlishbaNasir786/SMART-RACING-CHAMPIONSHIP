/** Isolated real HTTP test server; file logs also work with restricted Windows pipes. */
import { spawn } from 'node:child_process';
import { closeSync, mkdtempSync, openSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

export async function startPythonTestServer() {
  const directory = mkdtempSync(join(tmpdir(), 'daa-python-test-'));
  const logPath = join(directory, 'server.log');
  const descriptor = openSync(logPath, 'w');
  const child = spawn(process.env.PYTHON ?? 'python', ['-u', '-m', 'python.racing', 'serve', '--port', '0'], {
    windowsHide: true, stdio: ['ignore', descriptor, descriptor],
  });
  closeSync(descriptor);
  let startupError: Error | undefined;
  child.once('error', error => { startupError = error; });
  for (let attempt = 0; attempt < 150; attempt++) {
    if (startupError) throw startupError;
    const log = readFileSync(logPath, 'utf8');
    const address = log.match(/http:\/\/127\.0\.0\.1:\d+/);
    if (address) return { url: address[0], stop: () => { child.kill(); } };
    if (child.exitCode !== null) throw new Error(`Python exited before startup: ${log}`);
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  child.kill();
  throw new Error(`Python startup timed out. Log: ${logPath}`);
}
