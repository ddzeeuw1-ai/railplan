// The bar along the top: the project menu under the project name, the help panel, the
// light/dark switch and the share link box. Undo, redo, 2D/3D and Fit are wired where they act.
import { $, state } from './state.ts';

type Theme = 'auto' | 'light' | 'dark';
const THEME_KEY = 'railplan.theme';
const THEMES: Theme[] = ['auto', 'light', 'dark'];
const THEME_NAMES: Record<Theme, string> = { auto: 'Appearance: automatic', light: 'Appearance: light', dark: 'Appearance: dark' };

function readTheme(): Theme {
  try { const t = localStorage.getItem(THEME_KEY) as Theme | null; return t && THEMES.includes(t) ? t : 'auto'; } catch { return 'auto'; }
}
/** Light, dark or following the computer: set on <html> so the style sheet picks its colours. */
export function setTheme(t: Theme) {
  if (t === 'auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = t;
  try { localStorage.setItem(THEME_KEY, t); } catch { /* not kept: the choice lasts this visit */ }
  $<HTMLSelectElement>('#theme').value = t;
  const b = $<HTMLButtonElement>('#theme-btn');
  b.title = THEME_NAMES[t]; b.dataset.theme = t;
}

/** One popup open at a time; a click outside it or Esc closes it. */
let open: { pop: HTMLElement; btn: HTMLElement } | null = null;
function close() {
  if (!open) return;
  open.pop.hidden = true; open.btn.setAttribute('aria-expanded', 'false'); open = null;
}
function toggle(pop: HTMLElement, btn: HTMLElement) {
  const was = open?.pop === pop;
  close();
  if (was) return;
  pop.hidden = false; btn.setAttribute('aria-expanded', 'true'); open = { pop, btn };
  if (pop.id === 'help-pop') pop.dataset.mode = state.mode;
}

/** Wires up this part of the interface; called once at start-up. */
export function init() {
  setTheme(readTheme());
  $('#theme').addEventListener('change', (e) => setTheme((e.target as HTMLSelectElement).value as Theme));
  $('#theme-btn').addEventListener('click', () => setTheme(THEMES[(THEMES.indexOf(readTheme()) + 1) % THEMES.length]));

  const menu = $<HTMLElement>('#proj-menu'), menuBtn = $<HTMLElement>('#proj-btn');
  const help = $<HTMLElement>('#help-pop'), helpBtn = $<HTMLElement>('#help-btn');
  menuBtn.addEventListener('click', () => toggle(menu, menuBtn));
  helpBtn.addEventListener('click', () => toggle(help, helpBtn));
  $('#help-close').addEventListener('click', close);
  // a menu item does its job and the menu closes; the tour closes the help first
  menu.addEventListener('click', (e) => { if ((e.target as Element).closest('button')) close(); });
  $('#tour-again').addEventListener('click', close, { capture: true });
  // the share link box under the Share button goes away with the next click elsewhere
  const out = $<HTMLInputElement>('#share-out');
  document.addEventListener('pointerdown', (e) => {
    const t = e.target as Element;
    if (open && !open.pop.contains(t) && !open.btn.contains(t)) close();
    if (!out.hidden && t !== out && !t.closest('#share-link')) out.hidden = true;
  });
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && open) { const b = open.btn; close(); b.focus(); } });
  // the help follows the tab while it is open
  for (const m of ['project', 'table', 'track', 'drive']) $(`#mode-${m}`).addEventListener('click', () => { help.dataset.mode = m; });
}
