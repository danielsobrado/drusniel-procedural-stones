import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { analyseRockWalkability } from '@drusniel/procedural-stone/collision';
import { createRockRecipe } from '@drusniel/procedural-stone/presets';
import { createRock, RockBuilder, UrlTextures } from '@drusniel/procedural-stone/three';

const PLACES = [
  { preset: 'mossy-ledges', x: -9, z: -9 },
  { preset: 'moss-blanket', x: 0.5, z: 2.5 },
  { preset: 'split-columns', x: 10, z: -4 },
  { preset: 'winter-crag', x: 4.5, z: 2.5 },
  { preset: 'painted-boulder', x: -3.5, z: 3 }
];

const heightAt = (x: number, z: number): number =>
  Math.sin(x * 0.16) * 0.7 + Math.cos(z * 0.13 + x * 0.05) * 0.6;

/** Speckled grass made in code, so the example needs no files. */
function createGroundMap(): THREE.DataTexture {
  const size = 128;
  const data = new Uint8Array(size * size * 4);
  for (let index = 0; index < size * size; index += 1) {
    const speck = 0.75 + 0.5 * Math.abs(Math.sin(index * 12.9898) * 43758.5453 % 1);
    data.set([74 * speck, 88 * speck, 42 * speck, 255], index * 4);
  }
  const map = new THREE.DataTexture(data, size, size);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return map;
}

function createTerrain(map: THREE.Texture, tile: number): THREE.Mesh {
  const geometry = new THREE.PlaneGeometry(120, 120, 160, 160).rotateX(-Math.PI / 2);
  const position = geometry.getAttribute('position');
  const uv = geometry.getAttribute('uv');
  for (let index = 0; index < position.count; index += 1) {
    const [x, z] = [position.getX(index), position.getZ(index)];
    position.setY(index, heightAt(x, z));
    uv.setXY(index, x / tile, z / tile);
  }
  geometry.computeVertexNormals();
  const terrain = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ map, roughness: 1 }));
  terrain.receiveShadow = true;
  return terrain;
}

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
document.body.append(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color('#b9cbd6');
scene.fog = new THREE.Fog('#b9cbd6', 35, 90);
// Realistic looks are lit by the environment; a sky map of your own is better still.
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.55;
scene.add(new THREE.HemisphereLight('#dbe9ff', '#6b6350', 1));
const sun = new THREE.DirectionalLight('#fff1d8', 3.2);
sun.position.set(14, 20, 12);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.normalBias = 0.04;
Object.assign(sun.shadow.camera, { left: -22, right: 22, top: 22, bottom: -22, far: 70 });
scene.add(sun);

const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 200);
camera.position.set(2, 4.2, 13.5);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0.5, 1.6, -1);

const map = createGroundMap();
const tile = 2;
scene.add(createTerrain(map, tile));

// Optional scans: ?textures=<URL of a copy of the Lab's public folder>.
const textureUrl = new URLSearchParams(location.search).get('textures');
const textures = textureUrl === null ? undefined : new UrlTextures(textureUrl);
const builder = new RockBuilder(
  () =>
    new Worker(new URL('@drusniel/procedural-stone/worker', import.meta.url), { type: 'module' })
);

function resize(): void {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
}
addEventListener('resize', resize);
resize();
renderer.setAnimationLoop(() => {
  controls.update();
  renderer.render(scene, camera);
});

const rocks = await Promise.all(
  PLACES.map(({ preset, x, z }) =>
    createRock(createRockRecipe(preset), {
      builder,
      textures,
      position: { x, z },
      ground: { heightAt, map, tile, brightness: 1 }
    })
  )
);
scene.add(...rocks.map(({ object }) => object));
await Promise.all([...rocks.map(({ ready }) => ready), textures?.ready()]);

rocks.forEach(({ levels }, index) => {
  const { area, levels: heights } = analyseRockWalkability(levels[levels.length - 1]);
  console.info(`${PLACES[index].preset}: ${area.toFixed(1)} m2 to stand on, ${heights.length} levels`);
});
document.body.dataset.ready = builder.threaded ? 'worker' : 'page';
