# Intake fixtures

All data in this directory is fake. The issue numbers, titles, bodies and login names are synthetic. `expected.json` is the answer key for the 12 scored cases and the 2 ignored cases. The fake email in the private data case uses a JSON unicode escape so a static scan does not read it as an address. `node scripts/check-intake.mjs` scores the parser against this folder.
