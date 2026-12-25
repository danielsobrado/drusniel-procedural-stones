# rtx5050-walks

`ANGLE (NVIDIA, NVIDIA GeForce RTX 5050 Laptop GPU (0x00002D98) Direct3D11 vs_5_0 ps_5_0, D3D11)`, chromium 159.0.8154.113, commit `c8347aa`, 2026-12-25.

GPU times are medians in milliseconds; *spread* is the difference between the rounds. A saving is what the frame loses when that part is taken away.

## Walking

| Scene | View | Frames | p50 | p95 | p99 | Longest | Hitches | Update p99 | Update longest | Least resolution |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| powder-ridge | laptop | 3271 | 6.1 | 6.7 | 9.3 | 13.5 | 0 | 2.1 | 3.5 | 0.84 |
| red-basin | laptop | 2537 | 7.7 | 10.0 | 12.1 | 19.2 | 0 | 1.9 | 3.5 | 0.84 |
| ember-sands | laptop | 2541 | 7.8 | 9.8 | 12.4 | 37.0 | 1 | 2.0 | 28.1 | 0.71 |
| azure-lake | laptop | 3230 | 6.1 | 7.7 | 11.0 | 16.8 | 0 | 1.9 | 3.7 | 0.84 |
| winter-camp | laptop | 3264 | 6.1 | 7.1 | 9.4 | 17.2 | 0 | 2.9 | 5.0 | 1.00 |
