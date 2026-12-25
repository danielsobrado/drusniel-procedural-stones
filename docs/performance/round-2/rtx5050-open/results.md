# rtx5050-open

`ANGLE (NVIDIA, NVIDIA GeForce RTX 5050 Laptop GPU (0x00002D98) Direct3D11 vs_5_0 ps_5_0, D3D11)`, chromium 159.0.8154.113, commit `c8347aa`, 2026-12-25.

GPU times are medians in milliseconds; *spread* is the difference between the rounds. A saving is what the frame loses when that part is taken away.

## powder-ridge

| View | Quality | GPU | p95 | Spread | CPU | Triangles | Calls | Opened s | First frame ms | Savings |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---|
| desktop | high | 7.96 | 8.42 | 0.71 | 0.50 | 292,012 | 57 | 15.4 | 22 | walls and rocks 3.07, open ground 3.09, blown powder 0.56, ledge falls -0.10, picture effects -0.07, sun shadow 0.48 |
| desktop | medium | 8.07 | 8.20 | 0.79 | 1.40 | 214,902 | 57 | 15.4 | 86 | walls and rocks 3.21, open ground 3.12, blown powder 0.56, ledge falls -0.02, picture effects 0.17, sun shadow 0.33 |
| desktop | low | 6.32 | 6.51 | 0.62 | 0.60 | 146,054 | 53 | 15.4 | 44 | walls and rocks 2.75, open ground 2.79, blown powder -0.27, ledge falls -0.47, picture effects -0.31, sun shadow -0.32 |
| laptop | high | 4.28 | 4.45 | 0.05 | 0.80 | 292,012 | 57 | 15.4 | 14 | walls and rocks 1.82, open ground 1.61, blown powder 0.28, ledge falls 0.31, picture effects 0.12, sun shadow 0.45 |
| laptop | medium | 3.82 | 4.09 | 0.29 | 0.60 | 214,902 | 57 | 15.4 | 69 | walls and rocks 1.50, open ground 1.36, blown powder 0.05, ledge falls -0.20, picture effects -0.08, sun shadow -0.05 |
| laptop | low | 3.20 | 3.23 | 0.03 | 2.80 | 146,054 | 53 | 15.4 | 37 | walls and rocks 1.35, open ground 1.29, blown powder -0.15, ledge falls -0.26, picture effects -0.14, sun shadow 0.09 |
| phone | high | 4.74 | 4.96 | 0.47 | 0.50 | 283,270 | 55 | 11.6 | 10 | walls and rocks 1.70, open ground 1.93, blown powder 0.34, ledge falls 0.04, picture effects 0.14, sun shadow 0.28 |
| phone | medium | 4.51 | 4.59 | 0.48 | 0.90 | 208,508 | 55 | 11.6 | 72 | walls and rocks 1.63, open ground 1.86, blown powder 0.24, ledge falls 0.07, picture effects 0.20, sun shadow 0.22 |
| phone | low | 3.75 | 4.23 | 0.32 | 0.50 | 141,570 | 51 | 11.6 | 34 | walls and rocks 1.49, open ground 1.57, blown powder 0.08, ledge falls 0.02, picture effects 0.11, sun shadow 0.11 |

## red-basin

| View | Quality | GPU | p95 | Spread | CPU | Triangles | Calls | Opened s | First frame ms | Savings |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---|
| desktop | high | 20.95 | 23.76 | 0.07 | 0.60 | 315,670 | 41 | 9.4 | 36 | walls and rocks 0.89, open ground 1.60, blown powder 0.07, ledge falls -0.35, picture effects 16.00, sun shadow -0.19 |
| desktop | medium | 20.78 | 23.98 | 0.45 | 0.50 | 231,426 | 41 | 9.4 | 173 | walls and rocks 0.70, open ground 1.70, blown powder 0.20, ledge falls -0.04, picture effects 16.12, sun shadow 0.25 |
| desktop | low | 4.11 | 4.41 | 0.41 | 0.50 | 160,000 | 35 | 9.4 | 72 | walls and rocks 1.02, open ground 2.23, blown powder 0.00, ledge falls -0.24, picture effects 0.18, sun shadow 0.12 |
| laptop | high | 10.04 | 12.10 | 0.29 | 0.50 | 315,670 | 41 | 9.4 | 18 | walls and rocks 0.57, open ground 0.82, blown powder 0.07, ledge falls -0.25, picture effects 7.37, sun shadow 0.19 |
| laptop | medium | 9.79 | 10.92 | 0.18 | 0.50 | 231,426 | 41 | 9.4 | 112 | walls and rocks 0.74, open ground 0.88, blown powder 0.03, ledge falls -0.03, picture effects 7.35, sun shadow -0.22 |
| laptop | low | 2.22 | 3.94 | 0.03 | 0.50 | 160,000 | 35 | 9.4 | 55 | walls and rocks 0.70, open ground 1.19, blown powder 0.06, ledge falls 0.02, picture effects 0.10, sun shadow 0.09 |
| phone | high | 13.02 | 15.75 | 0.08 | 0.50 | 315,670 | 41 | 9.0 | 41 | walls and rocks 0.63, open ground 1.34, blown powder 0.43, ledge falls -0.05, picture effects 10.17, sun shadow -0.04 |
| phone | medium | 12.84 | 15.21 | 0.32 | 0.50 | 231,426 | 41 | 9.0 | 122 | walls and rocks 0.68, open ground 0.97, blown powder 0.40, ledge falls 0.24, picture effects 10.21, sun shadow 0.10 |
| phone | low | 2.40 | 4.35 | 0.02 | 0.50 | 160,000 | 35 | 9.0 | 61 | walls and rocks 0.64, open ground 1.32, blown powder 0.06, ledge falls 0.01, picture effects 0.10, sun shadow 0.08 |

## winter-camp

| View | Quality | GPU | p95 | Spread | CPU | Triangles | Calls | Opened s | First frame ms | Savings |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---|
| desktop | high | 9.45 | 10.14 | 0.81 | 1.10 | 663,702 | 84 | 27.5 | 26 | walls and rocks 5.92, open ground 1.54, blown powder -0.38, ledge falls -0.54, picture effects -0.30, sun shadow 0.07 |
| desktop | medium | 8.50 | 8.77 | 0.22 | 1.00 | 513,000 | 84 | 27.5 | 96 | walls and rocks 5.68, open ground 1.66, blown powder -0.54, ledge falls -0.59, picture effects 0.08, sun shadow 0.20 |
| desktop | low | 7.94 | 8.25 | 0.27 | 1.00 | 410,960 | 80 | 27.5 | 98 | walls and rocks 5.44, open ground 1.63, blown powder 0.13, ledge falls 0.12, picture effects 0.26, sun shadow 0.30 |
| laptop | high | 5.47 | 5.67 | 0.37 | 0.90 | 663,702 | 84 | 26.0 | 12 | walls and rocks 3.42, open ground 1.20, blown powder 0.07, ledge falls 0.04, picture effects 0.06, sun shadow 0.47 |
| laptop | medium | 4.91 | 5.26 | 0.49 | 1.30 | 513,000 | 84 | 26.0 | 77 | walls and rocks 3.26, open ground 1.14, blown powder 0.12, ledge falls 0.07, picture effects 0.17, sun shadow 0.46 |
| laptop | low | 4.10 | 4.53 | 0.30 | 1.00 | 410,960 | 80 | 26.0 | 74 | walls and rocks 2.73, open ground 0.80, blown powder 0.02, ledge falls -0.02, picture effects 0.10, sun shadow 0.08 |
| phone | high | 5.84 | 6.23 | 0.26 | 0.80 | 657,842 | 83 | 24.4 | 11 | walls and rocks 3.55, open ground 1.22, blown powder 0.29, ledge falls -0.01, picture effects 0.05, sun shadow 0.84 |
| phone | medium | 4.87 | 5.08 | 0.06 | 0.90 | 507,140 | 83 | 24.4 | 109 | walls and rocks 3.07, open ground 0.93, blown powder -0.36, ledge falls -0.31, picture effects -0.19, sun shadow -0.07 |
| phone | low | 4.61 | 4.82 | 0.38 | 0.90 | 405,100 | 79 | 24.4 | 85 | walls and rocks 3.09, open ground 0.83, blown powder 0.15, ledge falls 0.29, picture effects 0.39, sun shadow 0.39 |

## thaw-road

| View | Quality | GPU | p95 | Spread | CPU | Triangles | Calls | Opened s | First frame ms | Savings |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---|
| desktop | high | 5.79 | 6.10 | 0.22 | 0.80 | 468,185 | 99 | 16.7 | 61 | walls and rocks 2.37, open ground 1.37, blown powder -0.03, ledge falls -0.03, picture effects 0.11, sun shadow 0.46 |
| desktop | medium | 4.79 | 4.99 | 0.49 | 1.10 | 320,214 | 99 | 16.7 | 74 | walls and rocks 2.14, open ground 1.24, blown powder 0.12, ledge falls 0.33, picture effects 0.50, sun shadow 0.49 |
| desktop | low | 4.46 | 4.74 | 0.37 | 1.30 | 242,030 | 95 | 16.7 | 62 | walls and rocks 1.94, open ground 0.85, blown powder 0.29, ledge falls 0.31, picture effects 0.46, sun shadow 0.36 |
| laptop | high | 3.27 | 3.49 | 0.25 | 1.20 | 468,185 | 99 | 16.7 | 28 | walls and rocks 1.44, open ground 0.96, blown powder 0.26, ledge falls 0.23, picture effects 0.31, sun shadow 0.49 |
| laptop | medium | 2.40 | 2.42 | 0.01 | 0.90 | 320,214 | 99 | 16.7 | 74 | walls and rocks 0.98, open ground 0.46, blown powder 0.01, ledge falls -0.00, picture effects 0.10, sun shadow 0.10 |
| laptop | low | 2.22 | 2.24 | 0.04 | 0.90 | 242,030 | 95 | 16.7 | 78 | walls and rocks 0.94, open ground 0.38, blown powder 0.01, ledge falls 0.00, picture effects 0.10, sun shadow 0.07 |
| phone | high | 3.05 | 3.39 | 0.25 | 1.10 | 453,981 | 88 | 15.2 | 40 | walls and rocks 0.78, open ground 0.96, blown powder 0.15, ledge falls 0.11, picture effects 0.22, sun shadow 0.29 |
| phone | medium | 2.39 | 2.40 | 0.02 | 0.80 | 309,991 | 88 | 15.2 | 88 | walls and rocks 0.55, open ground 0.54, blown powder 0.02, ledge falls -0.00, picture effects 0.10, sun shadow 0.08 |
| phone | low | 2.08 | 2.09 | 0.04 | 0.80 | 235,081 | 84 | 15.2 | 75 | walls and rocks 0.58, open ground 0.36, blown powder 0.04, ledge falls 0.04, picture effects 0.14, sun shadow 0.06 |

## ember-sands

| View | Quality | GPU | p95 | Spread | CPU | Triangles | Calls | Opened s | First frame ms | Savings |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---|
| desktop | high | 25.24 | 28.05 | 1.14 | 0.70 | 625,840 | 67 | 32.2 | 42 | walls and rocks 5.47, open ground 1.88, blown powder 0.02, ledge falls -0.06, picture effects 15.30, sun shadow 0.61 |
| desktop | medium | 24.57 | 25.98 | 0.58 | 0.70 | 519,550 | 67 | 32.2 | 681 | walls and rocks 5.61, open ground 1.82, blown powder 0.24, ledge falls -0.24, picture effects 15.43, sun shadow 0.60 |
| desktop | low | 8.65 | 9.06 | 1.24 | 0.70 | 430,244 | 61 | 32.2 | 551 | walls and rocks 5.93, open ground 2.18, blown powder 0.07, ledge falls 0.02, picture effects 0.20, sun shadow 0.29 |
| laptop | high | 13.15 | 13.85 | 0.45 | 0.60 | 625,840 | 67 | 31.0 | 21 | walls and rocks 3.85, open ground 1.04, blown powder 0.38, ledge falls 0.01, picture effects 7.45, sun shadow 0.44 |
| laptop | medium | 12.59 | 14.96 | 0.37 | 0.70 | 519,550 | 67 | 31.0 | 578 | walls and rocks 3.63, open ground 1.01, blown powder 0.18, ledge falls 0.14, picture effects 7.37, sun shadow 0.31 |
| laptop | low | 4.70 | 4.81 | 0.65 | 0.60 | 430,244 | 61 | 31.0 | 483 | walls and rocks 3.34, open ground 0.99, blown powder 0.02, ledge falls 0.00, picture effects -0.13, sun shadow 0.16 |
| phone | high | 14.93 | 18.81 | 0.47 | 0.70 | 625,840 | 67 | 27.9 | 25 | walls and rocks 2.84, open ground 1.06, blown powder 0.07, ledge falls 0.04, picture effects 10.13, sun shadow 0.19 |
| phone | medium | 14.80 | 16.70 | 0.30 | 0.70 | 519,550 | 67 | 27.9 | 577 | walls and rocks 2.79, open ground 1.15, blown powder 0.34, ledge falls 0.31, picture effects 10.31, sun shadow 0.31 |
| phone | low | 4.22 | 4.46 | 0.23 | 0.60 | 430,244 | 61 | 27.9 | 109 | walls and rocks 2.65, open ground 1.09, blown powder 0.05, ledge falls 0.18, picture effects 0.29, sun shadow 0.15 |
