// Bündelt die TypeScript-Tests mit esbuild (kommt mit Vite) und führt sie in Node aus.
import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
mkdirSync('node_modules/.tests', { recursive: true });
await build({ entryPoints: ['tests/sim.test.ts'], bundle: true, platform: 'node', format: 'esm', outfile: 'node_modules/.tests/sim.test.mjs', logLevel: 'error' });
execFileSync('node', ['node_modules/.tests/sim.test.mjs'], { stdio: 'inherit' });
