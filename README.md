# Modelspoor-app (Märklin H0, C-rails)

Baanontwerper voor Märklin C-rails: tafelvorm tekenen, baan leggen op ware maat,
voorstellen genereren en een trein laten rijden.

**Gebruiken:** open `dist/index.html` in een browser. Er is geen server nodig.

**Zelf bouwen** (alleen na wijzigingen in de code; Node 22.18 of nieuwer):

    npm install
    npm test          # meetkunde, baanmodel, simulatie en generator
    npm run build     # maakt dist/index.html
    npm run preview   # maakt preview/catalogus.html

| Bestand | Inhoud |
|---|---|
| `src/c-track.ts` | Catalogus C-rails (lengtes, radii, hoeken) |
| `src/geometry.ts` | Meetkundekern: aansluitpunten, routes, plaatsing |
| `src/render.ts` | Rails tekenen op ware maat (SVG) |
| `src/table.ts` | Tafelvorm als polygoon, met gaten |
| `src/layout.ts` | Baanmodel: aansluitingen, botsingen, tafelrand |
| `src/close.ts` | Sluithulp: zoekt stukken die twee open uiteinden verbinden |
| `src/draw.ts` | Spoor tekenen vanaf een open uiteinde en stukken laten vastklikken bij slepen |
| `src/elevation.ts` | Hellingen en viaducten volgens Märklins Technik-Tipp 412 |
| `src/sim.ts` | Baannetwerk, wissels en rijdende trein |
| `src/view3d.ts` | 3D-weergave met three.js: tafel, spoor op hoogte, viaducten met pijlers, treinen |
| `src/digital.ts` | Digitale besturing: opdrachten voor locs, wissels en seinen, codering voor de Central Station (ongetest op apparatuur) |
| `src/scenery.ts` | Decor: bomen, gebouwen en perronmodules; vlakken en lijnen (bos, dorp, meer, rivier, weg) met bruggen en overwegen |
| `src/terrain.ts` | Terrein: vrij te boetseren hoogteraster, tunnels en tunnelmonden waar het over het spoor ligt |
| `bridge/cs-bridge.mjs` | Brug tussen de app (WebSocket) en een Central Station 2/3 (TCP 15731): `node bridge/cs-bridge.mjs <ip-adres>` |
| `src/trains.ts` | Locomotieven en wagens waaruit je treinen samenstelt |
| `src/generator.ts` | Baanvoorstellen: lussen die de tafelvorm volgen, plus vaste ovalen |
| `src/app/` | De editor zelf |

Nog te controleren: beddingbreedte (nu geschat op 40 mm) en de afgeleide maten
die in `src/c-track.ts` met `note` zijn gemarkeerd.
