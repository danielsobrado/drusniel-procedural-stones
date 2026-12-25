import * as THREE from 'three';
import { PostChain } from '../ambience/PostChain';
import { planPost } from '../ambience/PostPlan';
import { FORMATION_CONFIG } from '../config/formationConfig';
import { generateFormation } from '../world/stones/formation/FormationMesh';
import { CaveView } from './CaveView';
const w = window as any;
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
document.body.append(renderer.domElement);
w.THREE = THREE;
const scene = new THREE.Scene();
const view = new CaveView(); const material = view.freeze(new THREE.MeshStandardMaterial());
let key = ''; let made: any = {};
const chain = new PostChain();
w.shoot = (o: any) => {
  const now = JSON.stringify([o.cave, o.seed]);
  if (now !== key) {
    key = now; scene.clear();
    const t0 = performance.now();
    const f = generateFormation(o.id ?? 'ice-cave', o.seed, { ...FORMATION_CONFIG.kinds['ice-cave'].defaults, ...o.cave });
    const t1 = performance.now();
    view.show(f.cave);
    const t2 = performance.now();
    scene.add(view.group);
    for (const { mesh } of f.pieces) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(mesh.positions, 3)); g.setAttribute('normal', new THREE.BufferAttribute(mesh.normals, 3)); g.setAttribute('ice', new THREE.BufferAttribute(mesh.ice!, 2));
      g.setIndex(new THREE.BufferAttribute(mesh.indices, 1));
      scene.add(new THREE.Mesh(g, material));
    }
    made = { make: t1 - t0, view: t2 - t1, tris: f.pieces.map((p) => p.mesh.metrics.triangleCount), verts: f.pieces.map((p) => p.mesh.metrics.vertexCount), grid: f.cave!.light.count };
  }
  view.setLook({ sky: 'golden', fibres: 1, fractures: 1, bubbles: 1, cloud: 1, dirt: 1, frost: 0.6, wet: 1, size: 2.2, depth: 1, lamp: 0, mist: 0.004, ...o.look }, o.sun[0], o.sun[1], o.sun[2] ?? 1); view.setQuality(o.quality);
  view.uniforms.uCaveTime.value = 3;
  renderer.setSize(o.w, o.h, false); renderer.toneMappingExposure = o.exposure ?? 1;
  renderer.toneMapping = ({ aces: THREE.ACESFilmicToneMapping, agx: THREE.AgXToneMapping, neutral: THREE.NeutralToneMapping } as any)[o.tone ?? 'aces'];
  const camera = new THREE.PerspectiveCamera(o.fov, o.w / o.h, 0.05, 900);
  camera.position.set(...(o.eye as [number, number, number])); const target = new THREE.Vector3(...(o.at as [number, number, number]));
  if (o.confine) view.confine(camera.position, target);
  camera.lookAt(target); camera.updateMatrixWorld(); view.flare(camera);
  const t = performance.now();
  const post = o.post as any;
  if (post) chain.render(renderer, scene, { camera, sun: view.sunDirection, light: new THREE.Color(...(o.shaftColor ?? [1, 0.7, 0.4])), distance: 8 }, post, planPost(post, true));
  else renderer.render(scene, camera);
  const url = renderer.domElement.toDataURL('image/png');
  return { url, made, frame: performance.now() - t, tris: renderer.info.render.triangles, at: camera.position.toArray() };
};
w.ready = true;
