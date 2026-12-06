# Contour

An unlabeled globe quiz. Nothing on the Earth is named: drag to turn it, pinch or scroll to zoom, then tap the mountain, river, sea or country you are asked for.

**Play:** https://noxhaven.github.io/contour/

426 places: continents, oceans, seas, countries (including the smallest island and microstates), rivers, lakes, mountain ranges, peaks and volcanoes. The game remembers what you miss (in your browser's `localStorage`) and asks those more often.

## Run

Needs Node 22.

```bash
npm install
npm run dev        # http://localhost:8080
```

```bash
npm run typecheck
npm test           # vitest: tap-testing and scoring
npm run build      # static site in dist/
npm run preview    # serve dist/ locally
```

It is a plain static Vite + React + TypeScript app. The live site is on [GitHub Pages](https://noxhaven.github.io/contour/). `dist/` can also be hosted anywhere that serves static files.

## How it works

- `src/lib/globe.ts`: builds the world from `src/data/atlas.json`, draws the globe on a canvas (d3-geo orthographic projection) and decides what a tap hit (`hitTest`).
- `src/lib/quiz.ts`: round building, weighted question picking, scoring, streaks and accuracy.
- `src/components/contour-app.tsx`: the UI, drag/zoom/tap handling.

## Map data

The app does not download anything at runtime. It imports `src/data/atlas.json` (about 424 KB): countries, microstates, rivers, lakes, seas, oceans, mountain ranges, peaks and volcanoes.

Outlines come from [Natural Earth](https://www.naturalearthdata.com/), which is public domain. The peak, volcano, range and microstate lists are written by hand in `scripts/build-atlas.mjs`.

To rebuild `atlas.json`, download these four GeoJSON files into one folder (default `/tmp/geo`) under these names:

| File name | Natural Earth layer |
|---|---|
| `countries.json` | 110m cultural `ne_110m_admin_0_countries.geojson` |
| `rivers50.json` | 50m physical `ne_50m_rivers_lake_centerlines.geojson` |
| `lakes50.json` | 50m physical `ne_50m_lakes.geojson` |
| `marine50.json` | 50m physical `ne_50m_geography_marine_polys.geojson` |

A GeoJSON mirror that works: [martynafford/natural-earth-geojson](https://github.com/martynafford/natural-earth-geojson).

Then run:

```bash
GEO_DIR=/tmp/geo npm run build:atlas
```
