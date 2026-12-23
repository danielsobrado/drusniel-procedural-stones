/**
 * Moss amounts outside 0..1 mark a mesh that is itself a layer of moss or snow,
 * so it shares the material of the rock below it.
 */
export const MANTLE_MARK = { moss: 2, snow: -1 } as const;
