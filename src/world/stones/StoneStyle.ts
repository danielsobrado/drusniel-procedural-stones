export const STONE_STYLES = [
  'realistic',
  'stylised',
  'painted',
  'toon',
  'lowpoly',
  'clay'
] as const;

export type StoneStyle = (typeof STONE_STYLES)[number];

/** Styles lit by the sky through roughness instead of the stylised terms. */
export function isPhysicalStyle(style: StoneStyle): boolean {
  return style === 'realistic' || style === 'clay';
}
