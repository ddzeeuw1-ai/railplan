// Writes data/examples.json: the example layouts offered on the start page (see src/examples.ts).
import { writeFileSync } from 'node:fs';
import { buildExample, exampleProblems, RECIPES } from '../src/examples.ts';

const out = RECIPES.map((r) => {
  const d = buildExample(r);
  const bad = exampleProblems(d);
  console.log(`${r.id}: ${d.pieces.length} pieces, ${d.signals.length} signals, ${d.areas.length} areas, ${d.terrain ? 'hill' : 'flat'}${bad.length ? ' · ' + bad.join(', ') : ''}`);
  return d;
});
// rounded to 0.01 mm, as share links are, to keep the file small
const json = JSON.stringify(out, (_k, v) => (typeof v === 'number' && !Number.isInteger(v) ? Math.round(v * 100) / 100 : v));
writeFileSync(new URL('../data/examples.json', import.meta.url), json + '\n');
console.log('data/examples.json', (json.length / 1024).toFixed(0) + ' kB');
