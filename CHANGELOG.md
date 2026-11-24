# Changelog

## Unreleased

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
