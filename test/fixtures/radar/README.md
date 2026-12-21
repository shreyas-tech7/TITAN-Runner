# Radar fixtures

All data in this directory is fake. The repository names, keys, advisories and findings are synthetic. `snapshot.json` holds the radar input, `context-graph.json` holds the stale doc graph, `allow.json` holds the fixture allow list and `expected.json` holds the answer key.

The two fake key strings are written with JSON unicode escapes so a static secret scan does not read them as keys. `node scripts/check-radar.mjs` scores the scan against `expected.json`.
