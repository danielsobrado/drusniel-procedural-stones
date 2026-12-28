# Round 2 Performance Notes & Hand-over (In Progress — Checkpoint 1)

## Hand-over Summary

### Five Slowest Scenes on RTX 5050 (`desktop` 1920×1080, `high` quality — 8 Lab scenes measured so far)

| Rank | Scene | `desktop high` GPU (ms) | `laptop high` GPU (ms) | `phone high` GPU (ms) | Most Expensive Part (`desktop high` saving) |
|---:|---|---:|---:|---:|---|
| 1 | `blue-tunnel` | **37.56** | 19.32 | 23.05 | `picture effects` (**14.66 ms**), `walls and rocks` (**11.63 ms**), `cave water` (**3.75 ms**, mirror 2.24 ms) |
| 2 | `azure-lake` | **28.44** | 15.23 | 16.74 | `walls and rocks` (**15.26 ms**), `cave water` (**4.42 ms**, mirror 2.84 ms), `crystal bounces` (**2.00 ms**), `crystals` (**1.42 ms**) |
| 3 | `ember-sands` | **25.24** | 13.15 | 14.93 | `picture effects` (**15.30 ms**), `walls and rocks` (**5.47 ms**), `open ground` (**1.88 ms**) |
| 4 | `amethyst-hollow` | **23.95** | 13.48 | 15.17 | `walls and rocks` (**12.33 ms**), `cave water` (**3.45 ms**, mirror 2.48 ms), `crystals` (**1.91 ms**) |
| 5 | `red-basin` | **20.95** | 10.04 | 13.02 | `picture effects` (**16.00 ms**), `open ground` (**1.60 ms**), `walls and rocks` (**0.89 ms**) |

*(Remaining measured RTX 5050 scenes at `desktop high`: `winter-camp` **9.45 ms** — `walls and rocks` 5.92 ms; `powder-ridge` **7.96 ms** — `open ground` 3.09 ms, `walls and rocks` 3.07 ms; `thaw-road` **5.79 ms** — `walls and rocks` 2.37 ms, `open ground` 1.37 ms.)*

### Intel Integrated GPU (`Intel(R) UHD Graphics (0x0000A720)` — 1 scene completed before pause)

| Scene | `laptop high` GPU (ms) | `laptop low` GPU (ms) | `phone high` GPU (ms) | `phone low` GPU (ms) | Most Expensive Part (`laptop high` saving) |
|---|---:|---:|---:|---:|---|
| `powder-ridge` | **37.02** | 23.11 | 42.53 | 28.24 | `walls and rocks` (**12.44 ms**), `open ground` (**10.86 ms**), `sun shadow` (**9.84 ms**) |

### Walks (`p95 > 16.7 ms` check)

> **Correction, 28 December 2026.** These walks drew a smaller picture than their label says. The Lab's panels take part of the window, so the running loop draws 688×672 in a window of 1280×720, and 1328×1032 in one of 1920×1080. The fixed-size GPU times above do have the size they name. Round 3 records the size of the drawing buffer with every loop.

- **RTX 5050 (`laptop` 1280×720, all 5 walks completed):** **None** exceeded `16.7 ms` at p95! All five walks ran cleanly between **6.7 ms and 10.0 ms p95**:
  - `powder-ridge`: p50 `6.1 ms`, p95 **`6.7 ms`**, p99 `9.3 ms`, 0 hitches, least resolution `0.84`
  - `winter-camp`: p50 `6.1 ms`, p95 **`7.1 ms`**, p99 `9.4 ms`, 0 hitches, least resolution `1.00`
  - `azure-lake`: p50 `6.1 ms`, p95 **`7.7 ms`**, p99 `11.0 ms`, 0 hitches, least resolution `0.84`
  - `ember-sands`: p50 `7.8 ms`, p95 **`9.8 ms`**, p99 `12.4 ms`, **1 hitch** (37.0 ms frame / 28.1 ms update spike), least resolution `0.71`
  - `red-basin`: p50 `7.7 ms`, p95 **`10.0 ms`**, p99 `12.1 ms`, 0 hitches, least resolution `0.84`
- **Intel UHD/Iris Xe walks:** Pending (will run in continuation).

### Current Status & Remaining Work to Continue Later

| Section | Status | Details |
|---|---|---|
| **A. Lab scenes (RTX 5050)** | Partially done (8/18 scenes + 5/5 walks) | Done: `rtx5050-open` (`powder-ridge`, `red-basin`, `winter-camp`, `thaw-road`, `ember-sands` × 3 views × 3 qualities), `rtx5050-caves` (`azure-lake`, `amethyst-hollow`, `blue-tunnel` × 3 views × `high`/`low`), `rtx5050-walks` (all 5 walks at `laptop`). Remaining: optional extra 10 scenes (`giant-beams`, `dusk-warren`, `crystal-skylight`, `flooded-ice-tunnel`, `snowy-ice-hall`, `sunrise-drift`, `desert-pillars`, `moorland-tor`, `copper-outcrop`, `valley-hamlet`) and desktop/phone walks. |
| **A. Lab scenes (Intel iGPU)** | Started (1 scene done) | Done: `powder-ridge` in `iris-xe-open`. Remaining: rest of `iris-xe-open` (`red-basin`, `winter-camp`, `thaw-road`, `ember-sands`), `iris-xe-caves` (`azure-lake`, `amethyst-hollow`, `blue-tunnel`, etc.), and `iris-xe-walks`. |
| **B. Round 1 disagreements** | **Done** | Interleaved 6 rounds × 60 frames + live `nvidia-smi` GPU clock trace saved in `webgpu-recheck/`. Script committed at `tools/performance/webgpu-round2.mjs`. |
| **C. Single-layer & cold compiles** | **Done** | Joints on identical `moorland-tor` mesh, subtraction ablations on `moss-terrace`/`crystal-hollow`/`ember-sands`, and 15-preset cold WebGL2 vs WebGPU compiles with `--disable-gpu-shader-disk-cache`. |
| **D. Two failing tests** | **Done** | Both tests run in isolation; full `granite-tor` expected/received lists and `game-export.test.ts` timings recorded below. (Node 22 not installed on this machine; tested on Node `v26.15.0`.) |
| **E. Real phone** | Pending | Requires physical phone capture into `docs/performance/round-2/phone/`. |
| **F. Picture inspection** | Done for all 8 RTX 5050 scenes + 5 walks | Detailed defects documented below. |

---

## Test Conditions

- **Machine:** 13th Gen Intel Core i9-13900H, NVIDIA GeForce RTX 5050 Laptop GPU (Blackwell, Driver `621.47`), Intel UHD / Iris Xe (`0x0000A720`), Windows 11 (`NT 10.0.26300.0`).
- **Power State:** Plugged into mains power (`PowerLineStatus: Online`, battery 100%), Windows power plan `Balanced (Equilibrado)` (`381b4222-f694-41f0-9685-ff5bb260df2e`).
- **Browser / Tools:** Installed Chrome `159.0.8154.113` driven via Playwright `1.66.1`, Node.js `v26.15.0` (V8 `14.6.202.34-node.58`), Vite `8.2.1`, commit `c8347aa`.
- **Windows compatibility of `tools/performance/lab.py`:** Ran cleanly on Windows with zero code changes needed! Both `--arg=--force_high_performance_gpu` (selects `NVIDIA GeForce RTX 5050 Laptop GPU`) and `--arg=--force_low_power_gpu` (selects `Intel(R) UHD Graphics (0x0000A720)`) worked as intended with `EXT_disjoint_timer_query_webgl2` returning valid timings.
- **Note on cold shader compile times in the Lab:** With `--disable-gpu-shader-disk-cache` on Windows ANGLE/D3D11, `LabRenderer.precompile()` (`KHR_parallel_shader_compile` -> FXC) dominates scene open time (~10–54 s per fresh browser, and up to 4+ minutes when Vite also cold-serves unbundled modules on first launch).

---

## A. Lab Scenes Key Findings

Full per-scene tables, JSON data, and JPEG screenshots live in:
- `docs/performance/round-2/rtx5050-open/` (`results.md`, `results.json`, 45 pictures)
- `docs/performance/round-2/rtx5050-caves/` (`results.md`, `results.json`, 18 pictures)
- `docs/performance/round-2/rtx5050-walks/` (`results.md`, `results.json`, 5 pictures)
- `docs/performance/round-2/iris-xe-open/` (`results.md`, `results.json`, 4 pictures for `powder-ridge`)

**Two biggest bottlenecks found in the Lab on RTX 5050:**
1. **`picture effects` (`PostChain`) in sunny/golden ambiences costs 14.7–16.1 ms at 1080p!**
   - `red-basin` (`desktop high`): **20.95 ms** total -> disabling `picture effects` saves **16.00 ms** (76% of the frame!). `desktop low` (which disables post) drops to **4.11 ms**.
   - `ember-sands` (`desktop high`): **25.24 ms** total -> `picture effects` saves **15.30 ms** (61%). `desktop low` drops to **8.65 ms**.
   - `blue-tunnel` (`desktop high`): **37.56 ms** total -> `picture effects` saves **14.66 ms** (39%).
   - Meanwhile, `powder-ridge`, `winter-camp`, `thaw-road`, `azure-lake`, and `amethyst-hollow` show near-zero `picture effects` cost (`-0.3` to `+0.2 ms`), isolating the 15–16 ms stall specifically to effects enabled in `desert-noon` and `cave-golden` (likely sun shafts / DoF / bloom passes at full resolution).
2. **Cave `walls and rocks` shader + water mirror:**
   - In `azure-lake` (`28.44 ms` desktop high) and `amethyst-hollow` (`23.95 ms` desktop high), **`walls and rocks`** alone takes **15.26 ms** and **12.33 ms** (still **10.91 ms** and **8.93 ms** even at `low` quality!). `cave water` adds **3.45–4.42 ms** (of which `water mirror` is **2.48–2.84 ms**).
   - Crystals themselves (`crystals` + `crystal bounces`) are comparatively modest: **3.2–3.4 ms** combined at 1080p high.
3. **Intel integrated GPU shadow cost:** On `powder-ridge` (`laptop high` = `37.02 ms`), `sun shadow` alone costs **9.84 ms** on Intel UHD Graphics vs **0.45 ms** on RTX 5050!

---

## B. Round 1 Disagreements Resolved (Interleaved 6 Rounds × 60 Frames + GPU Clock Log)

Run via `node tools/performance/webgpu-round2.mjs --rounds 6 --frames 60` (`docs/performance/round-2/webgpu-recheck/webgpu-round2.json`, `gpu-clocks.csv`).

**GPU Clock Trace (`nvidia-smi` at 1 Hz, 87 samples during run):**
- **P-states observed:** `P8` -> `P5` -> `P4` -> `P2` -> `P0`
- **Graphics clock (`clocks.gr`):** min `0 MHz` (idle sample), **median `1,897 MHz`**, **max `2,467 MHz`**
- **Peak temp / power:** `59.5 °C`, `45.0 W`

| Case (1280×720, 4× MSAA, 2048px shadows) | Rendered Tris | Median GPU (ms) | Round Spread (ms) | Min–Max Rounds (ms) | p95 (ms) | Round 1 Disagreement Explained |
|---|---:|---:|---:|---|---:|---|
| `canyon-wall` (mult `1.65`) | 95,280 | **0.856** | 0.002 | 0.855–0.857 | 0.860 | Matches Sec 9 (`0.849 ms`); Sec 7 (`2.104 ms`) was lower P-state/clock |
| `canyon-wall` (closer, mult `1.55`) | 95,280 | **0.905** | 0.004 | 0.905–0.909 | 0.910 | +0.049 ms from slightly larger screen fill |
| `winter-camp` (mult `1.65`) | 174,213 | **1.767** | 0.007 | 1.765–1.772 | 1.778 | Matches Sec 9 (`1.759 ms`); Sec 7 (`3.138 ms`) was lower clock |
| `winter-camp` (closer, mult `1.55`) | 174,213 | **1.808** | 0.003 | 1.806–1.810 | 1.826 | +0.041 ms from closer framing |
| `moss-blanket` (mult `1.65`) | 1,857 | **0.466** | 0.005 | 0.465–0.470 | 0.469 | Matches Sec 9 (`0.464 ms`) |
| `moss-blanket` (closer, mult `1.50`) | 1,857 | **0.550** | 0.006 | 0.549–0.555 | 0.553 | +0.084 ms from closer framing; Sec 4/7 (`0.83–0.87 ms`) was lower clock |
| `alpine-granite-block` **Detail 3** (320 LOD0 tris) | 641 | **0.656** | 0.006 | 0.655–0.662 | 0.658 | Cleanly faster than Detail 6 once clocks are steady |
| `alpine-granite-block` **Detail 6** (980 LOD0 tris) | 1,961 | **0.706** | 0.004 | 0.705–0.709 | 0.709 | +0.050 ms over Detail 3 |

**Conclusion:** Dynamic GPU boost clock / P-state transitions (`P8`/`P4` -> `P0` at 2.47 GHz) completely caused the Round 1 discrepancies. Interleaving all cases across 6 rounds reduced spread to **0.002–0.007 ms** and confirmed `Detail 3` (`0.656 ms`) < `Detail 6` (`0.706 ms`).

---

## C. Cost of Single Layers & Cold WebGL2 vs WebGPU Compile Times

### C1. Sheeting Joints on Identical `moorland-tor` Mesh & Camera (6 Interleaved Rounds × 60 Frames)

| Variant (`moorland-tor`, identical mesh & camera) | Median GPU (ms) | Round Spread (ms) | Per-Round Medians (ms) | Saving |
|---|---:|---:|---|---:|
| `moorland-tor` **WITH** sheeting joints | **1.453** | 0.166 | `1.618, 1.452, 1.454, 1.454, 1.453, 1.452` | — |
| `moorland-tor` **WITHOUT** sheeting joints | **1.455** | 0.006 | `1.450, 1.453, 1.455, 1.456, 1.456, 1.455` | **−0.002 ms (~0%)** |

**Important Correction to Round 1:** `layJoints` adds **effectively 0.00 ms** on RTX 5050 (also confirmed on `crystal-hollow` below: `1.933 ms` vs `1.933 ms`). The `2.46 ms` figure in Round 1 Section 4 was caused by switching meshes (`moorland-tor` vs `moss-blanket`) and GPU clock state, not by `layJoints`.

### C2. Single-Layer Subtraction from Full Look (6 Interleaved Rounds × 60 Frames)

| Scene | Variant | Median GPU (ms) | Saving (ms) | Share of Full Frame | Spread (ms) |
|---|---|---:|---:|---:|---:|
| `moss-terrace` | Full look | **1.931** | — | — | 0.004 |
| `moss-terrace` | − moss (`moss: 0, mossCoverage: 0`) | 1.478 | **0.452** | **23.4%** | 0.002 |
| `moss-terrace` | − lichen (`lichen: 0`) | 1.596 | **0.335** | **17.3%** | 0.006 |
| `moss-terrace` | − moss & lichen (`moss-lichen` off) | 1.168 | **0.763** | **39.5%** | 0.008 |
| `moss-terrace` | − patina (`patina` off) | 1.291 | **0.639** | **33.1%** | 0.003 |
| `moss-terrace` | − triplanar scan (`texture` off) | 1.852 | **0.079** | 4.1% | 0.001 |
| `crystal-hollow` | Full look | **1.933** | — | — | 0.003 |
| `crystal-hollow` | − ore (`material: null`) | 0.888 | **1.045** | **54.1%** | 0.005 |
| `crystal-hollow` | − patina (`patina` off) | 1.448 | **0.486** | **25.1%** | 0.009 |
| `crystal-hollow` | − triplanar scan (`texture` off) | 1.918 | **0.015** | 0.8% | 0.019 |
| `crystal-hollow` | − sheeting joints | 1.933 | **0.000** | 0.0% | 0.028 |
| `ember-sands` | Full look | **2.302** | — | — | 0.008 |
| `ember-sands` | − ore (`material: null`) | 0.920 | **1.382** | **60.0%** | 0.756 |
| `ember-sands` | − patina (`patina` off) | 1.715 | **0.587** | **25.5%** | 0.002 |
| `ember-sands` | − dust (`dust` off) | 2.261 | **0.040** | 1.8% | 0.010 |
| `ember-sands` | − triplanar scan (`texture` off) | 2.297 | **0.005** | 0.2% | 0.232 |

**Takeaway:** In WebGPU node materials, **ore (`layOre`)** is the dominant fragment cost (**54%–60%** of full frame time), followed by **moss + lichen (`layGrowth`)** (**40%** on `moss-terrace`) and **patina (`layPatina`)** (**25%–33%**). Triplanar scan (`layScan`), dust (`layDust`), and sheeting joints (`layJoints`) each cost < 5%.

### C3. True Cold Compile Times (Fresh Chrome + `--disable-gpu-shader-disk-cache` per Preset)

| Preset | WebGL2 Cold Compile (ms) | WebGPU Cold Compile (ms) | WebGPU Speedup |
|---|---:|---:|---:|
| `copper-outcrop` | 9,300.1 | **2,373.8** | **3.92×** |
| `crystal-hollow` | 8,025.0 | **2,566.0** | **3.13×** |
| `obsidian-field` | 7,511.6 | **1,576.4** | **4.77×** |
| `ember-sands` | 6,857.3 | **2,197.8** | **3.12×** |
| `glacier-field` | 3,784.4 | **1,828.1** | **2.07×** |
| `moss-terrace` | 2,956.3 | **1,951.0** | **1.52×** |
| `moorland-tor` | 2,689.8 | **1,984.2** | **1.36×** |
| `snow-pass` | 2,114.1 | **1,488.7** | **1.42×** |
| `winter-camp` | 2,080.2 | **1,344.8** | **1.55×** |
| `moss-blanket` | 1,951.3 | **1,577.1** | **1.24×** |
| `hero-cliff` | 1,870.5 | **1,219.2** | **1.53×** |
| `garden-pebble` | 1,809.0 | **1,401.4** | **1.29×** |
| `canyon-wall` | 1,168.2 | **758.4** | **1.54×** |
| `red-basin` | 1,122.6 | **656.6** | **1.71×** |
| `painted-boulder` | **581.1** | 941.7 | 0.62× |

*(This confirms the 12–27 ms WebGL2 compile entries in Round 1 Section 9 were cached programs. With disk cache disabled in a fresh browser per preset, WebGL2 takes 1.1–9.3 s on physical/ore scenes while WebGPU takes 0.66–2.57 s — **1.24× to 4.77× faster** on every realistic preset, and slower only on simple `painted-boulder`.)*

---

## D. Two Isolated Unit Tests

> **Superseded, 28 December 2026.** Neither test fails any more. The fixtures of `granite-tor` were renewed in `8b1204d` and `d5e8c20`, the setup of `tests/game-export.test.ts` has 60 seconds, and the whole suite passed at `da48d43` on this computer (1,065 of 1,065, Node `v26.15.0`). What follows is what was seen at `c8347aa`.

1. **`npx vitest run tests/desert.test.ts`** (Node `v26.15.0`, V8 `14.6.202.34-node.58`, Windows x64; Node 22 not installed on this computer):
   - Result: **50 passed, 1 failed** (`124.86 s` total).
   - Failing test: `wind-carved rock > leaves the meshes of granite-tor as they are`.
   - Only **indices `[0]` and `[1]`** differ; indices `[2..9]` are byte-for-byte identical:
     - **Expected (`ESTABLISHED['granite-tor']`):** `[1792970084, 2656057525, 2782744440, 135259499, 1238767246, 1322394981, 2687384882, 3642969004, 1306852443, 798791303]`
     - **Received (Node `v26.15.0`, win32 x64):** `[2637668221, 3282462349, 2782744440, 135259499, 1238767246, 1322394981, 2687384882, 3642969004, 1306852443, 798791303]`
   - Note: `hero-cliff`, `spire-group`, `basalt-columns`, and `mossy-ledges` all matched their `ESTABLISHED` fingerprints identically.
2. **`npx vitest run tests/game-export.test.ts`**:
   - Result: **PASSES 11/11 tests** cleanly in **`5.28 s`** total (`tests: 2.97 s`).
   - Standalone `beforeAll` workload (`generateRockLevels` + `createRockMeshes` on `cracked-collection` budget 3) measured **`1,226.4 ms` (~1.23 s)** — it only timed out at 10 s during the full parallel `npm test` run due to CPU contention across all 39 suites.

---

## E. Real Phone

Pending — no physical phone was connected during this session. Emulated `phone` viewport (`412×780 @ 2×`) data is included in `rtx5050-open/`, `rtx5050-caves/`, and `iris-xe-open/`.

---

## F. Visual Inspection of Real-GPU Captures (RTX 5050)

Reviewed `desktop high` renders for all 8 completed RTX 5050 scenes (`rtx5050-open/pictures/`, `rtx5050-caves/pictures/`) and all 5 `laptop` walk captures (`rtx5050-walks/pictures/`):

- **Black triangular holes in `thaw-road` (CONFIRMED):** Clearly visible in `rtx5050-open/pictures/thaw-road-desktop-high.jpg` on the snow-covered boulders on the far left below the dark cliff (one large sharp pitch-black triangle on the middle-left boulder face, a second smaller triangle beside it, and a dark flat hole on the snow ledge directly below).
- **Same black triangular facet/hole artifact in `winter-camp` and `powder-ridge`:**
  - `rtx5050-open/pictures/winter-camp-desktop-high.jpg`: Multiple sharp black triangular holes/facets on the snow-clad boulder on the far right and across the upper cliff ledges. Also, the foreground cabin sits on a raised snow mound with a hard horizontal snow edge under its steps, and the villager stands on a high snow-capped rock ledge behind the cabin.
  - `rtx5050-walks/pictures/powder-ridge-laptop-walk.jpg`: Pronounced jagged black triangular artifacts/holes where snow meets the steep cliff directly above the walker. (Also note the scale figure helmet appears in the bottom-right corner during `WALK` because `QUALITY` didn't run before `WALK` to set `figure = false`.)
  - `rtx5050-walks/pictures/winter-camp-laptop-walk.jpg`: Noticeable blocky/pixelated dithering where the snow edge transitions onto the steep dark cliff on the right, and a slightly jagged sawtooth left rim on the snow trench.
- **Falling sand hard edge & orange post-processing halo in `red-basin` (CONFIRMED):**
  - `rtx5050-walks/pictures/red-basin-laptop-walk.jpg` & `rtx5050-open/pictures/red-basin-desktop-high.jpg`: The falling sand stream (`ledge falls`) has a razor-sharp flat horizontal cut-off edge at the top where it leaves the rock ledge and a hard translucent ribbon border where it meets the cliff and sand below.
  - `rtx5050-open/pictures/red-basin-desktop-high.jpg`: Prominent orange/yellow hazy bloom/DoF halo around the top silhouette of the central spire and distant mesas against the bright sky (from the same `desert-noon` `picture effects` pass costing 16.0 ms).
- **Crystals & cave walls (`azure-lake`, `amethyst-hollow`):**
  - `rtx5050-caves/pictures/azure-lake-desktop-high.jpg`: Crystals themselves look very clean (no black pixels, no banding, no noise). However, up close in `rtx5050-walks/pictures/azure-lake-laptop-walk.jpg`, the glowing light on the upper-right cave wall behind the crystal cluster shows **visible blocky/pixelated voxel squares** from the coarse 3D cave light volume.
  - `rtx5050-caves/pictures/amethyst-hollow-desktop-high.jpg`: Two crystal tip facets on the upper-right hanging cluster and right standing cluster blow out into flat bright pale-yellow solid polygons (abrupt internal bounce/specular jump on single facets). The dense right-wall quartz crust (`caveCoat`) looks very sparkly/high-frequency and is a likely shimmer source when rotating the camera.
- **Cave water & mirrors (`azure-lake`, `amethyst-hollow`, `blue-tunnel`):**
  - Overall very clean — reflections align without doubling or major seams. Minor notes: `blue-tunnel-desktop-high.jpg` shows a slightly stepped diagonal reflection ripple edge where the right foreground blue ice mass meets the stream; `azure-lake-laptop-walk.jpg` shows the walker walking on top of the water surface (feet skimming the surface, clean reflection below).
- **Walking & tracks (`ember-sands`, `powder-ridge`):**
  - `ember-sands-laptop-walk.jpg` and `powder-ridge-desktop-high.jpg` footprints/tracks look grounded and continuous with feet seated accurately in the sand/snow.
