import type * as THREE from 'three';
import { AIR_COMMON, AIR_UNIFORMS } from '../engine/Air';

/** Uniforms that the Lab adds to the splat renderer: its haze, and how far splats come forward. */
export function labUniforms() {
  return {
    ...AIR_UNIFORMS,
    labFogColor: { value: [1, 1, 1] },
    labFogRange: { value: [1e8, 2e8] },
    labPull: { value: 0 }
  };
}

export type LabUniforms = ReturnType<typeof labUniforms>;

function replaced(source: string, from: string, to: string): string {
  if (!source.includes(from)) {
    throw new Error('The splat renderer has changed; its shader cannot be taught the haze of the Lab.');
  }
  return source.replace(from, to);
}

const AIR_VERTEX = `
    vAirRay = viewCenter * mat3(viewMatrix);
    // Come forward without moving on screen, clear of the surface that the splats stand for.
    vec3 pulled = viewCenter * max(0.02, 1.0 - labPull / length(viewCenter));
    vec4 pulledClip = projectionMatrix * vec4(pulled, 1.0);
    gl_Position.z = max(-0.9999, pulledClip.z / pulledClip.w) * gl_Position.w;`;

const AIR_FRAGMENT = `
    float airSpan = length(vAirRay);
    float airFog = smoothstep(labFogRange.x, labFogRange.y, airSpan);
    if (labAir[0].w + labAir[4].x > 0.0) {
        float airHaze = 1.0 - (1.0 - airFog) * (1.0 - airShare(vAirRay, airSpan)) *
            (1.0 - veilShare(cameraPosition.y + vAirRay.y, airSpan));
        rgba.rgb = mix(rgba.rgb, airColor(vAirRay / airSpan), airHaze);
    } else {
        rgba.rgb = mix(rgba.rgb, labFogColor, airFog);
    }`;

/** Teach the splat renderer the Lab's haze, which works on colours as shown on screen, as splats do. */
export function addAir(material: THREE.ShaderMaterial): void {
  material.vertexShader = replaced(
    replaced(material.vertexShader, 'uniform float focalAdjustment;', 'uniform float focalAdjustment;\nuniform float labPull;\nflat out vec3 vAirRay;'),
    'gl_Position = vec4(ndc.xy * clipCenter.w, clipCenter.zw);',
    `gl_Position = vec4(ndc.xy * clipCenter.w, clipCenter.zw);${AIR_VERTEX}`
  );
  material.fragmentShader = replaced(
    replaced(material.fragmentShader, 'out vec4 fragColor;', `out vec4 fragColor;\nflat in vec3 vAirRay;\nuniform vec3 labFogColor;\nuniform vec2 labFogRange;\n${AIR_COMMON}`),
    'if (encodeLinear) {',
    `${AIR_FRAGMENT}\n    if (encodeLinear) {`
  );
  material.needsUpdate = true;
}
