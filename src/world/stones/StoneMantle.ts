/**
 * Moss amounts outside 0..1 mark a mesh that is itself a layer of moss or snow,
 * so it shares the material of the rock below it.
 */
export const MANTLE_MARK = { moss: 2, snow: -1 } as const;

/** How much further a mark goes where a layer of snow thins out to nothing: the material frays its border there. */
export const FRAYED = 1;

export function isSnow(mark: number): boolean {
  return mark <= MANTLE_MARK.snow && mark >= MANTLE_MARK.snow - FRAYED;
}

/** Marks ground that feet keep clear of snow. */
export const TRODDEN_MARK = -4;

/** Marks walls under a roof, which snow does not reach. */
export const SHELTERED_MARK = -6;
