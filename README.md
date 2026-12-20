# Railplan

*Railplan is a working name.*

A model railway layout designer that runs in the browser, for Märklin C and K track, Trix C,
Roco geoLINE, PIKO A and LEGO train track: draw the table, lay track at true size, build from a
library of motifs (stations, passing loops, yards, junctions), generate whole layouts that fit
the table and the track you own, shape the landscape in 3D, and drive trains in 2D and 3D, by
hand or automatically from block to block, from above or from the cab, by day or by night, in
sun, rain, snow or fog.

**Use it:** open <https://ddzeeuw1-ai.github.io/railplan/> in a browser, or download
`dist/index.html` and open that file. No server, no install. The start page offers
example layouts to open and drive straight away, and a short tour of the screen.

**Build it yourself** (only after changing the code; Node 22.18 or newer):

    npm install
    npm test               # geometry, track model, simulation, generator, sharing, sky …
    npm run typecheck      # TypeScript, strict
    npm run build          # makes dist/index.html
    npm run check-systems  # validates the track systems in systems/
    npm run examples       # remakes data/examples.json (the example layouts on the start page)
    npm run preview        # makes preview/catalogue.html (every track piece)
    npm run showroom       # makes preview/showroom.html (every train model; #hour=22 for night)
    npm run check          # all of the above checks, as run on every pull request

Projects are kept in the browser's own storage; if saving there fails (storage full or switched
off) the app says so and offers to save a file. *Save as file* (or Ctrl/Cmd+S) makes a backup that
opens on any computer: with *Open file*, or by dropping it on the window. Opening a file, an
example or a design first puts the layout you had under Designs, unless it is saved there already.
Storage keys start with `modelspoor.`, the project's earlier name, kept so existing layouts stay.

## Licence

Railplan is **source-available for non-commercial use**: anyone may use, study, change and share
it for any non-commercial purpose, under the [PolyForm Noncommercial License 1.0.0](LICENSE).
Commercial use needs the authors' permission. Because it does not allow commercial use, this is
not an "open source" licence in the OSI sense.

The **data** (track systems in `systems/`, rolling stock in `data/rolling-stock.json`) is under
[CC BY 4.0](LICENSE-DATA.md), so other tools may reuse it with credit. The built app includes
three.js (MIT); see [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

Märklin, Trix, Roco, PIKO, LEGO and the names of railways, train types and products are trademarks of their
owners, used only to say what the app works with. Railplan is not affiliated with or endorsed by
them, and draws no makers' or operators' logos.

## Contributing

Track systems and rolling stock are plain data files, so you can help without writing code. See
[CONTRIBUTING.md](CONTRIBUTING.md), the [roadmap](ROADMAP.md) and the
[code of conduct](CODE_OF_CONDUCT.md).

## Publishing on the web

`.github/workflows/pages.yml` puts the built app on GitHub Pages, so it opens from a web address
and share links open with one click. It is off until switched on: set Settings → Pages → Source to
*GitHub Actions*, and add the repository variable `PAGES_ENABLED` = `true`. Every push to main then
publishes. The public copy is at <https://ddzeeuw1-ai.github.io/railplan/>.

## Sharing a layout

Project tab → *Copy share link*. The whole layout (not your own stock) is compressed into the
link itself; nothing is uploaded. Opening the link shows the layout without touching your own;
*Keep a copy* makes it yours (your previous layout is first saved under Designs). Where the
app runs from a file rather than a website, paste the link under *Shared link* on the start page.

## Motifs and generated layouts

Track tab → *Motifs*: ready-made pieces of layout (through station, terminus, passing loop,
sidings, a yard, an industry siding, crossovers, junctions). Drag one onto an open end, where it
snaps; Tab picks which of its ends joins, R turns it. Platforms and buildings come with it. Select
some track and save it as a motif of your own.

## Parallel track and crossovers

Select a piece in the Track tab and click a side under *Parallel track*: a second track is laid
along the whole line at the system's own track spacing (77.5 mm for Märklin C), from the system's
real pieces. Then select a straight on either track: *Connect to the track beside it* lists the
crossovers (two turnouts) and double slips that fit, with the straights around them filled up again.

## Closing a loop

While you drag from an open end onto another, that end gets a ring: green when the track fits,
amber when it fits but runs into other track or off the table, red when no run of pieces joins
the two. On red the status line says why (how many degrees apart the ends point, how far they
are out of line, how close the best short run gets), and letting go offers a fix that takes back
up to 2 pieces and closes the gap. While drawing freely, green arrows mark the spots where the
track can arrive and still close into the nearest open end with up to 3 pieces; the ones that
point the way your track runs are bold. Point at an arrow and the app lays track through it and
on into the end. (On the plan; double track drawing shows no arrows.)

## Platforms and editing in 3D

Platforms belong to the track, so they are in the Track tab: select a run of track and click
*Platforms on the left* or *on the right* (seen from A to B) to put a platform module beside every
straight piece, or drag a module from the list beside a straight piece. Click a platform to move
it along the track, Q and E turn it, Delete removes it.

The track can be edited in the 3D view as on the plan: click track to select it (Shift adds),
drag it to move it, drag from a red dot to lay track, drag A and B along the track, click a piece
in the list to extend the chosen end or replace the selected piece, and drag pieces, platforms and
signals from the list onto the layout. Dragging the bare ground turns the view.

*Generate proposals* follows the table's shape (also slanted and odd shapes), then places motifs
on the running line. Choose which track may be used (only your own, your own plus what to buy,
or no limit) and what matters to you (stations, passing, sidings and yards, double track, a long
run); proposals are sorted by that and say what they offer and how many trains they suit.

## Signals and the signal box

Five kinds of signal, as on the real railway (German H/V and Dutch NS'54 work alike): **block**
signals on the open line, **entry** signals before the points into a station, **exit** signals at
the end of station tracks, **shunting** (dwarf) signals at the end of sidings, and **distant**
signals that show ahead of time what the next main signal will show (they never stop a train).
Main signals show stop, clear, or *proceed slowly* when the route beyond takes a turnout's
diverging track. *Place signals automatically* (Track tab, Drive tab, and with every generated
layout) puts a full set at logical places.

Drive tab: click a signal to set it, click a turnout's lever to switch it, or drag from one signal
to the next to set the whole route between them (entrance–exit, as on a signaller's NX panel); the
signal goes back to stop once a train has passed. *Signal box* opens a window with the layout as
a signaller's display: occupied track, routes set and reserved, turnouts, aspects and train
numbers; it works the same way.

## Figure eights and viaducts

The generator also makes figure eights: on the level through a crossing, or with one track over
the other on a viaduct, the line climbing all the way round one half and coming down round the
other (3% where the table allows, up to 4.5% for short trains). Both are motifs as well, with two
crossing motifs.

## Other track systems

Besides Märklin C, a new project can use **Märklin K**, **Trix C**, **Roco geoLINE**, **PIKO A**
or **LEGO** track (H0 systems share the H0 rolling stock). Each is data in `systems/`, with the
makers' published lengths, radii and angles and geometry checks (circles close, a turnout and its
counter-curve give the system's track spacing). The parts list, drawing tools, closing aid and
plan and 3D drawing follow the project's system. Trix C is Märklin C geometry with Trix numbers,
so it gets Märklin's generator and motifs; the others get layouts and motifs (passing loop,
station, sidings) built from the standard pieces their file names under `roles`. Where a maker
has no buffer-stop piece, or a value was derived rather than printed, the piece says so in a note.

## LEGO train track

Choose *LEGO train track* for a new project. The pieces (straight, R40 curve, left and right
switch, the 9V 90° crossing, a buffer of bricks) are data in `systems/lego.json`; the parts list,
motifs, generator, drawing (plan and 3D) and rolling stock follow the project's system. The LEGO
trains are brick-built versions of well-known sets (Passenger Train 60197, Express Passenger Train
60337, Horizon Express 10233, Crocodile 10277, Emerald Night 10194, and generic cargo wagons);
their lengths are estimates. Platforms and buildings are still H0-sized.

## Automatic running

Drive tab: set a train to *Automatic*. The track is divided into blocks: turnouts and crossings
each form one, the plain track between them is cut at signals and into blocks of about a train
length. The dispatcher reserves a free way for each train to the next place where it can wait
(over one or more blocks, never on points), sets and locks the turnouts on it, and the train
brakes in time to stop at its end. Trains stop at platforms and in sidings (reversing at the
buffer). A train that cannot get on for a while turns back. With *Automatic block signals*, your
signals turn red by themselves when the block beyond is taken, also for trains driven by hand.
Turnout and signal changes go to the Central Station as for manual driving.

## Interface language

The interface is in English or Dutch: pick it under *Language* in the Project tab or at the bottom
of the start page. The first time, the app follows the browser's language; after that it keeps your
choice in this browser. Switching takes effect at once, without a reload.

The app is written in English. `src/app/i18n.ts` translates the page as it is drawn, using a list
per language in `src/lang/` that maps the English text on screen to that language. `{name}` in a
text stands for a number or a name, so one line covers "running 42 mm/s" and every other speed.
To add a language, copy `src/lang/nl.ts`, translate the right-hand sides and add it to
`src/lang/index.ts`; `npm test` checks that no translation drops or invents a placeholder. Open the
app with `#i18n` at the end of the address and run `railplanMissing()` in the browser console to
list the text you have seen that the list does not have yet (names of locomotives, sets and track
systems stay as they are). Text you add to the app needs a line in each language list, or it shows
in English.

## Layout of the code

| Path | What it holds |
|---|---|
| `systems/*.json` | Track systems as data (Märklin C and K, Trix C, Roco geoLINE, PIKO A, LEGO): pieces, radii, roles, geometry checks; see `systems/README.md` |
| `src/track-system.ts` | Loads and validates a track system |
| `src/c-track.ts` | Märklin C track, loaded from `systems/marklin-c.json`, and the track we own |
| `src/geometry.ts` | Geometry core: connectors, routes, placing pieces |
| `src/render.ts` | Track drawn to true size (SVG) |
| `src/table.ts` | The table as a polygon, with holes |
| `src/layout.ts` | Layout model: connections, collisions, table edge |
| `src/close.ts` | Closing aid: finds pieces that join two open ends |
| `src/landing.ts` | Help closing a loop: why two ends do not meet, and landing spots where drawn track can arrive and still close |
| `src/draw.ts` | Drawing track from an open end; snapping dragged pieces |
| `src/elevation.ts` | Gradients and viaducts (Märklin Technik-Tipp 412) |
| `src/supports.ts`, `src/supports3d.ts` | Embankments, walls and bridges under raised track |
| `src/motifs.ts` | The motif library: layout pieces described as steps, placed at an open end |
| `src/generator.ts` | Layout proposals that follow the table shape, dressed with motifs |
| `src/sim.ts` | Track network, turnouts, trains running (with bogie angles) |
| `src/blocks.ts` | Blocks: the track divided into sections, stops, route search |
| `src/signalling.ts` | Signal kinds and aspects, and placing signals at logical places |
| `src/figure8.ts` | Figure eights, on the level and over a viaduct |
| `src/lego-gen.ts` | Layout proposals for LEGO track |
| `src/generic-gen.ts` | Layout proposals for any system from its roles (Märklin K, geoLINE, PIKO A) |
| `src/role-motifs.ts` | Passing loop, station and sidings for any system from its roles; Märklin motifs renumbered for Trix C |
| `src/auto.ts` | The dispatcher: reservations, turnout locking, braking, stops |
| `src/trains.ts` | Locomotives and wagons, with their looks |
| `src/digital.ts` | Digital control: commands, Central Station encoding (not yet tried on hardware) |
| `bridge/cs-bridge.mjs` | Bridge between the app (WebSocket) and a Central Station 2/3 (TCP 15731): `node bridge/cs-bridge.mjs <ip>` |
| `src/scenery.ts`, `src/terrain.ts`, `src/land.ts`, `src/ground.ts` | Scenery, landscape areas, sculpted terrain, ground materials |
| `src/scenery3d.ts` | Trees, buildings and platforms in 3D, built procedurally and merged by material |
| `src/view3d.ts` | The 3D view (three.js): table, track, land, sky and weather, lights, the terrain brush |
| `src/vehicles3d.ts` | Rolling stock in 3D: bodies, bogies that turn, buffers, lamps, lit interiors |
| `src/livery.ts` | Liveries painted in code; a decal slot for a logo image of your own |
| `src/sky.ts` | Time of day: sun and moon, sky colours, when lamps come on |
| `src/weather.ts` | Weather: cloud, rain, snow and fog, and what they do to the light |
| `src/share.ts` | Share links: layout → compressed code and back |
| `src/i18n.ts`, `src/lang/` | Interface languages: the translator, and the list of text for each language (Dutch in `nl.ts`) |
| `src/migrate.ts` | Brings layouts saved by older versions up to date |
| `src/app/` | The editor, one module per part of the interface (see below) |
| `src/showroom/` | The rolling-stock showroom page |

The editor (`src/app/`): `main.ts` wires everything up in a fixed order; `state.ts` holds the
layout and saves it in the browser; `context.ts` holds what changes while you work (selection,
undo, simulation). Each other module covers one part of the interface — `plan.ts` (the 2D
plan), `input.ts` (mouse and keyboard), `editing.ts`, `palette.ts`, `ghost.ts`, `closing.ts`, `panels.ts`,
`table-panel.ts`, `height-panel.ts`, `stock-panel.ts`, `landscape.ts`, `signals.ts`,
`generator-panel.ts`, `motifs-panel.ts`, `drive.ts`, `control.ts` (turnouts, signals, routes), `signal-box.ts`, `digital-panel.ts`, `view3d-panel.ts`, `edit3d.ts` (editing the track in 3D), `designs.ts`,
`start.ts`, `share-panel.ts`, `decals-panel.ts`, `i18n.ts` (the interface language) — and does its wiring in an `init()` function.

Still to check against the real thing: the roadbed width (estimated at 40 mm) and the derived
dimensions marked with `note` in `systems/marklin-c.json`.
