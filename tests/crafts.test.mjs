import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { deflateRawSync } from 'node:zlib';
import { cleanCraft, fromLink, goalIds, goalsFrom, isLink, readCrafts, sameCraft, toLink, writeCrafts } from '../docs/crafts.js';
import { familiesFor } from '../docs/mods.js';
import { parseItem } from '../docs/parse.js';

const read = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url)));
const data = read('../docs/data.json');
const items = read('./items.json');
const source = items.RareItem;
const families = familiesFor(data, parseItem(data, source).base);
const targets = [...families.values()].slice(0, 4).map((f) => ({ key: f.key, tier: Math.min(2, f.tiers.length) }));
const craft = { name: 'Bogenschütze “弓” 🏹', source, goals: goalIds(families, targets), basePrice: 0, startOver: false, budget: 3, buyPrice: 7 };
const pack = (value) => `#craft=${deflateRawSync(typeof value === 'string' ? value : JSON.stringify(value)).toString('base64url')}`;
const storage = (first) => {
  const map = new Map(first);
  return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v) };
};

test('a link brings back the item, goal and settings, but not the budget or prices', async () => {
  const link = await toLink(craft);
  assert.ok(isLink(link));
  assert.match(link, /^#craft=[\w-]+$/);
  const back = await fromLink(link);
  for (const field of ['name', 'source', 'goals', 'basePrice', 'startOver']) assert.deepEqual(back[field], craft[field]);
  assert.equal(back.budget, null);
  assert.equal(back.buyPrice, null);
  assert.deepEqual(goalsFrom(families, back.goals), { targets, lost: 0 });
});

test('links stay short enough for a chat message', async () => {
  for (const [name, text] of Object.entries(items)) {
    if (name === '_source') continue;
    const link = await toLink({ ...craft, source: text });
    assert.ok(link.length < 1800, `${name}: ${link.length} characters`);
  }
});

test('damaged and hostile links are turned away', async () => {
  const link = await toLink(craft);
  const bad = [link.slice(0, -20), '#craft=', '#craft=%%%', pack('not json'), pack('null'), pack({ goals: [] }), pack({ source: 5, goals: [] }), pack({ source, goals: 'x' }), pack({ source: 'a'.repeat(5_000_000), goals: [] })];
  for (const hash of bad) assert.equal(await fromLink(hash), null, hash.slice(0, 60));
  const odd = await fromLink(pack({ source, goals: [1, null, 'A'], name: {}, basePrice: -4, budgetUnit: 'Mirror' }));
  assert.deepEqual([odd.goals, odd.name, odd.basePrice, odd.budgetUnit], [['A'], '', null, 'Divine Orb']);
});

test('goals survive a patch that adds a tier, and removed mods are counted', () => {
  const [first] = targets;
  const old = families.get(first.key);
  const patched = new Map(families).set(first.key, { ...old, tiers: [{ id: 'New1' }, ...old.tiers] });
  assert.deepEqual(goalsFrom(patched, [craft.goals[0]]), { targets: [{ key: first.key, tier: first.tier + 1 }], lost: 0 });
  assert.deepEqual(goalsFrom(families, ['Gone1', craft.goals[1], craft.goals[1]]), { targets: [targets[1]], lost: 1 });
});

test('saved crafts are read back, and unreadable storage is an empty list', () => {
  const shelf = storage();
  const saved = cleanCraft({ ...craft, id: 'a', buyUnit: 'Exalted Orb' });
  assert.ok(writeCrafts(shelf, [saved]));
  assert.deepEqual(readCrafts(shelf), [saved]);
  assert.ok(sameCraft(saved, { ...craft, goals: [...craft.goals].reverse() }));
  assert.ok(!sameCraft(saved, { ...craft, goals: craft.goals.slice(1) }));
  assert.deepEqual(readCrafts(storage([['crafts', '{oops']])), []);
  assert.equal(writeCrafts({ setItem() { throw new Error('full'); } }, []), false);
});
