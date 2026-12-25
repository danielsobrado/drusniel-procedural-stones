# iris-xe-open

`ANGLE (Intel, Intel(R) UHD Graphics (0x0000A720) Direct3D11 vs_5_0 ps_5_0, D3D11)`, chromium 159.0.8154.113, commit `c8347aa`, 2026-12-25.

GPU times are medians in milliseconds; *spread* is the difference between the rounds. A saving is what the frame loses when that part is taken away.

## powder-ridge

| View | Quality | GPU | p95 | Spread | CPU | Triangles | Calls | Opened s | First frame ms | Savings |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---|
| laptop | high | 37.02 | 40.84 | 2.09 | 1.10 | 292,012 | 57 | 13.8 | 81 | walls and rocks 12.44, open ground 10.86, blown powder 1.97, ledge falls 0.97, picture effects 1.89, sun shadow 9.84 |
| laptop | low | 23.11 | 24.49 | 0.57 | 0.90 | 146,054 | 53 | 13.8 | 146 | walls and rocks 7.02, open ground 8.16, blown powder 0.26, ledge falls -10.00, picture effects 0.20, sun shadow 0.72 |
| phone | high | 42.53 | 44.03 | 0.52 | 0.80 | 283,270 | 55 | 25.6 | 159 | walls and rocks 12.58, open ground 14.80, blown powder 1.41, ledge falls 0.47, picture effects 1.29, sun shadow 9.15 |
| phone | low | 28.24 | 30.34 | 0.84 | 0.80 | 141,570 | 51 | 25.6 | 165 | walls and rocks 10.38, open ground 11.81, blown powder 0.67, ledge falls 0.72, picture effects 1.58, sun shadow 0.28 |
