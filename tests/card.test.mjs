import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseItem } from '../docs/parse.js';
import { rolled, setWords, underline, values } from '../docs/card.js';

const read = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url)));
const data = read('../docs/data.json');
const items = read('./items.json');
setWords(data.words);

test('keeps the parts of an item that only the picture of it needs', () => {
  assert.deepEqual(parseItem(data, items.ItemAllTheModifierTypes).card, {
    properties: [
      ['Quality', '+20% (augmented)'], ['Physical Damage', '74-231 (augmented)'], ['Lightning Damage', '10-273 (lightning)'],
      ['Critical Hit Chance', '5.00%'], ['Attacks per Second', '1.89 (augmented)'], ['Reload Time', '0.93 (augmented)'],
    ],
    requires: 'Level 78, 89 Str, 89 Dex',
    enchants: ['45% increased Elemental Damage with Attacks'],
    runes: ['18% increased Physical Damage', 'Gain 30 Mana per enemy killed'],
    implicits: ['Loads an additional bolt'],
    skills: ['Grants Skill: Level 18 Cackling Companions'],
  });
  assert.deepEqual(parseItem(data, items.TwoImplicitItem).card.implicits.map(rolled), ['14% reduced Charm Charges used', 'Has 2 Charm Slots']);
  assert.deepEqual(parseItem(data, items.RareWithImplicit).card.properties, []);
});

test('colours the values the game marks', () => {
  assert.deepEqual(values('Level 75, 67 (augmented) Str, 9 (unmet) Int'), [
    ['Level 75, ', 'plain'], ['67', 'augmented'], [' Str, ', 'plain'], ['9', 'unmet'], [' Int', 'plain'],
  ]);
});

test('underlines the words the game underlines', () => {
  const lined = (text, mod) => underline(text, mod).filter(([, on]) => on).map(([word]) => word);
  const { mods } = parseItem(data, items.SpectreIncSpirit);
  const allies = mods.find((m) => m.text.startsWith('Allies'));
  assert.deepEqual(lined(rolled(allies.text), allies.mod), ['Allies', 'Presence', 'Attack', 'Lightning']);
  assert.deepEqual(lined('+8% to all Elemental Resistances'), ['Elemental', 'Resistances']);
  assert.equal(underline(allies.text, allies.mod).map(([piece]) => piece).join(''), allies.text);
});
