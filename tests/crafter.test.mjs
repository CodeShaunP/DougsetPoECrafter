import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseItem } from '../docs/parse.js';
import { familiesFor } from '../docs/mods.js';
import { analyze, limitsFor } from '../docs/analyze.js';

const read = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url)));
const data = read('../docs/data.json');
const items = read('./items.json');
const open = (name, edit = (t) => t) => {
  const item = parseItem(data, edit(items[name]));
  return { item, families: familiesFor(data, item.base) };
};
const key = (families, side, label, desecrated = false) => {
  const hits = [...families.values()].filter((f) => f.side === side && f.label === label && f.desecrated === desecrated);
  assert.equal(hits.length, 1, `${hits.length} families match ${label}`);
  return hits[0].key;
};

test('our tiers match the tiers printed by the game', () => {
  // Mods that changed or stopped rolling since these items were copied.
  const changed = ['of Ruin', 'of Calamity', 'of the Drought', 'Malignant', 'of the Essence', 'of Infamy'];
  let compared = 0;
  for (const name of Object.keys(items)) {
    if (/^(_|Unique|RareMap|RequiresOne)/.test(name)) continue;
    const { item, families } = open(name);
    for (const m of item.mods) {
      assert.ok(m.mod, `${name}: ${m.name} was not recognised`);
      if (changed.includes(m.name)) continue;
      assert.equal(families.get(m.family).tiers.indexOf(m.mod) + 1, m.tier, `${name}: ${m.name}`);
      compared++;
    }
  }
  assert.ok(compared > 40, `only ${compared} compared`);
});

test('reads base, level and special mods', () => {
  const { item } = open('NewExplicitTypeDefinitions');
  assert.equal(item.baseName, 'Gold Amulet');
  assert.equal(item.level, 81);
  assert.equal(item.mods.find((m) => m.name === 'of the Ice').fractured, true);
  assert.equal(item.mods.find((m) => m.name === 'of Amanamu').desecrated, true);
  assert.equal(open('NormalItem').item.baseName, 'Divine Crown');
  assert.equal(open('MagicItem').item.baseName, 'Temple Maul');
  assert.deepEqual(open('ItemAllTheModifierTypes').item.flags, ['Corrupted']);
  assert.equal(open('FracturedItemNoModMarked').item.unknownFracture, true);
});

test('explains what is wrong with text it cannot use', () => {
  assert.throws(() => parseItem(data, 'hello'), /Ctrl\+Alt\+C/);
  assert.throws(() => open('UniqueItem'), /Unique/);
  assert.throws(() => open('RareMap'), /supported/);
  assert.throws(() => open('RequiresOneAttribute'), /unidentified/);
  assert.throws(() => open('RareItem', (t) => t.replace(/^\{.*\n/gm, '')), /mod tiers/);
});

test('sorts wanted mods into done, upgrade and missing', () => {
  const { item, families } = open('RareWithImplicit');
  const cold = key(families, 'suffix', '+#% to Cold Resistance');
  const str = key(families, 'suffix', '+# to Strength');
  const life = key(families, 'prefix', '+# to maximum Life');
  const r = analyze(item, families, [{ key: cold, tier: 2 }, { key: str, tier: 7 }, { key: life, tier: 3 }]);
  assert.deepEqual(r.wants.map((w) => w.status), ['upgrade', 'done', 'missing']);
  assert.equal(r.possible, true);
  assert.equal(r.slots.prefix.remove, 0);
  assert.equal(r.slots.suffix.remove, 0);
});

test('a full side needs a removal to make room', () => {
  const { item, families } = open('RareWithImplicit');
  const fire = key(families, 'suffix', '+#% to Fire Resistance');
  const r = analyze(item, families, [{ key: fire, tier: 4 }]);
  assert.equal(r.slots.suffix.remove, 1);
  assert.equal(r.extras.filter((e) => e.reason === 'space').length, 3);
});

test('item level limits tiers', () => {
  const { item, families } = open('RareWithImplicit');
  const fire = key(families, 'suffix', '+#% to Fire Resistance');
  const r = analyze(item, families, [{ key: fire, tier: 1 }]);
  assert.equal(r.possible, false);
  assert.match(r.wants[0].notes[0], /item level 82.*Tier 2/);
});

test('fractured mods block tiers and slots', () => {
  const { item, families } = open('NewExplicitTypeDefinitions');
  const cold = key(families, 'suffix', '+#% to Cold Resistance');
  const locked = open('NewExplicitTypeDefinitions', (t) => t.replace('Item Level: 81', 'Item Level: 82')).item;
  assert.equal(analyze(locked, families, [{ key: cold, tier: 1 }]).possible, false);
  const three = ['+#% to Fire Resistance', '+#% to Lightning Resistance', '+# to Strength'].map((l) => ({ key: key(families, 'suffix', l), tier: 5 }));
  assert.match(analyze(item, families, three).problems[0], /fractured/);
});

test('mods from one group cannot be combined', () => {
  const { item, families } = open('RareItem');
  const groups = new Map();
  let pair;
  for (const f of families.values()) {
    if (groups.has(f.groups[0])) { pair = [groups.get(f.groups[0]), f]; break; }
    groups.set(f.groups[0], f);
  }
  const r = analyze(item, families, pair.map((f) => ({ key: f.key, tier: f.tiers.length })));
  assert.match(r.problems[0], /same item/);
});

test('fire and cold spell mods exclude each other on wands', () => {
  const item = parseItem(data, 'Item Class: Wands\nRarity: Normal\nAttuned Wand\n--------\nItem Level: 82\n');
  const families = familiesFor(data, item.base);
  const fire = key(families, 'prefix', '+4 to Level of all Fire Spell Skills');
  const freeze = key(families, 'suffix', '#% increased Freeze Buildup');
  const ignite = key(families, 'suffix', '#% increased Flammability Magnitude');
  const check = (other) => analyze(item, families, [{ key: fire, tier: 4 }, { key: other, tier: 5 }]);
  assert.match(check(freeze).problems[0], /blocks the other/);
  assert.equal(check(ignite).possible, true);
});

test('corrupted items cannot be changed, but can already be finished', () => {
  const { item, families } = open('ItemAllTheModifierTypes');
  const speed = item.mods.find((m) => m.name === 'of Acclaim').family;
  assert.equal(analyze(item, families, [{ key: speed, tier: 1 }]).finished, true);
  const other = [...families.keys()].find((k) => !item.mods.some((m) => m.family === k));
  assert.match(analyze(item, families, [{ key: other, tier: families.get(other).tiers.length }]).problems.at(-1), /corrupted/);
});

test('prefix and suffix limits', () => {
  assert.deepEqual(limitsFor(open('RareItem').item), { prefix: 3, suffix: 3 });
  const changed = open('RareWithImplicit', (t) => t.replace('+8(7-10)% to all Elemental Resistances', '+1 Prefix Modifier allowed\n-1 Suffix Modifier allowed'));
  assert.deepEqual(limitsFor(changed.item), { prefix: 4, suffix: 2 });
  const jewel = parseItem(data, 'Item Class: Jewels\nRarity: Normal\nRuby\n--------\nItem Level: 80\n');
  assert.deepEqual(limitsFor(jewel), { prefix: 2, suffix: 2 });
});

test('a corrupted enchantment counts as done, and only one fits', () => {
  const text = 'Item Class: Gloves\nRarity: Normal\nStocky Mitts\n--------\nItem Level: 80\n--------\n+1 to Maximum Frenzy Charges (enchant)\n--------\nCorrupted\n';
  const item = parseItem(data, text);
  const families = familiesFor(data, item.base);
  const [frenzy, other] = [...families.values()].filter((f) => f.enchant).sort((a, b) => /Frenzy/.test(b.label) - /Frenzy/.test(a.label));
  assert.equal(analyze(item, families, [{ key: frenzy.key, tier: 1 }]).finished, true);
  assert.match(analyze(item, families, [{ key: frenzy.key, tier: 1 }, { key: other.key, tier: 1 }]).problems[0], /only one enchantment/);
  // An explicit mod of the same kind doesn't clash with it.
  const belt = parseItem(data, 'Item Class: Belts\nRarity: Normal\nRawhide Belt\n--------\nItem Level: 80\n');
  const life = [...familiesFor(data, belt.base).values()].filter((f) => /to maximum Life$/.test(f.label));
  assert.equal(life.length, 2);
  assert.equal(analyze(belt, familiesFor(data, belt.base), life.map((f) => ({ key: f.key, tier: 1 }))).possible, true);
});
