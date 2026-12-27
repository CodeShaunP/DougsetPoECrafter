// Finds the cheapest way, on average, from the item to the wanted mods.
//
// Tracking every possible item would be far too many, so an item is boiled down to what
// matters for the goal. For each wanted mod: is it missing, blocked by a lower tier or
// another mod of its group, or done? Plus how many other prefixes and suffixes there are, and
// which mods are crafted, desecrated or fractured.
import { OMENS, poolAt, REVEAL, vaalOutcomes } from './craft.js';
import { satisfies } from './mods.js';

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
  const sideOf = goals.map((g) => SIDES.indexOf(g.goal.side)); // -1 for a corrupted enchantment
  const enchant = sideOf.indexOf(-1);
  const meets = (i, mod) => satisfies(mod, goals[i].goal);

  // --- items and their short form ---
  // crafted and desecrated: 0 for none, a goal's number (from 1), or OTHER for any other mod.
  const NONE = 0;
  const OTHER = n + 1;
  // locked: a bit for each fractured goal, then how many other prefixes and suffixes are fractured.
  const lockGoal = (i) => 1 << (4 + i);
  const lockJunk = [4, 1];
  const isLocked = (s, i) => Boolean(s.locked & lockGoal(i));
  const lockedJunk = (s, side) => (side === 0 ? s.locked >> 2 : s.locked) & 3;

  const encode = (s) => {
    const mods = s.goals.reduce((c, g) => c * 3 + g, s.rarity) * 16 + s.junk[0] * 4 + s.junk[1];
    return (((mods * (n + 2) + s.crafted) * (n + 2) + s.desecrated) * lockGoal(n) + s.locked) * 2 + s.corrupted;
  };
  const blank = (rarity) => ({ rarity, goals: Array(n).fill(MISSING), junk: [0, 0], crafted: NONE, desecrated: NONE, locked: 0, corrupted: 0 });
  // A corrupted item can't be changed, so if it isn't what you wanted the details don't matter.
  const RUINED = { ...blank(2), corrupted: 1 };

  function shorten(state) {
    const s = blank(RARITIES.indexOf(state.rarity));
    for (const m of state.mods) {
      let i = goals.findIndex((_, k) => s.goals[k] === MISSING && meets(k, m.mod));
      if (i >= 0) s.goals[i] = DONE;
      else {
        i = goals.findIndex((g, k) => s.goals[k] === MISSING && g.goal.side === m.mod.side && overlap(g.goal.groups, m.mod.groups));
        if (i >= 0) s.goals[i] = BLOCKED;
        else s.junk[SIDES.indexOf(m.mod.side)]++;
      }
      if (m.crafted) s.crafted = i >= 0 ? i + 1 : OTHER;
      if (m.desecrated) s.desecrated = i >= 0 ? i + 1 : OTHER;
      if (m.fractured) s.locked += i >= 0 ? lockGoal(i) : lockJunk[SIDES.indexOf(m.mod.side)];
    }
    if (!state.corrupted) return s;
    if (enchant >= 0 && state.enchant && meets(enchant, state.enchant)) s.goals[enchant] = DONE;
    return isGoal(s) ? FINISHED : RUINED;
  }
  const isGoal = (s) => s.goals.every((g) => g === DONE);
  const FINISHED = { ...RUINED, goals: Array(n).fill(DONE) };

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

  /** Weights of what an ordinary mod on this side can turn out to be: [weight, goal or -1, value]. */
  function kinds(s, floor, side) {
    const w = summary(floor);
    const out = [];
    for (let i = 0; i < n; i++) {
      if (sideOf[i] !== side || s.goals[i] !== MISSING) continue;
      if (w.done[i]) out.push([w.done[i], i, DONE]);
      if (w.blocked[i]) out.push([w.blocked[i], i, BLOCKED]);
    }
    const junk = w.junk[side] - s.junk[side] * w.average[side];
    if (junk > 0) out.push([junk, -1, 0]);
    return out;
  }
  const gain = (s, side, i, value) => (i < 0 ? setJunk(s, side, 1) : setGoal(s, i, value));

  function add(s, floor, only) {
    const out = [];
    for (const side of [0, 1]) {
      if ((only != null && only !== side) || !open(s, side)) continue;
      for (const [w, i, value] of kinds(s, floor, side)) out.push([w, gain(s, side, i, value)]);
    }
    return normal(out);
  }

  /** Removes a random mod that isn't fractured. Each result ends with the side it came from. */
  function take(s, only) {
    const out = [];
    for (let i = 0; i < n; i++) {
      if (s.goals[i] === MISSING || sideOf[i] < 0 || isLocked(s, i) || (only != null && only !== sideOf[i])) continue;
      const clear = (x) => (x === i + 1 ? NONE : x);
      out.push([1, change(setGoal(s, i, MISSING), { crafted: clear(s.crafted), desecrated: clear(s.desecrated) }), sideOf[i]]);
    }
    const free = [0, 1].map((side) => s.junk[side] - lockedJunk(s, side));
    for (const side of [0, 1]) {
      if (free[side] <= 0 || (only != null && only !== side)) continue;
      // We don't track which other mod is the crafted or desecrated one, so share the chance out.
      const all = free[0] + free[1];
      const marks = ['crafted', 'desecrated'].filter((m) => s[m] === OTHER);
      const less = setJunk(s, side, -1);
      let plain = 1;
      for (const m of marks) {
        const share = Math.min(1 / all, plain);
        if (share > 0) out.push([free[side] * share, change(less, { [m]: NONE }), side]);
        plain -= share;
      }
      if (plain > 1e-9) out.push([free[side] * plain, less, side]);
    }
    return normal(out);
  }

  /** The Omen of Light only lets the desecrated mod go. */
  function takeDesecrated(s) {
    if (!s.desecrated) return null;
    if (s.desecrated !== OTHER) return [[1, change(setGoal(s, s.desecrated - 1, MISSING), { desecrated: NONE })]];
    return normal([0, 1].map((side) => [s.junk[side] - lockedJunk(s, side), side]).filter(([w]) => w > 0)
      .map(([w, side]) => [w, change(setJunk(s, side, -1), { desecrated: NONE })]));
  }

  function fracture(s) {
    if (s.rarity !== 2 || s.locked) return null;
    const out = [];
    for (let i = 0; i < n; i++) {
      if (s.goals[i] !== MISSING && s.desecrated !== i + 1) out.push([1, change(s, { locked: lockGoal(i) })]);
    }
    const all = s.junk[0] + s.junk[1];
    const fair = s.desecrated === OTHER ? (all - 1) / all : 1;
    for (const side of [0, 1]) if (s.junk[side] * fair > 0) out.push([s.junk[side] * fair, change(s, { locked: lockJunk[side] })]);
    return out.reduce((t, [w]) => t + w, 0) > 4 - 1e-9 ? normal(out) : null;
  }

  // --- desecration ---
  /** Which of the three revealed mods to take: a wanted one (the rarest first), then any other, then a blocker. */
  const rarity = goals.map((_, i) => (goals[i].goal.domain === 'desecrated' ? 0 : summary(0).done[i] || Infinity));
  const rank = (i, value) => (value === DONE ? rarity[i] : i < 0 ? 1e12 : 1e13 + i);
  function classify(s, mod) {
    const i = goals.findIndex((_, k) => s.goals[k] === MISSING && meets(k, mod));
    if (i >= 0) return [i, DONE];
    const near = goals.findIndex((g, k) => s.goals[k] === MISSING && g.goal.side === mod.side && overlap(g.goal.groups, mod.groups));
    return near >= 0 ? [near, BLOCKED] : [-1, 0];
  }
  const choose = (mods, state) => {
    const s = shorten(state);
    const score = (mod) => rank(...classify(s, mod));
    return mods.reduce((a, b) => (score(b) < score(a) ? b : a));
  };

  /** Everything the player can end up with after picking from the three mods, or six with a second look. */
  function reveal(s, side, floor, lich, looks) {
    const taken = goals.filter((_, i) => s.goals[i] !== MISSING).flatMap((g) => g.goal.groups);
    const special = shop.exclusives.filter(({ mod }) => SIDES.indexOf(mod.side) === side && !overlap(mod.groups, taken));
    const options = new Map(); // by rank: how likely each source is to show it
    const note = (i, value, field, amount) => {
      const key = rank(i, value);
      if (!options.has(key)) options.set(key, { i, value, special: 0, theirs: 0, normal: 0 });
      options.get(key)[field] += amount;
    };
    const theirs = lich ? special.filter((e) => e.lich === lich) : [];
    for (const { mod } of special) note(...classify(s, mod), 'special', 1);
    for (const { mod } of theirs) note(...classify(s, mod), 'theirs', 1);
    const plain = kinds(s, floor, side);
    const total = plain.reduce((t, [w]) => t + w, 0);
    for (const [w, i, value] of plain) note(i, value, 'normal', w / total);

    // The chance that none of the mods in view is among the best ones, given how many of those there are.
    const N = special.length;
    const missAll = (best) => {
      let miss = 0;
      for (let k = 1; k <= 3; k++) {
        const shown = Math.min(k, N);
        let p = 1;
        let left = N;
        let good = best.special;
        let j = 0;
        if (theirs.length) {
          p = 1 - best.theirs / theirs.length;
          left--;
          j = 1;
        }
        for (; j < shown; j++, left--) p *= Math.max(0, 1 - good / left);
        miss += REVEAL[k] * p * Math.max(0, 1 - best.normal) ** (total ? 3 - shown : 0);
      }
      return miss ** looks;
    };
    const out = [];
    const best = { special: 0, theirs: 0, normal: 0 };
    let before = 1;
    for (const key of [...options.keys()].sort((a, b) => a - b)) {
      const o = options.get(key);
      for (const field of ['special', 'theirs', 'normal']) best[field] += o[field];
      const after = missAll(best);
      if (before - after > 1e-12) out.push([before - after, change(gain(s, side, o.i, o.value), { desecrated: o.i < 0 ? OTHER : o.i + 1 })]);
      before = after;
    }
    return normal(out);
  }

  function useBone(s, floor, side, lich, looks) {
    if (s.rarity !== 2 || s.desecrated || (side != null && !open(s, side))) return null;
    const free = side != null ? [side] : [0, 1].filter((x) => open(s, x));
    const spots = free.length ? free.map((x) => [1 / free.length, s, x]) : take(s);
    return spots.flatMap(([p, t, x]) => reveal(t, x, floor, lich, looks).map(([q, u]) => [p * q, u]));
  }

  const normal = (list) => {
    const total = list.reduce((t, [w]) => t + w, 0);
    return list.map(([w, ...rest]) => [w / total, ...rest]);
  };
  const then = (list, next) => list.flatMap(([p, s]) => {
    const more = next(s);
    return more.length ? more.map(([q, t]) => [p * q, t]) : [[p, s]];
  });

  // --- everything the player could do ---
  const omen = (name) => OMENS.find((o) => o.name === name);
  const moves = [];
  const move = (currency, omens, run, extra = false) => {
    const names = [currency.name, ...omens.map((o) => o.name)];
    if (names.some((x) => !(prices[x] > 0))) return;
    moves.push({ currency, omens, extra, cost: names.reduce((c, x) => c + prices[x], 0), run: (s) => (s.corrupted ? null : run(s)) });
  };
  const sided = (kind, field) => [[null, []], ...OMENS.filter((o) => o.kind === kind && SIDES.includes(o[field])).map((o) => [SIDES.indexOf(o[field]), [o]])];

  for (const o of shop.orbs) {
    if (o.floor > shop.level) continue;
    if (o.kind === 'transmute') move(o, [], (s) => s.rarity === 0 && add(change(s, { rarity: 1 }), o.floor));
    if (o.kind === 'augment') move(o, [], (s) => s.rarity === 1 && add(s, o.floor));
    if (o.kind === 'regal') for (const [side, omens] of sided('regal', 'add')) move(o, omens, (s) => s.rarity === 1 && add(change(s, { rarity: 2 }), o.floor, side));
    if (o.kind === 'alchemy') {
      move(o, [], (s) => {
        if (s.rarity === 2 || s.locked) return null;
        let list = [[1, blank(2)]];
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
    if (o.kind === 'annul') move(o, [omen('Omen of Light')], takeDesecrated, true);
    if (o.kind === 'fracture') move(o, [], fracture, true);
    if (o.kind === 'desecrate' && !(shop.level > o.ceiling)) {
      const needsBone = goals.some((g) => g.goal.domain === 'desecrated');
      const liches = new Set(goals.flatMap((g) => shop.exclusives.filter((e) => e.mod === g.goal).map((e) => e.lich)));
      const lichOmens = shop.lichOmens ? OMENS.filter((x) => x.lich && liches.has(x.lich)) : [];
      for (const [side, omens] of sided('desecrate', 'add')) {
        for (const lich of [null, ...lichOmens]) {
          for (const again of [null, omen('Omen of Abyssal Echoes')]) {
            move(o, [...omens, lich, again].filter(Boolean), (s) => useBone(s, o.floor, side, lich?.lich, again ? 2 : 1), Boolean(again) || !needsBone);
          }
        }
      }
    }
    if (o.kind === 'vaal' && enchant >= 0) {
      // Nothing can be fixed afterwards, so everything else has to be in place first.
      for (const omens of [[], [omen('Omen of Corruption')]]) {
        const chance = 1 / vaalOutcomes(shop, omens).length / shop.enchants.length;
        move(o, omens, (s) => s.goals.every((g, i) => g === DONE || i === enchant) && [[chance, FINISHED], [1 - chance, RUINED]]);
      }
    }
  }
  if (basePrice != null) {
    moves.push({
      currency: { name: 'Start over on a new base', kind: 'restart' }, omens: [], cost: Math.max(basePrice, 0.01),
      run: (s) => s.rarity > 0 && [[1, blank(0)]],
    });
  }
  // Only essences that give a wanted mod are worth considering.
  for (const e of shop.essences) {
    const wanted = goals.flatMap((_, k) => (e.mods.some((mod) => meets(k, mod)) ? [k] : []));
    if (!wanted.length) continue;
    const side = SIDES.indexOf(e.side);
    const ready = (s) => !s.crafted && !(e.fractured && s.locked) && wanted.some((i) => s.goals[i] === MISSING);
    // It never adds a mod from a group the item had before it was used.
    const finish = (s, before = s) => {
      const taken = goals.filter((_, i) => before.goals[i] !== MISSING).flatMap((g) => g.goal.groups);
      return normal(e.mods.filter((mod) => !overlap(mod.groups, taken)).map((mod) => {
        const [i, value] = classify(s, mod);
        const locked = !e.fractured ? s.locked : i < 0 ? lockJunk[side] : lockGoal(i);
        return [1, change(gain(s, side, i, value), { rarity: 2, crafted: i < 0 ? OTHER : i + 1, locked })];
      }));
    };
    if (e.kind === 'essence') move(e, [], (s) => s.rarity === 1 && ready(s) && finish(s));
    else {
      for (const [from, omens] of sided('swap', 'remove')) {
        move(e, omens, (s) => {
          if (s.rarity !== 2 || !ready(s) || (!open(s, side) && from !== side)) return null;
          return take(s, from).flatMap(([p, t]) => finish(t, s).map(([q, u]) => [p * q, u]));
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

  return { shorten, encode, moves, merge, choose, isGoal };
}

/**
 * Works out the best move for every item that can come up. Returns null if there's no way there.
 * Fracturing and desecration multiply the number of items to look at, so this first finds a route
 * without them. That shows what they'd have to beat, and anything that costs more is left out.
 */
export function solve(plan, start, { timeLimit = 8000 } = {}) {
  const simple = solveWith(plan, plan.moves.filter((m) => !m.extra), start, { timeLimit });
  // When only the extra moves can get there, there's nothing to compare with.
  const limit = simple ? simple.value.reduce((a, b) => Math.max(a, b), 0) : Infinity;
  const moves = plan.moves.filter((m) => m.cost < limit);
  if (simple && !moves.some((m) => m.extra)) return simple;
  const full = solveWith(plan, moves, start, { timeLimit, hint: simple, maxStates: 60000 });
  if (full?.settled || !simple) return full;
  return { ...simple, simplified: true };
}

function solveWith(plan, moves, start, { timeLimit, hint = null, maxStates = Infinity }) {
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
    if (states.length > maxStates) return null;
    options.push([]);
    if (plan.isGoal(states[id])) continue;
    for (const move of moves) {
      const raw = move.run(states[id]);
      if (!raw || !raw.length) continue;
      const list = plan.merge(raw).map(([p, s]) => [p, idOf(s)]);
      const stay = list.find(([, to]) => to === id)?.[0] ?? 0;
      if (stay > 1 - 1e-9) continue;
      const rest = list.filter(([, to]) => to !== id);
      options[id].push({ move, stay, cost: move.cost / (1 - stay), p: rest.map(([p]) => p / (1 - stay)), to: rest.map(([, to]) => to) });
    }
  }

  // Leave out anything that can get stuck for good, like corrupting the only copy of an item.
  const size = states.length;
  const best = options.map(() => null);
  for (let stuck = true; stuck; ) {
    // Work back from the finished items. The first way found is also a plan that certainly gets there.
    const into = states.map(() => []);
    options.forEach((list, id) => list.forEach((o) => o.to.forEach((t) => into[t].push(id, o))));
    const reach = states.map(plan.isGoal);
    best.fill(null);
    const queue = reach.flatMap((yes, id) => (yes ? [id] : []));
    for (let q = 0; q < queue.length; q++) {
      const from = into[queue[q]];
      for (let k = 0; k < from.length; k += 2) {
        if (reach[from[k]]) continue;
        reach[from[k]] = true;
        best[from[k]] = from[k + 1];
        queue.push(from[k]);
      }
    }
    if (!reach[0]) return null;
    stuck = false;
    options.forEach((list, id) => {
      const safe = list.filter((o) => o.to.every((t) => reach[t]));
      if (safe.length < list.length) {
        options[id] = safe;
        stuck = true;
      }
    });
  }

  // Policy iteration: price the current plan, then switch to anything cheaper.
  const value = new Float64Array(size);
  // Start from the simpler route where there is one.
  if (hint) {
    states.forEach((s, id) => {
      const known = hint.idOf(s);
      const same = known !== undefined && hint.best[known] && options[id].find((o) => o.move === hint.best[known].move);
      if (same) best[id] = same;
      // For the rest, a similar item without the special mods is a good first guess.
      const like = known ?? hint.idOf({ ...s, desecrated: 0, locked: 0 });
      value[id] = like === undefined ? 0 : hint.value[like];
    });
  }
  const priceOf = (o) => {
    let v = o.cost;
    for (let k = 0; k < o.p.length; k++) v += o.p[k] * value[o.to[k]];
    return v;
  };
  const stop = Date.now() + timeLimit;
  let settled = false;
  for (let round = 0; round < 80 && Date.now() < stop; round++) {
    // Early plans are about to change, so a rough price will do.
    const tolerance = Math.max(1e-6, 10 ** -(1 + round / 2));
    const before = value[0];
    // With a good first guess there's no need to price a plan exactly while it's still changing.
    price(best, value, stop, tolerance, hint && tolerance > 1e-4 ? 150 : 400000);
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
    // The last few switches are between moves that cost nearly the same.
    if (hint && tolerance <= 3.2e-5 && Math.abs(value[0] - before) < 1e-3 * before) {
      price(best, value, stop + timeLimit);
      settled = Date.now() < stop + timeLimit;
      break;
    }
  }
  if (!settled && !hint) price(best, value, stop + timeLimit);
  return { states, options, value, best, settled, idOf: (s) => ids.get(plan.encode(s)), priceOf };
}

// Average cost from every item under a fixed plan: the solution of V = cost + P V.
// Plain repetition closes the gap by the same factor each time once it settles, so measure
// that factor and jump ahead. Crafts that take thousands of tries would crawl otherwise.
function price(best, value, stop, tolerance = 1e-6, sweeps = 400000) {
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
  for (let i = 1; i < sweeps; i++) {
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
export function explain(plan, solution, startId = 0, { runs = 5000, timeLimit = 2500, random = Math.random } = {}) {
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
      // Tries where nothing changed still cost money, and how many there are is luck too.
      const tries = o.stay > 0 ? 1 + Math.floor(Math.log(1 - random()) / Math.log(o.stay)) : 1;
      cost += tries * o.move.cost;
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
  const enough = costs.length >= 200;
  return {
    average: value[startId],
    costs: enough ? costs : null, // what each run cost, cheapest first
    uses: enough ? [...uses].map(([name, n]) => ({ name, count: n / costs.length })).sort((a, b) => b.count - a.count) : [],
    next,
    steps,
    settled: solution.settled,
  };
}
