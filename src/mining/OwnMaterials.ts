import {
  GROWTH_KINDS,
  MATERIAL_CONFIG,
  MINERAL_HABITS,
  PATTERN_KINDS,
  TEXTURE_MAPS,
  TEXTURED_PARTS,
  type MaterialLook,
  type MaterialPattern,
  type OutcropHabit,
  type OwnMaterial,
  type PartTextures,
  type RockMaterial,
  type TexturedPart,
  type VeinHabit
} from '../config/materialConfig';

export const OWN_MATERIAL_FORMAT = 'drusniel-rock-material';

/** Changes to a material that another one is made from; `null` takes an optional part away. */
export interface MaterialOverrides extends Partial<Omit<RockMaterial, 'look' | 'vein' | 'grows' | 'host' | 'textures'>> {
  /** Material to start from, granite unless given. */
  readonly from?: string | RockMaterial;
  readonly host?: string | null;
  readonly vein?: Partial<VeinHabit> | null;
  readonly look?: Partial<Omit<MaterialLook, 'pattern'>> & { readonly pattern?: Partial<MaterialPattern> | null };
  readonly grows?: Partial<OutcropHabit> | null;
  readonly textures?: Readonly<Partial<Record<TexturedPart, Partial<PartTextures> | null>>> | null;
}

type Fields = Record<string, unknown>;
type Section = keyof typeof MATERIAL_CONFIG.ranges;

const KEY = /^[A-Za-z][\w-]{0,63}$/;
const COLOR = /^#[0-9a-f]{6}$/i;
const LABEL_LENGTH = 60;
const PATH_LENGTH = 2048;
const { ranges, styles, groups, materials } = MATERIAL_CONFIG;

const isFields = (value: unknown): value is Fields => typeof value === 'object' && value !== null && !Array.isArray(value);
const shown = (value: unknown): string => (value === undefined ? 'nothing' : JSON.stringify(value) ?? String(value)).slice(0, 60);
const defaultsOf = (section: Section): Record<string, number> =>
  Object.fromEntries(Object.entries(ranges[section]).map(([name, { default: usual }]) => [name, usual]));

const PLAIN_PATTERN: MaterialPattern = { kind: 'beds', color: '#5a5148', ...defaultsOf('pattern') } as unknown as MaterialPattern;
const PLAIN_GROWTH: OutcropHabit = { kind: 'crystals', ...defaultsOf('grows') } as unknown as OutcropHabit;
const PLAIN_VEIN = defaultsOf('vein') as unknown as VeinHabit;
export const PLAIN_TEXTURES: PartTextures = { maps: {}, flipNormal: false, tint: '#ffffff', ...defaultsOf('textures') } as unknown as PartTextures;

/** Reads fields one by one and remembers everything that is wrong with them. */
class Reader {
  public readonly problems: string[] = [];

  public fail(path: string, wanted: string, value: unknown): void {
    this.problems.push(`${path} must be ${wanted}, not ${shown(value)}`);
  }

  public fields(value: unknown, path: string): Fields {
    if (isFields(value)) {
      return value;
    }
    this.fail(path, 'an object', value);
    return {};
  }

  public number(value: unknown, section: Section, name: string, path: string): number {
    const { min, max, default: usual } = ranges[section][name];
    if (typeof value === 'number' && value >= min && value <= max) {
      return value;
    }
    this.fail(path, `a number from ${min} to ${max}`, value);
    return usual;
  }

  public numbers(source: Fields, section: Section, path: string, names = Object.keys(ranges[section])): Record<string, number> {
    return Object.fromEntries(names.map((name) => [name, this.number(source[name], section, name, `${path}${name}`)]));
  }

  public one<T extends string>(value: unknown, options: readonly T[], path: string): T {
    if (options.includes(value as T)) {
      return value as T;
    }
    this.fail(path, `one of ${options.join(', ')}`, value);
    return options[0];
  }

  public color(value: unknown, path: string): string {
    if (typeof value === 'string' && COLOR.test(value)) {
      return value;
    }
    this.fail(path, 'a colour such as "#a08060"', value);
    return '#808080';
  }

  public pair(value: unknown, section: Section, names: readonly [string, string], path: string): readonly [number, number] {
    if (!Array.isArray(value) || value.length !== 2) {
      this.fail(path, 'two numbers', value);
      return [ranges[section][names[0]].default, ranges[section][names[1]].default];
    }
    return [this.number(value[0], section, names[0], `${path}[0]`), this.number(value[1], section, names[1], `${path}[1]`)];
  }
}

function readTextures(read: Reader, raw: unknown): RockMaterial['textures'] {
  const parts = Object.entries(read.fields(raw, 'textures')).flatMap(([part, value]): [string, PartTextures][] => {
    const path = `textures.${read.one(part, TEXTURED_PARTS, 'a part in textures')}`;
    const source = read.fields(value, path);
    const maps = Object.entries(read.fields(source.maps, `${path}.maps`)).filter(([map, image]) => {
      read.one(map, TEXTURE_MAPS, `a map in ${path}.maps`);
      const fits = typeof image === 'string' && image.length > 0 && image.length <= PATH_LENGTH;
      if (!fits) {
        read.fail(`${path}.maps.${map}`, 'the name, path or URL of an image', image);
      }
      return fits;
    });
    if (maps.length === 0) {
      return [];
    }
    const settings = {
      maps: Object.fromEntries(maps),
      flipNormal: source.flipNormal === true,
      tint: read.color(source.tint, `${path}.tint`),
      ...read.numbers(source, 'textures', `${path}.`)
    };
    return [[part, settings as unknown as PartTextures]];
  });
  return parts.length === 0 ? undefined : Object.fromEntries(parts);
}

function readLook(read: Reader, raw: unknown): MaterialLook {
  const source = read.fields(raw, 'look');
  if (!Array.isArray(source.fresh) || source.fresh.length !== 3) {
    read.fail('look.fresh', 'three colours: body, second mineral, dark mineral', source.fresh);
  }
  const fresh = [0, 1, 2].map((index) => (Array.isArray(source.fresh) ? read.color(source.fresh[index], `look.fresh[${index}]`) : '#808080'));
  const names = Object.keys(ranges.look).filter((name) => !['second', 'dark', 'chips'].includes(name));
  const chips = source.chips === undefined ? 1 : read.number(source.chips, 'look', 'chips', 'look.chips');
  const pattern = source.pattern === undefined || source.pattern === null ? undefined : read.fields(source.pattern, 'look.pattern');
  return {
    fresh,
    mix: read.pair(source.mix, 'look', ['second', 'dark'], 'look.mix'),
    skin: read.color(source.skin, 'look.skin'),
    habit: read.one(source.habit, MINERAL_HABITS, 'look.habit'),
    ...read.numbers(source, 'look', 'look.', names),
    ...(chips < 1 && { chips }),
    ...(pattern && {
      pattern: {
        kind: read.one(pattern.kind, PATTERN_KINDS, 'look.pattern.kind'),
        color: read.color(pattern.color, 'look.pattern.color'),
        ...read.numbers(pattern, 'pattern', 'look.pattern.')
      }
    })
  } as unknown as MaterialLook;
}

/** Check a material of the host's own, from JSON or code; throws with everything that is wrong with it. */
export function checkMaterial(raw: unknown): OwnMaterial {
  const read = new Reader();
  const source = read.fields(raw, 'A material');
  const { key, label, host } = source;
  if (typeof key !== 'string' || !KEY.test(key)) {
    read.fail('key', 'a word of letters, digits, "_" and "-" that starts with a letter', key);
  } else if (Object.keys(materials).includes(key)) {
    read.problems.push(`key "${key}" belongs to a built-in material`);
  }
  if (typeof label !== 'string' || label.trim() === '' || label.length > LABEL_LENGTH) {
    read.fail('label', `a name of 1 to ${LABEL_LENGTH} characters`, label);
  }
  const hosts = Object.keys(materials).filter((name) => materials[name].host === undefined);
  const bears = host !== undefined && host !== null;
  if (bears && !hosts.includes(host as string)) {
    read.fail('host', `a built-in rock without a host of its own, one of ${hosts.join(', ')}`, host);
  }
  const vein = source.vein === undefined || source.vein === null ? undefined : read.fields(source.vein, 'vein');
  if (bears !== (vein !== undefined)) {
    read.problems.push(bears ? 'a material in a host needs a vein' : 'a vein needs a host to run through');
  }
  const grows = source.grows === undefined || source.grows === null ? undefined : read.fields(source.grows, 'grows');
  const pieces = read.pair(source.pieces, 'break', ['fewest', 'most'], 'pieces');
  if (pieces[0] > pieces[1]) {
    read.problems.push('pieces must have the fewest first and the most second');
  }
  const textures = source.textures === undefined || source.textures === null ? undefined : readTextures(read, source.textures);
  const names = Object.keys(ranges.break).filter((name) => name !== 'fewest' && name !== 'most');
  const material = {
    key,
    ...(typeof source.origin === 'string' && Object.keys(materials).includes(source.origin) && { origin: source.origin }),
    label,
    group: read.one(source.group, Object.keys(groups), 'group'),
    ...(bears && { host }),
    breaks: read.one(source.breaks, Object.keys(styles), 'breaks'),
    pieces,
    ...read.numbers(source, 'break', '', names),
    ...(vein && { vein: read.numbers(vein, 'vein', 'vein.') }),
    look: readLook(read, source.look),
    ...(grows && { grows: { kind: read.one(grows.kind, GROWTH_KINDS, 'grows.kind'), ...read.numbers(grows, 'grows', 'grows.') } }),
    ...(textures && { textures })
  };
  if (read.problems.length > 0) {
    throw new TypeError(`Rock material ${shown(key)}: ${read.problems.join('; ')}.`);
  }
  return material as unknown as OwnMaterial;
}

function materialToStartFrom(from: string | RockMaterial): RockMaterial {
  if (typeof from !== 'string') {
    return from;
  }
  if (!Object.hasOwn(materials, from)) {
    throw new RangeError(`There is no rock material "${from}" to start from. Use one of: ${Object.keys(materials).join(', ')}.`);
  }
  return materials[from];
}

/** `null` drops a part, nothing keeps it, and fields are laid over it or over what is usual. */
function overlay<T extends object>(base: T | undefined, change: Partial<T> | null | undefined, usual: T): T | undefined {
  return change === null ? undefined : change === undefined ? base : { ...usual, ...base, ...change };
}

/**
 * Make a material of your own from another. It is plain data: hand it to a recipe as
 * `material: { own }`, or to `registerMaterial` to break solids of it by key.
 */
export function defineMaterial(key: string, { from = 'granite', look = {}, vein, grows, textures, ...rest }: MaterialOverrides = {}): OwnMaterial {
  const base = materialToStartFrom(from);
  const { pattern, ...tones } = look;
  const parts =
    textures === null
      ? []
      : TEXTURED_PARTS.map((part) => [part, overlay(base.textures?.[part], textures?.[part], PLAIN_TEXTURES)] as const).filter(([, value]) => value !== undefined);
  return checkMaterial({
    origin: from,
    ...base,
    label: key,
    ...rest,
    key,
    // Rock without a host has nothing for veins to run through.
    vein: rest.host === null ? undefined : overlay(base.vein, vein ?? (rest.host !== undefined && base.vein === undefined ? {} : vein), PLAIN_VEIN),
    grows: overlay(base.grows, grows, PLAIN_GROWTH),
    look: { ...base.look, ...tones, pattern: overlay(base.look.pattern, pattern, PLAIN_PATTERN) },
    textures: parts.length === 0 ? undefined : Object.fromEntries(parts)
  });
}

/** A material as the content of a `*.material.json` file; images are embedded by whoever has them. */
export function materialToJson(material: OwnMaterial, images?: Readonly<Record<string, string>>): object {
  return { format: OWN_MATERIAL_FORMAT, version: 1, material, ...(images && Object.keys(images).length > 0 && { images }) };
}

/** Read such a file, or a bare material. */
export function materialFromJson(raw: unknown): { readonly material: OwnMaterial; readonly images: Readonly<Record<string, string>> } {
  const source = isFields(raw) ? raw : {};
  if (source.format === undefined && source.material === undefined) {
    return { material: checkMaterial(raw), images: {} };
  }
  if (source.format !== OWN_MATERIAL_FORMAT || source.version !== 1) {
    throw new TypeError(`Not a rock material: format ${shown(source.format)}, version ${shown(source.version)}.`);
  }
  const images = isFields(source.images) ? source.images : {};
  return {
    material: checkMaterial(source.material),
    images: Object.fromEntries(Object.entries(images).filter((entry): entry is [string, string] => typeof entry[1] === 'string'))
  };
}

/** Names of all images a material asks for. */
export function imagesOf({ textures = {} }: Pick<RockMaterial, 'textures'>): string[] {
  return [...new Set(Object.values(textures).flatMap((part) => Object.values(part?.maps ?? {})))];
}
