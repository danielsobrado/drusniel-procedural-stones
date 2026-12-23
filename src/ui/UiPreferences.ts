import { LAB_CONFIG } from '../config/labConfig';

const KEY = `${LAB_CONFIG.app.autosaveKey}.interface`;

/** What this person keeps folded and locked. It belongs to the device, not the project. */
export class UiPreferences {
  public readonly folded: Set<string>;
  public readonly locked: Set<string>;

  public constructor() {
    const stored = UiPreferences.read();
    this.folded = new Set(stored.folded);
    this.locked = new Set(stored.locked);
  }

  public flip(set: 'folded' | 'locked', id: string): void {
    const ids = this[set];
    if (!ids.delete(id)) {
      ids.add(id);
    }
    try {
      window.localStorage.setItem(
        KEY,
        JSON.stringify({ folded: [...this.folded], locked: [...this.locked] })
      );
    } catch {
      // Storage may be unavailable; the choice then lasts until reload.
    }
  }

  private static read(): { folded: string[]; locked: string[] } {
    const strings = (value: unknown): string[] =>
      Array.isArray(value) ? value.filter((entry) => typeof entry === 'string') : [];
    try {
      const raw = JSON.parse(window.localStorage.getItem(KEY) ?? '{}') as Record<string, unknown>;
      return { folded: strings(raw.folded), locked: strings(raw.locked) };
    } catch {
      return { folded: [], locked: [] };
    }
  }
}
