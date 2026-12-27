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
