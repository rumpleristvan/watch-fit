# Notes for Claude

- UI text is Hungarian; code and comments are English.
- Never commit Apple Health exports or data derived from them (*.zip, export*.xml, tests/fixtures/personal/ are git-ignored). Tests use the synthetic export in tests/helpers/synth.ts.
- export.xml can be over 1 GB: keep reading streamed (read.ts → ExportParser); never load the whole file or keep all records.
- Cadence follows Apple Fitness: watch step count over the workout's active duration, steps taken during pauses excluded.
- When FIT writing is added, reuse src/fit/fit.ts from rumpleristvan/swim-fit-merger and keep fixes in sync.
- Run `npm run typecheck && npm test && npm run build` before pushing; bump the cache name in public/sw.js for UI releases.
