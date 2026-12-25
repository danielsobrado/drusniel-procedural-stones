import { MATERIAL_CONFIG } from '../config/materialConfig';

const { tools, materials } = MATERIAL_CONFIG;

/** Why a tool cannot break a material; undefined where it can. */
export function weakness(tool: string, material: string): string | undefined {
  const { label, tier } = tools[tool];
  return tier < materials[material].tier ? `${label} is too weak for ${materials[material].label.toLowerCase()}.` : undefined;
}

/** The tool in hand if it breaks the material, or the weakest that does. */
export function toolFor(material: string, tool: string): string {
  if (weakness(tool, material) === undefined) {
    return tool;
  }
  const strong = Object.keys(tools).filter((key) => weakness(key, material) === undefined);
  return strong.sort((a, b) => tools[a].tier - tools[b].tier)[0] ?? tool;
}
