import * as THREE from 'three';

/** Haze that thickens with distance and towards the ground. Colours are as shown on screen. */
export interface AirSettings {
  /** Towards the sun and away from it. */
  readonly sunward: THREE.ColorRepresentation;
  readonly away: THREE.ColorRepresentation;
  /** Share of the sun's colour in the haze in front of it. */
  readonly glow: number;
  /** Optical depth per metre at ground level; 0 leaves only the plain fog. */
  readonly density: number;
  /** How fast the haze thins with height, per metre. */
  readonly falloff: number;
  /** Clear distance before the haze begins, in metres. */
  readonly start: number;
  readonly sun: THREE.Vector3;
}

/** Dusty light between and on the rocks. Zero amounts leave the picture as it is. */
export interface DustSettings {
  /** Most light the dust between the rocks takes away, and where it begins, in metres. */
  readonly veil: number;
  readonly veilStart: number;
  /** Share of the veil that settles near the ground. */
  readonly veilGround: number;
  /** Radius of the scene in metres, over which all of this plays out. */
  readonly reach: number;
  /** Light on edges between the viewer and the sun. */
  readonly rim: number;
  /** Sunlight scattered into the shadows. */
  readonly scatter: number;
  /** Light thrown back by the sunlit ground, in linear colour. */
  readonly bounce: THREE.Color;
}

/**
 * Shared by reference with every material: away colour and density, sunward
 * colour and falloff, sun direction and start, glow; then the veil's amount,
 * start, thickening per metre and thinning with height; rim and scatter; the
 * ground's light and how fast it fades with height.
 */
const values = new Float32Array(28);

export const AIR_UNIFORMS = { labAir: { value: values } } as const;

export const AIR_COMMON = `
uniform vec4 labAir[7];

vec3 airColor(vec3 direction) {
  float facing = max(dot(direction, labAir[2].xyz), 0.0);
  float wide = facing * facing;
  float narrow = wide * wide;
  return mix(labAir[0].rgb, labAir[1].rgb, (0.5 * wide + 0.5 * narrow * narrow) * labAir[3].x);
}

/** Share of a ray's light replaced by haze, for a ray starting at the camera. */
float airShare(vec3 ray, float span) {
  float fall = max(labAir[1].w * ray.y, -12.0);
  float mean = abs(fall) > 1e-3 ? (1.0 - exp(-fall)) / fall : 1.0;
  float ground = exp(-labAir[1].w * max(cameraPosition.y, 0.0));
  return 1.0 - exp(-labAir[0].w * ground * mean * max(span - labAir[2].w, 0.0));
}

/** Share taken by the dust between the rocks, which never closes completely. */
float veilShare(float height, float span) {
  float gathered = mix(1.0, exp(-labAir[4].w * max(height, 0.0)), step(1e-6, labAir[4].w));
  return labAir[4].x * gathered * (1.0 - exp(-labAir[4].z * max(span - labAir[4].y, 0.0)));
}
`;

const PLAIN_FOG = 'gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );';

const AIR_FOG = `
if (labAir[0].w + labAir[4].x > 0.0) {
  float airSpan = length(vAirRay);
  float airHaze = 1.0 - (1.0 - fogFactor) * (1.0 - airShare(vAirRay, airSpan)) *
    (1.0 - veilShare(cameraPosition.y + vAirRay.y, airSpan));
  gl_FragColor.rgb = mix(gl_FragColor.rgb, airColor(vAirRay / airSpan), airHaze);
} else {
  ${PLAIN_FOG}
}
`;

/** Extra light on every lit material: the sun's rim, its scatter and the ground's glow. */
const DUST_LIGHT = `
#if defined(USE_FOG) && NUM_DIR_LIGHTS > 0 && defined(RE_Direct)
if (labAir[5].x + labAir[5].y + labAir[6].w > 0.0) {
  vec3 dustNormal = inverseTransformDirection(geometryNormal, viewMatrix);
  float dustSun = dot(dustNormal, labAir[2].xyz);
  float dustBehind = max(dot(normalize(vAirRay), labAir[2].xyz), 0.0);
  float dustEdge = 1.0 - clamp(dot(geometryNormal, geometryViewDir), 0.0, 1.0);
  // Level ground is all edge from afar.
  dustEdge *= dustEdge * dustEdge * (1.0 - 0.85 * max(dustNormal.y, 0.0));
  vec3 dustPale = mix(material.diffuseColor, vec3(0.5), 0.18);
  reflectedLight.directDiffuse += directLight.color * dustPale * dustEdge *
    smoothstep(-0.15, 0.5, dustSun) * (0.12 + 0.88 * dustBehind) * labAir[5].x;
  float dustWrap = clamp(dustSun * 0.5 + 0.5, 0.0, 1.0);
  reflectedLight.indirectDiffuse += directionalLights[0].color * BRDF_Lambert(material.diffuseColor) *
    (0.12 + 0.28 * dustWrap * dustWrap) * labAir[5].y;
  float dustDown = 0.5 - 0.5 * dustNormal.y;
  reflectedLight.indirectDiffuse += labAir[6].rgb * BRDF_Lambert(material.diffuseColor) *
    dustDown * dustDown * exp(-labAir[6].w * max(cameraPosition.y + vAirRay.y, 0.0));
}
#endif
`;

function insideGuard(chunk: string, code: string): string {
  const end = chunk.lastIndexOf('#endif');
  return `${chunk.slice(0, end)}${code}\n${chunk.slice(end)}`;
}

let installed = false;

/** Teach three's fog about the air, for every built-in material at once. */
export function installAir(): void {
  if (installed) {
    return;
  }
  installed = true;
  const chunks = THREE.ShaderChunk;
  if (!chunks.fog_fragment.includes(PLAIN_FOG)) {
    throw new Error('The fog chunk of this version of three.js is not the expected one.');
  }
  chunks.fog_pars_vertex = insideGuard(chunks.fog_pars_vertex, 'varying vec3 vAirRay;');
  chunks.fog_vertex = insideGuard(chunks.fog_vertex, 'vAirRay = mvPosition.xyz * mat3(viewMatrix);');
  chunks.fog_pars_fragment = insideGuard(
    chunks.fog_pars_fragment,
    `varying vec3 vAirRay;\n${AIR_COMMON}`
  );
  chunks.fog_fragment = chunks.fog_fragment.replace(PLAIN_FOG, AIR_FOG);
  chunks.lights_fragment_end += DUST_LIGHT;
  for (const { uniforms } of Object.values(THREE.ShaderLib)) {
    if ('fogColor' in uniforms) {
      Object.assign(uniforms, AIR_UNIFORMS);
    }
  }
}

function writeScreenColor(value: THREE.ColorRepresentation, offset: number): void {
  const { r, g, b } = new THREE.Color(value).getRGB(new THREE.Color(), THREE.SRGBColorSpace);
  values.set([r, g, b], offset);
}

export function setAir({ sunward, away, glow, density, falloff, start, sun }: AirSettings): void {
  writeScreenColor(away, 0);
  values[3] = density;
  writeScreenColor(sunward, 4);
  values[7] = falloff;
  sun.clone().normalize().toArray(values, 8);
  values[11] = start;
  values[12] = glow;
}

/** The veil thickens to two thirds over this share of the scene's radius. */
const VEIL_SPAN = 0.9;
/** How steeply dust settles and the ground's light fades, over one scene radius. */
const VEIL_FALLOFF = 5;
const BOUNCE_FALLOFF = 1.4;

export function setDust({
  veil, veilStart, veilGround, reach, rim, scatter, bounce
}: DustSettings): void {
  values.set([veil, veilStart, 1 / (VEIL_SPAN * reach), (veilGround ** 2 * VEIL_FALLOFF) / reach], 16);
  values.set([rim, scatter], 20);
  const lit = bounce.r + bounce.g + bounce.b > 0;
  values.set([bounce.r, bounce.g, bounce.b, lit ? BOUNCE_FALLOFF / reach : 0], 24);
}
