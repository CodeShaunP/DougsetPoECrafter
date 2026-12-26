import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseItem } from '../docs/parse.js';
import { familiesFor } from '../docs/mods.js';
import { limitsFor } from '../docs/analyze.js';
import { additions, apply, essenceFamilies, OMENS, ORBS, poolAt, stateOf, whyNot, workshop } from '../docs/craft.js';
import { explain, planner, solve } from '../docs/route.js';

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
    const f = [...families.values()].find((x) => x.label === label && !x.desecrated);
    assert.ok(f, `no mod called ${label}`);
    return { goal: f.tiers[tier - 1] };
  };
  return { item, shop, goal, state: stateOf(item) };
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
      const usable = [...ORBS, ...shop.essences].filter((c) => !whyNot(shop, s, c));
      if (!usable.length) break;
      s = apply(shop, s, usable[Math.floor(random() * usable.length)], [], random);
      for (const side of ['prefix', 'suffix']) assert.ok(s.mods.filter((m) => m.mod.side === side).length <= shop.limits[side]);
      const groups = s.mods.flatMap((m) => m.mod.groups);
      assert.equal(new Set(groups).size, groups.length, 'two mods from one group');
      assert.ok(s.mods.filter((m) => m.crafted).length <= crafted, 'more than one crafted mod');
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
for (const [title, text, wanted, basePrice] of [
  ['one mod on a used ring', items.RareWithImplicit, [['+# to maximum Life', 3]], null],
  ['two mods on a new ring', NORMAL_RING, [['+# to maximum Life', 3], ['+#% to Fire Resistance', 3]], 5],
  ['three mods with starting over', items.RareWithImplicit, [['+# to maximum Life', 3], ['+#% to Fire Resistance', 3], ['+#% to Cold Resistance', 3]], 5],
]) {
  test(`the promised cost holds up in play: ${title}`, () => {
    const { shop, goal, state } = setup(text);
    const plan = planner(shop, wanted.map((w) => goal(...w)), prices, basePrice);
    const solution = solve(plan, plan.shorten(state));
    assert.ok(solution.settled);
    const random = dice(3);
    const runs = 1500;
    let total = 0;
    for (let r = 0; r < runs; r++) {
      for (let s = state; ; ) {
        const short = plan.shorten(s);
        if (plan.isGoal(short)) break;
        const { move } = solution.best[solution.idOf(short)];
        total += move.cost;
        if (move.currency.kind === 'restart') s = { rarity: 'Normal', mods: [] };
        else {
          assert.equal(whyNot(shop, s, move.currency, move.omens), null);
          s = apply(shop, s, move.currency, move.omens, random);
        }
      }
    }
    const ratio = total / runs / solution.value[0];
    assert.ok(ratio > 0.85 && ratio < 1.15, `played ${(total / runs).toFixed(1)}, promised ${solution.value[0].toFixed(1)}`);
    const shown = explain(plan, solution, 0, { random: dice(4) });
    assert.ok(shown.half < shown.nine && shown.steps.length && shown.next.length);
  });
}

test('goals only an essence can give, and goals nothing can give', () => {
  const { shop, goal, state } = setup(items.ArmourHighValueRareItem.replace(/\{ Suffix Modifier "of the Essence"[\s\S]*?(?=-{8})/, ''));
  const plan = planner(shop, [goal('#% increased maximum Life', 1)], prices);
  const solution = solve(plan, plan.shorten(state));
  assert.equal(explain(plan, solution).steps.at(-1).name, 'Perfect Essence of the Body');
  const desecrated = [...familiesFor(data, shop.base).values()].find((f) => f.desecrated);
  const none = planner(shop, [{ goal: desecrated.tiers[0] }], prices, 5);
  assert.equal(solve(none, none.shorten(state)), null);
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
