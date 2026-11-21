// Checks every track system in systems/: `npm run check-systems`.
import { readdirSync, readFileSync } from 'node:fs';
import { checkSystem, loadSystem } from '../src/track-system.ts';

const dir = new URL('../systems/', import.meta.url);
let failed = 0;
for (const f of readdirSync(dir).filter((f) => f.endsWith('.json') && !f.includes('schema'))) {
  const data = JSON.parse(readFileSync(new URL(f, dir), 'utf8'));
  const problems = checkSystem(data);
  if (problems.length) { failed++; console.log(`✗ ${f}`); for (const p of problems) console.log(`    ${p}`); }
  else console.log(`✓ ${f}: ${data.name}, ${Object.keys(loadSystem(data).pieces).length} pieces, ${data.checks?.length ?? 0} checks`);
}
process.exit(failed ? 1 : 0);
