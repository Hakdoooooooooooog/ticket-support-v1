import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const webRoot = path.resolve(__dirname, '..');

// In Turborepo monorepos with standalone output, the server is built to .next/standalone/apps/web/server.js
// or .next/standalone/server.js depending on build context.
const candidatePaths = [
  path.join(webRoot, '.next', 'standalone', 'apps', 'web', 'server.js'),
  path.join(webRoot, '.next', 'standalone', 'server.js'),
];

const serverJs = candidatePaths.find((p) => fs.existsSync(p));

if (!serverJs) {
  console.error('❌ Error: Next.js standalone server entrypoint not found.');
  console.error('Expected one of:');
  candidatePaths.forEach((p) => console.error('  - ' + p));
  console.error('Please run "npm run build" first before starting the production server.');
  process.exit(1);
}

const standaloneAppDir = path.dirname(serverJs);

// Load root .env file so standalone server and runtime receive all environment variables
const monorepoRoot = path.resolve(webRoot, '../..');
const rootEnvPath = path.join(monorepoRoot, '.env');
const envVars = { ...process.env };

if (fs.existsSync(rootEnvPath)) {
  const content = fs.readFileSync(rootEnvPath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx === -1) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    envVars[key] = val;
    process.env[key] = val;
  }
}

// Next.js standalone does not automatically copy .next/static or public folders.
// Copy them to ensure CSS, JS chunks, and public assets are properly served.
const staticSrc = path.join(webRoot, '.next', 'static');
const staticDest = path.join(standaloneAppDir, '.next', 'static');
if (fs.existsSync(staticSrc)) {
  fs.mkdirSync(path.dirname(staticDest), { recursive: true });
  fs.cpSync(staticSrc, staticDest, { recursive: true });
}

const publicSrc = path.join(webRoot, 'public');
const publicDest = path.join(standaloneAppDir, 'public');
if (fs.existsSync(publicSrc)) {
  fs.cpSync(publicSrc, publicDest, { recursive: true });
}

// Launch the standalone server with production environment.
// In the monorepo root .env, PORT=3001 is designated for the NestJS API backend.
// Next.js Web defaults to 3000 unless WEB_PORT or NEXT_PORT is set, or PORT is explicitly passed as something other than the API's port.
const port =
  process.env.WEB_PORT ||
  process.env.NEXT_PORT ||
  (process.env.PORT === '3001' ? '3000' : process.env.PORT || '3000');
const hostname = process.env.HOSTNAME || '0.0.0.0';

const child = spawn(process.execPath, [serverJs], {
  cwd: standaloneAppDir,
  env: {
    ...envVars,
    NODE_ENV: 'production',
    PORT: port,
    HOSTNAME: hostname,
  },
  stdio: 'inherit',
});

child.on('exit', (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
  } else {
    process.exit(code ?? 0);
  }
});
