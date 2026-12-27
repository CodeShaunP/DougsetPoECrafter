// Reads the text the game copies with Ctrl+Alt+C.
import { familyKey, isEligible, skeleton } from './mods.js';

export class ItemError extends Error {}

const HEADER = /^\{\s*(.+?)\s*\}$/;
const FLAGS = ['Corrupted', 'Twice Corrupted', 'Mirrored', 'Sanctified', 'Unmodifiable', 'Unidentified'];

function readHeader(line) {
  const body = line.match(HEADER)?.[1].split('\u2014')[0].trim();
  const m = body?.match(/^((?:(?:Fractured|Desecrated|Crafted)\s+)*)(Prefix|Suffix) Modifier(?:\s+"([^"]*)")?(?:\s*\(Tier: (\d+)\))?/);
  if (!m) return null;
  return {
    side: m[2].toLowerCase(),
    name: m[3] ?? '',
    tier: m[4] ? Number(m[4]) : null,
    fractured: m[1].includes('Fractured'),
    desecrated: m[1].includes('Desecrated'),
    crafted: m[1].includes('Crafted') || m[3] === 'of the Essence',
    lines: [],
  };
}

function findBase(bases, nameLine, rarity) {
  const clean = nameLine.replace(/^(Superior|Exceptional) /, '');
  if (bases[clean]) return clean;
  if (rarity !== 'Magic') return null;
  // Magic items wrap the base in affix names: "Crackling Temple Maul of the Brute".
  return Object.keys(bases)
    .filter((name) => ` ${clean} `.includes(` ${name} `))
    .sort((a, b) => b.length - a.length)[0] ?? null;
}

function identify(data, base, found) {
  // The Essence of Delirium's mod names the passive it picked.
  const random = found.side === 'prefix' && /^Allocates /.test(found.lines[0] ?? '');
  const wanted = skeleton(random ? 'Allocates a random Notable Passive Skill' : found.lines.join('\n'));
  let hits = data.mods.filter(
    (m) =>
      m.side === found.side &&
      m.name === found.name &&
      (m.domain === base.domain || m.domain === 'desecrated') &&
      skeleton(m.text) === wanted,
  );
  const prefer = (test) => {
    const kept = hits.filter(test);
    if (kept.length) hits = kept;
  };
  prefer((m) => isEligible(m, base));
  prefer((m) => (m.domain === 'desecrated') === found.desecrated);
  // Same name and wording: tell them apart by the printed roll range.
  const ranges = (t) => (t.match(/\([+-]?[\d.]+-[+-]?[\d.]+\)/g) ?? []).sort().join();
  prefer((m) => ranges(m.text) === ranges(found.lines.join('\n')));
  return hits[0] ?? null;
}

/** The parts of the item the crafter doesn't use but the game shows: armour, damage, runes, implicits and so on. */
function readCard(lines, divider) {
  const card = { properties: [], requires: '', enchants: [], runes: [], implicits: [], skills: [] };
  let section = 0;
  let header = '';
  for (const line of lines.slice(divider)) {
    if (/^-{4,}$/.test(line)) {
      section++;
      header = '';
    } else if (HEADER.test(line)) header = line;
    else if (/^Requires: /.test(line)) card.requires = line.slice(10);
    else if (/ \(enchant\)$/.test(line)) card.enchants.push(line.replace(/ \(enchant\)$/, ''));
    else if (/ \(rune\)$/.test(line)) card.runes.push(line.replace(/ \(rune\)$/, ''));
    else if (/^Grants Skill: /.test(line)) card.skills.push(line);
    else if (/Implicit Modifier/.test(header)) {
      if (line && !/^\(.*\)$/.test(line)) card.implicits.push(line.replace(/ \(implicit\)$/, '').replace(/ \u2014 Unscalable Value$/, ''));
    } else if (section === 1 && !/^(Item Level|Sockets): /.test(line)) {
      const property = line.match(/^([^:]+): (.+)$/);
      if (property) card.properties.push([property[1], property[2]]);
    }
  }
  return card;
}

export function parseItem(data, text) {
  const lines = text.replace(/\r/g, '').split('\n').map((l) => l.trim());
  const field = (label) => lines.find((l) => l.startsWith(`${label}: `))?.slice(label.length + 2);

  const itemClass = field('Item Class');
  const rarity = field('Rarity');
  if (!itemClass || !rarity) {
    throw new ItemError('This doesn’t look like an item copied from the game. Hover over the item in game, press Ctrl+Alt+C, then paste here. The game needs to be in English.');
  }
  const bases = data.bases[itemClass];
  if (!bases) throw new ItemError(`${itemClass} aren’t supported yet. Weapons, armour, jewellery, quivers and jewels are.`);
  if (rarity === 'Unique') throw new ItemError('Unique items can’t be crafted towards chosen mods, so there’s nothing to plan here.');

  const divider = lines.findIndex((l) => /^-{4,}$/.test(l));
  const names = lines.slice(lines.findIndex((l) => l.startsWith('Rarity: ')) + 1, divider < 0 ? undefined : divider).filter(Boolean);
  const baseName = findBase(bases, names.at(-1) ?? '', rarity);
  if (!baseName) throw new ItemError(`I don’t recognise the base “${names.at(-1) ?? ''}” in PoE2 ${data.version}.`);
  const base = bases[baseName];

  const level = Number(field('Item Level'));
  if (!level) throw new ItemError('The item level is missing. Copy the whole item text and paste it again.');

  const found = [];
  let current = null;
  let allowed = { prefix: 0, suffix: 0 };
  for (const line of lines) {
    const change = line.match(/([+-]\d+) (Prefix|Suffix) Modifiers? allowed/);
    if (change) allowed[change[2].toLowerCase()] += Number(change[1]);
    if (HEADER.test(line)) {
      current = readHeader(line);
      if (current) found.push(current);
    } else if (/^-{4,}$/.test(line)) {
      current = null;
    } else if (current && line && !/^\(.*\)$/.test(line)) {
      if (/ \(fractured\)$/.test(line)) current.fractured = true;
      if (/ \(desecrated\)$/.test(line)) current.desecrated = true;
      if (/ \(crafted\)$/.test(line)) current.crafted = true;
      current.lines.push(line.replace(/ \((fractured|desecrated|crafted)\)$/, '').replace(/ \u2014 Unscalable Value$/, ''));
    }
  }

  const flags = FLAGS.filter((f) => lines.some((l) => l === f || l.startsWith(`${f} (`)));
  if (flags.includes('Unidentified')) throw new ItemError('This item is unidentified. Identify it, then copy it again.');
  if (!found.length && (rarity === 'Magic' || rarity === 'Rare')) {
    throw new ItemError('This copy leaves out the mod tiers. Hover over the item, press Ctrl+Alt+C instead of Ctrl+C, then paste again.');
  }

  const mods = found.map((f) => {
    const mod = identify(data, base, f);
    return { ...f, mod, family: mod && familyKey(mod), text: f.lines.join('\n') };
  });

  // Other enchantments, like an amulet's allocated passive, look the same but aren't in this list.
  const enchants = lines.filter((l) => l.endsWith(' (enchant)')).map((l) => skeleton(l.replace(/ \(enchant\)$/, '')));
  const enchant = data.mods.find((m) => m.domain === 'corrupted' && isEligible(m, base) && enchants.includes(skeleton(m.text))) ?? null;

  return {
    enchant,
    itemClass, rarity, baseName, base, level, flags, allowed, mods,
    card: readCard(lines, divider < 0 ? lines.length : divider),
    title: names.length > 1 ? names[0] : names[0] ?? baseName,
    // The game marks the item but older copies don't say which mod is fractured.
    unknownFracture: lines.includes('Fractured Item') && !mods.some((m) => m.fractured),
  };
}

