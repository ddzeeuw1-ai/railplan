# Contributing to Railplan

Thank you for helping. Railplan is a model railway layout designer that runs in the browser. You
can help without writing code: by measuring track pieces, checking train lengths, reporting bugs,
or trying the app on your own layout.

## Ways to help

| You have… | You can… |
|---|---|
| A track system the app does not know (Märklin K, Roco geoLine, Fleischmann, Piko, Trix C, N or Z gauge…) | Add it as a JSON file in `systems/`: no code needed. See `systems/README.md`. |
| Locomotives or wagons | Add them to `data/rolling-stock.json`, with their length over buffers in mm. |
| A layout you like | Share it as a motif (Track tab → Motifs → save a selection) and open an issue with the file. |
| A Märklin Central Station 2/3 | Test `bridge/cs-bridge.mjs` against real hardware: it has not been tested on a real station yet. |
| Code skills | Pick an issue labelled `good first issue`, or see `ROADMAP.md`. |

## Getting started

You need Node.js 22 or newer.

    npm install
    npm run build        # makes dist/index.html: open it in a browser
    npm run check        # typecheck, tests, track-system checks and the build: run before a pull request
    npm run preview      # preview/catalogue.html: every track piece, drawn
    npm run showroom     # preview/showroom.html: every train model in 3D

The app is a single page (`dist/index.html`) built by `scripts/build.ts`. It needs no server: you
can open the built file directly. `README.md` describes how the code is laid out.

## Ground rules

- **English** in the interface, the code and the comments; plain words over jargon, also in the
  interface ("turnout", not "TO").
- **Data, not code**, where possible: track pieces and rolling stock are data, and so should
  anything people want to add more of.
- **Measured, or marked as estimated.** A number in the data comes from a measurement, a
  manufacturer's catalogue or manual (say which), or carries a `note` saying it is estimated.
  Geometry is checked: add a `check` to the system file for anything that must fit.
- **Tests** for behaviour (`test/*.test.ts`, Node's built-in test runner). A bug fix comes with a
  test that failed before.
- **No logos or trademarks** drawn in the app: operators' and makers' logos stay out. Liveries are
  colours and lines; a decal slot lets users add their own picture.
- Keep the page self-contained: no tracking, no requests to other sites; the project and its data
  stay in the user's browser unless they export or share them.

## Pull requests

1. Open an issue first for anything larger than a small fix, so we can agree on the approach.
2. Keep a pull request to one change. Describe what it changes and how you checked it (screenshots
   help for anything visible).
3. `npm run check` must pass (the same checks run automatically on every pull request).
4. Sign off your commits (`git commit -s`), see below.

## Licence of contributions

Railplan's code is licensed under the PolyForm Noncommercial License 1.0.0 (`LICENSE`), and its
data under CC BY 4.0 (`LICENSE-DATA.md`). By contributing you agree that your contribution is
licensed under those same terms: code under the code licence, data under the data licence.

Sign off each commit to certify that you wrote it or otherwise have the right to submit it under
these terms, as in the Developer Certificate of Origin 1.1 (<https://developercertificate.org>):

    Signed-off-by: Your Name <you@example.com>

`git commit -s` adds this line for you.

## Conduct

Everyone taking part follows the [code of conduct](CODE_OF_CONDUCT.md).
