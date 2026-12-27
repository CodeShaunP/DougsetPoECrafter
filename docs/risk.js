// Reads budget odds off the costs of many practice runs, sorted from cheapest to dearest.

/** The share of runs that finished without going over the budget. */
export function chanceWithin(costs, budget) {
  let low = 0;
  let high = costs.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (costs[middle] <= budget) low = middle + 1;
    else high = middle;
  }
  return low / costs.length;
}

/** The smallest budget that would have been enough for this share of the runs. */
export function budgetFor(costs, share) {
  return costs[Math.max(0, Math.ceil(costs.length * share - 1e-9) - 1)];
}

// The tests hold the average cost to within 15% of what the route really costs in play,
// so a gap smaller than that is too close to call.
const CLOSE = 1.15;

/**
 * Compares crafting with buying a finished item: which one is cheaper on average, and the share
 * of runs that cost no more than buying (null when there are no runs to count).
 */
export function craftOrBuy(average, costs, price) {
  const cheaper = average * CLOSE < price ? 'craft' : price * CLOSE < average ? 'buy' : 'close';
  return { cheaper, chance: costs && chanceWithin(costs, price) };
}
