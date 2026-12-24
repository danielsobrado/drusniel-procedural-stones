import type { ProjectState } from '../app/ProjectState';
import { hostOf } from '../mining/MaterialSettings';
import { imagesOf } from '../mining/OwnMaterials';
import { MATERIAL_CONFIG, TEXTURE_MAPS, type PartTextures, type RockMaterial, type TextureMap } from '../config/materialConfig';
import { MATERIAL_IMAGES } from '../stones/MaterialImages';
import { escapeHtml } from '../utils/html';
import { icon } from './icons';

const { groups, materials, labels } = MATERIAL_CONFIG;

/** Value of the tile for rock without a material. */
export const PLAIN_ROCK = '';
const ALL = 'all';
const OWN = 'own';

/** What the shelf shows, kept while the panel around it is rebuilt. */
const shelf = { search: '', group: '' };

function tile(id: string, label: string, meta: string, colour?: string, pictured = true): string {
  const picture = id === PLAIN_ROCK || !pictured ? '' : `<img src="./thumbnails/material-${id}.webp" alt="" loading="lazy" decoding="async">`;
  return `
    <button class="tile piece-tile" type="button" role="radio" data-option="${escapeHtml(id)}" aria-label="${escapeHtml(`${label}, ${meta}`)}">
      <span class="tile-picture"${colour === undefined ? '' : ` style="background:${colour}"`}>${icon('shape')}${picture}<i class="tile-check">${icon('check')}</i></span>
      <span class="tile-label">${escapeHtml(label)}</span>
      <span class="tile-meta">${escapeHtml(meta)}</span>
    </button>`;
}

function materialTile(key: string, material: RockMaterial, own = false): string {
  const host = hostOf(material);
  const [body, second, dark] = material.look.fresh;
  const wash = own ? `linear-gradient(135deg, ${body} 45%, ${second} 45% 75%, ${dark} 75%)` : `linear-gradient(135deg, ${body}, ${second})`;
  const [image] = own ? imagesOf(material).map((name) => MATERIAL_IMAGES.address(name)).filter(Boolean) : [];
  return tile(key, material.label, host === material ? 'whole rock' : `in ${host.label.toLowerCase()}`, image === undefined ? wash : `center/cover url(${image})`, !own);
}

/** The shelf of materials; `syncMaterialField` fills it. */
export function materialField(id: string, label: string): string {
  return `
    <div class="piece-field material-field" data-field="${id}">
      <label class="search-field">${icon('search')}<input type="search" data-shelf="search" value="${escapeHtml(shelf.search)}" placeholder="Search materials" aria-label="Search materials" enterkeyhint="search"></label>
      <div class="chips tag-row" role="group" aria-label="Groups"></div>
      <div class="tile-grid" role="radiogroup" aria-label="${escapeHtml(label)}"></div>
    </div>`;
}

const groupOf = ({ material }: ProjectState): string => (material === null ? 'common' : material.own ? OWN : materials[material.key].group);

/** Show the materials that the search and the group ask for, and mark the one in use. */
export function syncMaterialField(field: HTMLElement, state: ProjectState): void {
  shelf.group ||= groupOf(state);
  if (shelf.group === OWN && state.materials.length === 0) {
    shelf.group = groupOf(state);
  }
  const query = shelf.search.trim().toLowerCase();
  const matches = ({ label, group, host = '' }: RockMaterial): boolean =>
    `${label} ${groups[group]} ${materials[host]?.label ?? ''}`.toLowerCase().includes(query);
  const inGroup = (material: RockMaterial, own: boolean): boolean =>
    query !== '' ? matches(material) : shelf.group === ALL || (own ? shelf.group === OWN : material.group === shelf.group);
  const chips = [[ALL, 'All'], ...(state.materials.length > 0 ? [[OWN, 'Yours']] : []), ...Object.entries(groups)]
    .map(([id, label]) => `<button class="chip" type="button" data-shelf-group="${id}" aria-pressed="${query === '' && shelf.group === id}">${escapeHtml(label)}</button>`)
    .join('');
  const own = state.materials.filter((material) => inGroup(material, true)).map((material) => materialTile(material.key, material, true));
  const built = Object.entries(materials).filter(([, material]) => inGroup(material, false)).map(([key, material]) => materialTile(key, material));
  const tiles = [...(query === '' ? [tile(PLAIN_ROCK, 'None', 'plain rock')] : []), ...own, ...built].join('');
  const [row, grid] = [field.querySelector('.tag-row') as HTMLElement, field.querySelector('.tile-grid') as HTMLElement];
  replaceMarkup(row, chips);
  replaceMarkup(grid, tiles === '' ? '<p class="empty-state">No material is called that.</p>' : tiles);
  for (const option of grid.querySelectorAll<HTMLElement>('[data-option]')) {
    option.setAttribute('aria-checked', String(option.dataset.option === (state.material?.key ?? PLAIN_ROCK)));
  }
}

const shown = new WeakMap<HTMLElement, string>();

/** Markup is only written when it changes, so that pictures and scrolling stay put. */
function replaceMarkup(element: HTMLElement, markup: string): void {
  if (shown.get(element) !== markup) {
    shown.set(element, markup);
    element.innerHTML = markup;
  }
}

export function searchShelf(text: string): void {
  shelf.search = text;
}

export function chooseShelfGroup(group: string): void {
  shelf.search = '';
  shelf.group = group;
}

/** Show the group that holds the material in use. */
export function followShelf(): void {
  shelf.search = '';
  shelf.group = '';
}

/** Images of one part: drop or pick them, say what they are, take them away. */
export function imagesField(id: string, label: string, part: string): string {
  return `<div class="images-field" data-field="${id}" data-part="${part}" role="group" aria-label="${escapeHtml(label)}"></div>`;
}

export function syncImagesField(field: HTMLElement, label: string, worn: PartTextures | undefined): void {
  const maps = Object.entries(worn?.maps ?? {}) as [TextureMap, string][];
  const absent = MATERIAL_IMAGES.missing(maps.map(([, name]) => name));
  const rows = maps.map(([map, name]) => {
    const address = MATERIAL_IMAGES.address(name);
    const options = TEXTURE_MAPS.map((option) => `<option value="${option}"${option === map ? ' selected' : ''}>${escapeHtml(labels.maps[option])}</option>`).join('');
    return `
      <li class="image-row">
        ${address === undefined ? `<i class="image-absent">${icon('image')}</i>` : `<img src="${address}" alt="">`}
        <select data-map="${map}" aria-label="What this image is">${options}</select>
        <button class="icon-button" type="button" data-remove-map="${map}" aria-label="Remove ${escapeHtml(labels.maps[map])}">${icon('trash')}</button>
      </li>`;
  });
  replaceMarkup(
    field,
    `<h4>${escapeHtml(label)}</h4>
    ${rows.length === 0 ? '' : `<ul class="image-list">${rows.join('')}</ul>`}
    ${absent.length === 0 ? '' : `<p class="image-warning">${absent.length === 1 ? 'An image is' : `${absent.length} images are`} not on this device. The rock shows its drawn look there; add the files again to bring them back.</p>`}
    <label class="image-drop">${icon('plus')}<span>${rows.length === 0 ? 'Add images' : 'Add more'}<small>Pick or drop them. Names such as _albedo, _normal or _rough sort them.</small></span><input class="visually-hidden" type="file" accept="image/*" multiple data-add-images></label>`
  );
}
