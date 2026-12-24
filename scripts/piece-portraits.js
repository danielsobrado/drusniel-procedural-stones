// Draws one detail piece for its tile. Runs in the page of a dev server, for render-thumbnails.mjs.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { PIECE_CONFIG } from '../src/config/pieceConfig.ts';

const PLAIN_STONE = '#a4a9b0';
const KEY_LIGHT = { color: '#ffd9ac', strength: 4.6, from: [-2.6, 1.9, 1.5] };
const FILL_LIGHT = { sky: '#c3d2ea', ground: '#6d5c4c', strength: 1.4 };
const VIEW = { azimuth: 24, elevation: 14, fov: 24, margin: 0.94 };
const SHADOW_MAP = 2048;
const DEGREE = Math.PI / 180;

export const PIECE_KEYS = Object.keys(PIECE_CONFIG.pieces);

let renderer;

async function loadPiece({ directory, pieces }, key) {
  const { file, kind } = pieces[key];
  const { scene } = await new GLTFLoader().loadAsync(new URL(`${directory}/${file}.glb`, document.baseURI).href);
  scene.updateMatrixWorld(true);
  const meshes = [];
  scene.traverse((object) => object.isMesh && meshes.push(object));
  const source = scene.getObjectByName('level-0') ?? meshes[0];
  const geometry = source.geometry.clone();
  const { count } = geometry.getAttribute('position');
  const positions = new Float32Array(count * 3);
  const point = new THREE.Vector3();
  for (let vertex = 0; vertex < count; vertex += 1) {
    point.fromBufferAttribute(geometry.getAttribute('position'), vertex).applyMatrix4(source.matrixWorld);
    positions.set(point.toArray(), vertex * 3);
  }
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  geometry.center();
  geometry.computeBoundingSphere();
  const scan = kind === 'scan';
  const material = new THREE.MeshStandardMaterial({
    color: scan ? '#ffffff' : PLAIN_STONE,
    vertexColors: scan,
    flatShading: !scan,
    roughness: 0.95,
    side: THREE.DoubleSide
  });
  return new THREE.Mesh(geometry, material);
}

/** Turn towards the piece and bring its outline to the edges of the picture. */
function frame(camera, mesh) {
  const { radius } = mesh.geometry.boundingSphere;
  const [azimuth, elevation] = [VIEW.azimuth * DEGREE, VIEW.elevation * DEGREE];
  camera.position
    .set(Math.sin(azimuth) * Math.cos(elevation), Math.sin(elevation), Math.cos(azimuth) * Math.cos(elevation))
    .multiplyScalar(radius / Math.sin((VIEW.fov / 2) * DEGREE));
  camera.near = radius * 0.1;
  camera.far = radius * 20;
  camera.lookAt(0, 0, 0);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld(true);
  const box = new THREE.Box2();
  const point = new THREE.Vector3();
  const positions = mesh.geometry.getAttribute('position');
  for (let vertex = 0; vertex < positions.count; vertex += 1) {
    point.fromBufferAttribute(positions, vertex).project(camera);
    box.expandByPoint(point);
  }
  const centre = box.getCenter(new THREE.Vector2());
  const share = Math.max(box.max.x - box.min.x, box.max.y - box.min.y) / 2 / VIEW.margin;
  camera.setViewOffset(1, 1, (centre.x + 1) / 2 - share / 2, (1 - centre.y) / 2 - share / 2, share, share);
}

/** A picture of the piece on a clear ground, as a data URL. */
export async function portrait(key, size, quality) {
  renderer ??= new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.setSize(size * 2, size * 2, false);
  const mesh = await loadPiece(PIECE_CONFIG, key);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  const { radius } = mesh.geometry.boundingSphere;

  const sun = new THREE.DirectionalLight(KEY_LIGHT.color, KEY_LIGHT.strength);
  sun.position.set(...KEY_LIGHT.from).setLength(radius * 4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(SHADOW_MAP, SHADOW_MAP);
  sun.shadow.normalBias = radius * 0.012;
  Object.assign(sun.shadow.camera, { left: -radius, right: radius, top: radius, bottom: -radius, near: radius, far: radius * 7 });
  const fill = new THREE.HemisphereLight(FILL_LIGHT.sky, FILL_LIGHT.ground, FILL_LIGHT.strength);

  const scene = new THREE.Scene();
  scene.add(mesh, sun, fill);
  const camera = new THREE.PerspectiveCamera(VIEW.fov, 1);
  frame(camera, mesh);
  renderer.render(scene, camera);

  const small = document.createElement('canvas');
  small.width = size;
  small.height = size;
  const context = small.getContext('2d');
  context.imageSmoothingQuality = 'high';
  context.drawImage(renderer.domElement, 0, 0, size, size);
  mesh.geometry.dispose();
  mesh.material.dispose();
  sun.dispose();
  return small.toDataURL('image/webp', quality);
}
