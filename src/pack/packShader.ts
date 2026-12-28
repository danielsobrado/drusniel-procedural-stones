import type { StoneMaterial } from '../world/stones/StoneGrowthShader';
import { fromShare } from './packFormat';

/** Attributes that a pack keeps in fewer numbers than the stone shader reads. */
const KEPT = /attribute (?:float|vec2|vec3) (?:stoneWet|stoneWeathering|stoneBedding|stoneMoss|stoneLichen|stoneGrowthSeed|stoneGrowthPosition|stoneMossColor|stoneLichenColor|stoneOcclusion|stoneEdge);\n/g;

/** Two axes of the body as the camera sees them. Meshes of a pack are scaled, which the usual normal matrix undoes. */
const TURN = `flat varying vec3 vStoneRight;
flat varying vec3 vStoneUpright;
`;

const TILTED = 'normalMatrix * stoneTilt';
const TURNED = '(vStoneRight * stoneTilt.x + vStoneUpright * stoneTilt.y + cross(vStoneRight, vStoneUpright) * stoneTilt.z)';

const UNPACK = `
attribute vec4 stoneSurface;
attribute vec2 stoneCover;
attribute vec4 stoneGrowth;
attribute vec3 stoneMossTint;
attribute vec3 stoneLichenTint;
attribute vec3 stoneOrigin;
attribute float stoneBluff;
#define stoneWeathering stoneSurface.x
#define stoneWet stoneSurface.y
#define stoneLichen stoneSurface.z
#define stoneEdge vec2(stoneSurface.w, stoneBluff)
#define stoneMoss ${fromShare('moss', 'stoneCover.x')}
#define stoneBedding ${fromShare('bedding', 'stoneCover.y')}
#define stoneGrowthPosition ${fromShare('growth', 'stoneGrowth.xyz')}
#define stoneGrowthSeed stoneGrowth.w
#define stoneOcclusion color.a
#define stoneMossColor stoneMossTint
#define stoneLichenColor stoneLichenTint
#ifdef USE_INSTANCING
  #define stoneModel (modelMatrix * instanceMatrix)
#else
  #define stoneModel modelMatrix
#endif
${TURN}`;

/** Have the vertex stage of the stone shader read packs, alone or in many copies. */
export function unpackVertexShader(source: string): string {
  return source
    .replace(KEPT, '')
    .replace(/\bmodelMatrix\b/g, 'stoneModel')
    // Places in a pack count from a corner of the mesh, in shares of its size.
    .replace('transformed * length(stoneModel[0].xyz)', '(transformed + stoneOrigin) * length(stoneModel[0].xyz)')
    .replace('uStoneSnowAmount * uStoneSnowThickness;', 'uStoneSnowAmount * uStoneSnowThickness / length(stoneModel[0].xyz);')
    .replace('#include <begin_vertex>', `#include <begin_vertex>
vStoneRight = normalize((viewMatrix * stoneModel[0]).xyz);
vStoneUpright = normalize((viewMatrix * stoneModel[1]).xyz);`)
    .replace('#include <common>', `#include <common>${UNPACK}`);
}

/** Lean normals by the turn of each copy. */
export function unpackFragmentShader(source: string): string {
  return source.replace(TILTED, TURNED).replace('#include <common>', `#include <common>\n${TURN}`);
}

/** Make a stone material read the attributes of a pack. */
export function readPacked(material: StoneMaterial): void {
  const { onBeforeCompile, customProgramCacheKey } = material;
  material.onBeforeCompile = (shader, renderer) => {
    onBeforeCompile.call(material, shader, renderer);
    shader.vertexShader = unpackVertexShader(shader.vertexShader);
    shader.fragmentShader = unpackFragmentShader(shader.fragmentShader);
  };
  material.customProgramCacheKey = () => `packed:${customProgramCacheKey.call(material)}`;
}
