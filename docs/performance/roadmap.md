# Procedural Stone Lab performance roadmap

Reviewed 27 December 2026 at `d732eb66`. All work below is pending. The first changes should make repeated edits and pack requests reliable, then reduce the time to see a usable scene and the cost of drawing it. Preserve authored quality, deterministic output and the renderer-neutral library API.

## What to do first

| Order | Change | Evidence required to close |
|---|---|---|
| P0.1 | Repair measurement and record a fresh baseline | Paired captures with valid timings and identical inputs |
| P0.2 | Fix stale builds, failed workers and export reuse | Race and failure tests, including a successful retry |
| P1.1 | Share concurrent pack work and validate stored packs | One bake per concurrent miss, zero on a valid hit |
| P1.2 | Avoid repeated preview generation and large worker copies | Faster edit replay with bounded memory and identical results |
| P1.3 | Reduce the cost of effects, cave surfaces and reflections | Faster 1080p frames at fixed quality with reviewed images |
| P2.1 | Reduce cold generation, packing and shader setup | Stage timings, deterministic meshes and equivalent exports |
| P2.2 | Reduce streaming spikes and instance uploads | Stable walks and identical visibility through turns and LOD changes |

Commit each row separately. Put runtime limits in the relevant YAML file and benchmark settings in [cases.yaml](../../tools/performance/cases.yaml). Regenerate config with `npm run generate:config` and check it with `npm run check:config`. Avoid edits to generated JSON by hand.

## Evidence and limits

The [open scenes](round-2/rtx5050-open/results.md) and [caves](round-2/rtx5050-caves/results.md) below were measured at **c8347aa**, RTX 5050 Laptop, 1920 × 1080, high. These are historical GPU times. The current scenes, including the Azure lake layout and Winter camp, have changed.

| Preset | GPU median / p95 (ms) | Open (s) | Largest clues from removing features (ms) |
|---|---:|---:|---|
| blue-tunnel | 37.56 / 38.81 | 49.7 | Effects 14.66, walls and rocks 11.63 |
| azure-lake | 28.44 / 29.03 | 53.5 | Walls and rocks 15.26, water 4.42 including mirror |
| ember-sands | 25.24 / 28.05 | 32.2 | Effects 15.30, walls and rocks 5.47 |
| amethyst-hollow | 23.95 / 24.50 | 51.4 | Walls and rocks 12.33, water 3.45 |
| red-basin | 20.95 / 23.76 | 9.4 | Effects 16.00 |
| winter-camp | 9.45 / 10.14 | 27.5 | Walls and rocks 5.92 |

Removing a feature can affect several passes. Never add the savings. Open time includes waiting for the Lab to settle. It cannot identify generation cost alone.

- The [720p walks](round-2/rtx5050-walks/results.md) reached 6.7–10.0 ms p95 with adaptive resolution. Ember Sands had one 37 ms frame and reached 0.71 scale. On [Intel integrated graphics](round-2/iris-xe-open/results.md), Powder Ridge alone took 37.02 ms median GPU at laptop high. Keep hardware and resolution separate.
- The [library measurements](../webgpu-performance.md) report 4,667 ms median bake and 2.00 ms median unpack across packable presets. These are different operations from opening an editable Lab scene. The Lab uses WebGL. The package also supports WebGPU. Preserve the refusal to pack caves and mined rocks.
- Isolated Node 24.24.0 probes at the reviewed revision exercised the real control flow with stubbed dependencies. Eight parallel same-key misses in `requestRockPack` caused eight reads, bakes and writes. A synchronous worker send failure added two listeners and removed neither. In `LevelStore`, failing an old piece load after a newer build completed changed the newer result from ready to missing. These are reproduction cases, not hardware timings.

## P0.1 · Make comparisons reliable

- [ ] In [lab.py](../../tools/performance/lab.py), preserve the fixed-size `tick()` test and label it explicitly. It bypasses `LabRenderer.loop`, including shadow cadence, idle and the governor, and forces a readback. Add a separate real-loop trace with no synchronous readback. Capture actual drawing-buffer size, scale distribution, shadow renders, frame intervals, CPU update, CPU submission, GPU time, calls, triangles and hitches. Record timer support and disjoint counts. Keep missing GPU values null.
- [ ] Fix mixed missing/valid rounds. The current aggregation filters null medians but can pass null p95 values into `statistics.median`. Save raw valid samples per round, use the median of round medians and a pooled nearest-rank p95 and p99. Report sample counts, spread and invalid rounds. Mark incomplete runs inconclusive. Test all-missing, partly missing and disjoint samples. Add bounded waits for scene readiness and query results. Restore animation, timer, camera and feature state on every exit.
- [ ] A preset currently opens once per view and the same open time appears on every quality row. Capture navigation, preset selection, first draft drawn, first full draw and settled separately. Record worker queue, build, message delivery, unpack, textures, compilation and upload milestones by request ID. Log overlapping intervals separately. Measure cold starts in fresh profiles and warm A → B → A revisits in one session. Label the first frame after a quality switch separately.
- [ ] Recheck the [round 2 notes](round-2/notes.md) against current tests. `tests/desert.test.ts` has different granite fingerprints and `tests/game-export.test.ts` already allows 60 seconds for setup. Run focused and full checks before classifying a failure. Compare the first differing vertex, index and seed before changing any fixtures.

## P0.2 · Make obsolete work harmless

- [ ] Give [LevelStore](../../src/preview/LevelStore.ts) a monotonically increasing generation and an explicit cancellation outcome. Settle superseded callers once. Replace the never-resolving promise and silent callback returns. Check generation after piece loading, on delivery and before clearing a failed build. Only the current request may publish, dispose its result or reset busy state. A → B → A requires a generation check even when keys match.
- [ ] Update [App](../../src/app/App.ts) level display, triangle fitting, export sizing and saving together. Quietly ignore cancellation in superseded UI requests. A user-initiated save must finish against its captured state or clearly fail before download. Protect resources in use by an export. Keep the existing newest-waiting behavior in [PreviewBuilder](../../src/preview/PreviewBuilder.ts). Reject stale stage updates before unpack or compile and preserve the intended draft-to-final transition.
- [ ] Handle synchronous `postMessage` throws, worker errors and `messageerror` through one cleanup path. Remove listeners, release the active slot and advance the queue in a finally block. Allow one local preview fallback for unavailable workers. Avoid repeated heavy work on the UI thread after a bake failure. Reset rejected load promises where retry is possible.
- [ ] Fix `App.modelFor` identity before increasing cache lifetime. Its scene key only carries the first level's detail. Include all selected level details and reaches, normalized export recipe, choice, name, appearance, material and source revisions, terrain and tree inputs when exported. Clear a failed measurement only if its promise is still current. Verify changing only the second LOD or a custom texture between measurements changes the affected output.
- [ ] Add deferred-promise tests to `tests/levels.test.ts`, `tests/preview.test.ts` and `tests/rock-pack.test.ts`. Cover late success, late failure, cancellation during piece load, duplicate keys, a throw during send and a retry. Require no stuck callers, listener growth, stale toasts or disposal of the active level.

## P1.1 · Bake once and reuse safely

- [ ] Keep [rockPackKey](../../src/pack/packKey.ts) and its normalized recipe, version and effective options. In [packStore.ts](../../src/pack/packStore.ts), register a pending promise before the first store read. Scope by store identity, worker identity and key, with explicit defaults for absent dependencies. Join identical requests and remove just that promise in `finally`. Never conflate independent stores. Preserve the existing sequential store-hit contract. Give concurrent followers independent copies when their buffers can be transferred or mutated.
- [ ] Validate hits with `readPackInfo` and the requested key. Treat malformed headers, wrong versions and wrong keys as misses. A valid header cannot detect every damaged payload. At the decode boundary allow one explicit bypass and replacement on decode failure, then report a second failure. Keep direct file reads strict. Catch synchronous and asynchronous storage failures and return a good bake even when storage is denied or full.
- [ ] Bound the built-in browser store by bytes and entries. Start with **128 MiB / 64 entries** in [pack.yaml](../../config/pack.yaml) as trial limits. Track size and last use per key, reconcile metadata with Cache Storage on startup, evict least recently used entries in this namespace only and retry a quota failure once. Skip oversize writes. Keep custom stores compatible. Track hits, joins, misses, failed reads, evictions and bytes without logging recipe content.
- [ ] The Lab's [pack export](../../src/export/packExport.ts) uses its own worker with model and piece inputs. Share scheduling only after including content revisions for these sources in the storage identity. Bypass persistence for unidentified or private imports. Keep the inner pack key and format contract consistent. Bump the pack version if identical inputs produce incompatible baked output. Prefer prebuilt packs for fixed game assets.
- [ ] Prove 8 same-key calls produce 1 read, 1 bake and 1 write. Test independent workers, changed options, failed first bake, quota denial, corrupt data, eviction, reload and a detached follower buffer. A valid warm hit must perform zero generation, simplification and occlusion work.

## P1.2 · Make edits and revisits cheaper

- [ ] Instrument [previewJobs.ts](../../src/preview/previewJobs.ts) first. It already keeps the last stone result. The preview still computes ground and packs meshes. Replay a shader edit, a berm edit, a slope edit, undo/redo, a seed change, sculpt and mine/undo. Count each stage and compare against an uncached rebuild after every step.
- [ ] Split reuse by dependency. Keep the existing [geometry key](../../src/preview/previewKey.ts) for raw meshes, plus source revision. Key ground by raw geometry, transformed placement including the turn used for sampling, effective floor options, reach, trail data and trail snow. Key walkability by original mesh, scale and maximum slope. Key thinned output by raw mesh, tolerance and simplifier settings. Preserve vertex colour inputs. A shader-only edit should do no meshing. A ground-only edit should return ground plus a reference to the current geometry. On a reference mismatch send a full packet.
- [ ] Start with the existing single result. If undo and revisits miss frequently, trial a per-worker LRU capped at **3 entries and 64 MiB** of retained buffers. Count each underlying buffer once, bypass oversized items and release references on eviction. Track non-buffer heap separately. Keep live Three.js objects out of persistent storage. Do not retain mutable sculpt or mining state across unrelated jobs.
- [ ] [preview.worker.ts](../../src/preview/preview.worker.ts) currently clones replies. [PreviewPacket.ts](../../src/preview/PreviewPacket.ts) exposes arrays from source geometry, and thinning can return that same geometry. Transfer only unique, disposable output buffers, beginning with fresh course and level outputs after checking ownership. Leave shared arrays cloned or reference them by ID. Test two consecutive hits after transfer, fallback without workers and first-stroke undo. Require intact source arrays and equal geometry, collision and ground.
- [ ] Target at least **30% lower median edit-to-full-draw time** on the warm replay. Report cold and warm times separately. Reject a larger cache if it fails to improve repeat latency or exceeds either cap.

## P1.3 · Reduce GPU time at the same authored quality

1. **Isolate post-processing.** In [PostChain](../../src/ambience/PostChain.ts) measure direct drawing, offscreen copy only, MSAA resolve, depth resolve, glow, shafts, focus/gather and composition. Use separate interleaved runs or non-overlapping GPU queries. Keep camera, samples and size fixed for each comparison. The existing `post = null` variant removes the whole offscreen path. It cannot identify an expensive effect by itself.
2. **Remove redundant passes.** [PostPlan](../../src/ambience/PostPlan.ts) already gates depth, glow, shafts and blur. Preserve quarter-size glow and shafts, half-size blur and the existing disabled stencil resolve. Evaluate sun visibility before requesting depth when shafts are the only consumer. Skip unnecessary offscreen work when the effective plan is empty. If resolve dominates, trial a render target without a sampled depth texture for effects that never sample depth, retaining depth testing and any required stencil masking. Check colour space, silhouettes, halos, grain and focus transitions. Compare reduced MSAA separately as an optional quality setting.
3. **Profile cave surfaces.** Split the combined walls/rocks case by draw group and separately measure [cave lighting](../../src/cave/caveShader.ts), material detail and reflected shading. First reuse identical volume samples within a fragment and skip contributions with zero weight. Test early ray exits only with bounded residual contribution. Compare the lake, mouth, dark ceiling, arch edges and backlit crystals during motion.
4. **Reuse valid reflections.** [CaveView.reflect](../../src/cave/CaveView.ts) already scales the target, disables shadow updates and limits ice steps. Cache a reflection only when camera and projection, target dimensions, cave revision, reflected geometry, lighting, quality and reflected animation state are unchanged. Keep surface ripples live. Invalidate on resize, edits, camera cuts and context restoration. Redraw every frame when reflected content moves. Restore render target, flags, clip uniforms and visibility in `finally`, including on a thrown render.
5. **Control shadow refresh.** Compare actual loop cadence on Powder Ridge and Winter camp. Trial explicit invalidation for static casters, light, shadow camera, extent, map size, ridge, deformation and scene changes. Preserve live updates for moving casters and follow cameras. Test wake after idle and rotation. Avoid trading crisp shadows or stable contact for a lower mean.

- [ ] First milestone for each of the five expensive presets is **20% lower median GPU time** at desktop high versus a fresh baseline, with no p95 regression. Continue tracking the 16.7 ms frame and 8 ms GPU goals separately. A faster scene can still miss those budgets. Keep Winter camp and Powder Ridge as controls.

## P2.1 · Cold generation, packs and shader setup

- [ ] Time composition, per-level remeshing, ground, simplification, BVH builds and queries, occlusion, compression and unpack separately for Winter camp, Ember Sands, Copper outcrop and a small boulder. [generateRockLevels](../../src/library/rockScene.ts) already reuses composition. Preserve that placement across LODs. For unsupported packs, reject known invalid recipes before expensive generation and retain the defensive check in `packRockScenes`.
- [ ] In [packMeshes.ts](../../src/pack/packMeshes.ts), append to each group in place. Repeated array spreading copies n(n−1)/2 references for n matching parts. Replace per-vertex temporary arrays and subarray views with direct typed-array writes where allocation traces justify it. Preserve insertion order, ore-local coordinates, ice and all packed channels.
- [ ] In [levelError.ts](../../src/export/levelError.ts), pre-count vertices and indices, fill typed arrays directly and skip building a comparison BVH for a single level. [bakePack.ts](../../src/pack/bakePack.ts) builds the coarsest solid again for collision. Share transformed positions only with explicit ownership. The BVH can reorder indices, so keep collision indices independent. Preserve bidirectional sampling, error monotonicity, walkable surfaces and the existing ray budget. Compare output bytes for unchanged recipes.
- [ ] Profile the existing `App.prepareLook` and `LabRenderer.precompile` paths. Drop obsolete work after asynchronous loads and before compilation. Share in-flight compile work only for equivalent material defines, vertex layout, lights, shadows, tone mapping, environment and renderer context. Restore temporary renderer state on synchronous failure. Keep the previous frame visible. Avoid warming every preset. Track cold compilation, first visible frame and first interaction independently.
- [ ] Target **15% lower median cold bake** on the slowest measured preset without slower unpack or larger packs. Require a separate measured improvement in first usable preview before claiming the Lab starts faster.

## P2.2 · Protect frame time while moving

- [ ] Trace the Ember Sands walk spike by stage before attributing it to streaming. Exercise field mode separately. [WorldStoneSystem](../../src/world/stones/WorldStoneSystem.ts) already prioritizes nearby batches, remembers empty signatures and cancels stale work. Its last slice does not describe total frame cost. Accumulate reconcile, collect, resolve, allocate, fill, finalize, commit and upload costs, queue age and deadline overruns.
- [ ] Replace the fixed 6 ms allowance in [LabRenderer](../../src/engine/LabRenderer.ts) with a configured upper bound. Start with a 2 ms interactive slice capped by the remaining CPU budget after earlier updates. Split only measured overruns inside [StoneRenderBatchBuilder](../../src/world/stones/StoneRenderBatchBuilder.ts). Guarantee eventual progress with one bounded unit when starved. Keep the last valid batch until replacement. Test fast turns, boundary oscillation, teleport, empty cells and disposal with pending jobs.
- [ ] [RockField](../../src/library/three/packedRock.ts) already skips an unchanged view and applies LOD hysteresis. On movement reuse temporary objects and compare ordered visible copy IDs per level. For immutable transforms rewrite only changed slots and merge adjacent update ranges in units of 16 components per matrix. Handle count-only shrink and newly visible slots. For mutable placements add an explicit dirty revision or retain the full update path. Check culling, shadow margin and LOD parity at 1, 50, 200 and 800 instances. Record submitted bytes and CPU cost. Keep the simpler path when comparison costs more.
- [ ] Target p95 frame time at or below **16.7 ms** on the reference laptop walks, with no increase in frames over **25 ms** or reduction in delivered resolution. Report p99, worst frame, longest queue wait and worst update. Require zero instance uploads for unchanged placements and visibility after warmup.

## Reproduction and release checks

From the repository root, install locked dependencies. The Lab runner needs Python with Playwright and PyYAML plus Chrome. Use separate terminals for the server and capture. Commands below use a sample GPU label. Replace it with the actual adapter and use distinct baseline and candidate folders.

```sh
npm ci
npm run check:config
npx vitest run tests/preview.test.ts tests/levels.test.ts tests/rock-pack.test.ts
npx vitest run tests/desert.test.ts tests/game-export.test.ts
npm run dev -- --port 5210 --strictPort
```

```sh
python tools/performance/lab.py rtx5050-base --round 3 --views desktop --qualities high --scenes blue-tunnel azure-lake ember-sands amethyst-hollow red-basin winter-camp powder-ridge --walks
python tools/performance/lab.py rtx5050-base-walks --round 3 --views laptop --scenes
npm run build:lib
node tools/performance/webgpu-round2.mjs --out docs/performance/round-3/rtx5050-base-webgpu --rounds 6 --frames 60
```

The empty `--walks` and `--scenes` lists isolate the two Lab runs. Walks use their own settings. The WebGPU runner expects Chrome at its Windows default or a supplied `--chrome` path and uses NVIDIA clock telemetry. Use fresh pack directories per revision. It covers shader comparisons and cold compilation. Add separate bake/cache and field replay cases for the new metrics.

- [ ] Record commit, clean/dirty state, OS, CPU, GPU and driver, browser, backend, power mode, viewport, actual ratio, preset seed, camera path and cache state. Use three paired runs with alternating order, at least five fresh starts per cold case and 30 warm edit cycles. Keep the existing 12 warmup and 40 measured frames per variant per round as a starting point. Repeat noisy results when the difference falls inside round spread. Never count software rendering or a desktop phone viewport as physical hardware evidence.
- [ ] Use [performance.yaml](../../config/performance.yaml) for existing budgets. All additional percentages and cache caps above are proposed targets. Investigate any repeatable regression over 5% on control workloads, including peak memory. Record retained buffer bytes, heap, geometries, textures, programs and render targets after warmup and after 30 scene switches. Require bounded counts after eviction and disposal. Do not infer VRAM from texture counts.
- [ ] Compare fixed-camera images at matching animation time and inspect motion clips. Verify snow edges, ground contact, shadows, ore continuity, reflections, tracks, mining replay, sculpt undo, collision and exports. For output-preserving changes require unchanged deterministic fixtures. Keep shader experiments independently reversible and disable any with visible degradation.
- [ ] Run `npm run pack:check` for final acceptance. Attach results under `docs/performance/round-3/<label>/` with raw data and comparison images. For each row record baseline and candidate SHAs, measured delta, quality verdict, failures and rollback commit. Leave hardware-specific checks open when measurements are missing.
