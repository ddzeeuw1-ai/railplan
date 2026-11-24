// Track tab: heights, gradients and viaducts for the selected run.
import { applyHeights, type Link, neededLength, neighbourHeight, neighbourOf, rampProfile, steepestOf, viaductProfile } from '../elevation.ts';
import { changed, sel, snapshot } from './context.ts';
import { selChain } from './editing.ts';
import { render } from './plan.ts';
import { $, save, state } from './state.ts';
import { isBank, isBridge } from '../supports.ts';

// Height: gradients and viaducts
const hInfo = (text: string) => { $<HTMLElement>('#h-info').textContent = text; };
function selectedChain() {
  const chain = selChain();
  if (!chain) hInfo('First select a continuous run of track (Shift+click or Shift+drag), without branches.');
  return chain;
}
const turned = (chain: Link[]): Link[] => [...chain].reverse().map((c) => ({ ...c, entry: c.exit, exit: c.entry }));
/** Height at the start of the run: that of the joining track, otherwise that of the piece itself. */
const endHeight = (chain: Link[]) => neighbourHeight(state.pieces, chain) ?? state.pieces.find((p) => p.id === chain[0].id)?.z?.[chain[0].entry] ?? 0;
const hA = $<HTMLInputElement>('#h-a'), hB = $<HTMLInputElement>('#h-b'), hTop = $<HTMLInputElement>('#h-top');
let hKey = '?';
/** Fills in the height fields when the selection changes. */
export function syncHeightForm() {
  const chain = state.mode === 'track' ? selChain() : null;
  const key = chain ? chain.map((c) => c.id).join(',') : '';
  $<HTMLElement>('#h-choice').style.display = chain ? '' : 'none';
  if (key === hKey) return;
  hKey = key;
  if (!chain) return hInfo(sel.size ? 'This selection is not a continuous run of track without branches.' : 'Select a run of track (Shift+click or Shift+drag) to raise it.');
  syncSupport(chain);
  const a = endHeight(chain), b = endHeight(turned(chain));
  hA.value = String(Math.round(a)); hB.value = String(Math.round(b));
  hTop.value = String(Math.round(Math.max(a, b) + state.rules.clearance));
  hInfo('');
}
function lift(kind: 'viaduct' | 'ramp' | 'zero') {
  const chain = selectedChain();
  if (!chain) return;
  const g = state.rules.grade / 100, num = (el: HTMLInputElement) => Math.max(0, Number(el.value) || 0);
  const a = num(hA), b = num(hB), top = num(hTop);
  const total = chain.reduce((n, c) => n + c.length, 0);
  let joints: number[], text: string, need = 0;
  if (kind === 'zero') { joints = chain.map(() => 0).concat(0); text = 'The selection is back on the table.'; }
  else if (kind === 'ramp') {
    joints = rampProfile(chain, a, b, g);
    need = neededLength(Math.abs(b - a), g);
    text = Math.abs(a - b) < 0.5 ? `The selection is level at ${Math.round(a)} mm.` : `Ramp from A (${Math.round(a)} mm) to B (${Math.round(b)} mm).`;
  } else {
    if (top < Math.max(a, b)) return hInfo('The top must be at least as high as A and B.');
    joints = viaductProfile(chain, a, top, b, g);
    need = neededLength(top - a, g) + neededLength(top - b, g);
    text = `Viaduct from A (${Math.round(a)} mm) over ${Math.round(top)} mm to B (${Math.round(b)} mm).`;
  }
  const steep = steepestOf(chain, joints) * 100;
  if (kind !== 'zero' && steep > 0.05) {
    text += ` Steepest part ${steep.toFixed(1)}%.`;
    if (steep > state.rules.grade + 0.05) text += ` Note: that is more than ${state.rules.grade}%. ${state.rules.grade}% needs about ${(need / 1000).toFixed(1)} m; the selection is ${(total / 1000).toFixed(1)} m.`;
  }
  snapshot();
  state.pieces = applyHeights(state.pieces, chain, joints, 0);
  setSupport(chain);
  const h = $<HTMLElement>('#h-info');
  h.classList.toggle('ok', steep <= state.rules.grade + 0.05);
  hInfo(text);
  changed();
}
const hSupport = $<HTMLSelectElement>('#h-support'), hBridge = $<HTMLSelectElement>('#h-bridge');
/** Shows the support and bridge of the selected run. */
function syncSupport(chain: Link[]) {
  // a run that has none of its own carries on with the embankment or bridge of the track it joins
  const first = state.pieces.find((p) => p.id === chain[0].id);
  const own = first && (first.z || first.bank || first.bridge) ? first : null;
  const from = own ?? neighbourOf(state.pieces, chain) ?? neighbourOf(state.pieces, turned(chain)) ?? first;
  hSupport.value = isBank(from?.bank) ? from!.bank! : '';
  hBridge.value = isBridge(from?.bridge) ? from!.bridge! : '';
}
/** Gives the selected run the chosen support and bridge model. */
function setSupport(chain: Link[]) {
  const ids = new Set(chain.map((c) => c.id)), bank = hSupport.value, bridge = hBridge.value;
  state.pieces = state.pieces.map((p) => {
    if (!ids.has(p.id)) return p;
    const { bank: _b, bridge: _r, ...rest } = p;
    return { ...rest, ...(isBank(bank) ? { bank } : {}), ...(isBridge(bridge) ? { bridge } : {}) };
  });
}
function changeSupport() {
  const chain = selectedChain();
  if (!chain) return;
  snapshot();
  setSupport(chain);
  const raised = chain.some((c) => state.pieces.find((p) => p.id === c.id)?.z);
  hInfo(raised ? 'Support and bridge changed for the selection.' : 'Saved for the selection; it shows once the run is raised (Ramp or Viaduct).');
  changed();
}
const hClearance = $<HTMLSelectElement>('#h-clearance'), hMax = $<HTMLSelectElement>('#h-max');

const partsBox = $<HTMLInputElement>('#parts');

/** Wires up this part of the interface; called once at start-up. */
export function init() {
  for (const [id, kind] of [['h-viaduct', 'viaduct'], ['h-ramp', 'ramp'], ['h-zero', 'zero']] as const)
    $(`#${id}`).addEventListener('click', () => lift(kind));
  hSupport.addEventListener('change', changeSupport);
  hBridge.addEventListener('change', changeSupport);
  hClearance.value = String(state.rules.clearance); hMax.value = String(state.rules.grade);
  hClearance.addEventListener('change', () => { state.rules.clearance = Number(hClearance.value); changed(); });
  hMax.addEventListener('change', () => { state.rules.grade = Number(hMax.value); changed(); });
  partsBox.checked = state.showParts;
  partsBox.addEventListener('change', () => { state.showParts = partsBox.checked; save(); render(); });
}
