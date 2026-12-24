import { hostOf } from '../mining/MaterialSettings';
import { MATERIAL_CONFIG } from '../config/materialConfig';
import { escapeHtml } from '../utils/html';
import { icon } from './icons';

const { groups, materials } = MATERIAL_CONFIG;

/** Value of the tile for rock without a material. */
export const PLAIN_ROCK = '';

function tile(id: string, label: string, meta: string, colour?: string): string {
  const picture = id === PLAIN_ROCK ? '' : `<img src="./thumbnails/material-${id}.webp" alt="" loading="lazy" decoding="async">`;
  return `
    <button class="tile piece-tile" type="button" role="radio" data-option="${id}" aria-label="${escapeHtml(`${label}, ${meta}`)}">
      <span class="tile-picture"${colour === undefined ? '' : ` style="background:${colour}"`}>${icon('shape')}${picture}<i class="tile-check">${icon('check')}</i></span>
      <span class="tile-label">${escapeHtml(label)}</span>
      <span class="tile-meta">${escapeHtml(meta)}</span>
    </button>`;
}

function materialTile(key: string): string {
  const material = materials[key];
  const host = hostOf(material);
  const [body, second] = material.look.fresh;
  return tile(key, material.label, host === material ? 'whole rock' : `in ${host.label.toLowerCase()}`, `linear-gradient(135deg, ${body}, ${second})`);
}

/** Pictures of the materials by group, one of which can be on. */
export function materialField(id: string, label: string): string {
  return `
    <div class="piece-field" data-field="${id}" role="radiogroup" aria-label="${escapeHtml(label)}">
      <div class="tile-grid">${tile(PLAIN_ROCK, 'None', 'plain rock')}</div>
      ${Object.entries(groups)
        .map(
          ([group, name]) => `
        <section role="group" aria-label="${escapeHtml(name)}">
          <h4>${escapeHtml(name)}</h4>
          <div class="tile-grid">${Object.keys(materials)
            .filter((key) => materials[key].group === group)
            .map(materialTile)
            .join('')}</div>
        </section>`
        )
        .join('')}
    </div>`;
}
