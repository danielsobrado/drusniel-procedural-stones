import data from './walk.generated.json';

export interface CourseSection {
  readonly id: string;
  readonly label: string;
  readonly radius: number;
  readonly gaps?: readonly number[];
  readonly rises?: readonly number[];
  readonly slopes?: readonly number[];
}

interface WalkConfig {
  readonly walker: typeof data.walker;
  readonly view: typeof data.view;
  readonly pilot: typeof data.pilot;
  readonly course: {
    readonly start: { readonly radius: number; readonly top: number };
    readonly thickness: number;
    readonly variants: number;
    readonly sections: readonly CourseSection[];
  };
}

export const WALK_CONFIG: WalkConfig = data;
