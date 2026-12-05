// Use the project's native Vite TypeScript/JSON loader for standalone UI checks.
import { createServer } from 'vite';
const entry = process.argv[2];
if (!entry || !/^experiments\/[\w-]+\.ts$/.test(entry)) throw new Error('Provide an experiments/*.ts check.');
const server = await createServer({ configFile: false, appType: 'custom', server: { middlewareMode: true }, optimizeDeps: { noDiscovery: true } });
try { await server.ssrLoadModule('/' + entry); }
finally { await server.close(); }
