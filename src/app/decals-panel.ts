// Project tab: the user's own logo image for the liveries' logo places (see livery.ts).
// Kept in this browser only; it is not part of a design, a file or a share link.
import { hasDecal, setDecal } from '../livery.ts';
import { app } from './context.ts';
import { render } from './plan.ts';
import { $ } from './state.ts';
import { update3d } from './view3d-panel.ts';

const KEY = 'modelspoor.decals.v1';
const MAX = 400_000; // characters of data URL: plenty for a logo

function load(url: string): Promise<HTMLImageElement> {
  return new Promise((ok, fail) => { const img = new Image(); img.onload = () => ok(img); img.onerror = fail; img.src = url; });
}
function show() {
  const url = (() => { try { return JSON.parse(localStorage.getItem(KEY) ?? '{}').ns as string | undefined; } catch { return undefined; } })();
  $('#decal-preview').innerHTML = url ? `<img alt="Logo image in use" src="${url.replace(/"/g, '&quot;')}">` : '';
  $<HTMLButtonElement>('#decal-clear').hidden = !url;
}
async function use(url: string | null, keep: boolean) {
  if (url) setDecal('ns', await load(url)); else setDecal('ns', null);
  if (keep) { try { if (url) localStorage.setItem(KEY, JSON.stringify({ ns: url })); else localStorage.removeItem(KEY); } catch { app.note = 'The image is too large to keep in this browser; it is used until you reload.'; } }
  show(); update3d(); render();
}

/** Wires up this part of the interface; called once at start-up. */
export function init() {
  try { const url = JSON.parse(localStorage.getItem(KEY) ?? '{}').ns; if (typeof url === 'string' && url.startsWith('data:image/')) void use(url, false).catch(() => {}); } catch { /* none stored */ }
  show();
  const file = $<HTMLInputElement>('#decal-file');
  $('#decal-pick').addEventListener('click', () => file.click());
  $('#decal-clear').addEventListener('click', () => { void use(null, true); app.note = 'Logo image removed.'; });
  file.addEventListener('change', () => {
    const f = file.files?.[0]; file.value = '';
    if (!f) return;
    const r = new FileReader();
    r.onload = async () => {
      const url = String(r.result);
      if (url.length > MAX) { app.note = 'That image is large; a smaller one (a few hundred pixels wide) works just as well.'; render(); }
      try { await use(url, url.length <= MAX); if (hasDecal('ns')) app.note = 'Logo image in use on the NS 1600 and the ICR coaches.'; render(); }
      catch { app.note = 'This file could not be read as an image.'; render(); }
    };
    r.readAsDataURL(f);
  });
}
