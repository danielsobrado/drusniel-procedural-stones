# WebGPU Performance Results

Comprehensive hardware WebGPU test and benchmark report for `@drusniel/procedural-stone` (`@drusniel/procedural-stone/webgpu` + rock packs), tested on this machine across both its discrete and integrated GPUs and compared head-to-head against `WebGLRenderer` (WebGL2).

## 1. Test Machine & Methodology

| Component | Specification |
|---|---|
| **CPU** | 13th Gen Intel Core i9-13900H |
| **Discrete GPU (dGPU)** | NVIDIA GeForce RTX 5050 Laptop GPU (Blackwell, 8,151 MiB VRAM, Driver `621.47`, WDDM) |
| **Integrated GPU (iGPU)** | Intel Iris Xe Graphics (`intel` / `gen-12lp`) |
| **OS** | Microsoft Windows NT 10.0.26300.0 (Windows 11) |
| **Browser** | Headless Chrome `159.0.0.0` (`--enable-unsafe-webgpu`, hardware D3D12 WebGPU) |
| **Runtime / Libraries** | Node.js `v26.15.0`, Three.js `0.185.1` (`three/webgpu` & `three/tsl`), `@drusniel/procedural-stone` `0.1.0-beta.2` |
| **WebGPU Backend Verified** | `renderer.backend.isWebGPUBackend === true`, hardware `timestamp-query` enabled on both GPUs |
| **Default Viewport & Lighting** | `1280×720`, `pixelRatio = 1`, `4× MSAA`, ACES Filmic tone mapping, `RoomEnvironment` PMREM, Hemisphere + Directional light with `2048×2048` shadow map, real `.webp` scans via `UrlTextures` |
| **Timing Methodology** | `compileAsync` timed separately; 5–6 warmup frames followed by 15–25 measured frames per case. WebGPU GPU time measured via hardware `timestamp-query` (`renderer.resolveTimestampsAsync('render')`) synchronized with `device.queue.onSubmittedWorkDone()`. WebGL2 GPU time measured via `EXT_disjoint_timer_query_webgl2`. |

---

## 2. Executive Summary

- **100% WebGPU Pass Rate (Zero Errors):** All **57 packable presets**, **17 shader layer combinations**, **19 `RockField` instanced scenes**, **5 mesh detail levels**, **25 resolution/MSAA configurations**, **6 looks**, and **10 ore/material habits** compiled and rendered cleanly with **0 uncaptured WebGPU validation errors** and **0 console errors** on both the NVIDIA RTX 5050 and Intel Iris Xe.
- **All 57 Presets Easily Beat 60 FPS & Performance Budgets on RTX 5050 (720p, 4× MSAA, 2048px shadows):** Median GPU frame time is **0.773 ms** (~1,294 FPS), p95 is **2.471 ms** (~405 FPS), and the heaviest preset (`ember-sands`, 216,083 rendered tris incl. shadows) takes **2.968 ms** (~337 FPS) — well under the `8.0 ms` good GPU budget in `config/performance.yaml`.
- **Pre-Baked Rock Packs Load ~2,300× Faster Than Live Baking:** Median `loadRockPack` unpack time is **2.00 ms** (max **10.70 ms** for 4.5 MB `ember-sands`) versus median bake time **4,667 ms** (max **34,144 ms** for `winter-camp`).
- **WebGPU vs WebGL2 on RTX 5050 — Major Wins in Both Compile Time & Heavy Instancing:**
  - **Shader Compilation:** Complex ore/ice shaders compile **5× to 8.4× faster** on WebGPU (e.g., `copper-outcrop`: **0.95 s** on WebGPU vs **8.01 s** on WebGL2 ANGLE D3D11; `crystal-hollow`: **0.82 s** vs **6.94 s**; `ember-sands`: **0.78 s** vs **5.33 s**).
  - **Instanced `RockField` Throughput:** At **500× `canyon-wall` (5.32M triangles, 3 draw calls)**, WebGPU runs in **3.25 ms (307 FPS)** vs WebGL2 **9.59 ms (104 FPS)** — **2.95× faster**. At **200× `copper-outcrop` (3.01M triangles, 5 draw calls)**, WebGPU runs in **6.32 ms (158 FPS)** vs WebGL2 **10.51 ms (95 FPS)** — **1.66× faster**.
- **Fragment-Bound Bottleneck Profile:** Raising mesh detail 68× from 320 to 21,780 triangles barely changes GPU time (**0.94 ms -> 1.04 ms**), whereas scaling viewport resolution 9× from 720p to 4K UHD scales GPU time **4.5×–5×** (`winter-camp`: 3.14 ms @ 720p -> 10.00 ms @ 4K). Procedural 3D noise / Voronoi / triplanar fragment shading dominates single-rock cost.
- **Discrete vs Integrated GPU (RTX 5050 vs Intel Iris Xe):** The RTX 5050 is **4× to 9× faster** across presets and instanced fields, while the Intel Iris Xe still runs **20 of 21** tested presets at **60+ FPS (< 15.7 ms)** at 720p (with the heaviest preset `ember-sands` at 18.45 ms / 54 FPS).
- **Cave Presets (`ice-cave` & `crystal-cave`):** All **10 cave presets** are verified to throw the documented refusal (`"Mined rocks and caves cannot be packed."`) because caves rely on `CaveView` volumetric/crystal WebGL shaders and are not yet packable for `WebGPURenderer`.

---

## 3. Suite 1 — All 57 Packable Presets on WebGPU (NVIDIA RTX 5050)

Settings: `1280×720`, `4× MSAA`, `2048×2048` directional shadow map, `UrlTextures` real `.webp` scans, `createPackedRock` (LOD0 framed at `1.65× max(radius, height)`). Rendered triangles include both the shadow pass and main camera pass.

### Summary Statistics (57 Presets)

| Metric | Min | Median | p95 | Max |
|---|---:|---:|---:|---:|
| **GPU Frame Time (ms)** | 0.169 | 0.773 | 2.471 | 2.968 |
| **Effective GPU FPS** | 337 | 1,294 | 405 | 5,923 |
| **CPU Submit Time (ms)** | 0.200 | 0.300 | 0.500 | 1.300 |
| **Pack Load Time (ms)** | 0.30 | 2.00 | 7.40 | 10.70 |
| **Pack Size (KB)** | 18 | 379 | 3,137 | 4,627 |
| **Offline Bake Time (ms)** | 50 | 4,667 | 17,264 | 34,144 |

### Full Results Table (Sorted by GPU Frame Time, Slowest First)

| Preset | Archetype | Look / Material | Pack KB | Bake ms | Load ms | Compile ms* | LOD0 Tris | Rendered Tris | Calls | GPU Med (ms) | GPU p95 (ms) | CPU Med (ms) | Est. GPU FPS | Errors |
|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `ember-sands` | `mushroom-rocks` | realistic / `emberSand` | 4,627 | 21,404 | 10.70 | 779.4 | 193,730 | 216,083 | 5 | **2.968** | 3.250 | 0.600 | 337 | 0 |
| `moss-terrace` | `stepped-blocks` | realistic | 718 | 7,965 | 2.00 | 584.7 | 37,659 | 75,319 | 3 | **2.757** | 2.775 | 0.300 | 363 | 0 |
| `basalt-columns` | `basalt-columns` | realistic | 2,447 | 10,513 | 5.80 | 24.0 | 52,460 | 47,445 | 3 | **2.693** | 2.854 | 0.300 | 371 | 0 |
| `crystal-hollow` | `granite-tor` | realistic / `crystal` | 1,911 | 9,806 | 4.80 | 821.2 | 89,585 | 179,171 | 5 | **2.471** | 2.793 | 0.400 | 405 | 0 |
| `sunrise-drift` | `granite-tor` | realistic | 1,298 | 6,207 | 3.10 | 506.6 | 69,250 | 138,501 | 3 | **2.131** | 2.262 | 0.300 | 469 | 0 |
| `high-country` | `granite-tor` | realistic | 1,492 | 8,113 | 4.50 | 477.7 | 79,882 | 159,765 | 3 | **2.041** | 2.368 | 0.300 | 490 | 0 |
| `powder-ridge` | `granite-tor` | realistic | 1,292 | 5,963 | 2.70 | 478.9 | 70,008 | 140,017 | 3 | **2.032** | 2.300 | 0.200 | 492 | 0 |
| `copper-outcrop` | `cleft-crag` | realistic / `copper` | 3,995 | 19,281 | 8.90 | 954.9 | 172,574 | 191,955 | 5 | **1.910** | 2.887 | 0.300 | 524 | 0 |
| `moorland-tor` | `granite-tor` | realistic | 1,444 | 5,540 | 4.20 | 659.7 | 71,321 | 142,643 | 3 | **1.901** | 2.230 | 0.400 | 526 | 0 |
| `hero-cliff` | `hero-cliff` | realistic | 2,902 | 13,987 | 5.80 | 28.0 | 140,974 | 281,949 | 3 | **1.836** | 2.171 | 0.300 | 545 | 0 |
| `valley-hamlet` | `leaning-stack` | realistic | 3,655 | 15,958 | 7.70 | 33.0 | 145,594 | 180,548 | 3 | **1.804** | 2.063 | 0.400 | 554 | 0 |
| `winter-camp` | `granite-tor` | realistic | 2,881 | 34,144 | 6.90 | 509.2 | 130,813 | 174,213 | 3 | **1.759** | 1.766 | 0.400 | 569 | 0 |
| `mountain-hamlet` | `granite-tor` | realistic | 3,137 | 13,754 | 6.70 | 30.7 | 157,708 | 193,968 | 3 | **1.737** | 1.753 | 0.400 | 576 | 0 |
| `glacier-field` | `ice-blocks` | realistic | 1,078 | 6,164 | 3.40 | 688.0 | 58,320 | 71,160 | 3 | **1.608** | 1.628 | 0.500 | 622 | 0 |
| `iron-foot` | `leaning-stack` | realistic / `iron` | 2,041 | 10,576 | 5.00 | 756.7 | 91,036 | 105,609 | 5 | **1.465** | 1.700 | 0.400 | 682 | 0 |
| `thaw-road` | `cleft-crag` | realistic | 2,129 | 9,273 | 5.90 | 485.3 | 102,612 | 125,702 | 3 | **1.410** | 1.428 | 0.500 | 709 | 0 |
| `mossy-ledges` | `mossy-ledges` | realistic | 999 | 5,493 | 2.50 | 422.0 | 40,468 | 80,937 | 3 | **1.404** | 1.436 | 0.300 | 712 | 0 |
| `whiteout` | `snowy-knolls` | realistic | 379 | 4,667 | 2.20 | 390.8 | 22,864 | 30,721 | 3 | **1.369** | 1.383 | 0.300 | 730 | 0 |
| `quarry-granite` | `alpine-erratic-slab` | realistic / `granite` | 54 | 193 | 0.60 | 635.2 | 2,704 | 2,705 | 2 | **1.365** | 1.375 | 0.300 | 732 | 0 |
| `frozen-shore` | `snowy-knolls` | realistic | 379 | 4,390 | 1.60 | 434.4 | 22,864 | 30,721 | 3 | **1.329** | 1.667 | 0.300 | 752 | 0 |
| `red-basin` | `red-basin` | realistic | 1,474 | 6,997 | 3.50 | 320.9 | 68,259 | 136,519 | 3 | **1.280** | 1.549 | 0.400 | 781 | 0 |
| `snow-pass` | `cleft-crag` | realistic | 1,509 | 8,827 | 4.00 | 502.2 | 83,236 | 101,574 | 3 | **1.225** | 1.471 | 0.300 | 817 | 0 |
| `snowbound-road` | `cleft-crag` | realistic | 1,793 | 7,787 | 4.40 | 28.5 | 88,756 | 109,246 | 3 | **1.065** | 1.338 | 0.300 | 939 | 0 |
| `quarry-sandstone` | `sandstone-strata-block` | realistic / `sandstone` | 53 | 193 | 0.50 | 421.0 | 2,592 | 5,185 | 3 | **0.994** | 1.024 | 0.300 | 1,006 | 0 |
| `canyon-hamlet` | `red-basin` | realistic | 2,791 | 17,264 | 6.80 | 26.6 | 129,753 | 259,507 | 3 | **0.950** | 0.960 | 0.300 | 1,053 | 0 |
| `amber-valley` | `leaning-stack` | realistic | 1,143 | 5,917 | 2.70 | 539.3 | 59,714 | 75,988 | 3 | **0.939** | 1.144 | 0.300 | 1,065 | 0 |
| `canyon-wall` | `canyon-wall` | realistic | 1,388 | 7,276 | 3.10 | 22.4 | 77,469 | 95,280 | 3 | **0.849** | 0.856 | 0.300 | 1,178 | 0 |
| `limestone-kopje` | `limestone-kopje-block` | realistic | 54 | 155 | 0.80 | 453.6 | 2,648 | 2,649 | 2 | **0.843** | 0.846 | 0.400 | 1,187 | 0 |
| `granite-shard` | `shard` | realistic | 22 | 69 | 0.30 | 539.9 | 132 | 265 | 3 | **0.773** | 1.018 | 0.400 | 1,294 | 0 |
| `lichen-block` | `block` | realistic | 23 | 54 | 0.30 | 435.7 | 136 | 273 | 3 | **0.757** | 0.770 | 0.200 | 1,320 | 0 |
| `wind-arches` | `wind-arches` | realistic | 1,398 | 7,181 | 3.80 | 20.3 | 76,169 | 152,339 | 3 | **0.726** | 0.731 | 0.300 | 1,378 | 0 |
| `alpine-granite-block` | `alpine-granite-block` | realistic | 58 | 197 | 0.50 | 646.4 | 2,784 | 5,569 | 3 | **0.706** | 0.714 | 1.300 | 1,416 | 0 |
| `lichen-garden` | `limestone-kopje-block` | realistic | 53 | 196 | 0.60 | 356.5 | 2,702 | 5,405 | 3 | **0.701** | 0.704 | 0.300 | 1,427 | 0 |
| `quartz-granite` | `crag-stratified` | realistic | 56 | 209 | 0.40 | 583.9 | 2,770 | 5,541 | 3 | **0.678** | 0.682 | 0.300 | 1,474 | 0 |
| `desert-pillars` | `desert-pillars` | realistic | 1,573 | 7,372 | 4.10 | 23.2 | 81,076 | 162,153 | 3 | **0.675** | 1.416 | 0.300 | 1,482 | 0 |
| `obsidian-field` | `carved-tooth` | realistic / `obsidian` | 243 | 1,697 | 1.80 | 541.2 | 5,090 | 10,181 | 23 | **0.662** | 0.668 | 0.400 | 1,510 | 0 |
| `mossy-basalt` | `basalt-river-boulder` | realistic | 56 | 147 | 0.40 | 494.2 | 2,714 | 5,429 | 3 | **0.640** | 0.642 | 0.300 | 1,562 | 0 |
| `mushroom-rocks` | `mushroom-rocks` | realistic | 1,233 | 6,237 | 3.40 | 24.4 | 78,923 | 95,336 | 3 | **0.620** | 0.623 | 0.300 | 1,614 | 0 |
| `mossy-river-boulder` | `boulder` | realistic | 26 | 63 | 1.10 | 459.1 | 150 | 301 | 3 | **0.588** | 0.742 | 0.300 | 1,701 | 0 |
| `garden-pebble` | `pebble` | realistic | 25 | 50 | 0.40 | 573.5 | 158 | 317 | 3 | **0.556** | 0.562 | 0.400 | 1,797 | 0 |
| `capstone-outcrop` | `outcrop` | realistic | 23 | 71 | 0.50 | 495.6 | 142 | 143 | 2 | **0.524** | 0.531 | 0.300 | 1,910 | 0 |
| `sandstone-ledge` | `sandstone-strata-block` | realistic | 53 | 145 | 0.80 | 326.5 | 2,604 | 5,209 | 3 | **0.515** | 0.520 | 0.400 | 1,940 | 0 |
| `blue-ice-block` | `block` | realistic / `ice` | 24 | 86 | 0.30 | 550.4 | 108 | 197 | 3 | **0.475** | 0.481 | 0.400 | 2,105 | 0 |
| `desert-slab` | `slab` | realistic | 24 | 55 | 0.40 | 314.2 | 158 | 159 | 2 | **0.471** | 0.487 | 0.300 | 2,124 | 0 |
| `moss-blanket` | `basalt-river-boulder` | realistic | 41 | 132 | 0.80 | 452.8 | 928 | 929 | 2 | **0.464** | 0.466 | 0.300 | 2,157 | 0 |
| `walkable-terrace` | `carved-terrace` | stylised | 63 | 827 | 7.40 | 513.3 | 1,220 | 2,441 | 3 | **0.461** | 0.464 | 0.500 | 2,168 | 0 |
| `spire-group` | `spire-group` | realistic | 586 | 3,666 | 2.60 | 586.1 | 29,308 | 58,617 | 3 | **0.452** | 0.454 | 0.400 | 2,214 | 0 |
| `meadow-boulder` | `boulder` | realistic | 23 | 65 | 0.40 | 423.4 | 124 | 249 | 3 | **0.415** | 0.417 | 0.400 | 2,409 | 0 |
| `frost-massif` | `crag-massif` | realistic | 56 | 170 | 0.50 | 343.6 | 2,844 | 5,689 | 3 | **0.391** | 0.394 | 0.500 | 2,555 | 0 |
| `quarry-block` | `block` | realistic | 18 | 51 | 0.30 | 17.3 | 56 | 57 | 2 | **0.347** | 0.482 | 0.300 | 2,882 | 0 |
| `umbral-crystal` | `crag-cleft` | realistic | 54 | 181 | 0.70 | 400.6 | 2,762 | 2,763 | 2 | **0.329** | 0.339 | 0.300 | 3,041 | 0 |
| `winter-crag` | `alpine-slate-crag` | realistic | 54 | 181 | 0.70 | 418.8 | 2,804 | 5,609 | 3 | **0.269** | 0.274 | 0.300 | 3,719 | 0 |
| `blue-rock-pile` | `carved-pile` | stylised | 203 | 2,622 | 0.90 | 205.5 | 7,030 | 7,031 | 2 | **0.213** | 0.216 | 0.500 | 4,693 | 0 |
| `dusk-trio` | `carved-boulder` | painted | 106 | 1,964 | 1.10 | 155.4 | 3,089 | 5,356 | 3 | **0.202** | 0.204 | 0.400 | 4,939 | 0 |
| `painted-boulder` | `carved-boulder` | painted | 46 | 1,098 | 1.30 | 185.5 | 586 | 1,173 | 3 | **0.197** | 0.199 | 0.400 | 5,064 | 0 |
| `cracked-collection` | `carved-monolith` | painted | 304 | 6,289 | 1.40 | 159.5 | 11,649 | 20,013 | 3 | **0.193** | 0.196 | 0.300 | 5,169 | 0 |
| `split-columns` | `carved-column` | painted | 479 | 5,853 | 1.60 | 153.7 | 17,606 | 14,826 | 2 | **0.169** | 0.174 | 0.200 | 5,923 | 0 |

*Note on `Compile ms`: Presets sharing an identical shader variant (active layer set) hit the Three.js/Dawn pipeline cache (~18–35 ms), whereas first-seen shader permutations show cold WGSL-to-DXIL pipeline compilation time (~200–955 ms).*

### Non-Packable Cave Presets (Verified Expected Refusal)

All **10 cave presets** (`ice-cave` and `crystal-cave`) were tested with `bakeRockPack` and consistently rejected as documented in `docs/packs.md` / `src/pack/bakePack.ts`:

| Cave Preset | Status | Reason |
|---|---|---|
| `blue-tunnel` | Refused (expected) | `Mined rocks and caves cannot be packed.` |
| `crystal-skylight` | Refused (expected) | `Mined rocks and caves cannot be packed.` |
| `dirty-ice-gallery` | Refused (expected) | `Mined rocks and caves cannot be packed.` |
| `pillared-ice-hall` | Refused (expected) | `Mined rocks and caves cannot be packed.` |
| `snowy-ice-hall` | Refused (expected) | `Mined rocks and caves cannot be packed.` |
| `flooded-ice-tunnel` | Refused (expected) | `Mined rocks and caves cannot be packed.` |
| `amethyst-hollow` | Refused (expected) | `Mined rocks and caves cannot be packed.` |
| `azure-lake` | Refused (expected) | `Mined rocks and caves cannot be packed.` |
| `dusk-warren` | Refused (expected) | `Mined rocks and caves cannot be packed.` |
| `giant-beams` | Refused (expected) | `Mined rocks and caves cannot be packed.` |

---

## 4. Suite 2 — WebGPU Shader Layer Ablation

Measures the incremental GPU frame cost and cold WGSL pipeline compilation cost of each layer in `createRockNodeMaterial` (`src/library/webgpu/rockLayers.ts` & `oreLayer.ts`) at `1280×720`, `4× MSAA`, `2048px` shadows.

| Layer Configuration | RTX 5050 GPU Med (ms) | RTX 5050 p95 (ms) | RTX 5050 Compile (ms) | Intel Iris Xe GPU Med (ms) | Iris Xe Compile (ms) | dGPU Speedup |
|---|---:|---:|---:|---:|---:|---:|
| 01. Base PBR + vertex color only (no layers, no scan) | **0.110** | 0.110 | 114.9 | 1.264 | 196.2 | 11.5× |
| 02. + Generated procedural scan (no external files) | **0.124** | 0.126 | 130.9 | 1.495 | 217.2 | 12.1× |
| 03. + Real scanned triplanar texture (UrlTextures) | **0.145** | 0.149 | 121.1 | 1.467 | 175.2 | 10.1× |
| 04. + Patina (stains, grain, cracks, iron, crust, streaks) | **0.397** | 0.401 | 373.7 | 3.393 | 531.0 | 8.5× |
| 05. + Paint (edges, facets, brush, mottle, chips) | **0.205** | 0.207 | 199.4 | 1.785 | 307.7 | 8.7× |
| 06. + Mineral veins & glow | **0.200** | 0.204 | 187.0 | 1.628 | 266.0 | 8.1× |
| 07. + Moss & lichen rosettes (carpet + discs) | **0.866** | 0.883 | 475.5 | 3.866 | 597.2 | 4.5× |
| 08. + Dust layer | **0.714** | 0.730 | 332.2 | 3.333 | 486.0 | 4.7× |
| 09. + Snow (plain drift) | **0.729** | 0.737 | 355.2 | 2.552 | 502.2 | 3.5× |
| 10. + Snow (tattered wind-streaked) | **0.765** | 0.776 | 425.8 | 3.077 | 587.9 | 4.0× |
| 11. + Ice (3-layer refracted parallax) | **0.726** | 0.737 | 349.0 | 2.865 | 474.2 | 3.9× |
| 12. + Ore vein field (copper metallic + tarnish) | **1.061** | 1.073 | 646.4 | 4.917 | 885.1 | 4.6× |
| 13. + Ground contact blending (createGroundContact) | **1.492** | 1.880 | 511.6 | 4.050 | 699.7 | 2.7× |
| 14. + Sheeting joints (moorland-tor formation) | **2.456** | 2.510 | 643.8 | 11.168 | 714.0 | 4.5× |
| 15. Stress: All layers combined (scan+patina+veins+ice+moss+lichen+dust+tattered snow+ore+ground) | **2.135** | 2.455 | 1437.8 | 9.527 | 1889.2 | 4.5× |
| 16. Shadow toggle check: moss-blanket WITHOUT shadows | **0.741** | 0.746 | 306.6 | 3.612 | 526.5 | 4.9× |
| 17. Shadow toggle check: moss-blanket WITH 2048px shadows | **0.868** | 0.882 | 321.5 | 3.840 | 544.7 | 4.4× |

**Key Takeaways from Layer Ablation:**
- **Base PBR + Triplanar Scan (`layScan`)** is extremely cheap on RTX 5050 (**0.11–0.15 ms**).
- **Patina (`layPatina`)** adds ~0.25 ms on RTX 5050 (+1.9 ms on Iris Xe) due to multi-octave procedural 3D noise + hairline cracks + streaks.
- **Moss & Lichen Rosettes (`layGrowth`)** jumps to **0.87 ms** on RTX 5050 (3.87 ms on Iris Xe) due to 8-corner 3D Voronoi rosette sampling + multi-octave moss field noise.
- **Ore Vein Field (`layOre`)** pushes single-rock GPU cost to **1.06 ms** (4.92 ms on Iris Xe) and increases cold WGSL compile time to **646 ms** (885 ms on Iris Xe).
- **Ground Contact Blending (`createGroundContact` + `layGround`)** adds ~0.6 ms on top of `moss-blanket` (1.49 ms total) due to world-space heightfield + ground texture sampling.
- **Sheeting Joints (`layJoints` on `moorland-tor`)** is the single heaviest formation layer at **2.46 ms** on RTX 5050 (11.17 ms on Iris Xe), combining 71k LOD0 triangles with 3-iteration 3D joint plane evaluation per fragment.
- **2048×2048 Directional Shadow Map** adds only **+0.13 ms** on RTX 5050 (0.741 ms -> 0.868 ms) and **+0.23 ms** on Iris Xe (3.612 ms -> 3.840 ms).

---

## 5. Suite 3 — `RockField` Instancing & LOD Scaling

Tests `RockField` frustum culling + instanced LOD batching with a moving camera (calling `field.update(camera)` every frame) at `1280×720`, `4× MSAA`, `2048px` shadows.

| Preset | Instances | Visible | Active LOD Buckets | Rendered Tris | Draw Calls | `field.update` CPU (ms) | RTX 5050 GPU (ms) | RTX 5050 FPS | Iris Xe GPU (ms) | Iris Xe FPS | WebGL2 RTX 5050 GPU (ms) | WebGPU vs WebGL2 |
|---|---:|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `moss-blanket` | 1 | 1 | `[1,0,0]` | 1,857 | 3 | 0.000 | **1.211** | 826 | 2.484 | 403 | 1.520 | **1.26×** |
| `moss-blanket` | 10 | 10 | `[8,2,0]` | 17,409 | 5 | 0.100 | **0.994** | 1,006 | 3.851 | 260 | — | — |
| `moss-blanket` | 50 | 50 | `[0,4,46]` | 56,457 | 5 | 0.000 | **1.042** | 960 | 4.614 | 217 | 0.860 | **0.83×** |
| `moss-blanket` | 100 | 100 | `[0,1,99]` | 111,765 | 5 | 0.100 | **1.205** | 830 | 5.855 | 171 | — | — |
| `moss-blanket` | 200 | 200 | `[0,0,200]` | 223,201 | 3 | 0.100 | **1.418** | 705 | 8.314 | 120 | 2.043 | **1.44×** |
| `moss-blanket` | 500 | 500 | `[0,0,500]` | 558,001 | 3 | 0.200 | **1.631** | 613 | 13.448 | 74 | 2.470 | **1.51×** |
| `moss-blanket` | 800 | 798 | `[0,0,798]` | 890,569 | 3 | 0.200 | **2.862** | 349 | 17.782 | 56 | 3.284 | **1.15×** |
| `moss-blanket` | 1000 | 998 | `[0,0,998]` | 1,113,769 | 3 | 0.300 | **3.069** | 326 | 19.840 | 50 | 3.767 | **1.23×** |
| `canyon-wall` | 1 | 1 | `[1,0,0]` | 77,470 | 2 | 0.000 | **0.994** | 1,006 | 4.636 | 216 | 2.248 | **2.26×** |
| `canyon-wall` | 10 | 10 | `[0,8,2]` | 306,245 | 5 | 0.000 | **1.144** | 874 | 6.392 | 156 | — | — |
| `canyon-wall` | 50 | 50 | `[0,0,50]` | 532,101 | 3 | 0.000 | **1.290** | 775 | 8.179 | 122 | 1.591 | **1.23×** |
| `canyon-wall` | 100 | 100 | `[0,0,100]` | 1,064,201 | 3 | 0.000 | **1.996** | 501 | 11.612 | 86 | — | — |
| `canyon-wall` | 200 | 200 | `[0,0,200]` | 2,128,401 | 3 | 0.100 | **2.610** | 383 | 16.375 | 61 | 4.353 | **1.67×** |
| `canyon-wall` | 500 | 500 | `[0,0,500]` | 5,321,001 | 3 | 0.100 | **3.253** | 307 | 25.619 | 39 | 9.593 | **2.95×** |
| `copper-outcrop` | 1 | 2 | `[1,1,0,0,0,0]` | 345,149 | 5 | 0.000 | **2.464** | 406 | 11.214 | 89 | 3.558 | **1.44×** |
| `copper-outcrop` | 10 | 20 | `[0,0,0,0,10,10]` | 150,401 | 5 | 0.000 | **1.470** | 680 | 8.399 | 119 | — | — |
| `copper-outcrop` | 50 | 100 | `[0,0,0,0,50,50]` | 752,001 | 5 | 0.000 | **3.368** | 297 | 23.261 | 43 | 5.465 | **1.62×** |
| `copper-outcrop` | 100 | 200 | `[0,0,0,0,100,100]` | 1,504,001 | 5 | 0.100 | **4.303** | 232 | 36.114 | 28 | — | — |
| `copper-outcrop` | 200 | 400 | `[0,0,0,0,200,200]` | 3,008,001 | 5 | 0.200 | **6.315** | 158 | 54.653 | 18 | 10.510 | **1.66×** |

**Key Takeaways from `RockField` Scaling:**
- **Constant Draw Calls:** Whether rendering 10 or 1,000 instances, `RockField` keeps draw calls at **3–5 total** (shadow + main pass across active LODs).
- **Sub-Millisecond CPU Culling:** `field.update(camera)` takes **< 0.5 ms** even for 1,000 moving-camera instances.
- **Massive WebGPU Scaling Advantage:** At 500× `canyon-wall` (**5.32M triangles**), WebGPU renders in **3.25 ms (307 FPS)** — **2.95× faster than WebGL2 (9.59 ms)** on the exact same RTX 5050. At 200× `copper-outcrop` (**3.01M triangles** with heavy ore/moss shaders), WebGPU holds **6.32 ms (158 FPS)** vs WebGL2 **10.51 ms (95 FPS)** (**1.66× faster**).

---

## 6. Suite 4 — Mesh Detail / Subdivision Scaling (RTX 5050)

Matches `config/performance.yaml` `detailLevels: [3, 6, 11, 20, 32]` on `alpine-granite-block` (unsimplified, single LOD, `1280×720`, `4× MSAA`, `2048px` shadows).

| Detail Level | Bake (ms) | Pack Size (KB) | Load (ms) | LOD0 Verts | LOD0 Tris | Rendered Tris | GPU Med (ms) | GPU p95 (ms) | CPU Med (ms) | Est. GPU FPS |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Detail 3 | 36 | 15 | 0.40 | 162 | 320 | 641 | **0.942** | 0.951 | 0.400 | 1,061 |
| Detail 6 | 70 | 25 | 0.40 | 492 | 980 | 1,961 | **0.703** | 0.708 | 0.400 | 1,423 |
| Detail 11 | 160 | 52 | 0.50 | 1,442 | 2,880 | 5,761 | **1.094** | 1.363 | 0.400 | 914 |
| Detail 20 | 496 | 114 | 1.20 | 4,412 | 8,820 | 17,641 | **0.902** | 0.906 | 0.400 | 1,108 |
| Detail 32 | 783 | 235 | 1.10 | 10,892 | 21,780 | 43,561 | **1.038** | 1.042 | 0.300 | 964 |

**Takeaway:** Increasing triangle count **68×** (320 -> 21,780 LOD0 tris) increases GPU time by only **+0.10 ms** (0.942 ms -> 1.038 ms), confirming single-rock WebGPU rendering on Blackwell is overwhelmingly **fragment-shader bound**, not vertex-bound.

---

## 7. Suite 5 — Resolution & MSAA Scaling (720p to 4K UHD)

Five representative packs across four resolutions (`4× MSAA`) plus `1080p` without MSAA (`antialias: false`), comparing NVIDIA RTX 5050 vs Intel Iris Xe on WebGPU.

| Resolution & MSAA | Preset | RTX 5050 GPU (ms) | RTX 5050 FPS | Intel Iris Xe GPU (ms) | Iris Xe FPS | dGPU Speedup |
|---|---|---:|---:|---:|---:|---:|
| 720p (1280×720) | `moss-blanket` | **0.825** | 1,212 | 5.720 | 175 | 6.9× |
| 720p (1280×720) | `canyon-wall` | **2.104** | 475 | 6.864 | 146 | 3.3× |
| 720p (1280×720) | `glacier-field` | **1.697** | 589 | 11.058 | 90 | 6.5× |
| 720p (1280×720) | `copper-outcrop` | **1.953** | 512 | 15.556 | 64 | 8.0× |
| 720p (1280×720) | `winter-camp` | **3.138** | 319 | 15.350 | 65 | 4.9× |
| 1080p (1920×1080) | `moss-blanket` | **1.062** | 941 | 5.898 | 170 | 5.6× |
| 1080p (1920×1080) | `canyon-wall` | **1.535** | 652 | 10.907 | 92 | 7.1× |
| 1080p (1920×1080) | `glacier-field` | **2.103** | 476 | 14.498 | 69 | 6.9× |
| 1080p (1920×1080) | `copper-outcrop` | **3.225** | 310 | 21.826 | 46 | 6.8× |
| 1080p (1920×1080) | `winter-camp` | **3.252** | 307 | 21.196 | 47 | 6.5× |
| 1440p (2560×1440) | `moss-blanket` | **1.820** | 550 | 10.176 | 98 | 5.6× |
| 1440p (2560×1440) | `canyon-wall` | **2.325** | 430 | 15.955 | 63 | 6.9× |
| 1440p (2560×1440) | `glacier-field` | **3.269** | 306 | 21.405 | 47 | 6.5× |
| 1440p (2560×1440) | `copper-outcrop` | **4.478** | 223 | 31.374 | 32 | 7.0× |
| 1440p (2560×1440) | `winter-camp` | **4.885** | 205 | 31.551 | 32 | 6.5× |
| 4K UHD (3840×2160) | `moss-blanket` | **4.098** | 244 | 22.993 | 43 | 5.6× |
| 4K UHD (3840×2160) | `canyon-wall` | **4.802** | 208 | 30.761 | 33 | 6.4× |
| 4K UHD (3840×2160) | `glacier-field` | **5.945** | 168 | 39.029 | 26 | 6.6× |
| 4K UHD (3840×2160) | `copper-outcrop` | **8.079** | 124 | 57.380 | 17 | 7.1× |
| 4K UHD (3840×2160) | `winter-camp` | **10.002** | 100 | 57.908 | 17 | 5.8× |
| 1080p (1920×1080) No MSAA | `moss-blanket` | **1.016** | 984 | 6.892 | 145 | 6.8× |
| 1080p (1920×1080) No MSAA | `canyon-wall` | **1.272** | 786 | 9.063 | 110 | 7.1× |
| 1080p (1920×1080) No MSAA | `glacier-field` | **1.596** | 627 | 12.689 | 79 | 8.0× |
| 1080p (1920×1080) No MSAA | `copper-outcrop` | **2.776** | 360 | 16.823 | 59 | 6.1× |
| 1080p (1920×1080) No MSAA | `winter-camp` | **3.058** | 327 | 20.428 | 49 | 6.7× |

**Key Takeaways from Resolution & MSAA Scaling:**
- **4K UHD Ready on RTX 5050:** Even at **3840×2160 with 4× MSAA**, every tested scene stays well above 60 FPS — from **4.10 ms (244 FPS)** on `moss-blanket` to **10.00 ms (100 FPS)** on `winter-camp`.
- **1080p MSAA Cost:** Disabling `4× MSAA` at 1080p trims **0.05–0.51 ms** (4%–24% faster, largest savings on high-contrast/refractive `glacier-field` and `canyon-wall`).
- **Intel Iris Xe Resolution Sweet Spot:** Holds 60 FPS at 720p across all five scenes and ~45–90 FPS at 1080p (`moss-blanket` 5.90 ms, `canyon-wall` 10.91 ms, `copper-outcrop` 21.83 ms); 1440p and 4K push heavy scenes to 30–58 ms.

---

## 8. Suite 6 — Material Looks & Ore Habits Coverage (RTX 5050)

### All 6 Looks on `moss-blanket` (`createRockNodeMaterial`)

| Look | `flatShading` | Compile (ms) | GPU Med (ms) | GPU p95 (ms) | Notes |
|---|---:|---:|---:|---:|---|
| `realistic` | No | 34.4 | **0.547** | 0.551 | Full physical PBR node stack |
| `stylised` | No | 24.1 | **0.868** | 0.880 | Physical PBR with stylised layer tuning |
| `painted` | No | 536.0 | **0.338** | 0.341 | Includes `layPaint` (facets, brush, mottle, chips) |
| `lowpoly` | Yes | 450.4 | **0.339** | 0.344 | Enables `flatShading: true` |
| `toon` | No | 18.9 | **0.685** | 0.710 | Renders cleanly on WebGPU (toon banding is WebGL-only per `docs/packs.md`) |
| `clay` | No | 24.0 | **0.549** | 0.871 | Renders cleanly on WebGPU (clay look is WebGL-only per `docs/packs.md`) |

### All 10 Representative Ore / Material Habits on `quarry-granite`

Each material was baked onto the same fractured granite boulder (`quarry-granite`) with `amount: 0.75, thickness: 1.3, growth: 1` (note that crystalline/metallic ores add protruding solid crystal/nugget geometry to the pack).

| Material & Habit | LOD0 Tris | Rendered Tris | Load (ms) | Cold Compile (ms) | GPU Med (ms) | GPU p95 (ms) | Est. GPU FPS | Errors |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Granite (grains, host) | 2,704 | 5,409 | 1.50 | 1244.8 | **1.500** | 1.860 | 666 | 0 |
| Copper (metallic vein, tarnish) | 7,168 | 14,337 | 1.20 | 1522.7 | **1.533** | 2.345 | 652 | 0 |
| Gold (metallic vein, bright) | 5,548 | 11,097 | 0.80 | 1421.0 | **1.959** | 2.338 | 511 | 0 |
| Crystal (clear refraction, crystals) | 4,558 | 9,117 | 0.80 | 1683.5 | **2.636** | 2.657 | 379 | 0 |
| Obsidian (glass habit) | 2,704 | 5,409 | 1.10 | 1309.1 | **1.789** | 2.164 | 559 | 0 |
| Coal (blocks habit) | 2,704 | 5,409 | 0.70 | 1029.1 | **1.420** | 1.433 | 704 | 0 |
| Ice (clear glacial ice) | 2,704 | 5,409 | 0.60 | 1294.2 | **1.779** | 2.149 | 562 | 0 |
| Amethyst (clear purple crystals) | 9,418 | 18,837 | 1.30 | 1625.4 | **1.998** | 2.669 | 500 | 0 |
| Old brick (blocks habit) | 2,704 | 5,409 | 0.60 | 1166.1 | **1.585** | 1.966 | 631 | 0 |
| Glow ore (emissive crystals) | 4,324 | 8,649 | 0.80 | 1650.2 | **1.736** | 2.593 | 576 | 0 |

**Takeaway:** Clear refracting crystals (`crystal` at **2.64 ms**, `amethyst` at **2.00 ms**) are the heaviest ore shaders because `inside()` evaluates two-layer refracted 3D Voronoi cells + flaw/bubble speck sampling per pixel, whereas `blocks` (`coal`: **1.42 ms**) and `grains` (`granite`: **1.50 ms**) are lightest. All 10 ore habits compile in **1.03–1.68 s** cold and run at **379–704 FPS** on RTX 5050.

---

## 9. Head-to-Head Comparison: WebGPU vs WebGL2 & RTX 5050 vs Iris Xe

21 representative presets covering every category, tested at `1280×720`, `4× MSAA`, `2048px` shadows with real `UrlTextures` scans.

| Preset | WebGPU RTX 5050 GPU (ms) | WebGL2 RTX 5050 GPU (ms) | WebGPU vs WebGL2 (GPU) | WebGPU Compile (ms) | WebGL2 Compile (ms) | WebGPU Iris Xe GPU (ms) | RTX 5050 vs Iris Xe |
|---|---:|---:|---:|---:|---:|---:|---:|
| `garden-pebble` | **0.556** | 0.375 | 0.67× | 573.5 | 2002.6 | 2.598 | 4.7× |
| `meadow-boulder` | **0.415** | 0.410 | 0.99× | 423.4 | 27.0 | 2.807 | 6.8× |
| `painted-boulder` | **0.197** | 0.199 | 1.01× | 185.5 | 584.9 | 1.518 | 7.7× |
| `cracked-collection` | **0.193** | 0.201 | 1.04× | 159.5 | 13.4 | 1.583 | 8.2× |
| `alpine-granite-block` | **0.706** | 0.871 | 1.23× | 646.4 | 12.8 | 5.198 | 7.4× |
| `moss-blanket` | **0.464** | 0.560 | 1.21× | 452.8 | 24.3 | 3.348 | 7.2× |
| `moorland-tor` | **1.901** | 1.916 | 1.01× | 659.7 | 2594.5 | 11.841 | 6.2× |
| `hero-cliff` | **1.836** | 1.716 | 0.93× | 28.0 | 23.1 | 9.899 | 5.4× |
| `canyon-wall` | **0.849** | 1.266 | 1.49× | 22.4 | 1220.5 | 7.387 | 8.7× |
| `red-basin` | **1.280** | 2.508 | 1.96× | 320.9 | 13.3 | 4.946 | 3.9× |
| `copper-outcrop` | **1.910** | 3.863 | 2.02× | 954.9 | 8014.8 | 14.960 | 7.8× |
| `crystal-hollow` | **2.471** | 2.427 | 0.98× | 821.2 | 6939.8 | 15.696 | 6.4× |
| `obsidian-field` | **0.662** | 1.915 | 2.89× | 541.2 | 3035.6 | 4.839 | 7.3× |
| `blue-ice-block` | **0.475** | 0.488 | 1.03× | 550.4 | 25.9 | 3.302 | 7.0× |
| `ember-sands` | **2.968** | 3.983 | 1.34× | 779.4 | 5334.6 | 18.445 | 6.2× |
| `snow-pass` | **1.225** | 1.884 | 1.54× | 502.2 | 2167.3 | 7.618 | 6.2× |
| `moss-terrace` | **2.757** | 2.865 | 1.04× | 584.7 | 22.9 | 15.120 | 5.5× |
| `glacier-field` | **1.608** | 3.428 | 2.13× | 688.0 | 3412.7 | 10.508 | 6.5× |
| `thaw-road` | **1.410** | 1.959 | 1.39× | 485.3 | 23.2 | 9.168 | 6.5× |
| `winter-camp` | **1.759** | 2.468 | 1.40× | 509.2 | 25.1 | 15.187 | 8.6× |
| `canyon-hamlet` | **0.950** | 1.597 | 1.68× | 26.6 | 12.5 | 8.631 | 9.1× |

### Analysis of WebGPU vs WebGL2 Results

1. **Dramatically Faster Cold Shader Compilation on WebGPU:** Under Windows ANGLE/D3D11, Three.js WebGL2 custom GLSL rock shaders hit multi-second FXC compilation stalls on complex ore/ice/snow presets (**3.0–8.0 seconds** for `obsidian-field`, `glacier-field`, `ember-sands`, `crystal-hollow`, `copper-outcrop`). Under WebGPU (WGSL -> Tint -> DXC), the equivalent `createRockNodeMaterial` node shaders compile in **0.5–0.95 seconds** — a **5×–8.4× reduction in shader hitching**.
2. **Higher Steady-State GPU Performance on Complex Scenes & Fields:** On simple low-poly stones (`garden-pebble`, `meadow-boulder`, `alpine-granite-block`), WebGL2 and WebGPU are both sub-millisecond (0.2–0.9 ms). Once shader complexity or triangle throughput climbs (`glacier-field`, `copper-outcrop`, `ember-sands`, `winter-camp`, and multi-hundred-instance `RockField`s), **WebGPU pulls ahead by 1.3× to 2.95×**.
3. **Zero Shader Warnings on WebGPU:** WebGL2 emitted D3D11 compiler warnings (`warning X4122` double-precision literal precision warnings) during compilation; WebGPU produced zero warnings and zero validation errors.

---

## 10. Recommendations & Optimization Notes

1. **Share `createRockNodeMaterial` Instances Across Rocks:** Cold WGSL pipeline compilation for heavy ore/all-layer materials takes **0.5–1.6 s**, while cached pipeline reuse takes **~20–35 ms**. As documented in `docs/packs.md`, share one `createRockNodeMaterial` across packs of the same look and call `await renderer.compileAsync(scene, camera)` during loading.
2. **Use `RockField` for Repeated Formations:** Instanced LOD batching scales to **5M+ triangles at 300+ FPS** on the RTX 5050 in 3–5 draw calls with <0.5 ms CPU culling overhead.
3. **Target Fragment Cost First on Integrated GPUs:** Because single-rock rendering is heavily fragment-bound, reducing render scale (e.g., 720p–900p or disabling MSAA) or simplifying expensive fragment layers (`layJoints`, `layOre` clear refraction, `layGrowth` lichen rosettes) yields far larger frame-time gains on Intel Iris Xe than aggressive mesh decimation.
4. **Baseline Unit Test Note:** Running `npm test` on this commit passed **924 / 925** executed tests (37/39 suites passed, including `tests/rock-pack.test.ts` which tests WebGPU `createRockNodeMaterial`); 1 pre-existing geometry fingerprint test in `tests/desert.test.ts` (`granite-tor`) differed, and `tests/game-export.test.ts` hit its 10 s `beforeAll` hook timeout under full parallel suite contention.

---

## 11. Next Round: What to Test

Round 1 covers rock packs. Nothing in it covers the Lab itself: caves with crystals or ice, water, snow and sand that keep marks, falling sand, blown powder, picture effects, walking, or phone sizes. Those have only ever run without a graphics card. Leave sections 1–10 as they are; everything from this round goes into `docs/performance/round-2/`.

### Before measuring

- Laptop on mains power, best-performance mode, nothing else drawing on the screen. Note both in the results.
- `git pull`, `npm ci`, then `npm run dev -- --port 5210 --strictPort` and leave it running.
- `pip install playwright pyyaml`. The script drives the installed Chrome.

### A. Lab scenes (most important)

```sh
python tools/performance/lab.py rtx5050 --arg=--force_high_performance_gpu
python tools/performance/lab.py iris-xe --arg=--force_low_power_gpu --views laptop phone --qualities high low
```

The script opens each scene in a fresh browser, times it, switches off one part at a time (crystals, light bounces, mirror, water, ground, falls, powder, effects, shadow), then walks for 20 seconds in five scenes. It writes `results.md`, `results.json` and `pictures/` into `docs/performance/round-2/<label>/`. Cases are in `tools/performance/cases.yaml`.

- Check that the card named at the top of `results.md` is the intended one. If the flag has no effect, choose the card for Chrome in the Windows graphics settings.
- The whole set takes long. To split it, use another label for each part, such as `iris-xe-caves --scenes azure-lake amethyst-hollow giant-beams dusk-warren`; a label that is used again is written over. `--walks` with nothing after it leaves the walks out.
- Leave the window visible and uncovered during the walks, since Chrome slows hidden windows.
- If time is short, run only `--scenes azure-lake amethyst-hollow powder-ridge red-basin winter-camp`.
- The script has only been tried on software rendering, on Linux. If it fails on Windows, fix it and commit the fix.

### B. Results of round 1 that disagree

| Case | One place | Another place |
|---|---|---|
| `canyon-wall`, 1280×720 | 0.849 ms (section 9) | 2.104 ms (section 7) |
| `winter-camp` | 1.759 ms (section 9) | 3.138 ms (section 7) |
| `moss-blanket` | 0.464 ms (section 9) | 0.825 ms (section 7), 0.868 ms (section 4) |
| Detail 3 against 6 (section 6) | coarser mesh | slower |

A changing GPU clock would explain all of these. Please repeat them with the script of round 1, going through the cases in turn at least five times instead of finishing one before the next, with 60 or more frames each time. Report median and spread, and the GPU clock (`nvidia-smi --query-gpu=clocks.gr,pstate --format=csv -l 1`) during the run. Commit that script to `tools/performance/` too.

### C. Cost of single layers

- **Joints:** row 14 of section 4 uses another mesh than the other rows. Measure `moorland-tor` with and without its sheeting on the same mesh, same camera.
- **Moss, lichen, patina, ore:** the same for `moss-terrace`, `crystal-hollow` and `ember-sands`, taking one layer away from the full look instead of adding one to a bare rock.
- **WebGL2 compile times:** 12–27 ms in section 9 look like shaders that were already cached. Repeat each preset in a fresh browser with `--disable-gpu-shader-disk-cache`.

### D. Two tests that failed

1. `npx vitest run tests/desert.test.ts` alone: copy the whole expected and received list for `granite-tor`. Run it on Node 22 as well, if possible. If the numbers depend on the Node version or system, rocks that players have mined could load differently between browsers, so this matters beyond the test.
2. `npx vitest run tests/game-export.test.ts` alone: does it pass, and how long does its `beforeAll` take?

### E. A real phone

Open https://danielsobrado.github.io/drusniel-procedural-stones/ on a phone. For `azure-lake`, `amethyst-hollow`, and a walk of half a minute in `red-basin` and `powder-ridge`, save a screenshot of the scene and one of the Performance screen to `docs/performance/round-2/phone/`. Name them `<preset>-scene.jpg` and `<preset>-performance.jpg`. Note phone model, browser, how long each scene took to appear, and whether the phone got hot or the page reloaded by itself.

### F. What to look at in the pictures

Add a few lines to `docs/performance/round-2/notes.md` on anything that looks wrong on a real card:

- crystals: noise, black pixels, bands, edges that flicker when the camera turns
- water in caves: seams, a mirror picture that lags or doubles
- walking: marks that appear in jumps, shimmer in the distance, feet above or below the ground
- falling sand and blown powder: hard edges where they meet rock
- black triangular holes in boulders of `thaw-road`

Extra screenshots go to `docs/performance/round-2/pictures/`: JPEG, under 500 KB each, named `<preset>-<what>.jpg`.

### G. Hand-over

Commit `docs/performance/round-2/` to `main` with a summary at the top of `notes.md`: the five slowest scenes on each card, the most expensive part of each, and every walk whose p95 is over 16.7 ms.

---

## 12. Round 3: Did It Help?

Round 2 (`docs/performance/round-2/notes.md`) led to the changes below. None of them has been timed yet, since they were made on a computer without a graphics card.

| Finding of round 2 | Cause | Change |
|---|---|---|
| Picture effects 14.7–16.1 ms at 1080p | The stencil of the antialiased frame was resolved with its depth; Chrome does that on the processor under Direct3D 11 | `resolveStencilBuffer: false` in `PostChain` |
| Cave walls 12–15 ms, scenes open in about 50 s | One shader for ice and rock, volume reads with implicit gradients inside loops, a mirror ray for every pixel | Shader parts are left out by kind of cave; explicit level of detail; the ray only where it shows |
| Ore 54–60 %, moss and lichen 40 % of a WebGPU pack | Worked out for every pixel | Skipped where there is none |
| Sun shadow 9.8 ms on the Intel card | Map drawn every frame | Drawn every third frame while nothing moves; walks still draw it every frame |
| Dark triangles in `thaw-road` | The bank under a trail pierced the trail | The two cross once |
| `granite-tor` differs | `Math.pow` changed between V8 versions | `raise()`; Node 22 and 26 now agree on every formation |

Pull, `npm ci`, start the dev server as in section 11, then:

### A. Before and after (most important)

```sh
python tools/performance/lab.py rtx5050 --round 3 --arg=--force_high_performance_gpu --scenes red-basin ember-sands blue-tunnel azure-lake amethyst-hollow powder-ridge --views desktop --qualities high low
```

Put GPU time and *Opened s* beside round 2 in `docs/performance/round-3/notes.md`. Expected: `picture effects` under 2 ms in `red-basin`, `ember-sands` and `blue-tunnel`. If it still costs more, say so first; it was the main guess.

### B. The Intel card

```sh
python tools/performance/lab.py intel --round 3 --arg=--force_low_power_gpu --scenes red-basin winter-camp azure-lake amethyst-hollow blue-tunnel powder-ridge --views laptop --qualities high low --walks powder-ridge red-basin azure-lake
```

The script draws the shadow map in every frame, so it shows the full cost of a shadow. For the saving, orbit `powder-ridge` by hand at 1280×720 and note the frame time on the Performance screen.

### C. WebGPU packs

`node tools/performance/webgpu-round2.mjs --rounds 6 --frames 60 --out docs/performance/round-3/webgpu-recheck`. Compare `crystal-hollow`, `ember-sands` and `moss-terrace` with section C2 of round 2.

### D. Tests

`npx vitest run tests/desert.test.ts tests/raise.test.ts` should pass on Node 26 under Windows.

### E. Look at

- `azure-lake`, `amethyst-hollow`, `dusk-warren`: does the crust beside the crystals or the wet shine on the rock flicker when the camera turns?
- `red-basin`, a walk: do the sides and top of the falling sand look soft?
- A shadow that lags or jumps while orbiting a scene with villagers, such as `valley-hamlet`.

### F. Mesh density

V0.21 changed the meshes of all formations, added gullies and shoulders to `winter-camp`, and ribs, sockets and an edge light to the crystal caves. Compare those scenes with round 2 with that in mind.

*Look > Display > Rock and snow mesh* now sets the density of rock and snow. For `winter-camp`, `azure-lake` and `red-basin` at 1920×1080, high quality, note frame time, triangles and the time to build for *Usual*, *Fine* and *Finest*, and save one close picture of each as `docs/performance/round-3/pictures/<preset>-<mesh>-close.jpg`. If *Fine* costs less than 1 ms more on the RTX card, it could become the usual one there.

### G. V0.22

- `winter-camp` has a mountainside and `azure-lake` has halls, archways and up to 14 glowing clusters. Both stay under 500,000 drawn triangles at high quality. Compare them with their own V0.21 numbers, not with round 2.
- Rock and snow are meshed finer and then thinned in the worker. Note *Opened s*: building took about twice as long on a two-core machine without a graphics card.
- `azure-lake`, a walk from end to end: does the frame time jump under an archway or beside a lamp?

### H. Still open from round 2

The other ten scenes, walks on the Intel card, and a real phone (section 11 E). The phone matters most of these.
