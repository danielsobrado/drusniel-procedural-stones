import { INTERFACE_CONFIG } from '../config/interfaceConfig';
import { SOURCE_KINDS } from '../stones/RockSource';
import { escapeHtml } from '../utils/html';

/** Two buttons that choose what rocks are made of; the Shell marks the active one. */
export function sourceSwitch(): string {
  return `
    <div class="source-switch" role="group" aria-label="What rocks are made of">${SOURCE_KINDS.map((kind) => {
      const { label, note } = INTERFACE_CONFIG.sources[kind];
      return `
      <button type="button" data-source="${kind}">
        <strong>${escapeHtml(label)}</strong><small>${escapeHtml(note)}</small>
      </button>`;
    }).join('')}</div>`;
}
