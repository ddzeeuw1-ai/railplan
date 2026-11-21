// Writes preview/catalogue.html: every track piece drawn at the same scale.
import { writeFileSync, mkdirSync } from 'node:fs';
import { C_TRACK } from '../src/c-track.ts';
import { bounds, renderPiece } from '../src/render.ts';

const PX_PER_MM = 1.4;
const groups: [string, string][] = [
  ['straight', 'Straight pieces'], ['curve', 'Curves'], ['turnout', 'Turnouts'],
  ['crossing', 'Crossings'], ['buffer', 'Stootblokken'],
];
const figure = (article: string) => {
  const piece = C_TRACK[article];
  const b = bounds(piece);
  return `<figure><svg viewBox="${b.x} ${b.y} ${b.w} ${b.h}" width="${(b.w * PX_PER_MM).toFixed(0)}" height="${(b.h * PX_PER_MM).toFixed(0)}">${renderPiece(piece)}</svg><figcaption><b>${article}</b> ${piece.name}</figcaption></figure>`;
};
const sections = groups.map(([cat, title]) => {
  const items = Object.values(C_TRACK).filter((p) => p.category === cat);
  return `<section><h2>${title} <span>${items.length}</span></h2><div class="row">${items.map((p) => figure(p.article)).join('')}</div></section>`;
}).join('');

const html = `<!doctype html><html lang="en"><meta charset="utf-8"><title>Märklin C track catalogue</title>
<style>
body{margin:0;padding:40px 48px;background:#f3f0e8;color:#1d2a35;font:14px/1.4 "Helvetica Neue",Arial,sans-serif;
background-image:linear-gradient(#1d2a3510 1px,transparent 1px),linear-gradient(90deg,#1d2a3510 1px,transparent 1px);background-size:${10 * PX_PER_MM}px ${10 * PX_PER_MM}px}
header{display:flex;justify-content:space-between;align-items:end;border-bottom:2px solid #1d2a35;padding-bottom:12px}
h1{font-size:28px;margin:0;letter-spacing:-.01em}
.meta{font:12px ui-monospace,Menlo,monospace;text-align:right}
.scale{display:inline-block;width:${100 * PX_PER_MM}px;border:1px solid #1d2a35;border-top:0;height:5px;margin-left:8px;vertical-align:middle}
h2{font-size:12px;text-transform:uppercase;letter-spacing:.12em;margin:36px 0 12px;border-bottom:1px solid #1d2a3555;padding-bottom:4px}
h2 span{font-family:ui-monospace,Menlo,monospace;opacity:.6;margin-left:6px}
.row{display:flex;flex-wrap:wrap;gap:28px 36px;align-items:flex-end}
figure{margin:0}
figcaption{font-size:12px;margin-top:6px}
figcaption b{font-family:ui-monospace,Menlo,monospace;margin-right:6px}
</style>
<header><h1>Märklin C track catalogue</h1><div class="meta">H0 · sizes in mm · grid 10 mm<br>100 mm <span class="scale"></span></div></header>
${sections}</html>`;
mkdirSync(new URL('../preview/', import.meta.url), { recursive: true });
writeFileSync(new URL('../preview/catalogue.html', import.meta.url), html);
console.log('preview/catalogue.html written', (html.length / 1024).toFixed(0) + ' kB');
