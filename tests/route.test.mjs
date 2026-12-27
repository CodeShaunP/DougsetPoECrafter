import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseItem } from '../docs/parse.js';
import { familiesFor, satisfies } from '../docs/mods.js';
import { analyze, limitsFor } from '../docs/analyze.js';
import { additions, apply, desecrate, essenceFamilies, OMENS, ORBS, poolAt, REVEAL, stateOf, whyNot, workshop } from '../docs/craft.js';
import { explain, planner, solve } from '../docs/route.js';
import { budgetFor, chanceWithin, craftOrBuy } from '../docs/risk.js';

const read = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url)));
const data = read('../docs/data.json');
const essences = read('../docs/essences.json');
const weights = read('../docs/weights.json');
const { prices } = read('../docs/prices.json');
const items = read('./items.json');
const NORMAL_RING = 'Item Class: Rings\nRarity: Normal\nRuby Ring\n--------\nItem Level: 82\n';

// A repeatable stand-in for Math.random, so these tests always give the same answer.
function dice(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function setup(text) {
  const item = parseItem(data, text);
  const shop = workshop(data, essences, weights, item, limitsFor(item));
  const families = familiesFor(data, item.base);
  essenceFamilies(shop, families).forEach((f, k) => families.set(k, f));
  const goal = (label, tier) => {
    const f = [...families.values()].find((x) => x.label === label);
    assert.ok(f, `no mod called ${label}`);
    return { goal: f.tiers[tier - 1] };
  };
  return { item, shop, families, goal, state: stateOf(item) };
}
const orb = (name) => ORBS.find((o) => o.name === name);
const omen = (name) => OMENS.find((o) => o.name === name);

test('every currency keeps an item legal', () => {
  const random = dice(1);
  for (const name of ['MagicItem', 'RareWithImplicit', 'NewExplicitTypeDefinitions', 'WandRareItem', 'FracturedItem']) {
    const { shop, state } = setup(items[name]);
    const crafted = Math.max(1, state.mods.filter((m) => m.crafted).length); // one sample predates the limit
    const fractured = state.mods.filter((m) => m.fractured);
    let s = state;
    for (let i = 0; i < 600; i++) {
      const usable = [...shop.orbs, ...shop.essences].filter((c) => c.kind !== 'vaal' && !whyNot(shop, s, c));
      if (!usable.length) break;
      s = apply(shop, s, usable[Math.floor(random() * usable.length)], [], random);
      for (const side of ['prefix', 'suffix']) assert.ok(s.mods.filter((m) => m.mod.side === side).length <= shop.limits[side]);
      const groups = s.mods.flatMap((m) => m.mod.groups);
      assert.equal(new Set(groups).size, groups.length, 'two mods from one group');
      assert.ok(s.mods.filter((m) => m.crafted).length <= crafted, 'more than one crafted mod');
      assert.ok(s.mods.filter((m) => m.desecrated).length <= 1, 'more than one desecrated mod');
      assert.ok(!s.mods.some((m) => m.desecrated && m.fractured), 'a desecrated mod was fractured');
      fractured.forEach((f) => assert.ok(s.mods.some((m) => m.mod === f.mod), 'a fractured mod was removed'));
    }
  }
});

test('omens steer what is added and removed', () => {
  const random = dice(2);
  const { shop, state } = setup(items.RareWithImplicit);
  for (let i = 0; i < 50; i++) {
    const two = apply(shop, state, orb('Exalted Orb'), [omen('Omen of Greater Exaltation'), omen('Omen of Sinistral Exaltation')], random);
    assert.equal(two.mods.filter((m) => m.mod.side === 'prefix').length, 3);
    const less = apply(shop, state, orb('Orb of Annulment'), [omen('Omen of Dextral Annulment')], random);
    assert.equal(less.mods.filter((m) => m.mod.side === 'suffix').length, 2);
  }
  assert.match(whyNot(shop, state, orb('Exalted Orb'), [omen('Omen of Dextral Exaltation')]), /No open suffix/);
});

test('better orbs skip low mods but never remove a kind of mod', () => {
  const { shop } = setup(NORMAL_RING);
  const types = (floor) => new Set(poolAt(shop, floor).map((e) => e.mod.type));
  assert.deepEqual(types(50), types(0));
  assert.ok(poolAt(shop, 50).length < poolAt(shop, 0).length);
  assert.ok(!poolAt(shop, 50).some((e) => e.mod.id === 'IncreasedLife5'));
});

test('a crafted mod uses up the only crafted slot', () => {
  const { shop, state } = setup('Item Class: Rings\nRarity: Magic\nRuby Ring\n--------\nItem Level: 82\n--------\n{ Suffix Modifier "of the Brute" (Tier: 8) \u2014 Attribute }\n+8(5-8) to Strength\n');
  const body = shop.essences.find((e) => e.name === 'Essence of the Body');
  const after = apply(shop, state, body);
  assert.equal(after.rarity, 'Rare');
  assert.ok(after.mods.some((m) => m.crafted && /maximum Life/.test(m.mod.text)));
  for (const e of shop.essences.filter((x) => x.kind === 'swap')) assert.ok(whyNot(shop, after, e));
});

test('a fire mod stops cold spell mods from being added', () => {
  const { shop } = setup('Item Class: Wands\nRarity: Normal\nAttuned Wand\n--------\nItem Level: 82\n');
  const fire = data.mods.find((m) => m.id === 'GlobalFireSpellGemsLevelWeaponPrefix1');
  const pool = additions(shop, { rarity: 'Rare', mods: [{ mod: fire }] }, 0);
  assert.ok(pool.length > 0);
  assert.ok(!pool.some((e) => /Freeze Buildup|Cold Spell/.test(e.mod.text)));
});

// The route finder works on a simplified item. Playing its plan on full items should cost
// about what it promised.
const cheapFracture = { ...prices, 'Fracturing Orb': 5 };
for (const [title, text, wanted, basePrice, uses, cost = prices, runs = 1500] of [
  ['one mod on a used ring', items.RareWithImplicit, [['+# to maximum Life', 3]], null],
  ['two mods on a new ring', NORMAL_RING, [['+# to maximum Life', 3], ['+#% to Fire Resistance', 3]], 5],
  ['three mods with starting over', items.RareWithImplicit, [['+# to maximum Life', 3], ['+#% to Fire Resistance', 3], ['+#% to Cold Resistance', 3]], 5],
  ['a desecrated mod', NORMAL_RING, [['#% increased Skill Speed', 1], ['+# to maximum Life', 3]], 5, 'desecrate'],
  ['a corrupted enchantment', NORMAL_RING.replace('Rings', 'Gloves').replace('Ruby Ring', 'Stocky Mitts'), [['+1 to Maximum Frenzy Charges', 1], ['+# to maximum Life', 5]], 5, 'vaal'],
  ['a fractured essence mod', NORMAL_RING, [['+20% to Maximum Quality', 1], ['+#% to Fire Resistance', 3]], 5, 'swap'],
  ['an essence that picks at random', NORMAL_RING.replace('Rings', 'Amulets').replace('Ruby Ring', 'Gold Amulet'), [['#% increased Strength', 1], ['+# to maximum Life', 4]], 5, 'swap'],
  ['a random attribute on a base that can’t roll it', NORMAL_RING.replace('Rings', 'Boots').replace('Ruby Ring', 'Rough Greaves'), [['+# to Intelligence', 1], ['+# to maximum Life', 4]], 5, 'essence'],
  ['fracturing', NORMAL_RING, [['+# to maximum Life', 2], ['+#% to Fire Resistance', 2], ['+#% to Cold Resistance', 2]], 400, 'fracture', cheapFracture],
]) {
  test(`the promised cost holds up in play: ${title}`, () => {
    const { shop, goal, state } = setup(text);
    const plan = planner(shop, wanted.map((w) => goal(...w)), cost, basePrice);
    const solution = solve(plan, plan.shorten(state));
    assert.ok(solution.settled);
    const random = dice(3);
    const used = new Set();
    const played = [];
    for (let r = 0; r < runs; r++) {
      let spent = 0;
      for (let s = state; ; ) {
        const short = plan.shorten(s);
        if (plan.isGoal(short)) break;
        const { move } = solution.best[solution.idOf(short)];
        spent += move.cost;
        used.add(move.currency.kind);
        if (move.currency.kind === 'restart') s = { rarity: 'Normal', mods: [] };
        else {
          assert.equal(whyNot(shop, s, move.currency, move.omens), null);
          s = apply(shop, s, move.currency, move.omens, random, plan.choose);
        }
      }
      played.push(spent);
    }
    const total = played.reduce((a, b) => a + b, 0);
    if (uses) assert.ok(used.has(uses), `never used ${uses}`);
    const ratio = total / runs / solution.value[0];
    assert.ok(ratio > 0.85 && ratio < 1.15, `played ${(total / runs).toFixed(1)}, promised ${solution.value[0].toFixed(1)}`);
    const shown = explain(plan, solution, 0, { random: dice(4) });
    assert.ok(shown.steps.length && shown.next.length);
    // The budget odds have to hold up as well, not only the average.
    for (const share of [0.5, 0.9, 0.95]) {
      const budget = budgetFor(shown.costs, share);
      const really = played.filter((c) => c <= budget).length / runs;
      const promised = chanceWithin(shown.costs, budget);
      assert.ok(Math.abs(really - promised) < 0.06, `a budget of ${budget.toFixed(1)} finished ${really}, promised ${promised}`);
    }
  });
}

test('budget odds read the runs correctly', () => {
  const costs = [1, 2, 2, 4, 10];
  assert.deepEqual([0, 1, 2, 3, 10, 99].map((b) => chanceWithin(costs, b)), [0, 0.2, 0.6, 0.6, 1, 1]);
  assert.deepEqual([0.01, 0.2, 0.5, 0.6, 0.8, 1].map((q) => budgetFor(costs, q)), [1, 1, 2, 2, 4, 10]);
});

test('craft or buy goes by the average, and calls small gaps too close', () => {
  const costs = [1, 1, 1, 1, 46]; // averages 10, but usually costs 1
  assert.deepEqual(craftOrBuy(10, costs, 5), { cheaper: 'buy', chance: 0.8 });
  assert.deepEqual(craftOrBuy(10, costs, 50), { cheaper: 'craft', chance: 1 });
  assert.equal(craftOrBuy(10, costs, 9).cheaper, 'close');
  assert.equal(craftOrBuy(10, costs, 11).cheaper, 'close');
  assert.equal(craftOrBuy(10, null, 50).chance, null);
});

test('tries that change nothing add to the spread, not only to the average', () => {
  // One move that works one time in ten: finishing within ten tries is 1 - 0.9^10.
  const move = { currency: { name: 'Test Orb', kind: 'test' }, omens: [], cost: 1 };
  const step = { move, stay: 0.9, cost: 10, p: [1], to: [1] };
  const solution = { states: [{ goals: [0] }, { goals: [2] }], options: [[step], []], value: [10, 0], best: [step, null], settled: true, priceOf: () => 10 };
  const { costs } = explain({}, solution, 0, { runs: 20000, random: dice(5) });
  assert.equal(costs[0], 1);
  assert.ok(Math.abs(chanceWithin(costs, 10) - (1 - 0.9 ** 10)) < 0.015);
  assert.ok(Math.abs(costs.reduce((a, b) => a + b, 0) / costs.length - 10) < 0.3);
});

test('goals only an essence can give, and goals nothing can give', () => {
  const { shop, goal, state } = setup(items.ArmourHighValueRareItem.replace(/\{ Suffix Modifier "of the Essence"[\s\S]*?(?=-{8})/, ''));
  const plan = planner(shop, [goal('#% increased maximum Life', 1)], prices);
  const solution = solve(plan, plan.shorten(state));
  assert.equal(explain(plan, solution).steps.at(-1).name, 'Perfect Essence of the Body');
  // A Vaal Orb can miss, and without starting over there's no second try.
  const life = goal('+# to maximum Life', 5);
  const enchant = { goal: shop.enchants[0] };
  const once = planner(shop, [life, enchant], prices);
  assert.equal(solve(once, once.shorten(state)), null);
  const again = planner(shop, [life, enchant], prices, 5);
  assert.ok(solve(again, again.shorten(state)).settled);
});

test('every essence-only mod gets a route on every kind of item', () => {
  const seen = new Set();
  let checked = 0;
  for (const [itemClass, bases] of Object.entries(data.bases)) {
    for (const [name, { tags }] of Object.entries(bases)) {
      const kind = [itemClass, ...tags.filter((t) => t.endsWith('_armour'))].join();
      if (seen.has(kind)) continue;
      seen.add(kind);
      const { item, shop, state } = setup(`Item Class: ${itemClass}\nRarity: Normal\n${name}\n--------\nItem Level: 82\n`);
      if (!shop.entries.length) continue; // no ordinary mods in the game data, so it can't be made Magic
      for (const family of essenceFamilies(shop, familiesFor(data, item.base)).values()) {
        const plan = planner(shop, [{ goal: family.tiers[0] }], prices, 5);
        assert.ok(solve(plan, plan.shorten(state))?.settled, `${kind}: ${family.label}`);
        checked++;
      }
    }
  }
  assert.ok(checked > 400, `only ${checked} checked`);
});

test('an essence with several mods picks each one equally often, and never doubles a group', () => {
  const { shop, state } = setup(items.RareWithImplicit);
  const essence = shop.essences.find((e) => e.name === 'Essence of the Infinite');
  assert.equal(essence.mods.length, 3);
  const random = dice(8);
  const strength = state.mods.find((m) => m.mod.type === 'Strength');
  const magic = (mods) => ({ rarity: 'Magic', mods });
  const count = (from) => {
    const seen = {};
    for (let i = 0; i < 3000; i++) {
      const { type } = apply(shop, from, essence, [], random).mods.at(-1).mod;
      seen[type] = (seen[type] ?? 0) + 1;
    }
    return seen;
  };
  const free = count(magic([]));
  for (const type of ['Strength', 'Dexterity', 'Intelligence']) assert.ok(Math.abs(free[type] / 3000 - 1 / 3) < 0.04);
  assert.deepEqual(Object.keys(count(magic([strength]))).sort(), ['Dexterity', 'Intelligence']);
});

test('the Essence of the Breach fractures its mod, so it needs an item without one', () => {
  const { shop, state } = setup(items.RareWithImplicit);
  const breach = shop.essences.find((e) => e.name === 'Essence of the Breach');
  const [first, ...rest] = state.mods.map((m) => ({ ...m, fractured: false, crafted: false }));
  assert.equal(whyNot(shop, { ...state, mods: [first, ...rest] }, breach), null);
  assert.match(whyNot(shop, { ...state, mods: [{ ...first, fractured: true }, ...rest] }, breach), /fractured/);
  const done = apply(shop, { ...state, mods: [first, ...rest] }, breach, [], dice(9));
  const quality = done.mods.find((m) => m.mod.type === 'LocalMaximumQuality');
  assert.ok(quality.fractured && quality.crafted);
});

test('an alloy counts towards the tiers its numbers reach', () => {
  const { shop, goal, state } = setup('Item Class: Staves\nRarity: Normal\nAshen Staff\n--------\nItem Level: 82\n');
  const alloy = shop.essences.find((e) => e.mods[0].id === 'AlloyExposureEffect1');
  const [first, second] = [1, 2].map((tier) => goal('#% increased Exposure Effect', tier));
  assert.equal(satisfies(alloy.mods[0], second.goal), true);
  assert.equal(satisfies(alloy.mods[0], first.goal), false);
  const uses = (g) => planner(shop, [g], prices, 5).moves.some((m) => m.currency === alloy);
  assert.deepEqual([uses(first), uses(second)], [false, true]);
  assert.ok(solve(planner(shop, [second], prices, 5), planner(shop, [second], prices, 5).shorten(state)).settled);
});

test('only one essence-only mod fits on an item', () => {
  const { item, families, goal } = setup('Item Class: Body Armours\nRarity: Normal\nRusted Cuirass\n--------\nItem Level: 82\n');
  const want = (label) => ({ key: [...families.values()].find((f) => f.label === label).key, tier: 1 });
  const [life, chaos] = ['#% increased maximum Life', '#% of Physical Damage from Hits taken as Chaos Damage'].map(want);
  assert.equal(analyze(item, families, [life]).possible, true);
  assert.match(analyze(item, families, [life, chaos]).problems[0], /only one crafted mod/);
  const mod = { ...goal('#% increased maximum Life', 1).goal };
  const has = (extra) => ({ ...item, rarity: 'Rare', mods: [{ mod, family: life.key, side: 'prefix', text: '', crafted: true, ...extra }] });
  assert.match(analyze(has({}), families, [life, chaos]).problems[0], /only one crafted mod/);
  assert.equal(analyze(has({}), families, [chaos]).possible, true);
  assert.equal(analyze(has({ fractured: true }), families, [chaos]).possible, false);
});

test('reads the passive an Essence of Delirium picked', () => {
  const { item } = setup('Item Class: Body Armours\nRarity: Rare\nX\nRusted Cuirass\n--------\nItem Level: 82\n--------\n{ Crafted Prefix Modifier "Essence\'s" }\nAllocates Heavy Armour\n');
  assert.equal(item.mods[0].mod?.type, 'EssenceGrantedPassive');
});

test('fracturing needs four mods that can be fractured, and skips the desecrated one', () => {
  const { shop, state } = setup(items.RareWithImplicit);
  const four = { rarity: 'Rare', mods: state.mods.slice(0, 4).map((m) => ({ ...m, fractured: false })) };
  assert.equal(four.mods.length, 4);
  const marked = { ...four, mods: four.mods.map((m, i) => ({ ...m, desecrated: i === 0 })) };
  assert.match(whyNot(shop, marked, orb('Fracturing Orb')), /4 mods/);
  assert.equal(whyNot(shop, four, orb('Fracturing Orb')), null);
  const done = apply(shop, four, orb('Fracturing Orb'), [], dice(5));
  assert.equal(done.mods.filter((m) => m.fractured).length, 1);
  assert.match(whyNot(shop, done, orb('Fracturing Orb')), /Already/);
});

test('a bone offers three mods for one side, mostly with one that is desecrated only', () => {
  const { shop, state } = setup(items.RareWithImplicit);
  const [gnawed, preserved, ancient] = shop.orbs.filter((o) => o.kind === 'desecrate');
  assert.equal(preserved.name, 'Preserved Collarbone');
  assert.match(whyNot(shop, state, gnawed), /item level 64/);
  assert.match(whyNot(shop, state, preserved, [omen('Omen of Dextral Necromancy')]), /No open suffix/);
  const random = dice(6);
  const seen = [0, 0, 0, 0];
  const tries = 20000;
  for (let i = 0; i < tries; i++) {
    const { side, item, draw } = desecrate(shop, state, preserved, [], random);
    const shown = draw();
    assert.equal(item.mods.length, state.mods.length); // there was room, so nothing was removed
    assert.equal(new Set(shown).size, 3);
    assert.ok(shown.every((m) => m.side === side));
    seen[shown.filter((m) => m.domain === 'desecrated').length]++;
  }
  REVEAL.forEach((p, k) => assert.ok(Math.abs(seen[k] / tries - p) < 0.01, `${k}: ${seen[k] / tries}`));
  for (let i = 0; i < 200; i++) {
    const shown = desecrate(shop, state, preserved, [omen('Omen of the Liege')], random).draw();
    assert.ok(shown.some((m) => m.name.includes('Amanamu')));
    assert.ok(desecrate(shop, state, ancient, [], random).draw().every((m) => m.domain === 'desecrated' || poolAt(shop, 40).some((e) => e.mod === m)));
  }
  const once = apply(shop, state, preserved, [], random);
  assert.match(whyNot(shop, once, preserved), /Already/);
  const light = apply(shop, once, orb('Orb of Annulment'), [omen('Omen of Light')], random);
  assert.deepEqual(light.mods, state.mods);
  // On a full item a random mod makes room.
  let full = once;
  while (full.mods.length < 6) full = apply(shop, full, orb('Exalted Orb'), [], random);
  full = { ...full, mods: full.mods.map((m) => ({ ...m, desecrated: false })) };
  assert.equal(apply(shop, full, preserved, [], random).mods.length, 6);
});

test('a Vaal Orb ends the crafting', () => {
  const { shop, state } = setup(items.RareWithImplicit);
  const random = dice(7);
  const seen = {};
  for (let i = 0; i < 4000; i++) {
    const after = apply(shop, state, orb('Vaal Orb'), [], random);
    seen[after.corrupted] = (seen[after.corrupted] ?? 0) + 1;
    assert.equal(after.mods.length, state.mods.length);
    assert.equal(Boolean(after.enchant), after.corrupted === 'enchant');
    for (const c of [...shop.orbs, ...shop.essences]) assert.match(whyNot(shop, after, c) ?? '', /./);
  }
  assert.equal(Object.keys(seen).length, 4);
  for (const n of Object.values(seen)) assert.ok(Math.abs(n / 4000 - 0.25) < 0.03);
  assert.notEqual(apply(shop, state, orb('Vaal Orb'), [omen('Omen of Corruption')], random).corrupted, 'nothing');
});

test('jewels take bones and enchantments of their own', () => {
  const { shop } = setup('Item Class: Jewels\nRarity: Rare\nX\nRuby\n--------\nItem Level: 80\n--------\n{ Prefix Modifier "x" }\n1');
  assert.deepEqual(shop.orbs.filter((o) => o.kind === 'desecrate').map((o) => o.name), ['Preserved Cranium']);
  assert.ok(shop.enchants.some((m) => /Corrupted Blood/.test(m.text)));
  assert.ok(!setup(NORMAL_RING).shop.enchants.some((m) => /Corrupted Blood/.test(m.text)));
});

test('measured odds are used where they exist, and guesses fill the gaps', () => {
  const item = (itemClass, base) => setup(`Item Class: ${itemClass}\nRarity: Normal\n${base}\n--------\nItem Level: 82\n`).shop;
  const table = weights.weights['Boots|str'];
  const boots = item('Boots', 'Rough Greaves');
  // A patch can add or rename mods before the measurements catch up, so leave some room.
  assert.ok(boots.guessed < boots.entries.length / 5);
  for (const { mod, weight } of boots.entries) if (mod.id in table) assert.equal(weight, table[mod.id]);
  const bow = item('Bows', 'Crude Bow');
  assert.ok(bow.guessed > 0 && bow.guessed < bow.entries.length / 3);
  const jewel = item('Jewels', 'Ruby');
  assert.equal(jewel.guessed, jewel.entries.length);
  for (const { entries } of [boots, bow, jewel]) for (const e of entries) assert.ok(e.weight > 0);
});

test('measured weights still match the game data', () => {
  const ids = new Set(data.mods.map((m) => m.id));
  const used = Object.entries(weights.weights).flatMap(([key, table]) => {
    assert.ok(data.bases[key.split('|')[0]], key);
    return Object.keys(table);
  });
  assert.ok(used.filter((id) => ids.has(id)).length > used.length * 0.8);
});

test('a step shows the chance of the mod it says it gives', () => {
  const { shop, goal, state } = setup('Item Class: Boots\nRarity: Normal\nRough Greaves\n--------\nItem Level: 82\n');
  const speed = goal('35% increased Movement Speed', 1);
  const plan = planner(shop, [speed], prices, 5);
  const start = plan.shorten(state);
  const [step] = explain(plan, solve(plan, start), 0, { runs: 0 }).steps;
  assert.deepEqual(step.gets, [0]);
  const currency = orb(step.name);
  const random = dice(3);
  const tries = 40000;
  let hits = 0;
  for (let i = 0; i < tries; i++) if (apply(shop, state, currency, [], random).mods.some((m) => m.mod === speed.goal)) hits++;
  assert.ok(Math.abs(step.chance - hits / tries) < 0.003, `${step.chance} promised, ${hits / tries} in play`);
});

test('borrowed data keeps its credit and license', () => {
  for (const file of [weights, essences]) {
    assert.match(file.license, /CC BY-NC-SA 3\.0/);
    assert.ok(file.source && file.changes);
  }
  assert.match(weights.author, /Prohibited Library/);
});
