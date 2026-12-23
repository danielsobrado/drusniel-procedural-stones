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

/**
 * Shared by reference with every material: away colour and density, sunward
 * colour and falloff, sun direction and start, glow.
 */
const values = new Float32Array(16);

export const AIR_UNIFORMS = { labAir: { value: values } } as const;

export const AIR_COMMON = `
uniform vec4 labAir[4];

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
`;

const PLAIN_FOG = 'gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );';

const AIR_FOG = `
if (labAir[0].w > 0.0) {
  float airSpan = length(vAirRay);
  float airHaze = 1.0 - (1.0 - fogFactor) * (1.0 - airShare(vAirRay, airSpan));
  gl_FragColor.rgb = mix(gl_FragColor.rgb, airColor(vAirRay / airSpan), airHaze);
} else {
  ${PLAIN_FOG}
}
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
