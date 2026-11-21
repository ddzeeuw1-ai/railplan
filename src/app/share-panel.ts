// Sharing a layout by link: making the link, and opening one (from the address or pasted on the
// start page). A layout opened from a link is shown as it is, without saving over the user's own
// layout, until they choose to keep a copy.
import { decodeLayout, encodeLayout, LONG_LINK, SHARE_PREFIX, shareUrl } from '../share.ts';
import { app } from './context.ts';
import { designData, loadDesign, readDesigns, renderDesigns, setName, writeDesigns } from './designs.ts';
import { render } from './plan.ts';
import { $, OLD_STORE, save, session, state, STORE } from './state.ts';

const bar = $<HTMLElement>('#shared-bar');

async function copyLink() {
  const code = await encodeLayout(designData() as unknown as Record<string, unknown>);
  const url = shareUrl(location.href, code), out = $<HTMLInputElement>('#share-out');
  out.value = url; out.hidden = false; out.select();
  let copied = false;
  try { await navigator.clipboard.writeText(url); copied = true; } catch { /* clipboard not allowed: the box is selected instead */ }
  const parts = [copied ? `Share link copied (${url.length.toLocaleString('en-GB')} characters).` : 'Copy the link from the box below.'];
  if (url.length > LONG_LINK) parts.push('It is long: some chat and mail apps cut links short, so send a file if it does not arrive whole.');
  if (location.protocol === 'file:') parts.push('This copy of the app runs from a file, so others open the link by pasting it under “Shared link” on their start page.');
  app.note = parts.join(' ');
  render();
}

/** Opens a shared layout for viewing; false if the text is not a layout link. */
export async function openShared(text: string): Promise<boolean> {
  let d: Record<string, unknown>;
  try { d = await decodeLayout(text); } catch { return false; }
  session.viewing = true;
  try { loadDesign(d, false); } catch { session.viewing = false; return false; }
  const name = typeof d.name === 'string' && d.name.trim() ? d.name.trim() : 'Shared layout';
  setName(name);
  $('#shared-text').textContent = `Viewing “${name}” from a link. Changes are not kept.`;
  bar.hidden = false; document.body.dataset.shared = '1';
  $<HTMLElement>('#start').hidden = true;
  app.note = 'Look around, drive the trains, or keep a copy to make it your own.';
  render();
  return true;
}

/** Keeps the shared layout: the user's previous layout goes into the saved designs first. */
function keepCopy() {
  const list = readDesigns();
  try {
    const before = JSON.parse(localStorage.getItem(STORE) ?? localStorage.getItem(OLD_STORE) ?? 'null');
    if (before?.pieces?.length && !list.some((d) => JSON.stringify(d.data.pieces) === JSON.stringify(before.pieces))) {
      const name = `${before.name || 'Untitled'} (before shared link)`;
      list.unshift({ name, saved: new Date().toISOString(), data: { ...before, app: 'modelspoor' } });
    }
  } catch { /* nothing stored */ }
  const taken = new Set(list.map((d) => d.name));
  let name = state.name, n = 2;
  while (taken.has(name)) name = `${state.name} (${n++})`;
  list.unshift({ name, saved: new Date().toISOString(), data: JSON.parse(JSON.stringify(designData())) });
  session.viewing = false;
  writeDesigns(list);
  setName(name); save();
  bar.hidden = true; delete document.body.dataset.shared;
  history.replaceState(null, '', location.href.split('#')[0]);
  app.note = `“${name}” is now your layout, and saved under Designs.`;
  renderDesigns(); render();
}

/** Wires up this part of the interface; called once at start-up. */
export function init() {
  $('#share-link').addEventListener('click', () => { void copyLink(); });
  $('#shared-keep').addEventListener('click', keepCopy);
  $('#shared-back').addEventListener('click', () => { location.href = location.href.split('#')[0]; });
  const box = $<HTMLInputElement>('#start-link');
  const open = async () => { if (!(await openShared(box.value))) { box.setCustomValidity('This is not a layout link.'); box.reportValidity(); } else box.value = ''; };
  $('#start-link-open').addEventListener('click', () => { void open(); });
  box.addEventListener('keydown', (e) => { if (e.key === 'Enter') void open(); });
  box.addEventListener('input', () => box.setCustomValidity(''));
}

/** At start-up: a layout in the address is opened straight away. */
export const openFromAddress = () => (location.hash.includes(SHARE_PREFIX) ? openShared(location.hash) : Promise.resolve(false));
