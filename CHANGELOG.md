# Changelog

## Unreleased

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
