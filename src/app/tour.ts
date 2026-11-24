// The first-run tour: a few steps that point at the main parts of the screen, one at a time.
// It shows once after the first project is made or the first example opened, and again from the
// start page or the Project tab. Esc or "Skip" ends it; the arrow keys and Enter step through it.
import { setMode } from './panels.ts';
import { render } from './plan.ts';
import { $, type Mode, saveUi, state, ui } from './state.ts';

interface Step { title: string; text: string; target?: string; mode?: Mode }
const STEPS: Step[] = [
  { title: 'Welcome to Railplan', text: 'A quick look round the screen. Everything is saved in this browser as you go; nothing is uploaded.' },
  { title: 'Four tabs', target: '.tabbar', text: '<b>Project</b>: save, share and print. <b>Table</b>: the table and the landscape. <b>Track</b>: lay the track. <b>Drive</b>: run the trains.' },
  { title: 'Your table', target: '#sec-shape', mode: 'table', text: 'Type the size of your table here, or drag its corners on the plan. Click a small circle to add a corner, for an L or U shape, and add holes where you need to reach in.' },
  { title: 'Landscape', target: '#twheel', mode: 'table', text: 'The tool wheel holds the landscape tools: raise, lower and smooth hills, paint the ground, and move or delete trees and buildings. Drag those from the list on the right.' },
  { title: 'Laying track', target: '#right', mode: 'track', text: 'Drag a piece from this list onto the table; near an open end it snaps on. Or drag from a red dot on the plan and the track follows the cursor. Click a piece to select it, then Delete removes it.' },
  { title: 'Let the app help', target: '#sec-gen', mode: 'track', text: '<b>Generate proposals</b> makes whole layouts that fit your table and the track you own. <b>Motifs</b> (top right) are ready-made stations, loops and yards to drop on an open end.' },
  { title: '2D and 3D', target: '.viewbar', mode: 'track', text: 'Switch between the plan and the 3D view. In 3D, drag to turn the view, scroll to zoom; you can also lay track and shape the hills there.' },
  { title: 'Drive', target: '#left', mode: 'drive', text: 'Start the trains, or set one to <b>Automatic</b> and the dispatcher runs it from block to block, with signals. Build each train on the right.' },
  { title: 'Keep your work', target: '#sec-files', mode: 'project', text: '<b>Save as file</b> (or Ctrl/Cmd+S) makes a backup you can open on any computer; you can also drop a file on the window. A <b>share link</b> carries the whole layout inside the link.' },
];

const box = $<HTMLElement>('#tour');
let at = 0, before: Mode = 'track';

function show() {
  const s = STEPS[at];
  if (s.mode && state.mode !== s.mode) { setMode(s.mode); render(); }
  if (s.target === '#sec-files') ($<HTMLDetailsElement>('#sec-files').open = true);
  const el = s.target ? document.querySelector<HTMLElement>(s.target) : null;
  const r = el?.getBoundingClientRect();
  const seen = !!r && r.width > 0 && r.height > 0 && getComputedStyle(el!).visibility !== 'hidden';
  const spot = $<HTMLElement>('#tour-spot'), card = $<HTMLElement>('#tour-card');
  spot.hidden = !seen;
  $('#tour-title').textContent = s.title;
  $('#tour-text').innerHTML = s.text;
  $('#tour-count').textContent = `${at + 1} / ${STEPS.length}`;
  $<HTMLButtonElement>('#tour-back').disabled = at === 0;
  $('#tour-next').textContent = at === STEPS.length - 1 ? 'Done' : 'Next';
  card.style.left = card.style.top = '';
  card.classList.toggle('centred', !seen);
  if (seen) {
    const pad = 6, vw = innerWidth, vh = innerHeight;
    Object.assign(spot.style, { left: `${r.left - pad}px`, top: `${r.top - pad}px`, width: `${r.width + 2 * pad}px`, height: `${r.height + 2 * pad}px` });
    // the card beside the spot: right of it, else left, else below, else above; always on screen
    const cw = Math.min(340, vw - 24), ch = card.offsetHeight || 180;
    let x: number, y: number;
    if (r.right + 16 + cw < vw) { x = r.right + 16; y = r.top; }
    else if (r.left - 16 - cw > 0) { x = r.left - 16 - cw; y = r.top; }
    else if (r.bottom + 16 + ch < vh) { x = r.left; y = r.bottom + 16; }
    else { x = r.left; y = r.top - 16 - ch; }
    card.style.left = `${Math.max(12, Math.min(vw - cw - 12, x))}px`;
    card.style.top = `${Math.max(12, Math.min(vh - ch - 12, y))}px`;
  }
  $<HTMLButtonElement>('#tour-next').focus();
}

export function startTour() {
  before = state.mode; at = 0;
  $<HTMLElement>('#start').hidden = true;
  box.hidden = false; show();
}
function endTour() {
  box.hidden = true;
  ui.toured = true; saveUi();
  if (state.mode !== before) { setMode(before); render(); }
}
const step = (d: number) => { const n = at + d; if (n < 0) return; if (n >= STEPS.length) return endTour(); at = n; show(); };

/** Shows the tour once, the first time someone has a layout in front of them. */
export const tourOnce = () => { if (!ui.toured) setTimeout(startTour, 300); };

/** Wires up this part of the interface; called once at start-up. */
export function init() {
  $('#tour-next').addEventListener('click', () => step(1));
  $('#tour-back').addEventListener('click', () => step(-1));
  $('#tour-skip').addEventListener('click', endTour);
  box.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); endTour(); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); step(1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1); }
    e.stopPropagation();
  });
  window.addEventListener('resize', () => { if (!box.hidden) show(); });
  for (const id of ['#tour-start', '#tour-again']) $(id).addEventListener('click', startTour);
}
