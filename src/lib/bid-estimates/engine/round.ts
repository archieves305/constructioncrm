/**
 * Rounding as the estimating method does it (Python's `round`): halves go to
 * the even neighbour. JavaScript's Math.round sends every half up, which would
 * move a bid by $100 when a price lands exactly on $50.
 */
export function roundHalfEven(x: number): number {
  const floor = Math.floor(x);
  const diff = x - floor;
  if (diff < 0.5) return floor;
  if (diff > 0.5) return floor + 1;
  return floor % 2 === 0 ? floor : floor + 1;
}

/** Every line of a bid is rounded to $100. */
export const round100 = (x: number): number => roundHalfEven(x / 100) * 100;

/** Money, to the cent. */
export const round2 = (x: number): number => Number(x.toFixed(2));
