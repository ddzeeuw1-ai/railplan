# Changelog

## Unreleased

- **Undo while you are still busy**: Undo (or Ctrl/Cmd+Z) in the middle of dragging a river, road,
  table corner, piece of track or motif lets go of it and puts it back. While drawing an area point by
  point it takes back the last point, and Redo returns it. Table corners, sides and holes, and the
  width, density and corners of an area can now be undone too.
- **Road tunnels**: a road that meets a hill goes through it in a tunnel with portals, as track does.
  Switch off *Tunnel through hills* on a selected road to send it over the top.
- **Road junctions**: let go of the end of a road on another road and it joins it: rounded corners,
  no line across the mouth, a give-way line. The side road moves along when the main road moves.
- **Signals and crossing signs off the track**: a signal looks for a free place beside its own track,
  clear of other track, roads and the table edge; level crossing signs stand beside the road, outside
  all the tracks it crosses, facing the traffic.
- **Forest and village density**, and trees and houses no longer grow past the edge of the table.
- **More in 3D**: add points to a river, road or area (small dots between the points), double-click a
  point to remove it, set width and density, drag motifs onto the table, load a saved table, and in
  Drive switch turnouts and signals with the labels above them.
- **Switch and signal labels on or off**: *Show switch and signal labels* in the Drive tab, or *Labels*
  above the 3D view, shows or hides the names (P1, B1…) on the plan and in 3D.
- **Signal box**: names are readable and keep clear of the track, and nothing flickers under the
  pointer any more. The bar above the 3D view stays put while the clock runs.
- **New look, with a dark mode**: a calmer, cleaner interface. One bar along the top holds the
  project name, the four tabs, undo and redo, 2D/3D, Fit, help and Share; the side panels sit
  against the window edges; the round tool wheels are now a toolbar under the plan. Pick light,
  dark or automatic (follows your computer) with the half-moon button at the top or under
  *Appearance* in the Project tab.
- **Fewer places to look**: save, open and print are in the menu under the project name; the
  Generator sits above its proposals (Track tab, *Proposals*); the help for each tab is behind the
  **?** at the top right; and in Drive the list of signals is one line (how many, and whether all
  are clear), with the full list folded underneath and in the signal box.
- **Dutch interface**: the whole app can now be used in Dutch (Nederlands) as well as English. Pick
  the language under *Language* in the Project tab or at the bottom of the start page; it switches
  at once and is remembered in this browser. The first time, the app follows the browser's
  language. Other languages can be added as one file each (see *Interface language* in the README).
- **Landscape in 3D**: in the Table tab, forests, villages, lakes, rivers and roads can now be drawn
  point by point straight onto the ground in the 3D view, and houses, trees and areas can be
  selected, moved, rotated (Q/E) and deleted (Del) there, as on the plan.
- **Box select**: the Select all button on the track toolbar is now a box tool. Drag a box over part of
  the track, on the plan or in 3D, to select just that part, then move, rotate or delete it.
  Shift+drag adds to the selection; Ctrl/Cmd+A still selects everything.
- **Keys while drawing track**: hold Shift for straight track only, Alt/Option for a 90° corner,
  Shift+Alt for a U-turn and Ctrl/Cmd for curves only. The keys also work when pressed mid-drag.

- **Painted ground follows the table**: when the table grows or changes shape, the new part gets the
  table's main ground (meadow stays meadow) instead of staying bare, and painting afterwards no
  longer leaves a bare band (or a band of hill colours) where the table was enlarged.
- **No more flicker when zooming out in 3D**: the table top no longer shows through the ground in
  blocks, and the camera keeps its depth precise at any distance.
- **Draw double, triple or quadruple track**: set *Tracks side by side* under Drawing, then drag
  from an open end as usual. The other tracks follow beside the one you drag, at the system's track
  spacing, with the matching inner and outer curves (R1 dragged gives R2, R3 and R4 beside it for
  Märklin C). *Other tracks* puts them where the curves fit (the outside of the bends), or always on
  the left or right. While dragging with more tracks, the drawn track uses whole curves only, so no
  small bends the other way leave the inner tracks without a curve.
- **Parallel track**: select a piece (or a run) in the Track tab and click the side (*Inside*,
  *Outside*, *Above*, *On the left*…): a second track is laid alongside at the system's own track
  spacing (77.5 mm for Märklin C and Trix C, 64.6 mm K, 76.5 mm geoLINE, 61.9 mm PIKO A, 16 studs
  LEGO), with the system's real pieces: straights copied, curves one radius larger or smaller. Where
  no piece fits (no curve inside R1, say) a gap is left and named. Hover a button to see it first.
- **Crossovers**: select a straight next to a parallel track and pick from *Connect to the track
  beside it*: two turnouts, a double slip with a turnout, or a double slip on the middle of three
  tracks with a turnout to each side. The straights under it are swapped out and the rest is filled
  up exactly, so the parts list stays right. Works for Märklin C and K, Trix C, geoLINE and PIKO A;
  LEGO's switch geometry fits no crossover with its straights.
- Märklin C 24620, the digital double slip switch (same shape as 24624), is in the catalogue.
- **My sets**: save what you own under a name (Project tab, Inventory, *Save as my set*). Your sets
  are listed first under *Add a track set…*, in every project.
- **My tables**: save a table's shape and holes under a name (Table tab, *My tables*), use it again
  there, or pick it under *Table* when you start a new project.
- Your sets and tables are kept in the browser apart from any layout, are written into every layout
  file you save (and added back when you open one), and can be exported and imported as a file of
  their own (*Export sets and tables*, *Import…*, or drop the file on the window).
- Cover the whole table in one ground surface: pick *Ground* (meadow, sand, grass…) when you make
  a new project, or *Fill whole table* in the paint brush settings later. Paint other ground on top
  as before.
- Houses and sheds with a gable roof no longer look open or see-through in 3D (their walls were
  drawn inside out), and houses in a village no longer stand inside each other.
- Trains put on the track each start in a block of their own, so one no longer stands still at
  the start waiting for the train in front to pull away.
- The generator makes passing loops and station tracks long enough for your longest train, as far
  as the table allows; a proposal whose loops are still too short says so.
- Track laid on to raised track carries on at the height of the piece it joins, on the same
  embankment or bridge, instead of dropping to the table; the height panel offers the joining
  track's embankment and bridge for a new run.
- Buffer stop pieces have a buffer stop in 3D: a red and white beam with two buffers and a lamp.
- Example layouts are regenerated with loops sized for their trains.

- Example layouts on the start page: two stations round the room, an L-shaped table with a yard,
  a figure eight over a viaduct and a LEGO town line, each with signals, trains and some landscape,
  ready to drive.
- A short tour of the screen, shown once after the first project or example, and again from the
  start page or the Project tab (*Take the tour*).
- When the layout cannot be saved in the browser (storage full or switched off) the app says so,
  and a warning with a *Save as file* button stays in the left panel until saving works again.
- Ctrl/Cmd+S saves the layout as a file; the Project tab shows when that was last done.
- Drop a design file anywhere on the window to open it.
- Opening a file, an example or a saved design first keeps the layout you had under Designs (unless
  it is there already), as keeping a shared layout did.
- Deleting a saved design works again (the × button did nothing).
- A workflow to publish the app on GitHub Pages, off until switched on.
- Someone new starts with no track or rolling stock of their own filled in and no "own pieces
  only" limits, instead of the author's own collection; a layout saved earlier keeps its stock.
  The "Fill in our stock" button is gone.
- Filling in what you own is quicker (Project tab, Inventory): paste a list of article numbers
  with counts (typed, from a spreadsheet or an order mail; track pieces, track sets, Märklin
  locomotives and wagons, LEGO train sets), check what was read, and add it. Or add a whole track
  set: the Märklin C1 to C4 extension sets, an R1 oval, LEGO 60205 Tracks and 60238 Switch Tracks
  (contents in `data/track-sets.json`, from the makers' pages). The old "C1 starter set" button
  added an oval, not the C1 set; it is replaced by these.
- Four more track systems for a new project: Märklin K, Trix C, Roco geoLINE and PIKO A (H0),
  with the makers' lengths, radii and angles. Each gets the parts list, drawing tools, the
  example oval, the generator and ready-made motifs (passing loop, station, sidings), and is
  drawn in its own look (K and PIKO A without a ballast bed, two-rail systems without centre studs).
- A track system can name its standard pieces under `roles`; layouts and motifs for it are then
  built from those. `npm run check-systems` also checks that no two systems share an article number.
- Raised track (Track tab, Height) can now be carried on a closed grass or gravel embankment,
  or on a brick, stone or concrete wall, instead of open piers.
- Where raised track crosses other track it gets a bridge, in one of five classic models:
  plate girder, Warren truss, lattice girder, bowstring arch or stone arch.
- Landscape tools all live in the table tool wheel: select, raise, lower, smooth, paint ground,
  delete, rotate and clear terrain. Next to the wheel, a brush in hand shows its size, its
  strength (how fast it raises, lowers or smooths) or the surfaces to paint. [ and ] change the size.
- The wheel and the list of trees, buildings, platforms and landscape areas now also show in
  the 3D view; drag an object or area onto the ground or the hills there.
- The brush lights up the ground under it in 3D.
- Painted ground has smooth, round edges, also for small strokes, and fills the table right up
  to its edge.
- W A S D or the arrow keys move the view, in 2D and in 3D.
- Hills run straight into the table edge (and the edge of a hole), closed off by a fascia board
  whose top follows the ground, instead of sloping down before the edge.
- Choosing a bridge model for a selected run (Track tab, Height, Bridge) makes the whole raised
  part from A to B a bridge of that model, a curve as short straight spans; "Only over track"
  keeps a plate girder just where it crosses other track.
- The left panel is only as tall as what it shows, and the tool wheel and brush settings move in
  underneath it when there is room.
- Hills stop exactly at the table outline: on an L or U shaped table they no longer smear
  across the missing corner (also not briefly while raising terrain), and a hole cut in a hill
  no longer leaves a ring of slivers around it.
- Dragging an object, area or track piece from a list no longer selects text on the page.
- More realistic scenery in 3D, all modelled procedurally (no artwork from any brand's kits):
  trees with branching trunks and lumpy, leafy crowns in varied greens, conifers in ragged
  drooping tiers; houses in brick or plaster with tiled gable or hipped roofs, chimneys, framed
  windows, doors and a plinth that follows a slope; sheds in weatherboard; a brick station with
  stone trim, a clock and a canopy on its track side; a warehouse with corrugated walls, sliding
  doors and a loading dock; platforms with an edge line, and benches under a canopy.
- Two new trees: birch (white bark) and Lombardy poplar. Forests now mix in some birches.
- Roads have a gravel verge, solid edge lines and properly spaced dashes, all stopping short of a
  level crossing; where a road runs through a village it gets street lamps that light up at night.
- Scenery is merged by material, so a large forest draws quickly.

## 0.5.1, November 2026

- The version number now shows next to the Railplan name, on the start screen and at the
  top of the left panel.

## 0.5.0, November 2026

- Open to others: licences (PolyForm Noncommercial 1.0.0 for code, CC BY 4.0 for data),
  contributor guide, code of conduct, issue and pull-request templates, automatic checks.
- Rolling stock moved to `data/rolling-stock.json`.
- Named Railplan (a working name).

## 0.4.x

- Signals of five kinds, placed automatically; a signal box (display, lever frame, route
  buttons); entrance–exit route setting; turnouts and signals worked from the plan, the list,
  the signal box and the 3D view; trains that get stuck turn back.
- Figure eights on the level and over a viaduct; crossing motifs.
- Tunnels lined with stone; trains placed whole and clear of each other.
- LEGO train track and LEGO trains.

## 0.3

- Motif library; generator that follows the table's shape and the track you own.
- Blocks, an automatic dispatcher, automatic block signals.

## 0.2

- Sky, day and night, weather; better trains and liveries; terrain tools in 3D.

## 0.1

- Layout designer for Märklin C track: table, track, landscape, 2D and 3D, driving trains.
