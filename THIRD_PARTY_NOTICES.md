# Third-party notices

## Rock scans

The maps in `public/textures/rocks/` come from drusniel-world-builder and are
used by the Lab only; the npm package does not contain them. The files listed
here are based on CC0 1.0 Universal scans, which require no attribution.

| Files | Scan | Source | Copied from |
|---|---|---|---|
| `basalt-*` | dark_rock_02 | [Poly Haven](https://polyhaven.com/a/dark_rock_02) | `public/assets/textures/locations/basalt-*` |
| `cave-rock-*` | Rock035 | [ambientCG](https://ambientcg.com/view?id=Rock035) | `public/assets/textures/locations/cave-rock-*` |
| `crag-*` | rock_face_03 | [Poly Haven](https://polyhaven.com/a/rock_face_03) | `assets-src/medieval-town-kit/textures/crag_*`, converted to WebP |
| `dry-boulder-*` | rock_boulder_dry | [Poly Haven](https://polyhaven.com/a/rock_boulder_dry) | `public/assets/textures/settlement/stone-rock-*` |
| `dressed-stone-*` | not individually confirmed; drusniel-world-builder credits its stonehold surfaces to Poly Haven | [Poly Haven](https://polyhaven.com) | `public/assets/textures/locations/dressed-stone-*` |

`granite`, `bedded-limestone`, `bedded-sandstone`, `slate-cliff`,
`umbral-basalt` and `ice` are baked from the recipes of
[drusniel-procedural-textures](https://github.com/danielsobrado/drusniel-procedural-textures)
(Apache-2.0).

## Grounds

`public/textures/grounds/`:

- `gravel`, `river-pebbles`, `soil`, `mud`, `sand`, `leaf-litter`,
  `needle-litter`, `snow`, `moss`: baked from drusniel-procedural-textures
  (Apache-2.0).
- `mossy-cobbles`, `old-cobbles`, `monastery-flags`, `slate-flags`, `dry-earth`:
  CC0 scans from [Poly Haven](https://polyhaven.com), copied from
  drusniel-world-builder. Height and occlusion were derived from their normals.
- `grass`: recoloured from ambientCG
  [Grass004](https://ambientcg.com/view?id=Grass004) (CC0), from
  drusniel-world-builder.
- `checker`, `plain`: made for this repository.

## Skies

`public/skies/*.exr` are [Poly Haven](https://polyhaven.com/hdris) HDRIs (CC0),
taken from the npm package `@pmndrs/assets` 1.7.0.

## Walker

`public/models/walker/knight.glb` is the Knight of
[KayKit Adventurers](https://github.com/KayKit-Game-Assets) by Kay Lousberg
(CC0), cut down to four animations and without its weapons.

## Rock models: attribution required

These models are licensed under
[Creative Commons Attribution 4.0](https://creativecommons.org/licenses/by/4.0/).
Only their geometry is included. It was simplified, rescaled and stripped of its
materials.

| Files in `public/models/rocks/` | Work | Author |
|---|---|---|
| `nature-boulder.glb` | [Obj_Nat_Rock_01](https://sketchfab.com/3d-models/obj-nat-rock-01-62d63fd7d1dd416aac1496eb19c43cc0) | SaschaHenrichs |
| `simple-rock.glb` | [A Simple Rock](https://sketchfab.com/3d-models/a-simple-rock-bcfc084c997f4c019d404bb92dcc4d2c) | Ozonek |
| `scanned-rock.glb` | [3D Scan Rock](https://sketchfab.com/3d-models/3d-scan-rock-48a05d2336014bd0bd91eb71e68fcb60) | Trey Brown |
| `stylized-spire.glb`, `stylized-massif.glb`, `stylized-boulder.glb` | [Free Pack - Rocks Stylized](https://sketchfab.com/3d-models/free-pack-rocks-stylized-7c60b4d1b8ab4187965f30c5e0212fc0) | PolyOne Studio |
| `fence-stone.glb` | [Ruined rock fence](https://sketchfab.com/3d-models/ruined-rock-fence-75e2716c378e4a68bac3577303671921) | VladNeko |

`public/thumbnails/` holds pictures rendered by the Lab with
`scripts/render-thumbnails.mjs`. Those named `model-*` show the works above.
The Lab credits the authors under Menu, Credits, from `config/credits.yaml`.

## Code

The Lab uses [three.js](https://github.com/mrdoob/three.js) and
[three-mesh-bvh](https://github.com/gkjohnson/three-mesh-bvh), both MIT.
