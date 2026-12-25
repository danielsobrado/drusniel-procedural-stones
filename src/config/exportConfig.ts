import data from './export.generated.json';

export type ChoiceName = keyof typeof data.choices;
export type SwitchName = keyof typeof data.switches;
export type ExportPicks = Readonly<Record<ChoiceName, string>> & Readonly<Record<SwitchName, boolean>>;

interface Option {
  readonly label: string;
  readonly note: string;
}

/** Models for games; config/export.yaml explains it. */
export const EXPORT_CONFIG = data as unknown as Omit<typeof data, 'targets' | 'choices' | 'switches'> & {
  readonly targets: Readonly<Record<string, Option & { readonly pack?: boolean; readonly picks: Readonly<Partial<ExportPicks>> }>>;
  readonly choices: Readonly<Record<ChoiceName, { readonly label: string; readonly options: Readonly<Record<string, Option>> }>>;
  readonly switches: Readonly<Record<SwitchName, Option>>;
};
