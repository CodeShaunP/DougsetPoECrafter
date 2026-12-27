// What each currency does to an item. Used by both the route finder and the practice bench.
import { canSpawn, familyKey, isEligible, labelOf } from './mods.js';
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
  { name: 'Vaal Orb', kind: 'vaal', floor: 0 },
];

// Bones add a desecrated mod. Which one works depends on the item.
const bones = (part) => [
  { name: `Gnawed ${part}`, kind: 'desecrate', floor: 0, ceiling: 64 },
  { name: `Preserved ${part}`, kind: 'desecrate', floor: 0 },
  { name: `Ancient ${part}`, kind: 'desecrate', floor: 40 },
];
const JEWELLERY = ['Rings', 'Amulets', 'Belts'];
const ARMOUR = ['Body Armours', 'Helmets', 'Gloves', 'Boots', 'Tower Shields', 'Targes', 'Crest Shields', 'Bucklers', 'Foci'];
const bonesFor = (itemClass) =>
  itemClass === 'Jewels' ? [{ name: 'Preserved Cranium', kind: 'desecrate', floor: 0 }]
    : bones(JEWELLERY.includes(itemClass) ? 'Collarbone' : ARMOUR.includes(itemClass) ? 'Rib' : 'Jawbone');

// How many of the three choices at the Well of Souls are desecrated-only mods. The game doesn't
// publish this. One player counted 563 reveals on rings: 1 in 85%, 2 in 14% and 3 in 1%.
export const REVEAL = [0, 0.85, 0.14, 0.01];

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
  { name: 'Omen of Light', kind: 'annul', remove: 'desecrated' },
  { name: 'Omen of Sinistral Necromancy', kind: 'desecrate', add: 'prefix' },
  { name: 'Omen of Dextral Necromancy', kind: 'desecrate', add: 'suffix' },
  { name: 'Omen of the Sovereign', kind: 'desecrate', lich: 'Ulaman' },
  { name: 'Omen of the Liege', kind: 'desecrate', lich: 'Amanamu' },
  { name: 'Omen of the Blackblooded', kind: 'desecrate', lich: 'Kurgal' },
  { name: 'Omen of Abyssal Echoes', kind: 'desecrate', again: true },
  { name: 'Omen of Corruption', kind: 'vaal', change: true },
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
  for (const mod of shop.essences.flatMap((e) => e.mods)) {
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
    // More than one mod means the essence picks one of them at random.
    const mods = Object.entries(table).filter(([id, bases]) => bases.some((b) => keys.includes(b)) && byId.has(id)).map(([id]) => byId.get(id));
    if (mods.length) {
      // Lesser, normal and Greater ones upgrade a Magic item. The rest swap a mod on a Rare.
      const upgrade = /^(Lesser |Greater )?Essence of (the (Body|Mind|Infinite)|Enhancement|Abrasion|Flames|Ice|Electricity|Ruin|Battle|Sorcery|Haste|Seeking|Insulation|Thawing|Grounding|Alacrity|Opulence|Command)$/.test(name);
      essences.push({ name, kind: upgrade ? 'essence' : 'swap', mods, side: mods[0].side, fractured: name === 'Essence of the Breach' });
    }
  }
  const special = data.mods.filter((m) => isEligible(m, base) && m.level <= level);
  const exclusives = special.filter((m) => m.domain === 'desecrated')
    .map((mod) => ({ mod, lich: ['Ulaman', 'Amanamu', 'Kurgal'].find((x) => mod.name.includes(x)) ?? null }));
  const enchants = special.filter((m) => m.domain === 'corrupted');
  // The lich omens say "Weapon or Jewellery".
  const lichOmens = item.itemClass !== 'Jewels' && item.itemClass !== 'Quivers' && !ARMOUR.includes(item.itemClass);
  const orbs = [...ORBS, ...bonesFor(item.itemClass)];
  return { item, base, level, limits, entries, guessed, essences, exclusives, enchants, lichOmens, orbs, pools: new Map() };
}

/** Mods an orb with this minimum level can add. */
export function poolAt(shop, floor) {
  if (!shop.pools.has(floor)) shop.pools.set(floor, shop.entries.filter((e) => e.mod.level >= floor || e.first));
  return shop.pools.get(floor);
}

const sideLimit = (shop, rarity, side) => (rarity === 'Normal' ? 0 : rarity === 'Magic' ? Math.min(1, shop.limits[side]) : shop.limits[side]);
const count = (state, side) => state.mods.filter((m) => m.mod.side === side).length;
export const openSides = (shop, state) => SIDES.filter((s) => count(state, s) < sideLimit(shop, state.rarity, s));

/** Keeps the mods that don't clash with what's on the item. */
function fitting(shop, state, list) {
  const groups = new Set(state.mods.flatMap((m) => m.mod.groups));
  const added = state.mods.flatMap((m) => m.mod.adds);
  const tags = added.length ? new Set([...shop.base.tags, ...added]) : null;
  return list.filter(
    ({ mod }) => !mod.groups.some((g) => groups.has(g)) && (!tags || canSpawn(mod, tags)),
  );
}

/** Weighted mods that could be added to this item right now. */
export function additions(shop, state, floor, side) {
  const open = openSides(shop, state).filter((s) => !side || s === side);
  return fitting(shop, state, poolAt(shop, floor).filter(({ mod }) => open.includes(mod.side)));
}

/** The mods this essence could add now. An item never has two mods from one group. */
const essenceMods = (state, essence) => essence.mods.filter((mod) => !state.mods.some((m) => m.mod.groups.some((g) => mod.groups.includes(g))));

const removable = (state, what) => state.mods.filter((m) => !m.fractured && (!what || (what === 'desecrated' ? m.desecrated : m.mod.side === what)));

/** Why this currency can't be used on the item now, or null when it can. */
export function whyNot(shop, state, currency, omens = []) {
  const { kind, floor } = currency;
  const add = omens.find((o) => o.add)?.add;
  const remove = omens.find((o) => o.remove)?.remove;
  const need = { transmute: ['Normal'], augment: ['Magic'], regal: ['Magic'], essence: ['Magic'], alchemy: ['Normal', 'Magic'], annul: ['Magic', 'Rare'], vaal: ['Normal', 'Magic', 'Rare'] }[kind] ?? ['Rare'];
  if (state.corrupted) return 'Corrupted items can’t be crafted any further';
  if (!need.includes(state.rarity)) return `Needs a ${need.join(' or ')} item`;
  if (floor > shop.level) return `Needs item level ${floor}`;
  if (kind === 'desecrate') {
    if (shop.level > currency.ceiling) return `Only works up to item level ${currency.ceiling}`;
    if (state.mods.some((m) => m.desecrated)) return 'Already has a desecrated mod';
    if (omens.some((o) => o.lich) && !shop.lichOmens) return 'That omen only works on weapons and jewellery';
    // A full item loses a random mod first. What a side omen does then isn't documented, so it isn't allowed.
    if (add && !openSides(shop, state).includes(add)) return `No open ${add}`;
    if (!openSides(shop, state).length && !removable(state).length) return 'No mod to replace';
  }
  if (kind === 'augment' || kind === 'exalt') {
    if (!openSides(shop, state).some((s) => !add || s === add)) return add ? `No open ${add}` : 'No open mod slot';
  }
  if (['chaos', 'annul', 'swap'].includes(kind) && !removable(state, remove).length) return remove ? `No ${remove === 'desecrated' ? 'desecrated mod' : remove} to remove` : 'No mod to remove';
  if (kind === 'fracture') {
    if (state.mods.some((m) => m.fractured)) return 'Already has a fractured mod';
    if (state.mods.filter((m) => !m.desecrated).length < 4) return 'Needs 4 mods that can be fractured';
  }
  if (kind === 'essence' || kind === 'swap') {
    if (state.mods.some((m) => m.crafted)) return 'Already has a crafted mod';
    if (!essenceMods(state, currency).length) return 'The item already has a mod of this kind';
    if (currency.fractured && state.mods.some((m) => m.fractured)) return 'Already has a fractured mod';
    const { side } = currency;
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

/**
 * Uses a bone. The new mod's side is settled now, and the player picks the mod at the Well of Souls.
 * Returns the item without the new mod, plus a function that draws three mods to choose from.
 */
export function desecrate(shop, state, bone, omens = [], random = Math.random) {
  let { mods } = state;
  const open = openSides(shop, state);
  let side = omens.find((o) => o.add)?.add;
  if (!side && open.length) side = pick(open, () => 1, random);
  if (!side) {
    const gone = pick(removable(state), () => 1, random);
    side = gone.mod.side;
    mods = mods.filter((m) => m !== gone);
  }
  const item = { ...state, mods };
  const onSide = (list) => fitting(shop, item, list.filter(({ mod }) => mod.side === side));
  const exclusive = onSide(shop.exclusives);
  const normal = onSide(poolAt(shop, bone.floor));
  const lich = omens.find((o) => o.lich)?.lich;

  const draw = () => {
    const shown = [];
    const take = (list, weight) => {
      const left = list.filter((e) => !shown.includes(e.mod));
      if (left.length) shown.push(pick(left, weight, random).mod);
    };
    const theirs = exclusive.filter((e) => e.lich === lich);
    if (lich && theirs.length) take(theirs, () => 1);
    const wanted = pick([1, 2, 3], (n) => REVEAL[n], random);
    while (shown.length < Math.min(wanted, exclusive.length)) take(exclusive, () => 1);
    for (let i = shown.length; i < 3; i++) take(normal, (e) => e.weight);
    return shown;
  };
  return { item, side, draw };
}

/** What a Vaal Orb can do to this kind of item. Players' tests put these at about equal odds. */
export const vaalOutcomes = (shop, omens = []) =>
  ['nothing', 'reroll', 'enchant', shop.item.itemClass === 'Jewels' ? 'affix' : 'extra'].filter((o) => o !== 'nothing' || !omens.some((x) => x.change));

/**
 * Uses a currency and returns the new state.
 * state: { rarity, mods: [{ mod, fractured, crafted, desecrated }], corrupted, enchant }
 * choose picks one of the mods a bone reveals.
 */
export function apply(shop, state, currency, omens = [], random = Math.random, choose = (mods) => mods[0]) {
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
    case 'desecrate': {
      const { item, draw } = desecrate(shop, state, currency, omens, random);
      const shown = draw();
      if (omens.some((o) => o.again)) shown.push(...draw());
      return addDesecrated(item, choose(shown, item));
    }
    case 'vaal': {
      const outcome = pick(vaalOutcomes(shop, omens), () => 1, random);
      const result = { corrupted: outcome };
      if (outcome === 'reroll') {
        for (let i = 1 + Math.floor(random() * 3); i > 0 && removable(now()).length; i--) {
          removeOne();
          addOne();
        }
      } else if (outcome === 'enchant' && shop.enchants.length) result.enchant = pick(shop.enchants, () => 1, random);
      else if (outcome === 'affix' && rarity !== 'Normal') {
        if (random() < 0.5 && removable(now()).length) removeOne();
        else {
          // This one can go over the usual number of mods.
          const hit = pick(fitting(shop, now(), poolAt(shop, 0)), (e) => e.weight, random);
          if (hit) mods = [...mods, { mod: hit.mod }];
        }
      }
      return { rarity, mods, ...result };
    }
    case 'swap': removeOne(); // falls through
    case 'essence': rarity = 'Rare'; mods = [...mods, { mod: pick(essenceMods(state, currency), () => 1, random), crafted: true, fractured: currency.fractured }]; break;
  }
  return { rarity, mods };
}

export const addDesecrated = (item, mod) => (mod ? { ...item, mods: [...item.mods, { mod, desecrated: true }] } : item);
