import { CREDITS_CONFIG, type ModelCredit } from '../config/interfaceConfig';
import { PIECE_CONFIG } from '../config/pieceConfig';
import { escapeHtml } from '../utils/html';

function link(url: string, text: string): string {
  return `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(text)}</a>`;
}

function creditText({ title, author, url }: ModelCredit): string {
  const { licence } = CREDITS_CONFIG;
  return `${link(url, title)} by ${escapeHtml(author)}, ${link(licence.url, licence.label)}`;
}

const distinct = (works: readonly ModelCredit[]): ModelCredit[] => [
  ...new Map(works.map((work) => [work.url, work])).values()
];

/** One line for each work among these keys that its licence asks to credit. */
export function creditLines(keys: readonly string[]): string[] {
  const works = keys.flatMap((key) => CREDITS_CONFIG.models[key] ?? []);
  return distinct(works).map((work) => `<small>${creditText(work)}, changed</small>`);
}

/** Credit keys of the pieces that need one. */
export function pieceCredits(pieces: readonly string[]): string[] {
  return pieces.flatMap((key) => PIECE_CONFIG.pieces[key]?.credit ?? []);
}

export function creditsMarkup(): string {
  const { models, changes, scans, others } = CREDITS_CONFIG;
  const list = (rows: readonly string[]): string =>
    `<ul class="credit-list">${rows.map((row) => `<li>${row}</li>`).join('')}</ul>`;
  return `
    <h3>Rock models</h3>
    ${list(distinct(Object.values(models)).map(creditText))}
    <p class="group-note">${escapeHtml(changes)}</p>
    <h3>Detail pieces</h3>
    ${list(
      Object.entries(PIECE_CONFIG.pieces).map(([key, { label, credit }]) => {
        const { title, author, url } = credit === undefined ? scans.works[key] : models[credit];
        return `${escapeHtml(label)}: ${link(url, title)} by ${escapeHtml(author)}`;
      })
    )}
    <p class="group-note">Scans from ${escapeHtml(scans.by)}, ${link(scans.licence.url, scans.licence.label)}, simplified and rescaled. Sculpted pieces as under Rock models.</p>
    <h3>Also used</h3>
    ${list(
      others.map(
        ({ label, by, licence }) => `${escapeHtml(label)}: ${escapeHtml(by)} <small>${escapeHtml(licence)}</small>`
      )
    )}`;
}
