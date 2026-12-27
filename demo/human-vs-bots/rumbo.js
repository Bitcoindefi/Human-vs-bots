/**
 * Standing orders: where a unit is headed and how it gets there, turn by turn.
 * Pure: no DOM, no drawing. game.js keeps the orders and applies the steps.
 */

/**
 * The route to a hex and how long it takes, or null when there is no way.
 * `today` is how many hexes of `path` fit in this turn; `turns` counts this one.
 */
export function trace(view, unit, goal) {
  return null;
}

/** The next step of an order: { action } to apply, or { stop } with the reason. */
export function nextStep(view, unit, order) {
  return { stop: 'blocked' };
}

/** The nearest good hex where this pioneer may found a city, or null. */
export function bestSite(view, unit) {
  return null;
}
