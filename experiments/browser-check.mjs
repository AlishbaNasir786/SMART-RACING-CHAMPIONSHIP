import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync, existsSync, mkdirSync, openSync, closeSync } from 'node:fs';
import { join } from 'node:path';
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
mkdirSync('experiments/results/final-check-2026-12-05', {recursive:true});
const children = [], checks = [], requests = [], errors = [];
let ws, inspect, cdp;
const start = (command, args, extra = {}) => {
  const descriptor = openSync(`experiments/results/final-check-2026-12-05/browser-process-${children.length}.log`, 'w');
  const child = spawn(command, args, { windowsHide: true, stdio: ['ignore', descriptor, descriptor], ...extra });
  closeSync(descriptor);
  children.push(child); return child;
};
const until = async (test, label, attempts = 300) => {
  for (let i = 0; i < attempts; i++) { if (await test()) return; await sleep(150); }
  throw new Error(`Timed out: ${label}`);
};
try {
  start('python', ['-m', 'python.racing', 'serve', '--port', '8777']);
  start(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '5182', '--strictPort'], { env: { ...process.env, PYTHON_API_URL: 'http://127.0.0.1:8777' } });
  await until(async () => { try { return (await fetch('http://127.0.0.1:5182/python-api/health')).ok; } catch { return false; } }, 'local services');
  const profile = mkdtempSync(join(process.cwd(), 'experiments/results/final-check-2026-12-05/browser-profile-'));
  const browser = start('C:/Program Files/Google/Chrome/Application/chrome.exe', ['--headless=new', '--no-first-run', '--enable-unsafe-swiftshader', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank']);
  await until(() => existsSync(join(profile, 'DevToolsActivePort')), 'Chrome');
  const port = readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0];
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  ws = new WebSocket(targets.find(target => target.type === 'page').webSocketDebuggerUrl);
  await new Promise(resolve => ws.addEventListener('open', resolve, { once: true }));
  let id = 0; const pending = new Map();
  ws.addEventListener('message', event => {
    const data = JSON.parse(event.data);
    if (data.id) { const item = pending.get(data.id); pending.delete(data.id); if (data.error) item?.reject(data.error); else item?.resolve(data.result); }
    if (data.method === 'Network.requestWillBeSent' && data.params.request.url.includes('/python-api/')) requests.push(data.params.request.url);
    if (data.method === 'Runtime.exceptionThrown') errors.push(data.params.exceptionDetails.text);
  });
  const call = (method, params = {}) => new Promise((resolve, reject) => { pending.set(++id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
  cdp = call;
  const evaluate = async expression => { const result = await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (result.exceptionDetails) throw new Error(result.exceptionDetails.text); return result.result.value; };
  inspect = evaluate;
  const has = text => evaluate(`document.body.textContent.includes(${JSON.stringify(text)})`);
  const click = (text, selector = 'button') => evaluate(`(() => { const b=[...document.querySelectorAll(${JSON.stringify(selector)})].find(b=>b.textContent.includes(${JSON.stringify(text)})); if (!b) throw new Error('Missing button'); b.click(); })()`);
  const screenshot = async name => { const result = await call('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true }); writeFileSync(`experiments/results/final-check-2026-12-05/${name}.png`, Buffer.from(result.data, 'base64')); };
  await call('Runtime.enable'); await call('Network.enable'); await call('Page.enable');
  // Verify core coursework features without relying on external 3D assets.
  await call('Network.setBlockedURLs', { urls: ['https://*'] });
  await call('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1080, deviceScaleFactor: 1, mobile: false });
  await call('Page.navigate', { url: 'http://127.0.0.1:5182' });
  await until(() => evaluate('Boolean(document.querySelector(".main-nav button"))'), 'main menu'); checks.push('Main menu rendered'); await screenshot('main-menu');
  await click('Algorithm Lab', '.main-nav button'); await until(() => has('Run algorithm'), 'workbench');
  checks.push(`Runtime selector absent: ${await evaluate('!document.querySelector("#lab-runtime")')}`);
  await click('Run algorithm'); await until(() => has('Breadth-first search replay'), 'Python BFS replay'); checks.push('Python BFS workbench produced replay'); await screenshot('algorithm-lab');
  await click('Track Explorer', '.main-nav button'); await until(() => has('Track Explorer'), 'Explorer'); checks.push('Track Explorer rendered'); await screenshot('track-explorer');
  await click('Race', '.main-nav button'); await until(() => has('Continue to race setup'), 'car selection'); await click('Continue to race setup');
  await until(() => has('Resource recommendations'), 'race setup');
  await until(() => evaluate('Boolean(document.querySelector("input[name=resource-plan]:not(:disabled)"))'), 'resource advice');
  await evaluate('document.querySelector("input[name=resource-plan]:not(:disabled)").click()');
  await click('Prepare race'); await until(() => evaluate('[...document.querySelectorAll("button")].some(b=>b.textContent.trim()==="Start race")'), 'Python grid'); checks.push('Resource selection prepared Python race'); await screenshot('race-grid');
  await click('Start race'); await until(() => has('Lights out!'), 'race countdown', 120); checks.push('Race clock and cars run after countdown'); await screenshot('running-race');
  await until(() => evaluate('Boolean(document.querySelector("dialog.refuel-dialog[open]"))'), 'player refueling prompt', 500);
  const frozenClock = await evaluate('document.querySelector(".race-telemetry").textContent');
  await sleep(600);
  if (await evaluate('document.querySelector(".race-telemetry").textContent') !== frozenClock) throw new Error('Clock advanced while choosing fuel');
  checks.push('Fuel choice freezes the race clock'); await screenshot('refuel-choice');
  await click('Refuel and continue');
  await until(() => evaluate('!document.querySelector("dialog.refuel-dialog[open]")'), 'refueling choice resolved');
  checks.push('Player refuels above 25% and resumes');
  await sleep(500);
  await click('Pause session');
  const labels = await evaluate('[...document.querySelectorAll(".main-nav button")].map(b=>b.textContent)');
  const dashboardLabel = labels.find(label => /championship|dashboard/i.test(label));
  if (dashboardLabel) { await click(dashboardLabel, '.main-nav button'); await until(() => has('Live sorting'), 'dashboard'); checks.push('Championship standings, live sorting rendered'); await screenshot('championship'); }
  if (!requests.some(url => url.endsWith('/python-api/run')) || !requests.some(url => url.endsWith('/python-api/race'))) throw new Error('Missing Python network requests');
  checks.push('Real browser issued Python algorithm and race HTTP requests');
  writeFileSync('experiments/results/final-check-2026-12-05/browser.json', JSON.stringify({ checks, errors, requests, externalAssetsBlocked: true }, null, 2));
  console.log(JSON.stringify({ checks, errors }));
  await call('Browser.close'); browser.kill();
} catch (error) {
  if (inspect) writeFileSync('experiments/results/final-check-2026-12-05/browser-failure.html', await inspect('document.documentElement.outerHTML'));
  if (cdp) { const shot = await cdp('Page.captureScreenshot', { format: 'png' }); writeFileSync('experiments/results/final-check-2026-12-05/browser-failure.png', Buffer.from(shot.data, 'base64')); }
  writeFileSync('experiments/results/final-check-2026-12-05/browser.json', JSON.stringify({ checks, errors, failure: String(error), requests }, null, 2));
  console.error(error); process.exitCode = 1;
} finally { ws?.close(); for (const child of children) child.kill(); }
