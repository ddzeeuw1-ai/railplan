// The editor: wires up every part of the interface in a fixed order, then draws the plan.
// Each module keeps its own event handlers in an init() function, so importing has no side effects.
import { app, keepTerrainOnTable } from './context.ts';
import { setName } from './designs.ts';
import { renderTrains } from './drive.ts';
import { renderAssets } from './palette.ts';
import { setPane } from './panels.ts';
import { fit, render } from './plan.ts';
import { showStart } from './start.ts';
import { state, ui } from './state.ts';
import { renderStock } from './stock-panel.ts';
import { init as initInput } from './input.ts';
import { init as initPanels } from './panels.ts';
import { init as initPalette } from './palette.ts';
import { init as initParallel } from './parallel-panel.ts';
import { init as initGhost } from './ghost.ts';
import { init as initTablePanel } from './table-panel.ts';
import { init as initHeightPanel } from './height-panel.ts';
import { init as initStockPanel } from './stock-panel.ts';
import { init as initLandscape } from './landscape.ts';
import { init as initSignals } from './signals.ts';
import { init as initDigitalPanel } from './digital-panel.ts';
import { init as initDrive } from './drive.ts';
import { init as initGeneratorPanel } from './generator-panel.ts';
import { init as initDesigns } from './designs.ts';
import { init as initStart } from './start.ts';
import { init as initView3dPanel } from './view3d-panel.ts';
import { init as initSharePanel, openFromAddress } from './share-panel.ts';
import { init as initDecals } from './decals-panel.ts';
import { init as initMotifs } from './motifs-panel.ts';
import { init as initTour } from './tour.ts';
import { init as initDrawKeys } from './draw-keys.ts';
import { init as initSelectBox } from './select-box.ts';
import { initControl } from './control.ts';
import { init as initLanguage } from './i18n.ts';
import { startLoop } from './drive.ts';

// Entry point: wires up every part of the interface, then draws the saved layout.
initInput();
initPanels();
initPalette();
initParallel();
initGhost();
initTablePanel();
initHeightPanel();
initStockPanel();
initLandscape();
initSignals();
initDigitalPanel();
initDrive();
initGeneratorPanel();
initDesigns();
initStart();
initView3dPanel();
initSharePanel();
initDecals();
initMotifs();
initTour();
initDrawKeys();
initSelectBox();
initControl(() => { render(); if (state.mode === 'drive') renderTrains(); }, startLoop);
// The language comes after the other parts have set up their text (some copy labels into
// tooltips), and before the first drawing: from here on it translates whatever changes.
initLanguage();
document.body.dataset.view = '2d';

renderStock();
renderAssets();
setPane(ui.pane);
setName(state.name);
keepTerrainOnTable();
const shared = location.hash.includes('layout=');
if (ui.startup && !shared) showStart(false);
window.addEventListener('resize', () => { render(); if (app.is3d) app.v3?.resize(); });
fit(); render();
if (state.mode === 'drive') renderTrains();
if (shared) void openFromAddress().then((ok) => { if (!ok) { app.note = 'This link does not hold a layout the app can read.'; render(); } });
window.addEventListener('hashchange', () => { if (location.hash.includes('layout=')) void openFromAddress(); });
if (location.hash === '#debug') Object.assign(window, { modelspoor: { state, app } });
