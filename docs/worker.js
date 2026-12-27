// Runs the route finder away from the page, so the page never freezes.
import { familiesFor } from './mods.js';
import { parseItem } from './parse.js';
import { limitsFor } from './analyze.js';
import { essenceFamilies, stateOf, workshop } from './craft.js';
import { explain, planner, solve } from './route.js';

const load = async (name) => (await fetch(name)).json();
const files = Promise.all([load('data.json'), load('essences.json'), load('weights.json'), load('prices.json')]);
let current = null;

onmessage = async ({ data: message }) => {
  try {
    const [data, essences, weights, { prices }] = await files;
    if (message.type === 'route') {
      current = null;
      const item = parseItem(data, message.source);
      const shop = workshop(data, essences, weights, item, limitsFor(item));
      const families = familiesFor(data, item.base);
      essenceFamilies(shop, families).forEach((f, key) => families.set(key, f));
      const goals = message.targets.map((t) => ({ goal: families.get(t.key).tiers[t.tier - 1] }));
      const plan = planner(shop, goals, prices, message.basePrice);
      const solution = solve(plan, plan.shorten(stateOf(item)));
      if (solution?.settled) current = { data, plan, solution, id: message.id };
      postMessage({ type: 'route', id: message.id, route: !solution ? null : solution.settled ? { ...explain(plan, solution), simplified: solution.simplified } : { settled: false } });
    } else if (message.type === 'suggest' && current?.id === message.id) {
      // The bench asks what the plan would do with the item as it is now.
      const byId = new Map(current.data.mods.map((m) => [m.id, m]));
      const mods = message.state.mods.map((m) => ({ ...m, mod: byId.get(m.mod) ?? { side: m.side, groups: [], type: '', level: 1 } }));
      const short = current.plan.shorten({ ...message.state, mods, enchant: byId.get(message.state.enchant) });
      const id = current.solution.idOf(short);
      const best = id === undefined ? null : current.solution.best[id];
      postMessage({
        type: 'suggest', ask: message.ask, done: current.plan.isGoal(short),
        move: best && { name: best.move.currency.name, omens: best.move.omens.map((o) => o.name) },
      });
    }
  } catch (error) {
    console.error(error);
    postMessage({ type: message.type, id: message.id, ask: message.ask, failed: true });
  }
};
