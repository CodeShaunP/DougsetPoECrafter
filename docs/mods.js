// Which modifiers a base can have, and how they group into families and tiers.

// The wording of a mod without its numbers. Lines are sorted because the game and
// the data list the two halves of a hybrid mod in different orders.
export const skeleton = (text) =>
  text
    .split('\n')
    .map(lineSkeleton)
    .sort()
    .join('\n');

const lineSkeleton = (line) =>
  line
    .replace(/([+-]?[\d.,]+)\([^)]*\)/g, '$1') // "12(9-12)" on a pasted item
    .replace(/\([+-]?[\d.]+-[+-]?[\d.]+\)/g, '#') // "(9-12)" in the game data
    .replace(/[+-]?\d[\d.,]*/g, '#')
    .replace(/\+#/g, '#')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

// The game reads a mod's tag list in order and the first tag the item has decides.
export function canSpawn(mod, tags) {
  const hit = mod.spawn.find(([tag]) => tags.has(tag));
  return Boolean(hit && hit[1]);
}

export const familyKey = (mod) => `${['desecrated', 'corrupted'].includes(mod.domain) ? mod.domain : 'normal'}|${mod.side}|${mod.type}`;

export function isEligible(mod, base) {
  return (mod.domain === base.domain || mod.domain === 'desecrated' || mod.on === base.domain) && canSpawn(mod, new Set(base.tags));
}

export const labelOf = (mod) => mod.text.replace(/\([+-]?[\d.]+-[+-]?[\d.]+\)/g, '#').replace(/\n/g, ' / ');

// Families that can roll on this base. tiers[0] is Tier 1, the best.
export function familiesFor(data, base) {
  const families = new Map();
  for (const mod of data.mods) {
    if (!isEligible(mod, base)) continue;
    const key = familyKey(mod);
    if (!families.has(key)) {
      families.set(key, { key, side: mod.side, desecrated: mod.domain === 'desecrated', enchant: mod.domain === 'corrupted', groups: mod.groups, tiers: [] });
    }
    families.get(key).tiers.push(mod);
  }
  for (const family of families.values()) {
    family.tiers.sort((a, b) => b.level - a.level);
    family.label = labelOf(family.tiers[0]);
  }
  return families;
}

const lows = (mod) => (mod.text.match(/\d[\d.]*(?=-|(?![\d.)]))/g) ?? []).map(Number);

/**
 * Whether a mod is the wanted one, at the wanted tier or better. Tiers compare by level, but an
 * alloy's own version of an ordinary mod is outside the tiers, so that one compares by its numbers.
 */
export function satisfies(mod, goal) {
  if (mod.side !== goal.side || mod.type !== goal.type || mod.domain !== goal.domain) return false;
  if (mod.id === goal.id) return true;
  if (!/^(Essence|Alloy)/.test(mod.id ?? '')) return mod.level >= goal.level;
  const wanted = lows(goal);
  const has = lows(mod);
  return has.length === wanted.length && has.every((n, i) => n >= wanted[i]);
}

export const shareGroup = (a, b) => a.groups.some((g) => b.groups.includes(g));
