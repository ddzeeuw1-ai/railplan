// Builds preview/showroom.html: all rolling stock side by side (see src/showroom/main.ts).
import { build } from 'esbuild';
import { mkdirSync, writeFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const out = await build({ entryPoints: [new URL('src/showroom/main.ts', root).pathname], bundle: true, minify: true, format: 'iife', target: 'es2020', write: false });
const js = out.outputFiles[0].text.replace(/<\/script/g, '<\\/script');
mkdirSync(new URL('preview/', root), { recursive: true });
writeFileSync(new URL('preview/showroom.html', root), `<!doctype html><html lang="en"><meta charset="utf-8"><title>Rolling stock showroom</title><style>html,body{margin:0;height:100%;overflow:hidden;background:#222}canvas{width:100%;height:100%;display:block}</style><canvas></canvas><script>${js}</script></html>`);
console.log('preview/showroom.html');
