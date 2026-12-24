import data from './rubble.generated.json';

/** How broken rock moves; config/rubble.yaml explains the fields. */
type RubbleConfig = Omit<typeof data, 'tools' | 'styles'> & {
  readonly tools: Readonly<Record<string, { readonly mass: number; readonly speed: number }>>;
  readonly styles: Readonly<Record<string, { readonly friction: number; readonly burst: number }>>;
};

export const RUBBLE_CONFIG: RubbleConfig = data;
