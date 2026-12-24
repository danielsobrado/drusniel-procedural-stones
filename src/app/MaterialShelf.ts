import { MATERIAL_CONFIG, TEXTURE_MAPS, type OwnMaterial, type PartTextures, type RockMaterial, type TexturedPart, type TextureMap } from '../config/materialConfig';
import { INTERFACE_CONFIG } from '../config/interfaceConfig';
import { materialOf, normalizeMaterial } from '../mining/MaterialSettings';
import { defineMaterial, PLAIN_TEXTURES } from '../mining/OwnMaterials';
import type { ProjectState } from './ProjectState';

const PLAIN = 'granite';

/** A label that no other material of the project has. */
function freeLabel({ materials }: ProjectState, wanted: string): string {
  const taken = new Set([...materials, ...Object.values(MATERIAL_CONFIG.materials)].map(({ label }) => label));
  let label = wanted;
  for (let count = 2; taken.has(label); count += 1) {
    label = `${wanted} ${count}`;
  }
  return label;
}

function freeKey({ materials }: ProjectState): string {
  let count = materials.length + 1;
  while (materials.some(({ key }) => key === `own-${count}`)) {
    count += 1;
  }
  return `own-${count}`;
}

/** Put a material on the list, under a key of its own if that is taken, and use it. */
export function addMaterial(draft: ProjectState, material: OwnMaterial): void {
  if (draft.materials.length >= INTERFACE_CONFIG.limits.ownMaterials) {
    throw new Error(`A project holds up to ${INTERFACE_CONFIG.limits.ownMaterials} materials of its own. Delete one first.`);
  }
  const taken = draft.materials.some(({ key }) => key === material.key);
  const added = { ...material, key: taken ? freeKey(draft) : material.key, label: freeLabel(draft, material.label) };
  draft.materials.push(added);
  draft.material = normalizeMaterial({ ...draft.material, key: added.key, own: added });
}

/** Copy the material in use, or granite, to one that can be changed. */
export function copyMaterial(draft: ProjectState, label?: string): void {
  const from = draft.material === null ? MATERIAL_CONFIG.materials[PLAIN] : materialOf(draft.material);
  const origin = draft.material?.own?.origin ?? draft.material?.key ?? PLAIN;
  addMaterial(draft, { ...defineMaterial(freeKey(draft), { from, label: label ?? `My ${from.label.toLowerCase()}` }), origin });
}

export function deleteMaterial(draft: ProjectState): void {
  const { material } = draft;
  if (material?.own !== undefined) {
    draft.materials = draft.materials.filter(({ key }) => key !== material.key);
    draft.material = normalizeMaterial({ ...material, own: undefined, key: material.own.origin ?? PLAIN });
  }
}

/** Built-in material that an own one started from. */
export function originOf({ own }: { readonly own?: OwnMaterial }): RockMaterial {
  return MATERIAL_CONFIG.materials[own?.origin ?? PLAIN];
}

/** Bring everything but its name back to the built-in material it started from. */
export function restoreMaterial(draft: ProjectState): void {
  const own = draft.material?.own;
  if (own !== undefined) {
    replaceMaterial(draft, { ...originOf({ own }), key: own.key, origin: own.origin, label: own.label });
  }
}

function replaceMaterial(draft: ProjectState, material: OwnMaterial): void {
  draft.materials = draft.materials.map((other) => (other.key === material.key ? material : other));
  if (draft.material !== null) {
    draft.material.own = material;
  }
}

/** Change the material in use. A built-in one stays as it is: the change goes to a copy, which takes its place. */
export function editMaterial(draft: ProjectState, change: (material: RockMaterial) => RockMaterial): void {
  if (draft.material?.own === undefined) {
    copyMaterial(draft);
  }
  const own = draft.material?.own;
  if (own !== undefined) {
    replaceMaterial(draft, { ...change(own), key: own.key, origin: own.origin });
  }
}

export function editTextures(draft: ProjectState, part: TexturedPart, change: (textures: PartTextures) => PartTextures): void {
  editMaterial(draft, (material) => {
    const worn = change(material.textures?.[part] ?? PLAIN_TEXTURES);
    const { [part]: _, ...others } = material.textures ?? {};
    const textures = Object.keys(worn.maps).length === 0 ? others : { ...others, [part]: worn };
    return { ...material, textures: Object.keys(textures).length === 0 ? undefined : textures };
  });
}

/** Endings that image makers give the maps of a set, most telling first. */
const ENDINGS: Readonly<Record<TextureMap, RegExp>> = {
  arm: /^(arm|orm|ao?rm|packed|mask)$/,
  normal: /^(n|nrm|nor|norm|normal|normals|normalmap|normalgl|normaldx|norgl|nordx)$/,
  roughness: /^(r|rgh|rough|roughness)$/,
  metalness: /^(m|met|metal|metallic|metalness)$/,
  occlusion: /^(ao|occ|occlusion|ambientocclusion)$/,
  height: /^(h|height|disp|displacement|bump|depth)$/,
  glow: /^(e|emit|emission|emissive|glow)$/,
  color: /^(d|c|col|color|colour|albedo|alb|diff|diffuse|base|basecolor|basecolour)$/
};

/** Names that spell out all three packed maps. */
const PACKED = /(ao|occlusion)rough(ness)?metal/;

export interface MapGuess {
  readonly map: TextureMap;
  /** The name says that a normal map was made for DirectX. */
  readonly flipNormal: boolean;
}

/** Tell from a file's name which map it is; what says nothing is taken for colour. */
export function guessMap(filename: string): MapGuess {
  const words = filename
    .replace(/\.[^.]+$/, '')
    .replace(/([a-z])([A-Z])/g, '$1_$2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  const pairs = words.map((word, index) => word + (words[index + 1] ?? ''));
  const flipNormal = [...words, ...pairs].some((word) => /^(dx|directx|normaldx|nordx)$/.test(word));
  if (PACKED.test(words.join(''))) {
    return { map: 'arm', flipNormal: false };
  }
  for (let index = words.length - 1; index >= 0; index -= 1) {
    for (const word of [pairs[index], words[index]]) {
      const map = TEXTURE_MAPS.find((name) => ENDINGS[name].test(word));
      // A single letter is an ending only at the end of a longer name.
      if (map !== undefined && (word.length > 1 || (index > 0 && index === words.length - 1))) {
        return { map, flipNormal: map === 'normal' && flipNormal };
      }
    }
  }
  return { map: 'color', flipNormal: false };
}
