// Compares a pasted item with the mods the player wants.
import { canSpawn, familyKey, satisfies, shareGroup } from './mods.js';

const RARE_LIMIT = 3;
const JEWEL_LIMIT = 2;
const LOCKED_FLAGS = ['Corrupted', 'Twice Corrupted', 'Mirrored', 'Sanctified', 'Unmodifiable'];

export function limitsFor(item) {
  const base = item.itemClass === 'Jewels' ? JEWEL_LIMIT : RARE_LIMIT;
  return {
    prefix: Math.max(0, base + item.allowed.prefix),
    suffix: Math.max(0, base + item.allowed.suffix),
  };
}

// Best tier (1-based) this item level can roll, or null when even the lowest tier is too high.
export function bestTier(family, itemLevel) {
  if (family.essence) return 1; // essences add their mod at any item level
  const index = family.tiers.findIndex((t) => t.level <= itemLevel);
  return index < 0 ? null : index + 1;
}

// Some mods stop others from appearing: a wand with fire damage can't roll cold spell mods.
function blocks(first, second, base) {
  if (!first.adds.length) return false;
  const tags = new Set(base.tags);
  return canSpawn(second, tags) && !canSpawn(second, new Set([...tags, ...first.adds]));
}

export function clash(a, b, base) {
  if (shareGroup(a, b)) return 'group';
  // Once the blocking mod is there the other can't be added, but the reverse order works.
  if (blocks(a, b, base) && blocks(b, a, base)) return 'exclusive';
  return null;
}

/**
 * targets: [{ key, tier }] where tier is the lowest acceptable tier (1 is best).
 * Returns what is done, what is missing, what has to go, and whether the goal is possible.
 */
export function analyze(item, families, targets) {
  const limits = limitsFor(item);
  const problems = [];
  const claimed = new Set();

  const wants = targets.map((t) => {
    const family = families.get(t.key);
    const goal = family.tiers[t.tier - 1];
    const row = { ...t, family, goal, status: 'missing', current: null, notes: [] };
    const enchanted = family.enchant && item.enchant && familyKey(item.enchant) === t.key;
    const current = enchanted ? { mod: item.enchant, family: t.key } : item.mods.find((m) => m.family === t.key && !claimed.has(m));
    if (current) {
      claimed.add(current);
      row.current = current;
      // Compare by level, since an item can hold tiers that no longer roll on its base.
      row.status = current.mod === goal || satisfies(current.mod, goal) ? 'done' : 'upgrade';
    }
    if (row.status !== 'done') {
      if (!family.essence && goal.level > item.level) {
        row.status = 'impossible';
        const best = bestTier(family, item.level);
        row.notes.push(
          best
            ? `Tier ${t.tier} needs item level ${goal.level}. The best this item can roll is Tier ${best}.`
            : `This mod needs item level ${family.tiers.at(-1).level} or higher.`,
        );
      } else if (current?.fractured) {
        row.status = 'impossible';
        row.notes.push('The lower tier is fractured, so it’s locked in place.');
      }
    }
    return row;
  });

  const extras = item.mods.filter((m) => !claimed.has(m)).map((mod) => ({ mod, reason: null, clashWith: null }));

  for (let i = 0; i < wants.length; i++) {
    for (let j = i + 1; j < wants.length; j++) {
      const kind = clash(wants[i].goal, wants[j].goal, item.base);
      if (kind) {
        problems.push(
          `“${wants[i].family.label}” and “${wants[j].family.label}” can’t be on the same item` +
            (wants[i].family.enchant ? ', because a Vaal Orb adds only one enchantment.' : kind === 'group' ? ', because they belong to the same mod group.' : ', because each one blocks the other.'),
        );
      }
    }
  }

  // Essences and alloys add a crafted mod, and the game allows one of those on an item.
  const essenceOnly = wants.filter((w) => w.family.essence);
  const toCraft = essenceOnly.filter((w) => w.status !== 'done');
  const keep = toCraft.length ? essenceOnly.find((w) => w.status === 'done' && w.current.crafted) : null;
  const [one, two] = keep ? [keep, toCraft[0]] : toCraft;
  if (two) problems.push(`“${one.family.label}” and “${two.family.label}” can’t be on the same item, because each one only comes from an essence or alloy, and an item can have only one crafted mod.`);
  const lockedCraft = item.mods.find((m) => m.crafted && m.fractured);
  for (const w of toCraft) {
    if (!lockedCraft || w.current === lockedCraft) continue;
    w.status = 'impossible';
    w.notes.push('The item’s crafted mod is fractured, so it can’t make way for this one.');
  }

  for (const extra of extras) {
    if (!extra.mod.mod) continue;
    const hit = wants.find((w) => w.status !== 'done' && clash(extra.mod.mod, w.goal, item.base));
    const oneWay = wants.find((w) => w.status !== 'done' && blocks(extra.mod.mod, w.goal, item.base));
    const w = hit ?? oneWay;
    if (!w) continue;
    extra.reason = 'clash';
    extra.clashWith = w.family.label;
    if (extra.mod.fractured) {
      w.status = 'impossible';
      w.notes.push('A fractured mod on the item blocks this one, and fractured mods can’t be removed.');
    }
  }

  const slots = {};
  for (const side of ['prefix', 'suffix']) {
    const wanted = wants.filter((w) => w.family.side === side);
    const spare = extras.filter((e) => e.mod.side === side);
    const locked = spare.filter((e) => e.mod.fractured);
    const used = item.mods.filter((m) => m.side === side).length;
    const needed = wanted.filter((w) => !w.current).length;
    const free = Math.max(0, limits[side] - used);
    const clashing = spare.filter((e) => e.reason === 'clash' && !e.mod.fractured).length;
    // Removing a clashing mod also frees its slot.
    const alsoRemove = Math.max(0, needed - free - clashing);
    const name = side === 'prefix' ? 'prefixes' : 'suffixes';

    if (wanted.length > limits[side]) {
      problems.push(`You want ${wanted.length} ${name}, but this item can hold ${limits[side]}.`);
    } else if (wanted.length + locked.length > limits[side]) {
      problems.push(`A fractured mod you don’t want takes up a ${side} slot, so your ${wanted.length} ${name} won’t fit.`);
    }
    if (alsoRemove) {
      for (const e of spare) if (!e.reason && !e.mod.fractured) e.reason = 'space';
    }
    for (const e of spare) if (!e.reason) e.reason = e.mod.fractured ? 'fractured' : 'fits';
    slots[side] = { limit: limits[side], used, needed, free, remove: clashing + alsoRemove, alsoRemove };
  }

  const finished = wants.length > 0 && wants.every((w) => w.status === 'done');
  const locks = item.flags.filter((f) => LOCKED_FLAGS.includes(f));
  if (locks.length && !finished) {
    problems.push(`This item is ${locks[0].toLowerCase()}, so normal crafting can’t change it.`);
  }
  if (item.unknownFracture && !finished) {
    slots.warning = 'This item has a fractured mod, but the copied text doesn’t say which one. Check that it’s one you want to keep.';
  }

  const possible = !problems.length && wants.every((w) => w.status !== 'impossible');
  return { wants, extras, slots, problems, finished, possible };
}
