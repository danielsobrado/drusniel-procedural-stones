# To do

State on 28 December 2026, on the branch `perf/reliable-benchmarks`. The plan behind it is the [performance roadmap](docs/performance/roadmap.md). P0.2 is merged into `main`. P0.1 is in progress here.

## Before this branch is merged

- [ ] **Confirm that Ember Sands draws its rocks.** On Direct3D its rock shader asked for more than 16 vertex attributes and did not link, so only the shadows of the rocks were drawn. This is so on `main` too. Bluff now travels in `stoneEdge.y`, and freshness in the fraction of `vein.w`. The types check, but the fix has not been seen in the Lab: look for `Too many attributes` in the console.
- [ ] Look at the other rocks that the change touches: Copper outcrop, snow and dust, painted edges, loaded packs, and fresh faces while mining a rock and a cliff.
- [ ] **Run the tests of the fix.** They had not finished when this was written, as the computer was busy: `npx vitest run tests/vertex-attributes.test.ts tests/mine-lab.test.ts tests/mining.test.ts tests/mining-materials.test.ts tests/rock-pack.test.ts tests/library-three.test.ts`.
- [ ] Make sure that `tests/vertex-attributes.test.ts` fails on the shaders of `285c12a`. It passed on them twice while it counted wrongly. It has since been corrected, but not tried on them again.
- [ ] Run everything: `npm test`, `npx tsc --noEmit`, `npm run check:config`, `npm run build`, `npm run build:lib`, `npm run pack:check` and `npm run test:performance`. On this branch only the types and the Python tests have been checked since the fix.

## Baseline of round 3

- [ ] **Record it again on an idle computer, from a clean commit.** The first one (`docs/performance/round-3/`, not committed) is no use: Ember Sands had no rocks, Winter camp took over 300 seconds to settle twice, and other work slowed the processor partway. `lab.py` now times a fixed piece of work around every browser and calls a run inconclusive when it got 1.5 times slower than at its best. That check has a unit test, but no real run yet.
- [ ] Record the fixed-size frames, the walks, cold starts and revisits, and a repeat to compare with `--against`. Run them one after another; they take about 30 minutes. Add `--headless --arg=--force_high_performance_gpu` to measure the RTX card.
- [ ] Find out why Winter camp settles so slowly. Building took 51–69 seconds and compiling 6–35, on a computer that was partly busy.
- [ ] Bring the roadmap up to date: P0.2 done, P0.1 with the new baseline and the new options of `lab.py`.

Then P1.1 is next.
