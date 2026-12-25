# Models in your game

The export dialog writes binary glTF. A file with several levels has the objects `<name>_LOD0`, `<name>_LOD1` and so on under one root. The first one lists
the metres from which each level is meant to be seen.

For games that use the library, *Library* writes a [rock pack](packs.md) instead.

## three.js

```ts
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

const loader = new GLTFLoader()
  .setMeshoptDecoder(MeshoptDecoder) // for Compressed
  .setKTX2Loader(new KTX2Loader().setTranscoderPath('/basis/').detectSupport(renderer)); // for GPU textures

const { scene } = await loader.loadAsync('canyon-wall.glb');
const nearest = scene.getObjectByName('canyon-wall_LOD0')!;
const lod = new THREE.LOD();
nearest.userData.lodDistances.forEach((distance: number, level: number) => {
  lod.addLevel(scene.getObjectByName(`canyon-wall_LOD${level}`)!, distance);
});
```

`/basis/` holds a copy of `three/examples/jsm/libs/basis`.

## Other objects in the file

| Name | What it is |
|---|---|
| `<name>-colonly` | Mesh to collide with |
| `UCX_<name>_LOD0_00` | Convex hull of one rock |
| `<name>-navmesh` | Everything flat enough to stand on; its extras tell the slope and the area |
| `<name>-ground` | The ground round the rock |
| `trail_0_start`, `home_0` | Empty nodes for trails and homes, with their data as extras |

## What the options need

| Option | Extension |
|---|---|
| Quantised | `KHR_mesh_quantization`, `KHR_texture_transform` |
| Compressed | the same and `EXT_meshopt_compression` |
| WebP | `EXT_texture_webp` |
| GPU (KTX2) | `KHR_texture_basisu` |

A distance is where the shape is off by no more than two pixels on a screen of 1080 lines with a field of view of 50 degrees; `seen` in
`config/export.yaml` holds these numbers. Reflections and the look of textures are not part of it.
