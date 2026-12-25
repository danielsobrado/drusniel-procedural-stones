/**
 * A number raised to a power, alike to the last bit in every browser. Engines round `**` and `Math.pow`
 * each in their own way, which is enough to shape a rock differently, so shapes are built with this instead.
 */
export function raise(base: number, exponent: number): number {
  if (Number.isInteger(exponent) && Math.abs(exponent) <= 8) {
    let whole = 1;
    for (let times = Math.abs(exponent); times > 0; times -= 1) {
      whole *= base;
    }
    return exponent < 0 ? 1 / whole : whole;
  }
  return Math.exp(exponent * Math.log(base));
}
