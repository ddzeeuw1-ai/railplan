# Track systems

Each JSON file here describes one track system. The app builds its pieces from this data, so a
new system can be added without code. Included: Märklin C and K, Trix C, Roco geoLINE, PIKO A and LEGO.

    npm run check-systems     # validates every file and runs its geometry checks

## Format

See `track-system.schema.json` (editors such as VS Code pick it up through `$schema`).

| Field | Meaning |
|---|---|
| `id`, `name`, `maker`, `scale` | Identity; `id` is lower-case with dashes, e.g. `marklin-c` |
| `gauge` | mm between the rails |
| `roadbed.width`, `roadbed.verified` | Width of the ballast bed in mm, and whether it was measured |
| `radii`, `angles` | Named values (`"R1": 360`, `"turnout": 24.3`) that pieces can refer to by name |
| `roles` | The standard pieces: `straight`, `curve` (a loop is built of these), `turnoutLeft`, `turnoutRight`, `counterCurve` (brings a turnout's branch back parallel) and `buffer`. With these the generator and the passing-loop, station and siding motifs work for the system |
| `pieces` | The catalogue, see below |
| `checks` | Geometry that must hold; a failing check means a wrong number somewhere |

A piece has an `article` number and one of these forms (lengths in mm, angles in degrees):

```json
{ "article": "24188", "type": "straight", "length": 188.3 }
{ "article": "24130", "type": "curve", "radius": "R1", "angle": 30 }
{ "article": "24611", "type": "turnout", "hand": "left", "length": 188.3, "radius": "R2", "angle": "turnout" }
{ "article": "24612", "mirrorOf": "24611", "name": "Right turnout R2 24.3°" }
{ "article": "24630", "type": "three-way", "length": 188.3, "radius": "R2", "angle": "turnout" }
{ "article": "24640", "type": "crossing", "length": 188.3, "angle": "turnout", "slips": false }
{ "article": "24977", "type": "buffer", "length": 77.5 }
{ "article": "24671", "type": "paths", "category": "turnout", "paths": [ { "segments": [ { "arc": "R1", "angle": 30 } ] }, … ] }
```

`paths` is the escape hatch for anything irregular: each path is a run of `line` and `arc`
segments from an optional start pose. Connectors are found where paths begin and end; they are
named `a`, `b`, `c`… in that order. Add a `note` when a dimension is derived rather than taken
from the maker.

Article numbers must be unique across all systems (they share one catalogue); `check-systems`
reports a clash. A made-up article (for a buffer stop a maker does not sell, say) gets a
system prefix, like `k-buffer`, and a `note`.

A check runs a route of pieces (`["24611", "a", "c"]` enters at a, leaves at c; the default is
a → b), optionally `times` over, and tests that it `closes`, ends at a given `end` pose, or ends
at the `same` point as another route.

## Licence

The track-system files are data under CC BY 4.0 (see `../LICENSE-DATA.md`): other tools may reuse
them with credit. By adding or changing one you agree to license your contribution the same way.
