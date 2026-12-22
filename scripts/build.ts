// Builds dist/index.html: the whole app in one file you can open directly.
import { build } from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const out = await build({
  entryPoints: [new URL('src/app/main.ts', root).pathname],
  bundle: true, minify: true, format: 'iife', target: 'es2020', write: false,
});
const js = out.outputFiles[0].text.replace(/<\/script/g, '<\\/script');
const css = readFileSync(new URL('src/app/style.css', root), 'utf8');
const version = JSON.parse(readFileSync(new URL('package.json', root), 'utf8')).version;
const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Railplan – model railway layout designer</title><style>${css}</style></head><body>
<div id="shared-bar" hidden role="status"><span id="shared-text"></span><button id="shared-keep" class="primary">Keep a copy</button><button id="shared-back">Back to my layout</button></div>
<header id="topbar">
 <div class="brand">
  <span class="logo" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M6 21C6 12 18 12 18 3M9 20.5l-3-1M10 16.5l-3.5-.5M12 13.5l-3-1.5M15 10.5l-2.5-2M17 7l-2.8-1.4"/></svg></span><b class="app-name">Railplan</b><span class="sep" aria-hidden="true">/</span>
  <div class="menu-wrap">
   <button id="proj-btn" class="proj" aria-haspopup="menu" aria-expanded="false" aria-controls="proj-menu" title="Project menu"><span id="sub">Untitled</span><svg viewBox="0 0 24 24"><path d="M7 10l5 5 5-5"/></svg></button>
   <div id="proj-menu" class="menu" role="menu" hidden>
    <button id="design-new" role="menuitem">New project…</button>
    <button id="start-open" role="menuitem">Start page</button>
    <hr>
    <button id="save-file" role="menuitem">Save as file <kbd>Ctrl/Cmd+S</kbd></button>
    <button id="open-file" role="menuitem">Open file…</button>
    <button id="print-sheet" role="menuitem">Print / PDF</button>
    <hr>
    <div class="menu-note" id="file-when"></div>
    <div class="menu-note">Railplan v${version}</div>
   </div>
  </div>
 </div>
 <nav class="tabbar" aria-label="Tabs">
  <button id="mode-project"><svg viewBox="0 0 24 24"><path d="M5 3h10l4 4v14H5zM14 3v5h5M8 12h8M8 16h6"/></svg>Project</button>
  <button id="mode-table"><svg viewBox="0 0 24 24"><path d="M3 8l9-4 9 4-9 4zM3 8v8l9 4 9-4V8M12 12v8"/></svg>Table</button>
  <button id="mode-track"><svg viewBox="0 0 24 24"><path d="M6 21C6 12 18 12 18 3M9 20.5l-3-1M10 16.5l-3.5-.5M12 13.5l-3-1.5M15 10.5l-2.5-2M17 7l-2.8-1.4M18 3.5h-3"/></svg>Track</button>
  <button id="mode-drive"><svg viewBox="0 0 24 24"><rect x="5" y="3" width="14" height="14" rx="3"/><path d="M5 11h14M8 21l2-4M16 21l-2-4"/></svg>Drive</button>
</nav>
 <div class="tb-right">
  <button id="undo" class="icon" aria-label="Undo" title="Undo · Ctrl/Cmd+Z"><svg viewBox="0 0 24 24"><path d="M9 14L4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3"/></svg></button>
  <button id="redo" class="icon" aria-label="Redo" title="Redo · Ctrl/Cmd+Shift+Z"><svg viewBox="0 0 24 24"><path d="M15 14l5-5-5-5M20 9H9a5 5 0 0 0 0 10h3"/></svg></button>
  <div class="views" role="group" aria-label="View"><button id="v2d">2D</button><button id="v3d">3D</button></div>
  <button id="fit" class="icon" aria-label="Fit" title="Fit the layout to the window"><svg viewBox="0 0 24 24"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/></svg></button>
  <button id="theme-btn" class="icon" aria-label="Appearance" title="Appearance: automatic"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 1 0 16z" class="fillme"/></svg></button>
  <button id="help-btn" class="icon" aria-label="Help" title="Help" aria-haspopup="dialog" aria-expanded="false" aria-controls="help-pop"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .8-1 1.5V14M12 17.2v.1"/></svg></button>
  <button id="share-link" class="share" title="Copy a link that carries the whole layout">Share</button>
  <input id="share-out" type="text" readonly hidden aria-label="Share link">
 </div>
</header>
<svg id="plan" xmlns="http://www.w3.org/2000/svg"></svg>
<canvas id="view3d"></canvas>
<div class="viewbar"><label class="only-3d glass"><input type="checkbox" id="terrain-glass"> See-through terrain</label><span class="only-3d daytime" title="Time of day"><button id="daytime-run" aria-label="Run the clock" title="Run the clock">▶</button><select id="daytime-speed" aria-label="Clock speed" title="How fast the clock runs: how long a whole day and night takes"><option value="1">Day in 1 min</option><option value="3">Day in 3 min</option><option value="6">Day in 6 min</option><option value="12">Day in 12 min</option><option value="30">Day in 30 min</option><option value="60">Day in 1 hour</option><option value="1440">Real time</option></select><input type="range" id="daytime" min="0" max="24" step="0.25" aria-label="Time of day"><output id="daytime-text">14:00</output><select id="weather" aria-label="Weather" title="Weather"><option value="clear">☀ Clear</option><option value="clouds">⛅ Some clouds</option><option value="overcast">☁ Overcast</option><option value="rain">🌧 Rain</option><option value="snow">❄ Snow</option><option value="fog">🌫 Fog</option></select></span><button id="rail-buttons" class="only-3d-drive" title="Show or hide the labels over the turnouts and signals; click a label to switch it">Labels</button><button id="signal-box-toggle" class="track-drive" title="The layout as a signaller sees it: occupied track, routes, turnouts and signals">Signal box</button><button id="cab-leave" class="only-cab">Leave cab</button></div>
<div id="signal-box" hidden><header><b>Signal box</b><span class="sb-tabs"><button data-sbstyle="display" title="An electronic display: the track as a diagram">Display</button><button data-sbstyle="levers" title="A mechanical signal box: one lever for each turnout and signal">Lever frame</button><button data-sbstyle="buttons" title="A route-setting panel: one button for each route">Route buttons</button></span><span id="signal-box-status"></span><button id="signal-box-close" aria-label="Close">×</button></header><div id="signal-box-svg"></div><footer id="signal-box-foot"></footer></div>
<div class="viewhint"><span class="only-3d orbit-hint">drag: rotate · right-drag: pan · scroll: zoom</span><span class="only-3d edit-hint" id="edit-hint"></span><span class="only-3d brush-hint">drag: brush · right-drag: rotate · middle-drag: pan · scroll: zoom</span><span class="draw-hint">hold Shift: straight · Alt/Option: 90° corner · Shift+Alt: U-turn · Ctrl/Cmd: curves only</span></div>
<input id="edit" type="text" inputmode="decimal">

<input id="design-file" type="file" accept=".json,application/json" hidden>
<aside class="side left" id="left">
<div class="side-body">
  <div id="save-warn" class="save-warn" role="alert" hidden><b>Not saved in this browser.</b> Its storage is full or switched off. <button id="save-warn-file">Save as file</button></div>

  <section class="t-project">
    <details class="sec" id="sec-project" open><summary>Project</summary>
      <div class="row"><input id="design-name" type="text" placeholder="Project name" style="flex:1;min-width:0" aria-label="Project name"><button id="design-save">Save</button></div>
      <div class="hint" style="margin:0 0 6px">Your layout is saved in this browser as you work. Save it under a name to keep several; saved designs also stay in this browser, so save a file now and then as a backup.</div>
      <div id="designs"></div>
            <div class="row" style="margin-top:6px"><label for="language">Language</label><select id="language" data-language style="width:auto"></select></div>
      <div class="row"><label for="theme">Appearance</label><select id="theme" style="width:auto"><option value="auto">Automatic</option><option value="light">Light</option><option value="dark">Dark</option></select></div>
    </details>
    <details class="sec" id="sec-decals"><summary>Logos on the trains</summary>
      <div class="hint" style="margin:0 0 6px">The app paints liveries but no operator logos. If you have an image of the logo you want (a PNG or SVG, ideally on a transparent background), choose it here: it is painted where the logo goes on the NS 1600 and the ICR coaches. It stays in this browser and is not shared.</div>
      <div class="row wrap"><button id="decal-pick">Choose image…</button><button id="decal-clear" hidden>Remove</button><span id="decal-preview" class="decal-preview"></span></div>
      <input id="decal-file" type="file" accept="image/png,image/svg+xml,image/jpeg,image/webp" hidden>
    </details>
    <details class="sec" id="sec-overview"><summary>Overview</summary>
      <h3>Table</h3><dl id="info"></dl>
      <h3>Track</h3><dl id="track-info"></dl>
    </details>
    <details class="sec" id="sec-sheet"><summary>Sheet</summary>
      <dl class="sheet"><dt>Project</dt><dd id="sheet-name">Untitled</dd><dt>Sheet</dt><dd>01 · layout design</dd><dt>System</dt><dd id="sheet-system">Märklin H0 · C track</dd><dt>Control</dt><dd id="sheet-control">digital</dd><dt>Units</dt><dd>millimetres</dd></dl>
      <p class="about">Railplan: source-available for non-commercial use (PolyForm Noncommercial 1.0.0); track and rolling-stock data CC BY 4.0. Not affiliated with or endorsed by Märklin, the LEGO Group or any railway; their names and trademarks belong to their owners.</p>
    </details>
  </section>

  <section class="t-table">
    <div class="note3d">Shape the terrain and paint the ground here in 3D with the toolbar under the view. Click a forest, village, lake, river or road on the right and click its points on the ground, or drag it, a tree or a building onto the ground. Drag what is there to move it, Q/E rotates and Del deletes. Click the small dots on a selected shape to add points. A new table shape and holes are drawn in 2D; saved tables can be loaded below.<div class="row" style="margin-top:6px"><button class="to2d">Back to 2D</button></div></div>
    <div class="warn" id="warn"></div>
    <div id="obj-sel" class="choice" hidden></div>
    <details class="sec" id="sec-shape" open><summary>Table shape</summary>
      <div class="row"><label for="table-w">Width</label><input id="table-w" type="number" value="2400" step="10" min="100"><span class="mm">mm</span></div>
      <div class="row"><label for="table-d">Depth</label><input id="table-d" type="number" value="1200" step="10" min="100"><span class="mm">mm</span></div>
      <div class="row"><button id="shape-rect">Rectangle</button><button id="shape-l">L-shape</button><button id="shape-u">U-shape</button></div>
      <div class="row"><label for="grid-size">Snap grid</label><select id="grid-size"><option value="1">1 mm</option><option value="5">5 mm</option><option value="10">10 mm</option><option value="50">50 mm</option></select></div>
    </details>
    <details class="sec" id="sec-mytables" open><summary>My tables</summary>
      <div id="mytables"></div>
      <div class="row"><input id="mytable-name" type="text" placeholder="Name, e.g. Attic table" aria-label="Name of the table" style="flex:1;min-width:0"><button id="mytable-save">Save this table</button></div>
      <div class="row wrap"><button id="mytable-export">Export sets and tables</button><button id="mytable-import">Import…</button></div>
      <div class="hint" style="margin:6px 0 0">Click a saved table to put it under this layout. Saving keeps the shape and holes of the table you have now; it is also listed under Table when you start a new project, and goes along in every layout file you save.</div>
    </details>
    <details class="sec" id="sec-sides"><summary>Sides (exact dimensions)</summary><div id="sides"></div></details>
    <details class="sec" id="sec-holes" open><summary>Holes in the table</summary>
      <div class="row"><button id="hole-square">+ Square hole</button><button id="hole-round">+ Round hole</button></div>
      <div id="holes"></div>
    </details>
  </section>

  <section class="t-track">
    <div class="note3d"><b>Editing in 3D.</b> Click track to select it and drag it to move it; drag from a red dot to lay track; click a piece on the right to extend the chosen end or replace the selected piece. Drag the bare ground to turn the view.<div class="row" style="margin-top:6px"><button class="to2d">Back to 2D</button></div></div>
    <div class="warn" id="track-warn"></div>
    <div id="plat-sel" class="choice" hidden></div>
    <details class="sec" id="sec-draw" open><summary>Drawing</summary>
      <label class="check" style="font-weight:400;margin:0 0 4px"><input type="checkbox" id="own-build"> Suggest own pieces only</label>
      <label class="check" style="font-weight:400;margin:0 0 4px"><input type="checkbox" id="parts"> Show separate pieces</label>
      <div class="row" style="margin-top:4px"><label for="draw-tracks" title="Dragging from an open end lays this many tracks side by side, at the system's track spacing">Tracks side by side</label><select id="draw-tracks"><option value="1">1 (single)</option><option value="2">2 (double)</option><option value="3">3</option><option value="4">4</option></select></div>
      <div class="row" id="draw-side-row"><label for="draw-side" title="Which side of the track you drag the others go, seen in the direction you draw">Other tracks</label><select id="draw-side"><option value="0">Where they fit</option><option value="-1">On the right</option><option value="1">On the left</option></select></div>
    </details>
    <details class="sec" id="sec-height" open><summary>Height</summary>
      <div class="row"><label for="h-clearance">Clearance</label><select id="h-clearance" style="width:128px"><option value="75">75 mm (steam, diesel)</option><option value="105">105 mm (catenary)</option></select></div>
      <div class="row"><label for="h-max">Warn above</label><select id="h-max" style="width:128px"><option value="3">3% (normal)</option><option value="5">5% (short trains)</option></select></div>
      <div id="h-choice">
        <div class="row"><label for="h-a"><span class="end-tag">A</span> Height at A</label><input id="h-a" type="number" step="1" min="0" value="0"><span class="mm">mm</span></div>
        <div class="row"><label for="h-b"><span class="end-tag">B</span> Height at B</label><input id="h-b" type="number" step="1" min="0" value="0"><span class="mm">mm</span></div>
        <div class="row"><label for="h-top">Top (viaduct)</label><input id="h-top" type="number" step="1" min="0" value="75"><span class="mm">mm</span></div>
        <div class="row"><label for="h-support">Carried on</label><select id="h-support" style="width:150px"><option value="">Piers (open)</option><option value="grass">Grass embankment</option><option value="gravel">Gravel embankment</option><option value="brick">Brick wall</option><option value="stone">Stone wall</option><option value="concrete">Concrete wall</option></select></div>
        <div class="row"><label for="h-bridge">Bridge</label><select id="h-bridge" style="width:150px"><option value="">Only over track</option><option value="girder">Plate girder</option><option value="truss">Warren truss</option><option value="lattice">Lattice girder</option><option value="bowstring">Bowstring arch</option><option value="arch">Stone arch</option></select></div>
        <div class="row wrap"><button id="h-ramp">Ramp A → B</button><button id="h-viaduct">Viaduct A – top – B</button><button id="h-zero">Back to table</button></div>
      </div>
      <div class="warn ok" id="h-info" style="font-weight:400"></div>
    </details>
  </section>

  <section class="t-drive">
    <details class="sec" id="sec-run" open><summary>Run</summary>
      <div class="row wrap"><button id="drive-start">Start all</button><button id="drive-pause">Pause all</button><button id="drive-reset">Place again</button></div>
      <label class="check" style="font-weight:400;margin:4px 0 0"><input type="checkbox" id="own-trains"> Own rolling stock only</label>
      <div class="warn" id="drive-info"></div>
    </details>
    <details class="sec" id="sec-control" open><summary>Turnouts and signals</summary>
      <div class="row wrap"><button id="signals-auto-drive" title="Replaces the signals with a full set at logical places">Place signals</button><button id="signal-box-open">Signal box</button></div>
      <div id="control-sum" class="ctl-sum" role="status"></div>
      <details class="sub-sec" id="sec-control-list"><summary>All signals and turnouts</summary><div id="control-list"></div></details>
    </details>
    <details class="sec" id="sec-auto" open><summary>Automatic running</summary>
      <div class="row"><button id="drive-auto-all">All trains automatic</button></div>
      <label class="check" style="font-weight:400"><input type="checkbox" id="auto-signals"> Automatic block signals</label>
      <label class="check" style="font-weight:400"><input type="checkbox" id="show-labels"> Show switch and signal labels</label>
      <label class="check only-2d" style="font-weight:400"><input type="checkbox" id="show-blocks"> Show blocks on the plan</label>
      <div class="row"><label for="dwell">Stop at platforms</label><select id="dwell"><option value="3">3 s</option><option value="5">5 s</option><option value="10">10 s</option><option value="20">20 s</option></select></div>
      <div id="stops"></div>
    </details>
    <details class="sec" id="sec-digital" open><summary>Digital control</summary>
      <div class="row"><span style="flex:1">Status</span><b id="dig-status">simulation</b></div>
      <div class="row"><input id="dig-url" type="text" value="ws://localhost:8731" style="flex:1;min-width:0" aria-label="Bridge address"><button id="dig-connect">Connect</button></div>
      <div class="row wrap"><button id="dig-stop">Emergency stop</button><button id="dig-go">Track power on</button></div>
    </details>
    <details class="sec" id="sec-addr"><summary>Decoder addresses</summary><div id="dig-addresses"></div></details>
    <details class="sec" id="sec-log"><summary>Command log</summary><div id="dig-log" class="log"></div></details>
  </section>
</div>
<button class="handle" id="toggle-left" title="Hide panel" aria-label="Hide left panel">‹</button>
</aside>

<aside class="side right" id="right">
<div class="side-body" id="right-body">
  <section class="t-project">
    <details class="sec" id="sec-parts"><summary id="parts-head">Parts list</summary><dl id="parts-list"></dl></details>
    <details class="sec" id="sec-inv"><summary>Inventory</summary><div id="stock"></div></details>
  </section>
  <section class="t-table"><div id="assets"></div></section>
  <section class="t-track">
    <div class="seg"><button id="pane-parts">Parts</button><button id="pane-motifs">Motifs</button><button id="pane-props">Proposals</button></div>
    <div id="palette"></div>
    <div id="motifs" hidden></div>
    <div id="gen-form"><h2>Generator</h2>
      <label class="check" style="font-weight:400;margin:0 0 6px;display:none"><input type="checkbox" id="own-generate"> Own pieces only</label>
      <div class="row"><label for="gen-stock">Track pieces</label><select id="gen-stock"><option value="own">Only what I own</option><option value="buy">What I own, and what to buy</option><option value="all">No limit</option></select></div>
      <div class="hint" style="margin:6px 0 4px">What matters most to you</div>
      <div class="wishes" id="gen-wishes"><button data-wish="station">Stations</button><button data-wish="passing">Passing trains</button><button data-wish="sidings">Sidings and yards</button><button data-wish="double">Double track</button><button data-wish="long">Long run</button><button data-wish="eight" title="A line that crosses itself: through a level crossing or over a viaduct">Figure eight / viaduct</button></div>
      <div class="row" style="margin-top:8px"><button id="gen">Generate proposals</button></div>
    </div>
    <div id="proposals" hidden><div class="hint">No proposals yet. Choose what matters to you above and click "Generate proposals".</div></div>
  </section>
  <section class="t-drive"><div id="trains"></div></section>
</div>
<button class="handle" id="toggle-right" title="Hide panel" aria-label="Hide right panel">›</button>
</aside>

<div id="wheel" class="toolbar" role="toolbar" aria-label="Track tools">
  <button id="selall" data-label="Box select: drag over track · Ctrl/Cmd+A: all"><svg viewBox="0 0 24 24"><path d="M14 4H4v10" stroke-dasharray="3 2.4"/><path d="M11 11l9 4.5-4 1.2-1.4 4.3z"/></svg></button>
  <button id="rotl" data-label="Rotate 15° anticlockwise · Q"><svg viewBox="0 0 24 24"><path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3M4.5 3.5v4h4"/></svg></button>
  <button id="rotr" data-label="Rotate 15° clockwise · E"><svg viewBox="0 0 24 24"><path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3M19.5 3.5v4h-4"/></svg></button>
  <i class="div" aria-hidden="true"></i>
  <button id="flip" data-label="Other side · R"><svg viewBox="0 0 24 24"><path d="M4 8h15l-4-4M20 16H5l4 4"/></svg></button>
  <button id="mirror" data-label="Mirror"><svg viewBox="0 0 24 24"><path d="M12 3v18" stroke-dasharray="2 2"/><path d="M9 7l-5 5 5 5zM15 7l5 5-5 5z"/></svg></button>
  <button id="del" data-label="Delete selection · Del"><svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/></svg></button>
  <i class="div" aria-hidden="true"></i>
  <button id="oval" data-label="Example: C1 oval"><svg viewBox="0 0 24 24"><rect x="3" y="7" width="18" height="10" rx="5"/></svg></button>
  <button id="clear" data-label="Clear all track"><svg viewBox="0 0 24 24"><path d="M5 15l9-9 5 5-9 9H7zM10 10l5 5M4 21h16"/></svg></button>
</div>
<div id="twheel" class="toolbar" role="toolbar" aria-label="Table tools">
  <button id="tw-select" data-label="Select and move · Esc"><svg viewBox="0 0 24 24"><path d="M6 3l12 9-5.5 1.2L15 20l-2.6 1.2-2.6-6.6L6 18z"/></svg></button>
  <i class="div" aria-hidden="true"></i>
  <button id="tw-raise" data-label="Raise terrain"><svg viewBox="0 0 24 24"><path d="M3 19l6-9 4 5 3-3 5 7zM12 3v6M9 6l3-3 3 3"/></svg></button>
  <button id="tw-lower" data-label="Lower terrain"><svg viewBox="0 0 24 24"><path d="M3 19l6-9 4 5 3-3 5 7zM12 9V3M9 6l3 3 3-3"/></svg></button>
  <button id="tw-smooth" data-label="Smooth terrain"><svg viewBox="0 0 24 24"><path d="M3 17c4-7 7-7 9-3s5 4 9-3M3 21h18"/></svg></button>
  <button id="tw-paint" data-label="Paint ground"><svg viewBox="0 0 24 24"><path d="M14 4l6 6-8 8H6v-6zM11 7l6 6M3 21h7"/></svg></button>
  <i class="div" aria-hidden="true"></i>
  <button id="tw-rotate" class="only-2d" data-label="Rotate selected object 15° · E"><svg viewBox="0 0 24 24"><path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3M19.5 3.5v4h-4"/></svg></button>
  <button id="tw-delete" class="only-2d" data-label="Delete selected object · Del"><svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/></svg></button>
  <i class="div" aria-hidden="true"></i>
  <button id="terrain-clear" data-label="Clear terrain and painted ground"><svg viewBox="0 0 24 24"><path d="M3 19l6-9 4 5 3-3 5 7zM4 4l16 16"/></svg></button>
</div>
<div id="brush-panel" role="group" aria-label="Brush settings">
  <div class="bp-title" id="bp-title">Brush</div>
  <div class="row"><label for="brush-r">Size</label><input id="brush-r" type="range" min="60" max="450" step="10" value="200"><output id="brush-r-out">200 mm</output></div>
  <div class="row bp-sculpt"><label for="brush-k">Strength</label><input id="brush-k" type="range" min="1" max="10" step="1" value="5"><output id="brush-k-out">5</output></div>
  <div class="swatches bp-paint" id="swatches"></div>
  <div class="row bp-paint"><button id="ground-fill" title="Cover the whole table in the picked surface">Fill whole table</button><button id="ground-clear">Clear painted ground</button></div>
  <div class="bp-hint">[ ] size · Esc puts the brush away</div>
</div>
</div>

<div id="start" hidden role="dialog" aria-modal="true" aria-labelledby="start-title">
 <div class="start-card">
  <header><h1 id="start-title">Railplan <span class="version">v${version}</span></h1><p>Design a model railway on your own table, lay the track, landscape it and drive your trains.</p></header>
  <div class="start-cols">
   <div class="start-new" id="np">
    <h2>New project</h2>
    <label class="field">Name<input id="np-name" type="text" placeholder="e.g. Attic layout" autocomplete="off"></label>
    <label class="field">Scale<select id="np-scale">
      <option value="H0" selected>H0 · 1:87 (16.5 mm gauge)</option>
      <option value="L">L gauge · LEGO (37.5 mm gauge)</option>
      <option disabled>N · 1:160 — coming later</option><option disabled>TT · 1:120 — coming later</option>
      <option disabled>Z · 1:220 — coming later</option><option disabled>0 · 1:45 — coming later</option><option disabled>1 · 1:32 — coming later</option>
    </select></label>
    <fieldset class="systems"><legend>Brand and track system</legend>
      <label class="sys"><input type="radio" name="np-sys" value="marklin-c" checked><span><b>Märklin C track</b>3-rail AC · moulded roadbed</span><em>available</em></label>
      <label class="sys"><input type="radio" name="np-sys" value="marklin-k"><span><b>Märklin K track</b>3-rail AC · without roadbed</span><em>available</em></label>
      <label class="sys"><input type="radio" name="np-sys" value="trix-c"><span><b>Trix C track</b>2-rail DC · moulded roadbed</span><em>available</em></label>
      <label class="sys"><input type="radio" name="np-sys" value="roco-geoline"><span><b>Roco geoLINE</b>2-rail DC · moulded roadbed</span><em>available</em></label>
      <label class="sys"><input type="radio" name="np-sys" value="piko-a"><span><b>PIKO A track</b>2-rail DC · without roadbed</span><em>available</em></label>
      <label class="sys"><input type="radio" name="np-sys" value="lego"><span><b>LEGO train track</b>R40 curves, switches · L gauge</span><em>available</em></label>
      <label class="sys off"><input type="radio" name="np-sys" disabled><span><b>Märklin M track</b>3-rail AC · metal roadbed</span><em>coming later</em></label>
      <label class="sys off"><input type="radio" name="np-sys" disabled><span><b>Roco Line</b>2-rail DC · without roadbed</span><em>coming later</em></label>
      <label class="sys off"><input type="radio" name="np-sys" disabled><span><b>Fleischmann profi</b>2-rail DC · moulded roadbed</span><em>coming later</em></label>
      <label class="sys off"><input type="radio" name="np-sys" disabled><span><b>Peco Setrack</b>2-rail DC · without roadbed</span><em>coming later</em></label>
    </fieldset>
    <div class="field">Control<div class="seg2"><label><input type="radio" name="np-ctl" value="digital" checked> Digital (Central Station)</label><label><input type="radio" name="np-ctl" value="analog"> Analog (transformer)</label></div></div>
    <div class="field">Table<div class="row"><select id="np-shape" style="width:110px"><option value="rect">Rectangle</option><option value="l">L-shape</option><option value="u">U-shape</option></select><input id="np-w" type="number" value="2400" min="300" step="10" aria-label="Width"><span class="mm">×</span><input id="np-d" type="number" value="1200" min="300" step="10" aria-label="Depth"><span class="mm">mm</span></div></div>
    <label class="field">Ground<select id="np-ground"><option value="0" selected>Bare table</option></select></label>
    <div class="field">Start with<div class="seg2"><label><input type="radio" name="np-begin" value="empty" checked> Empty table</label><label><input type="radio" name="np-begin" value="oval"> Example oval</label></div></div>
    <button type="button" id="np-create" class="primary">Create project</button>
   </div>
   <section class="start-open">
    <h2>Examples</h2>
    <div id="start-examples" class="examples"></div>
    <h2>Continue</h2>
    <button id="start-continue" class="primary"></button>
    <h2>Saved designs</h2>
    <div id="start-designs"></div>
    <div class="row wrap" style="margin-top:8px"><button id="start-file">Open file…</button></div>
    <h2>Shared link</h2>
    <div class="row"><input id="start-link" type="text" placeholder="Paste a layout link" aria-label="Shared layout link" style="flex:1;min-width:0"><button id="start-link-open">Open</button></div>
   </section>
  </div>
  <footer><div class="row wrap" style="justify-content:space-between"><label class="check" style="font-weight:400"><input type="checkbox" id="start-show"> Show this page when the app opens</label><span class="row" style="gap:8px"><select id="start-language" data-language aria-label="Language" style="width:auto"></select><button id="tour-start">Take the tour</button></span></div><p class="about">Railplan is source-available for non-commercial use (PolyForm Noncommercial 1.0.0); its track and rolling-stock data are CC BY 4.0. Not affiliated with or endorsed by Märklin, Trix, Roco, PIKO, the LEGO Group or any railway.</p></footer>
 </div>
</div>

<div id="tour" hidden role="dialog" aria-modal="true" aria-labelledby="tour-title"><div id="tour-spot"></div><div id="tour-card" aria-live="polite"><div class="tour-head"><b id="tour-title"></b><span id="tour-count"></span></div><p id="tour-text"></p><div class="row"><button id="tour-skip">Skip</button><span style="flex:1"></span><button id="tour-back">Back</button><button id="tour-next" class="primary">Next</button></div></div></div>
<div id="drop" aria-hidden="true"><div>Drop a Railplan design file (.json) to open it</div></div>
<div id="status" hidden><span id="status-text"></span><button id="status-act" hidden></button><button id="status-x" aria-label="Dismiss">×</button></div>
<div id="help-pop" class="pop" role="dialog" aria-label="Help" hidden>
  <header><b>Help</b><button id="tour-again">Take the tour</button><button id="help-close" class="x" aria-label="Close">×</button></header>
  <div class="help-body">
    <section class="h-project">
      <div class="hint"><b>Tabs:</b> <b>Project</b> holds your saved designs, the parts list and what you own; <b>Table</b> the table and the landscape; <b>Track</b> laying track; <b>Drive</b> running the trains.</div>
      <div class="hint"><b>Files:</b> the menu under the project name, at the top left, saves the design as a file (Ctrl/Cmd+S) and opens one; you can also drop a file on the window. <b>Share</b> copies a link that carries the whole layout (not your stock).</div>
      <div class="hint"><b>Moving around:</b> W A S D or the arrow keys move the view, in 2D and in 3D. Undo and redo are at the top right (Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z).</div>
    </section>
    <section class="h-table">
      <div class="hint"><b>Shape:</b> type a dimension here, or click a red dimension on the drawing. Drag a corner to change the shape; click a small circle to add a corner, double-click a corner to remove it. Drag a hole to move it; its red square resizes it.</div>
      <div class="hint"><b>Toolbar:</b> the bar under the plan holds all the landscape tools: select and move, the terrain brushes (raise, lower, smooth), ground paint, rotate, delete and clear terrain. The brushes open the 3D view; above the bar you then set the brush size and strength, or pick the surface to paint. [ and ] make the brush smaller and bigger.</div>
      <div class="hint"><b>Terrain:</b> pick a brush (Raise, Lower, Smooth) and drag over the ground in the 3D view to sculpt hills and mountains. Strength sets how fast a brush raises, lowers or smooths. Where terrain rises well above the track, a tunnel with portals appears; lower terrain is cut away beside the track.</div>
      <div class="hint"><b>Ground:</b> pick Paint ground on the toolbar, choose a surface above it and drag over the ground or the hills; Erase brings back the bare table.</div>
      <div class="hint"><b>Moving around:</b> W A S D or the arrow keys move the view, in 2D and in 3D.</div>
      <div class="hint"><b>Objects:</b> drag trees and buildings from the list on the right onto the table (platforms are in the Track tab). Forest, village, lake, river and road can be dragged onto the table as a ready-made shape, or clicked to draw point by point (Enter finishes). Select one to drag its points, click a small circle between two points to add one, double-click a point to remove it, and set its width, round corners and, for a forest or village, its density on the left. All of this works in 3D too. Let go of the end of a road on another road to make a junction. A road that meets a hill goes through it in a tunnel; switch off “Tunnel through hills” to send it over the top.</div>
    </section>
    <section class="h-track">
      <div class="hint"><b>Drag:</b> drag a piece from the list onto the table. Near an open end it snaps on; move the cursor left or right of the track to pick the side of a curve. R rotates a piece while dragging. <b>Draw:</b> drag from a red dot and the track follows the cursor; release over another dot to connect exactly (green ring = fits, amber = fits but collides, red = does not fit: the status line says why and offers a fix). Green arrows show where the track can arrive and still close into the nearest open end; point at one to lay the rest. Drawing into existing track adds a turnout.</div>
      <div class="hint"><b>Click</b> a piece in the list to extend the selected open end; a curve continues the previous one, R flips it. <b>Replace:</b> click a piece in the layout and pick another on the right. <b>Select:</b> Shift+click, Shift+drag for a box, Ctrl/Cmd+A for all; drag the selection to move it. The toolbar under the plan holds rotate, mirror and delete; undo and redo are at the top right.</div>
      <div class="hint"><b>Height:</b> select a continuous run; an <b>A</b> and <b>B</b> appear at its ends and can be dragged along the track. <b>Ramp</b> runs from the height at A to the height at B; <b>Viaduct</b> climbs from A to the top and down to B. The ramp gets as steep as needed; above the chosen limit you get a warning. Arrows on the drawing point uphill. <b>Carried on</b> chooses what holds the run up: open piers (they sit on the joints and move aside for lower track), a closed grass or gravel embankment with sloping sides, or a steep brick, stone or concrete wall. Where the run crosses over other track it gets a plate girder bridge. <b>Bridge</b> turns the whole raised part of the selection, from A to B, into a bridge of the chosen model (plate girder, Warren truss, lattice girder, bowstring arch or stone arch); <b>Only over track</b> keeps just the plate girder where it crosses track. Guide values from Märklin Technik-Tipp 412.</div>
      <div class="hint"><b>Signals:</b> drag a signal from the bottom of the list onto a joint; the side of the track decides which direction it guards.</div>
      <div class="hint"><b>Platforms:</b> select a run of track and click <b>Platforms on the left</b> or <b>on the right</b> (seen from A to B): a platform module goes beside every straight piece. Or drag a module from the list beside a straight piece; it snaps on. Click a platform to move it, Q and E turn it, Delete removes it.</div>
      <div class="hint"><b>Double track while drawing:</b> set <b>Tracks side by side</b> under Drawing to 2, 3 or 4 and drag from an open end: the other tracks come along beside it, with inner and outer curves to match.</div>
      <div class="hint"><b>Parallel track:</b> select a piece and click a side under <b>Parallel track</b> at the top of the list: a second track follows the whole line at the system's track spacing (with a run selected, only along that run). Then select a straight beside it and pick a crossover or double slip under <b>Connect to the track beside it</b>; hover to see where it goes.</div>
      <div class="hint"><b>3D:</b> all of this works in the 3D view too. Click track to select it, drag it to move it, drag from a red dot to lay track, drag A and B along the track, and drag pieces, platforms and signals from the list onto the layout. Drag the bare ground to turn the view.</div>
    </section>
    <section class="h-drive">
      <div class="hint"><b>Trains:</b> build each train on the right: locomotive, wagons and speed. With "Own rolling stock only" you choose from your own locomotives and wagons, and each item can be in only one train. A train waits when another runs just ahead of it, and reverses at the end of a track.</div>
      <div class="hint"><b>Turnouts and signals:</b> click a turnout to switch it; the red line shows the route that is set. Click a signal to set it red or green; a train stops at red. With automatic block signals, signals turn red by themselves when the block beyond is taken.</div>
      <div class="hint"><b>Automatic running:</b> set a train to Automatic. The dispatcher divides the track into blocks (at turnouts, signals, and about every train length), reserves a free way to the next block where the train can wait, sets and locks the turnouts on it, and lets the train brake in time. Trains stop at platforms and in sidings, and reverse at the end of a siding. A train that cannot get on turns back after a while. Coloured bands on the plan show the blocks each train holds.</div>
      <div class="hint"><b>Digital:</b> every speed change, turnout and signal goes through one point and appears in the command log as the message a Märklin Central Station expects. Without a connection the app only simulates. With a Central Station 2 or 3, run <code>node bridge/cs-bridge.mjs &lt;ip-address&gt;</code> and click Connect. Not yet tested on real equipment.</div>
    </section>
  </div>
</div>
<div id="marquee"></div>
<div id="print"></div>
<div class="scalebar" id="scale"></div>
<script>${js}</script></body></html>`;
mkdirSync(new URL('dist/', root), { recursive: true });
writeFileSync(new URL('dist/index.html', root), html);
console.log('dist/index.html', (html.length / 1024).toFixed(0) + ' kB');
