// Finds the cheapest way, on average, from the item to the wanted mods.
//
// Tracking every possible item would be far too many, so an item is boiled down to what
// matters for the goal. For each wanted mod: is it missing, blocked by a lower tier or
// another mod of its group, or done? Plus how many other prefixes and suffixes there are.
import { ORBS, OMENS, poolAt } from './craft.js';

const MISSING = 0;
const BLOCKED = 1;
const DONE = 2;
const SIDES = ['prefix', 'suffix'];
const RARITIES = ['Normal', 'Magic', 'Rare'];
const overlap = (a, b) => a.some((x) => b.includes(x));

/**
 * goals: [{ goal }] where goal is the lowest acceptable tier.
 * basePrice: what another copy of the base costs, or null to never start over.
 */
export function planner(shop, goals, prices, basePrice = null) {
  const n = goals.length;
  const sideOf = goals.map((g) => SIDES.indexOf(g.goal.side));
  const meets = (i, mod) => mod.side === goals[i].goal.side && mod.type === goals[i].goal.type && mod.domain === goals[i].goal.domain && mod.level >= goals[i].goal.level;

  // --- items and their short form ---
  // code: rarity, one digit per goal, other prefixes, other suffixes, which mod is crafted
  const encode = (s) => s.goals.reduce((c, g) => c * 3 + g, s.rarity) * 16 * 8 + (s.junk[0] * 4 + s.junk[1]) * 8 + s.crafted;
  const NONE = 0; // crafted: 0 none, 1-6 goal, 7 another mod

  // Fractured mods never move, so they're fixed for the whole plan.
  const locked = { goals: new Set(), junk: [0, 0] };

  function shorten(state) {
    const s = { rarity: RARITIES.indexOf(state.rarity), goals: Array(n).fill(MISSING), junk: [0, 0], crafted: NONE };
    for (const m of state.mods) {
      let i = goals.findIndex((_, k) => s.goals[k] === MISSING && meets(k, m.mod));
      if (i >= 0) s.goals[i] = DONE;
      else {
        i = goals.findIndex((g, k) => s.goals[k] === MISSING && g.goal.side === m.mod.side && overlap(g.goal.groups, m.mod.groups));
        if (i >= 0) s.goals[i] = BLOCKED;
        else s.junk[SIDES.indexOf(m.mod.side)]++;
      }
      if (m.crafted) s.crafted = i >= 0 ? i + 1 : 7;
      if (m.fractured) {
        if (i >= 0) locked.goals.add(i);
        else locked.junk[SIDES.indexOf(m.mod.side)]++;
      }
    }
    return s;
  }

  // --- how likely each kind of mod is, per minimum level ---
  const summaries = new Map();
  function summary(floor) {
    if (summaries.has(floor)) return summaries.get(floor);
    const out = { done: Array(n).fill(0), blocked: Array(n).fill(0), junk: [0, 0], average: [0, 0] };
    const groups = [new Map(), new Map()];
    for (const { mod, weight } of poolAt(shop, floor)) {
      const side = SIDES.indexOf(mod.side);
      const hit = goals.findIndex((_, k) => meets(k, mod));
      const near = hit >= 0 ? hit : goals.findIndex((g) => g.goal.side === mod.side && overlap(g.goal.groups, mod.groups));
      if (hit >= 0) out.done[hit] += weight;
      else if (near >= 0) out.blocked[near] += weight;
      else {
        out.junk[side] += weight;
        groups[side].set(mod.groups[0], (groups[side].get(mod.groups[0]) ?? 0) + weight);
      }
    }
    // Likely groups get picked more often, so weigh the average the same way.
    groups.forEach((g, side) => {
      for (const w of g.values()) out.average[side] += (w * w) / (out.junk[side] || 1);
    });
    summaries.set(floor, out);
    return out;
  }

  const limit = (rarity, side) => (rarity === 0 ? 0 : rarity === 1 ? Math.min(1, shop.limits[SIDES[side]]) : shop.limits[SIDES[side]]);
  const used = (s, side) => s.junk[side] + s.goals.reduce((c, g, i) => c + (g !== MISSING && sideOf[i] === side ? 1 : 0), 0);
  const open = (s, side) => used(s, side) < limit(s.rarity, side);
  const change = (s, patch) => ({ ...s, ...patch });
  const setGoal = (s, i, v) => change(s, { goals: s.goals.map((g, k) => (k === i ? v : g)) });
  const setJunk = (s, side, by) => change(s, { junk: s.junk.map((j, k) => (k === side ? j + by : j)) });

  function add(s, floor, only) {
    const w = summary(floor);
    const out = [];
    for (const side of [0, 1]) {
      if ((only != null && only !== side) || !open(s, side)) continue;
      for (let i = 0; i < n; i++) {
        if (sideOf[i] !== side || s.goals[i] !== MISSING) continue;
        if (w.done[i]) out.push([w.done[i], setGoal(s, i, DONE)]);
        if (w.blocked[i]) out.push([w.blocked[i], setGoal(s, i, BLOCKED)]);
      }
      const junk = w.junk[side] - s.junk[side] * w.average[side];
      if (junk > 0) out.push([junk, setJunk(s, side, 1)]);
    }
    return normal(out);
  }

  function take(s, only) {
    const out = [];
    for (let i = 0; i < n; i++) {
      if (s.goals[i] === MISSING || locked.goals.has(i) || (only != null && only !== sideOf[i])) continue;
      out.push([1, change(setGoal(s, i, MISSING), { crafted: s.crafted === i + 1 ? NONE : s.crafted })]);
    }
    for (const side of [0, 1]) {
      const free = s.junk[side] - locked.junk[side];
      if (free <= 0 || (only != null && only !== side)) continue;
      if (s.crafted === 7) {
        // We don't track which other mod is the crafted one, so share the chance out.
        const all = s.junk[0] + s.junk[1];
        out.push([free / all, change(setJunk(s, side, -1), { crafted: NONE })]);
        if (all > 1) out.push([free * (1 - 1 / all), setJunk(s, side, -1)]);
      } else out.push([free, setJunk(s, side, -1)]);
    }
    return normal(out);
  }

  const normal = (list) => {
    const total = list.reduce((t, [w]) => t + w, 0);
    return list.map(([w, s]) => [w / total, s]);
  };
  const then = (list, next) => list.flatMap(([p, s]) => {
    const more = next(s);
    return more.length ? more.map(([q, t]) => [p * q, t]) : [[p, s]];
  });

  // --- everything the player could do ---
  const omen = (name) => OMENS.find((o) => o.name === name);
  const moves = [];
  const move = (currency, omens, run) => {
    const names = [currency.name, ...omens.map((o) => o.name)];
    if (names.some((x) => !(prices[x] > 0))) return;
    moves.push({ currency, omens, cost: names.reduce((c, x) => c + prices[x], 0), run });
  };
  const sided = (kind, field) => [[null, []], ...OMENS.filter((o) => o.kind === kind && o[field]).map((o) => [SIDES.indexOf(o[field]), [o]])];

  for (const o of ORBS) {
    if (o.floor > shop.level) continue;
    if (o.kind === 'transmute') move(o, [], (s) => s.rarity === 0 && add(change(s, { rarity: 1 }), o.floor));
    if (o.kind === 'augment') move(o, [], (s) => s.rarity === 1 && add(s, o.floor));
    if (o.kind === 'regal') for (const [side, omens] of sided('regal', 'add')) move(o, omens, (s) => s.rarity === 1 && add(change(s, { rarity: 2 }), o.floor, side));
    if (o.kind === 'alchemy') {
      move(o, [], (s) => {
        if (s.rarity === 2) return null;
        let list = [[1, { rarity: 2, goals: Array(n).fill(MISSING), junk: [0, 0], crafted: NONE }]];
        for (let i = 0; i < 4; i++) list = merge(then(list, (t) => add(t, 0)));
        return list;
      });
    }
    if (o.kind === 'exalt') {
      for (const [side, omens] of sided('exalt', 'add')) {
        move(o, omens, (s) => s.rarity === 2 && add(s, o.floor, side));
        move(o, [...omens, omen('Omen of Greater Exaltation')], (s) => s.rarity === 2 && then(add(s, o.floor, side), (t) => add(t, o.floor, side)));
      }
    }
    if (o.kind === 'chaos') for (const [side, omens] of sided('chaos', 'remove')) move(o, omens, (s) => s.rarity === 2 && then(take(s, side), (t) => add(t, o.floor)));
    if (o.kind === 'annul') for (const [side, omens] of sided('annul', 'remove')) move(o, omens, (s) => s.rarity > 0 && take(s, side));
  }
  if (basePrice != null) {
    moves.push({
      currency: { name: 'Start over on a new base', kind: 'restart' }, omens: [], cost: Math.max(basePrice, 0.01),
      run: (s) => (s.rarity > 0 || used(s, 0) + used(s, 1) > 0) && [[1, { rarity: 0, goals: Array(n).fill(MISSING), junk: [0, 0], crafted: NONE }]],
    });
  }
  // Only essences that give a wanted mod are worth considering.
  for (const e of shop.essences) {
    const i = goals.findIndex((_, k) => meets(k, e.mod));
    if (i < 0 || e.fractured) continue;
    const side = sideOf[i];
    const finish = (s) => change(setGoal(s, i, DONE), { rarity: 2, crafted: i + 1 });
    if (e.kind === 'essence') move(e, [], (s) => s.rarity === 1 && !s.crafted && s.goals[i] === MISSING && [[1, finish(s)]]);
    else {
      for (const [from, omens] of sided('swap', 'remove')) {
        move(e, omens, (s) => {
          if (s.rarity !== 2 || s.crafted || s.goals[i] !== MISSING || (!open(s, side) && from !== side)) return null;
          return take(s, from).map(([p, t]) => [p, finish(t)]);
        });
      }
    }
  }

  function merge(list) {
    const seen = new Map();
    for (const [p, s] of list) {
      const code = encode(s);
      if (seen.has(code)) seen.get(code)[0] += p;
      else seen.set(code, [p, s]);
    }
    return [...seen.values()];
  }

  return { shorten, encode, moves, merge, isGoal: (s) => s.goals.every((g) => g === DONE) };
}

/** Works out the best move for every item that can come up. Returns null if there's no way there. */
export function solve(plan, start, { timeLimit = 8000 } = {}) {
  const ids = new Map();
  const states = [];
  const idOf = (s) => {
    const code = plan.encode(s);
    if (!ids.has(code)) {
      ids.set(code, states.length);
      states.push(s);
    }
    return ids.get(code);
  };
  idOf(start);

  // options[state] = [{ move, cost, p: [...], to: [...] }], with "nothing changed" folded into the cost
  const options = [];
  for (let id = 0; id < states.length; id++) {
    options.push([]);
    if (plan.isGoal(states[id])) continue;
    for (const move of plan.moves) {
      const raw = move.run(states[id]);
      if (!raw || !raw.length) continue;
      const list = plan.merge(raw).map(([p, s]) => [p, idOf(s)]);
      const stay = list.find(([, to]) => to === id)?.[0] ?? 0;
      if (stay > 1 - 1e-9) continue;
      const rest = list.filter(([, to]) => to !== id);
      options[id].push({ move, stay, cost: move.cost / (1 - stay), p: rest.map(([p]) => p / (1 - stay)), to: rest.map(([, to]) => to) });
    }
  }

  // Which items can still reach the goal at all?
  const size = states.length;
  const reach = states.map(plan.isGoal);
  for (let changed = true; changed; ) {
    changed = false;
    for (let id = 0; id < size; id++) {
      if (!reach[id] && options[id].some((o) => o.to.some((t) => reach[t]))) reach[id] = changed = true;
    }
  }
  if (!reach[0]) return null;

  // Policy iteration: price the current plan, then switch to anything cheaper.
  const value = new Float64Array(size);
  const best = options.map(() => null);
  const priceOf = (o) => {
    let v = o.cost;
    for (let k = 0; k < o.p.length; k++) v += o.p[k] * value[o.to[k]];
    return v;
  };
  // Start from a plan that certainly gets there: always move towards the goal.
  const distance = states.map((s) => (plan.isGoal(s) ? 0 : Infinity));
  for (let changed = true; changed; ) {
    changed = false;
    for (let id = 0; id < size; id++) {
      for (const o of options[id]) {
        const d = 1 + Math.min(...o.to.map((t) => distance[t]));
        if (d < distance[id]) {
          distance[id] = d;
          best[id] = o;
          changed = true;
        }
      }
    }
  }
  const stop = Date.now() + timeLimit;
  let settled = false;
  for (let round = 0; round < 80 && Date.now() < stop; round++) {
    // Early plans are about to change, so a rough price will do.
    const tolerance = Math.max(1e-6, 10 ** -(1 + round / 2));
    price(best, value, stop, tolerance);
    let switched = 0;
    for (let id = 0; id < size; id++) {
      if (!best[id]) continue;
      let low = priceOf(best[id]) * (1 - tolerance / 10 - 1e-7);
      for (const o of options[id]) {
        const v = priceOf(o);
        if (v < low) {
          low = v;
          best[id] = o;
          switched++;
        }
      }
    }
    if (!switched && tolerance <= 1e-6) {
      settled = true;
      break;
    }
  }
  if (!settled) price(best, value, stop + timeLimit);
  return { states, options, value, best, settled, idOf: (s) => ids.get(plan.encode(s)), priceOf };
}

// Average cost from every item under a fixed plan: the solution of V = cost + P V.
// Plain repetition closes the gap by the same factor each time once it settles, so measure
// that factor and jump ahead. Crafts that take thousands of tries would crawl otherwise.
function price(best, value, stop, tolerance = 1e-6) {
  const rows = [];
  best.forEach((o, id) => o && rows.push(id));
  const from = new Int32Array(rows.length + 1);
  rows.forEach((id, r) => (from[r + 1] = from[r] + best[id].to.length));
  const to = new Int32Array(from[rows.length]);
  const p = new Float64Array(from[rows.length]);
  const cost = new Float64Array(rows.length);
  rows.forEach((id, r) => {
    cost[r] = best[id].cost;
    to.set(best[id].to, from[r]);
    p.set(best[id].p, from[r]);
  });
  const change = new Float64Array(rows.length);
  const sweep = () => {
    let total = 0;
    for (let r = rows.length - 1; r >= 0; r--) {
      let v = cost[r];
      for (let k = from[r]; k < from[r + 1]; k++) v += p[k] * value[to[k]];
      change[r] = v - value[rows[r]];
      value[rows[r]] = v;
      total += change[r];
    }
    return total;
  };
  let last = 0;
  let rate = 0;
  for (let i = 1; i < 400000; i++) {
    const total = sweep();
    const now = total / last;
    const steady = Math.abs(now - rate) < 1e-3 * (1 - now) && now > 0 && now < 1;
    rate = now;
    last = total;
    let left = 0;
    for (let r = 0; r < rows.length; r++) left = Math.max(left, Math.abs(change[r]) / value[rows[r]]);
    if (left === 0 || (steady && (left * rate) / (1 - rate) < tolerance)) break;
    if (steady && i % 20 === 0) {
      const jump = rate / (1 - rate);
      for (let r = 0; r < rows.length; r++) value[rows[r]] = Math.max(cost[r], value[rows[r]] + change[r] * jump);
      last = 0;
      rate = 0;
    }
    if (i % 500 === 0 && Date.now() > stop) break;
  }
}

/** Turns a solved plan into what the page shows. */
export function explain(plan, solution, startId = 0, { runs = 2000, timeLimit = 1500, random = Math.random } = {}) {
  const { states, options, value, best, priceOf } = solution;
  const isRestart = (o) => o.move.currency.kind === 'restart';
  const helps = (id, o) => o.to.reduce((sum, t, k) => sum + (value[t] < value[id] * (1 - 1e-6) ? o.p[k] : 0), 0) * (1 - o.stay);
  const label = (o) => ({ name: o.move.currency.name, kind: o.move.currency.kind, omens: o.move.omens.map((x) => x.name), price: o.move.cost });

  // Best few moves right now, one line per currency.
  const seen = new Set();
  const next = [...options[startId]]
    .map((o) => ({ o, total: priceOf(o) }))
    .sort((a, b) => a.total - b.total)
    .filter(({ o }) => !seen.has(o.move.currency.name) && seen.add(o.move.currency.name))
    .slice(0, 4)
    .map(({ o, total }) => ({ ...label(o), chance: helps(startId, o), total }));

  // The route: follow the plan, assuming each step eventually goes well.
  const steps = [];
  const been = new Set();
  for (let id = startId; best[id] && !been.has(id) && steps.length < 25; ) {
    been.add(id);
    const o = best[id];
    const gain = (k) => o.p[k] * (value[id] - value[o.to[k]]);
    const order = o.to.map((_, k) => k).sort((a, b) => gain(b) - gain(a));
    const forward = isRestart(o) || value[o.to[order[0]]] < value[id];
    const hit = order.find((k) => !been.has(o.to[k])) ?? order[0];
    const gets = states[o.to[hit]].goals.map((g, i) => (g === DONE && states[id].goals[i] !== DONE ? i : -1)).filter((i) => i >= 0);
    // The chance has to be for what the step says it gives, not for any outcome that helps a little.
    const works = (k) => (gets.length ? gets.every((i) => states[o.to[k]].goals[i] === DONE) : value[o.to[k]] < value[id] * (1 - 1e-6));
    const worst = o.to.map((_, k) => k).filter((k) => !works(k)).sort((a, b) => o.p[b] - o.p[a])[0];
    const fallback = worst === undefined ? null : best[o.to[worst]];
    steps.push({
      ...label(o),
      chance: o.to.reduce((sum, _, k) => sum + (works(k) ? o.p[k] : 0), 0) * (1 - o.stay),
      gets,
      loses: states[id].goals.map((g, i) => (g === DONE && states[o.to[hit]].goals[i] !== DONE ? i : -1)).filter((i) => i >= 0),
      otherwise: o.stay > (worst === undefined ? 0 : o.p[worst] * (1 - o.stay)) ? { ...label(o), same: true } : fallback && { ...label(fallback), same: fallback.move === o.move },
    });
    if (!forward && steps.length > 20) break;
    id = o.to[hit];
  }

  // Luck varies a lot, so play the plan many times to see the spread.
  const costs = [];
  const uses = new Map();
  const stop = Date.now() + timeLimit;
  for (let r = 0; r < runs && Date.now() < stop; r++) {
    let id = startId;
    let cost = 0;
    for (let guard = 0; best[id]; guard++) {
      if ((guard & 1023) === 1023 && Date.now() > stop) { cost = NaN; break; }
      const o = best[id];
      cost += o.cost; // already includes the tries where nothing changed
      const name = [o.move.currency.name, ...o.move.omens.map((x) => x.name)];
      for (const x of name) uses.set(x, (uses.get(x) ?? 0) + 1 / (1 - o.stay));
      let roll = random();
      let k = 0;
      while (k < o.p.length - 1 && (roll -= o.p[k]) >= 0) k++;
      id = o.to[k];
    }
    if (!Number.isNaN(cost)) costs.push(cost);
  }
  costs.sort((a, b) => a - b);
  const at = (q) => costs[Math.min(costs.length - 1, Math.floor(costs.length * q))];
  const enough = costs.length >= 200;
  return {
    average: value[startId],
    half: enough ? at(0.5) : null,
    nine: enough ? at(0.9) : null,
    uses: enough ? [...uses].map(([name, n]) => ({ name, count: n / costs.length })).sort((a, b) => b.count - a.count) : [],
    next,
    steps,
    settled: solution.settled,
  };
}
