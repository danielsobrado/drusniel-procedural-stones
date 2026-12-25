/**
 * Moss amounts outside 0..1 mark a mesh that is itself a layer of moss or snow,
 * so it shares the material of the rock below it.
 */
export const MANTLE_MARK = { moss: 2, snow: -1 } as const;

/** Marks ground that feet keep clear of snow. */
export const TRODDEN_MARK = -4;

/** Marks walls under a roof, which snow does not reach. */
export const SHELTERED_MARK = -6;
