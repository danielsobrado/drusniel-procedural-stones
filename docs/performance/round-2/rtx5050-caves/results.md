# rtx5050-caves

`ANGLE (NVIDIA, NVIDIA GeForce RTX 5050 Laptop GPU (0x00002D98) Direct3D11 vs_5_0 ps_5_0, D3D11)`, chromium 159.0.8154.113, commit `c8347aa`, 2026-12-25.

GPU times are medians in milliseconds; *spread* is the difference between the rounds. A saving is what the frame loses when that part is taken away.

## azure-lake

| View | Quality | GPU | p95 | Spread | CPU | Triangles | Calls | Opened s | First frame ms | Savings |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---|
| desktop | high | 28.44 | 29.03 | 0.64 | 1.40 | 623,872 | 61 | 53.5 | 84 | crystals 1.42, crystal bounces 2.00, water mirror 2.84, cave water 4.42, walls and rocks 15.26, picture effects 0.03 |
| desktop | low | 20.02 | 20.26 | 0.40 | 0.80 | 134,232 | 32 | 53.5 | 62 | crystals 1.05, crystal bounces -0.07, water mirror -0.10, cave water 1.18, walls and rocks 10.91, picture effects 0.15 |
| laptop | high | 15.23 | 15.66 | 0.17 | 1.30 | 623,872 | 61 | 53.1 | 19 | crystals 1.00, crystal bounces 0.83, water mirror 1.65, cave water 2.61, walls and rocks 8.31, picture effects 0.05 |
| laptop | low | 10.71 | 10.88 | 0.77 | 0.80 | 134,232 | 32 | 53.1 | 75 | crystals 1.13, crystal bounces 0.53, water mirror 0.52, cave water 0.74, walls and rocks 6.00, picture effects 0.30 |
| phone | high | 16.74 | 17.44 | 0.72 | 1.30 | 623,872 | 61 | 49.0 | 39 | crystals 0.77, crystal bounces 0.94, water mirror 1.83, cave water 3.10, walls and rocks 8.40, picture effects -0.05 |
| phone | low | 11.73 | 11.86 | 0.45 | 0.80 | 134,232 | 32 | 49.0 | 70 | crystals 0.43, crystal bounces 0.03, water mirror -0.07, cave water 1.01, walls and rocks 6.03, picture effects 0.22 |

## amethyst-hollow

| View | Quality | GPU | p95 | Spread | CPU | Triangles | Calls | Opened s | First frame ms | Savings |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---|
| desktop | high | 23.95 | 24.50 | 0.68 | 1.60 | 721,102 | 91 | 51.4 | 68 | crystals 1.91, crystal bounces 1.28, water mirror 2.48, cave water 3.45, walls and rocks 12.33, picture effects 0.05 |
| desktop | low | 16.66 | 17.46 | 0.60 | 1.10 | 141,808 | 47 | 51.4 | 68 | crystals 1.04, crystal bounces 0.15, water mirror 0.31, cave water 0.99, walls and rocks 8.93, picture effects -0.24 |
| laptop | high | 13.48 | 13.68 | 0.63 | 1.70 | 721,102 | 91 | 51.0 | 12 | crystals 1.42, crystal bounces 0.87, water mirror 1.52, cave water 2.05, walls and rocks 6.95, picture effects 0.26 |
| laptop | low | 8.77 | 8.94 | 0.47 | 1.00 | 141,808 | 47 | 51.0 | 58 | crystals 0.63, crystal bounces -0.06, water mirror -0.04, cave water 0.37, walls and rocks 4.58, picture effects 0.03 |
| phone | high | 15.17 | 15.77 | 0.98 | 1.60 | 719,702 | 75 | 47.7 | 39 | crystals 1.51, crystal bounces 0.86, water mirror 1.79, cave water 2.97, walls and rocks 7.19, picture effects 0.07 |
| phone | low | 10.60 | 10.74 | 0.36 | 0.90 | 141,108 | 39 | 47.7 | 54 | crystals 0.82, crystal bounces 0.06, water mirror 0.01, cave water 0.92, walls and rocks 5.13, picture effects 0.19 |

## blue-tunnel

| View | Quality | GPU | p95 | Spread | CPU | Triangles | Calls | Opened s | First frame ms | Savings |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---|
| desktop | high | 37.56 | 38.81 | 0.62 | 2.70 | 648,908 | 50 | 49.7 | 54 | crystals -0.25, crystal bounces 1.31, water mirror 2.24, cave water 3.75, walls and rocks 11.63, picture effects 14.66 |
| desktop | low | 15.46 | 16.78 | 0.83 | 2.50 | 122,472 | 26 | 49.7 | 55 | crystals -0.30, crystal bounces -0.44, water mirror -0.43, cave water 0.67, walls and rocks 7.61, picture effects -0.23 |
| laptop | high | 19.32 | 20.48 | 0.17 | 2.40 | 648,908 | 50 | 46.4 | 42 | crystals -0.04, crystal bounces 0.49, water mirror 1.52, cave water 2.21, walls and rocks 6.52, picture effects 7.12 |
| laptop | low | 7.90 | 8.38 | 1.15 | 2.20 | 122,472 | 26 | 46.4 | 48 | crystals -0.37, crystal bounces -0.28, water mirror 0.05, cave water 0.59, walls and rocks 4.14, picture effects 0.15 |
| phone | high | 23.05 | 24.05 | 0.21 | 2.50 | 648,908 | 50 | 44.0 | 82 | crystals -0.19, crystal bounces 0.32, water mirror 1.15, cave water 2.76, walls and rocks 5.99, picture effects 9.27 |
| phone | low | 9.59 | 9.93 | 0.58 | 2.20 | 122,472 | 26 | 44.0 | 47 | crystals 0.07, crystal bounces -0.16, water mirror -0.16, cave water 1.04, walls and rocks 4.22, picture effects -0.06 |
