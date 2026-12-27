// Builds docs/data.json from the community export of the PoE2 game files.
//   node scripts/build-data.mjs              download the latest export
//   node scripts/build-data.mjs <folder>     use already downloaded *.json files
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const SOURCE = 'https://repoe-fork.github.io/poe2/';
const folder = process.argv[2];

const CLASSES = [
  'Bow', 'Crossbow', 'Quiver', 'Wand', 'Staff', 'Warstaff', 'Sceptre', 'Focus',
  'One Hand Mace', 'Two Hand Mace', 'One Hand Sword', 'Two Hand Sword', 'One Hand Axe', 'Two Hand Axe',
  'Spear', 'Flail', 'Dagger', 'Claw', 'TrapTool', 'Talisman',
  'Body Armour', 'Helmet', 'Gloves', 'Boots', 'TowerShield', 'Buckler', 'Targe', 'CrestShield',
  'Ring', 'Amulet', 'Belt', 'Jewel',
];

async function load(name) {
  if (folder) return JSON.parse(await readFile(join(folder, `${name}.json`), 'utf8'));
  const res = await fetch(`${SOURCE}${name}.min.json`);
  if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
  return res.json();
}

async function gameVersion() {
  const res = await fetch(SOURCE);
  if (!res.ok) throw new Error(`version page: HTTP ${res.status}`);
  const found = (await res.text()).match(/PoE2 version ([\d.]+)/);
  if (!found) throw new Error('The export page no longer shows a game version');
  return found[1];
}

// "[Rarity|Rare]" is shown in game as "Rare", and "[Spell]" as "Spell".
const plain = (text) => text.replace(/\[(?:[^\]|]*\|)?([^\]]*)\]/g, '$1');

// The words the game underlines on an item are the ones in brackets. They're saved as numbers into one shared list.
const words = new Map();
const underlined = (text) => [...new Set([...text.matchAll(/\[(?:[^\]|]*\|)?([^\]]*)\]/g)].map((m) => m[1]).filter(Boolean))].map((word) => {
  if (!words.has(word)) words.set(word, words.size);
  return words.get(word);
});

const [mods, baseItems, itemClasses, version] = await Promise.all([
  load('mods'), load('base_items'), load('item_classes'), gameVersion(),
]);

const bases = {};
const domains = new Set(['desecrated']);
for (const base of Object.values(baseItems)) {
  if (!CLASSES.includes(base.item_class) || base.release_state !== 'released') continue;
  const cls = itemClasses[base.item_class].name;
  bases[cls] ??= {};
  // A few names are shared by two bases; those marked not_for_sale are never dropped.
  if (bases[cls][base.name] && base.tags.includes('not_for_sale')) continue;
  bases[cls][base.name] = { tags: base.tags, domain: base.domain };
  domains.add(base.domain);
}

// The export has no text for this one, because the passive is only chosen when the essence is used.
if (mods.EssenceGrantedPassive) mods.EssenceGrantedPassive.text ||= 'Allocates a random Notable Passive Skill';

const outMods = [];
for (const [id, mod] of Object.entries(mods)) {
  if (!domains.has(mod.domain) || !['prefix', 'suffix'].includes(mod.generation_type) || !mod.text) continue;
  outMods.push({
    id,
    name: mod.name,
    text: plain(mod.text),
    words: underlined(mod.text),
    side: mod.generation_type,
    level: mod.required_level,
    type: mod.type,
    groups: mod.groups,
    domain: mod.domain,
    // The export only says whether a mod can appear (1) or not (0), not how likely it is.
    spawn: mod.spawn_weights.map((w) => [w.tag, w.weight > 0 ? 1 : 0]),
    adds: mod.adds_tags,
  });
}

// Corrupted enchantments don't use a prefix or suffix slot, and an item gets at most one.
for (const [id, mod] of Object.entries(mods)) {
  if (mod.generation_type !== 'corrupted' || !['item', 'misc'].includes(mod.domain) || !mod.text) continue;
  if (!mod.spawn_weights.some((w) => w.weight > 0)) continue;
  outMods.push({
    id,
    name: '',
    text: plain(mod.text),
    words: underlined(mod.text),
    side: 'enchant',
    level: mod.required_level,
    type: mod.type,
    groups: ['CorruptedEnchantment'],
    domain: 'corrupted',
    on: mod.domain, // the kind of base it goes on: "misc" is jewels
    spawn: mod.spawn_weights.map((w) => [w.tag, w.weight > 0 ? 1 : 0]),
    adds: [],
  });
}

await writeFile(new URL('../docs/data.json', import.meta.url), JSON.stringify({ version, bases, words: [...words.keys()], mods: outMods }));
console.log(`PoE2 ${version}: ${Object.values(bases).reduce((n, b) => n + Object.keys(b).length, 0)} bases, ${outMods.length} mods`);
