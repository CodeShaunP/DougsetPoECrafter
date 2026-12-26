// What each currency does to an item. Used by both the route finder and the practice bench.
import { canSpawn, familyKey, labelOf } from './mods.js';
import { guessWeight } from './weights.js';

export const other = (side) => (side === 'prefix' ? 'suffix' : 'prefix');
const SIDES = ['prefix', 'suffix'];

// Greater and Perfect orbs only add mods of at least this level.
const orb = (name, kind, floors) =>
  ['', 'Greater ', 'Perfect '].map((grade, i) => ({ name: grade + name, kind, floor: floors[i] }));

export const ORBS = [
  ...orb('Orb of Transmutation', 'transmute', [0, 44, 70]),
  ...orb('Orb of Augmentation', 'augment', [0, 44, 70]),
  ...orb('Regal Orb', 'regal', [0, 35, 50]),
  { name: 'Orb of Alchemy', kind: 'alchemy', floor: 0 },
  ...orb('Exalted Orb', 'exalt', [0, 35, 50]),
  ...orb('Chaos Orb', 'chaos', [0, 35, 50]),
  { name: 'Orb of Annulment', kind: 'annul', floor: 0 },
  { name: 'Fracturing Orb', kind: 'fracture', floor: 0 },
];

export const OMENS = [
  { name: 'Omen of Sinistral Coronation', kind: 'regal', add: 'prefix' },
  { name: 'Omen of Dextral Coronation', kind: 'regal', add: 'suffix' },
  { name: 'Omen of Sinistral Exaltation', kind: 'exalt', add: 'prefix' },
  { name: 'Omen of Dextral Exaltation', kind: 'exalt', add: 'suffix' },
  { name: 'Omen of Greater Exaltation', kind: 'exalt', count: 2 },
  { name: 'Omen of Sinistral Erasure', kind: 'chaos', remove: 'prefix' },
  { name: 'Omen of Dextral Erasure', kind: 'chaos', remove: 'suffix' },
  { name: 'Omen of Whittling', kind: 'chaos', lowest: true },
  { name: 'Omen of Sinistral Annulment', kind: 'annul', remove: 'prefix' },
  { name: 'Omen of Dextral Annulment', kind: 'annul', remove: 'suffix' },
  { name: 'Omen of Greater Annulment', kind: 'annul', count: 2 },
  { name: 'Omen of Sinistral Crystallisation', kind: 'swap', remove: 'prefix' },
  { name: 'Omen of Dextral Crystallisation', kind: 'swap', remove: 'suffix' },
];

/** The crafting state of a pasted item. Mods we don't know still take up a slot. */
export const stateOf = (item) => ({
  rarity: item.rarity,
  mods: item.mods.map((m) => ({
    mod: m.mod ?? { id: null, name: m.name, text: m.text, side: m.side, level: 1, type: '', groups: [], adds: [], domain: '' },
    fractured: m.fractured,
    crafted: m.crafted,
    desecrated: m.desecrated,
  })),
});

/** Mods this base only gets from essences or alloys, in the same shape as familiesFor. */
export function essenceFamilies(shop, families) {
  const extra = new Map();
  for (const { mod } of shop.essences) {
    const key = familyKey(mod);
    if (families.has(key)) continue;
    if (!extra.has(key)) extra.set(key, { key, side: mod.side, essence: true, desecrated: false, groups: mod.groups, tiers: [], label: labelOf(mod) });
    const { tiers } = extra.get(key);
    if (!tiers.includes(mod)) tiers.push(mod);
  }
  for (const family of extra.values()) family.tiers.sort((a, b) => b.level - a.level);
  return extra;
}

/** Everything about a base that doesn't change while crafting. */
export function workshop(data, essenceTable, weightTable, item, limits) {
  const { base, level } = item;
  const tags = new Set(base.tags);
  const families = new Map();
  for (const mod of data.mods) {
    if (mod.domain !== base.domain || !canSpawn(mod, tags)) continue;
    const key = familyKey(mod);
    if (!families.has(key)) families.set(key, []);
    families.get(key).push(mod);
  }
  const attributes = base.tags.find((t) => /^(str|dex|int)(_(dex|int))*_armour$/.test(t))?.replace('_armour', '') ?? '';
  const measured = weightTable.weights[`${item.itemClass}|${attributes}`] ?? {};
  const entries = [];
  for (const tiers of families.values()) {
    tiers.sort((a, b) => b.level - a.level);
    tiers.forEach((mod, i) => mod.level <= level && entries.push({ mod, weight: measured[mod.id] ?? guessWeight(mod, i + 1), first: false }));
    // An orb's minimum level never removes a kind of mod completely: its best tier stays in.
    const best = entries.find((e) => e.mod === tiers.find((t) => t.level <= level));
    if (best) best.first = true;
  }

  const guessed = entries.filter((e) => !(e.mod.id in measured)).length;
  const keys = [`${item.itemClass}|${attributes}`, `${item.itemClass}|`, `Jewels|${item.baseName}`];
  const byId = new Map(data.mods.map((m) => [m.id, m]));
  const essences = [];
  for (const [name, table] of Object.entries(essenceTable.essences)) {
    for (const [id, bases] of Object.entries(table)) {
      if (!bases.some((b) => keys.includes(b)) || !byId.has(id)) continue;
      // Lesser, normal and Greater ones upgrade a Magic item. The rest swap a mod on a Rare.
      const upgrade = /^(Lesser |Greater )?Essence of (the (Body|Mind|Infinite)|Enhancement|Abrasion|Flames|Ice|Electricity|Ruin|Battle|Sorcery|Haste|Seeking|Insulation|Thawing|Grounding|Alacrity|Opulence|Command)$/.test(name);
      essences.push({ name, kind: upgrade ? 'essence' : 'swap', mod: byId.get(id), fractured: name === 'Essence of the Breach' });
    }
  }
  return { item, base, level, limits, entries, guessed, essences, pools: new Map() };
}

/** Mods an orb with this minimum level can add. */
export function poolAt(shop, floor) {
  if (!shop.pools.has(floor)) shop.pools.set(floor, shop.entries.filter((e) => e.mod.level >= floor || e.first));
  return shop.pools.get(floor);
}

const sideLimit = (shop, rarity, side) => (rarity === 'Normal' ? 0 : rarity === 'Magic' ? Math.min(1, shop.limits[side]) : shop.limits[side]);
const count = (state, side) => state.mods.filter((m) => m.mod.side === side).length;
export const openSides = (shop, state) => SIDES.filter((s) => count(state, s) < sideLimit(shop, state.rarity, s));

/** Weighted mods that could be added to this item right now. */
export function additions(shop, state, floor, side) {
  const open = openSides(shop, state).filter((s) => !side || s === side);
  const groups = new Set(state.mods.flatMap((m) => m.mod.groups));
  const added = state.mods.flatMap((m) => m.mod.adds);
  const tags = added.length ? new Set([...shop.base.tags, ...added]) : null;
  return poolAt(shop, floor).filter(
    ({ mod }) => open.includes(mod.side) && !mod.groups.some((g) => groups.has(g)) && (!tags || canSpawn(mod, tags)),
  );
}

const removable = (state, side) => state.mods.filter((m) => !m.fractured && (!side || m.mod.side === side));

/** Why this currency can't be used on the item now, or null when it can. */
export function whyNot(shop, state, currency, omens = []) {
  const { kind, floor } = currency;
  const add = omens.find((o) => o.add)?.add;
  const remove = omens.find((o) => o.remove)?.remove;
  const need = { transmute: ['Normal'], augment: ['Magic'], regal: ['Magic'], essence: ['Magic'], alchemy: ['Normal', 'Magic'], annul: ['Magic', 'Rare'] }[kind] ?? ['Rare'];
  if (!need.includes(state.rarity)) return `Needs a ${need.join(' or ')} item`;
  if (floor > shop.level) return `Needs item level ${floor}`;
  if (kind === 'augment' || kind === 'exalt') {
    if (!openSides(shop, state).some((s) => !add || s === add)) return add ? `No open ${add}` : 'No open mod slot';
  }
  if (['chaos', 'annul', 'swap'].includes(kind) && !removable(state, remove).length) return remove ? `No ${remove} to remove` : 'No mod to remove';
  if (kind === 'fracture') {
    if (state.mods.some((m) => m.fractured)) return 'Already has a fractured mod';
    if (state.mods.filter((m) => !m.desecrated).length < 4) return 'Needs 4 mods that can be fractured';
  }
  if (kind === 'essence' || kind === 'swap') {
    if (state.mods.some((m) => m.crafted)) return 'Already has a crafted mod';
    if (state.mods.some((m) => m.mod.groups.some((g) => currency.mod.groups.includes(g)))) return 'The item already has a mod of this kind';
    const side = currency.mod.side;
    const full = count(state, side) >= sideLimit(shop, 'Rare', side);
    if (full && (kind === 'essence' || remove !== side)) return `Needs an open ${side}, or the omen that removes one`;
  }
  return null;
}

function pick(list, weight, random) {
  let roll = random() * list.reduce((sum, x) => sum + weight(x), 0);
  for (const x of list) if ((roll -= weight(x)) < 0) return x;
  return list.at(-1);
}

/** Uses a currency and returns the new state. state: { rarity, mods: [{ mod, fractured, crafted, desecrated }] } */
export function apply(shop, state, currency, omens = [], random = Math.random) {
  let { rarity } = state;
  let mods = [...state.mods];
  const add = omens.find((o) => o.add)?.add;
  const remove = omens.find((o) => o.remove)?.remove;
  const times = omens.find((o) => o.count)?.count ?? 1;
  const now = () => ({ rarity, mods });
  const addOne = () => {
    const hit = pick(additions(shop, now(), currency.floor, add), (e) => e.weight, random);
    if (hit) mods = [...mods, { mod: hit.mod }];
  };
  const removeOne = () => {
    let options = removable(now(), remove);
    if (omens.some((o) => o.lowest)) {
      const lowest = Math.min(...options.map((m) => m.mod.level));
      options = options.filter((m) => m.mod.level === lowest);
    }
    const hit = pick(options, () => 1, random);
    mods = mods.filter((m) => m !== hit);
  };

  switch (currency.kind) {
    case 'transmute': rarity = 'Magic'; addOne(); break;
    case 'augment': addOne(); break;
    case 'regal': rarity = 'Rare'; addOne(); break;
    case 'alchemy': rarity = 'Rare'; mods = mods.filter((m) => m.fractured); while (mods.length < 4 && additions(shop, now(), 0).length) addOne(); break;
    case 'exalt': for (let i = 0; i < times; i++) addOne(); break;
    case 'chaos': removeOne(); addOne(); break;
    case 'annul': for (let i = 0; i < times; i++) if (removable(now(), remove).length) removeOne(); break;
    case 'fracture': {
      const hit = pick(mods.filter((m) => !m.desecrated), () => 1, random);
      mods = mods.map((m) => (m === hit ? { ...m, fractured: true } : m));
      break;
    }
    case 'swap': removeOne(); // falls through
    case 'essence': rarity = 'Rare'; mods = [...mods, { mod: currency.mod, crafted: true, fractured: currency.fractured }]; break;
  }
  return { rarity, mods };
}
