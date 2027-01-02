import { AdditiveBlending, Color, MeshBasicNodeMaterial, Vector3 } from 'three/webgpu';
import { abs, attribute, cameraProjectionMatrix, cameraWorldMatrix, clamp, cos, dot, float, fract, floor, length, max, min, mix, modelViewMatrix, normalize, positionGeometry, sin, smoothstep, sqrt, uniform, varying, vec2, vec3, vec4, Fn } from 'three/tsl';
import type { ParticleLooks } from '../../../mine/MineParticles';
import type { Float, Vec2, Vec3, Vec4 } from '../rockFace';

const hash = /*@__PURE__*/ Fn(([p]: [Vec2]) => {
  const q = fract(p.xyx.mul(0.1031)).toVar();
  q.addAssign(dot(q, q.yzx.add(33.33)));
  return fract(q.x.add(q.y).mul(q.z));
}).setLayout({ name: 'puffHash', type: 'float', inputs: [{ name: 'p', type: 'vec2' }] });

const noise = /*@__PURE__*/ Fn(([p]: [Vec2]) => {
  const cell = floor(p).toVar();
  const f = fract(p).toVar();
  const u = f.mul(f).mul(float(3).sub(f.mul(2))).toVar();
  return mix(mix(hash(cell), hash(cell.add(vec2(1, 0))), u.x), mix(hash(cell.add(vec2(0, 1))), hash(cell.add(vec2(1, 1))), u.x), u.y);
}).setLayout({ name: 'puffNoise', type: 'float', inputs: [{ name: 'p', type: 'vec2' }] });

/** Dust and sparks of `MineParticles` for the WebGPU renderer: the shaders of particleShaders.ts as nodes. Its group may be moved, but not turned. */
export function createParticleNodeLooks(): ParticleLooks {
  const light = { sunView: new Vector3(0, 1, 0), sun: new Color(), sky: new Color() };
  const [sunView, sun, sky] = [uniform(light.sunView), uniform(light.sun), uniform(light.sky)] as unknown as [Vec3, Vec3, Vec3];
  const corner = positionGeometry.xy;

  const place = attribute<'vec4'>('puffPlace', 'vec4') as unknown as Vec4;
  const look = attribute<'vec4'>('puffLook', 'vec4') as unknown as Vec4;
  const [c, s] = [cos(look.y), sin(look.y)];
  const turned = vec2(c.mul(corner.x).sub(s.mul(corner.y)), s.mul(corner.x).add(c.mul(corner.y)));
  const puff = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
  puff.name = 'mine-dust';
  puff.positionNode = place.xyz.add(cameraWorldMatrix.mul(vec4(turned.mul(place.w), 0, 0)).xyz);
  const uv = varying(corner).toVar() as unknown as Vec2;
  const side = varying(turned).toVar() as unknown as Vec2;
  const kept = varying(look).toVar() as unknown as Vec4;
  const away = length(uv).toVar();
  const p = uv.mul(1.7).add(kept.z.mul(40)).toVar();
  const cloud = noise(p.add(kept.w.mul(0.4))).mul(0.5).add(noise(p.mul(2.3).sub(kept.w.mul(0.3))).mul(0.3)).add(noise(p.mul(5.1)).mul(0.2)).toVar();
  // The rim frays as the puff thins out.
  const body = smoothstep(0.15, 1, away.add(cloud.sub(0.5).mul(0.9))).oneMinus().toVar();
  const facing = normalize(vec3(side.add(cloud.sub(0.5).mul(0.7)), sqrt(max(0, away.mul(away).oneMinus())).add(0.25)));
  const lit = clamp(dot(facing, sunView).mul(0.5).add(0.5), 0, 1).toVar();
  puff.colorNode = varying(attribute<'vec3'>('puffColor', 'vec3')).mul(sky.mul(cloud.mul(0.35).add(0.65)).add(sun.mul(lit).mul(lit)));
  puff.opacityNode = body.mul(smoothstep(0.12, 0.62, cloud.add(body.mul(0.35)))).mul(kept.x);

  const head = attribute<'vec4'>('sparkHead', 'vec4') as unknown as Vec4;
  const spark = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending, toneMapped: false, fog: false });
  spark.name = 'mine-sparks';
  const [front, back] = [modelViewMatrix.mul(vec4(head.xyz, 1)), modelViewMatrix.mul(vec4(attribute<'vec3'>('sparkTail', 'vec3'), 1))];
  const along = front.xy.sub(back.xy);
  const way = along.div(max(length(along), 1e-4));
  const wide = max(1, abs(front.z).mul(0.55)).mul(0.0011) as unknown as Float;
  const eye = mix(back, front, corner.x.mul(0.5).add(0.5));
  spark.vertexNode = cameraProjectionMatrix.mul(vec4(eye.xy.add(vec2(way.y.negate(), way.x).mul(corner.y).mul(wide)).add(way.mul(corner.x).mul(wide)), eye.z, 1));
  const spot = varying(corner);
  const heat = varying(head.w);
  const glow = spot.y.mul(spot.y).oneMinus().mul(spot.x.mul(0.375).add(0.625));
  spark.colorNode = mix(vec3(1, 0.25, 0.03), vec3(1, 0.85, 0.55), heat).mul(glow).mul(min(1, heat.mul(2.5))).mul(2.2);
  return { puff, spark, light };
}
