// Draws an item the way the game does: ornate header, centred text, gold dividers.
import { el } from './ui.js';

const ONE = { Foci: 'Focus', Staves: 'Staff', Quarterstaves: 'Quarterstaff', Gloves: 'Gloves', Boots: 'Boots' };
const singular = (itemClass) => ONE[itemClass] ?? itemClass.replace(/s$/, '');

// Drawn for this site, because the game's own art can't be reused here.
const END = `<svg viewBox="0 0 74 84" aria-hidden="true">
<path class="back" d="M74 1H46C18 1 1 19 1 42s17 41 45 41h28z"/>
<path class="line" d="M74 2.5H46C19 2.5 2.5 20 2.5 42S19 81.5 46 81.5h28"/>
<path class="line thin" d="M74 7H50C28 7 13 22 13 42s15 35 37 35h24"/>
<path class="leaf" d="M27 27c-1-8 4-15 14-16-3 3-3 5 0 6 4 1 3 7-1 7 2 4-1 8-5 9zM27 57c-1 8 4 15 14 16-3-3-3-5 0-6 4-1 3-7-1-7 2-4-1-8-5-9z"/>
<path class="leaf" d="M36 37c4 2 6-3 9 0 2-3 5-2 6 2l14 3-14 3c-1 4-4 5-6 2-3 3-5-2-9 0z"/>
<path class="rays" d="M22 22l2 9 5-7-1 9 7-4-4 7 9-2-7 5 8 3-8 3 7 5-9-2 4 7-7-4 1 9-5-7-2 9-2-9-5 7 1-9-7 4 4-7-8 2 6-5-7-3 7-3-6-5 8 2-4-7 7 4-1-9 5 7z"/>
<circle class="gem" cx="22" cy="42" r="10"/>
</svg>`;

let everyWord = [];
/** Takes the game's list of underlined words, once the data has loaded. */
export const setWords = (words = []) => { everyWord = words; };
// Underlined on items too, but not in the wording of any mod.
const ELSEWHERE = ['Sceptre', 'Str', 'Dex', 'Int'];

const escape = (word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Splits text into [piece, underlined] pairs. mod says which words count; without it, any word the game knows does. */
export function underline(text, mod) {
  const words = mod?.words ? mod.words.map((i) => everyWord[i]).filter(Boolean) : [...everyWord.filter((w) => w !== 'Gain'), ...ELSEWHERE];
  if (!words.length) return [[text, false]];
  const any = [...words].sort((a, b) => b.length - a.length).map(escape).join('|');
  return text.split(new RegExp(`(?<![\\w'’-])(${any})(?![\\w'’-])`)).map((piece, i) => [piece, i % 2 === 1]).filter(([piece]) => piece);
}

/** A mod's wording in the game's lettering. */
export function modText(text, mod, className = 'mod') {
  return el('span', className, ...underline(text, mod).map(([piece, known]) => (known ? el('span', 'term', piece) : piece)));
}

/** "+12(9-12)" is what an item rolled and what it could have rolled. */
export const rolled = (text) => text.replace(/([\d.,]+)\([^)]*\)/g, '$1');
const range = (text) => text.replace(/[\d.,]*\((-?[\d.]+)-(-?[\d.]+)\)/g, '$1–$2');

// "67 (augmented) Str" is printed as a blue 67.
export function values(text) {
  return text.split(/(\S+ \((?:augmented|unmet|fire|cold|lightning|chaos)\))/).filter(Boolean).map((piece) => {
    const m = piece.match(/^(\S+) \((\w+)\)$/);
    return m ? [m[1], m[2]] : [piece, 'plain'];
  });
}

const line = (label, text) => el('div', '', modText(`${label}: `, null, 'label'), ...values(text).map(([piece, kind]) => (kind === 'plain' ? modText(piece, null, 'value') : el('span', kind, piece))));

function end(side) {
  const box = el('span', `end ${side}`);
  box.innerHTML = END;
  return box;
}

/**
 * names: one or two lines for the header.
 * mods: [{ text, mod, side, tier, notes, action }], where action is a button or label to put beside the mod.
 * full: also show what changes as an item is crafted, such as its armour or damage.
 * newBase: the item isn't the pasted one but a new one of the same base.
 */
export function itemCard(item, { names, rarity, mods, enchant, enchantAction, flags = [], full = false, newBase = false }) {
  const { properties, requires, enchants, runes, implicits, skills } = item.card;
  const roll = newBase ? range : rolled;
  const plain = (list, className) => list.map((text) => modText(roll(text), null, className));
  const row = (text, action, tag, label) => el('div', 'card-mod', tag ? el('span', 'tag', tag) : el('span'), el('div', '', label ? el('span', 'unseen', `${label}: `) : null, text), action ?? el('span'));

  const sections = [
    [
      modText(singular(item.itemClass), null, 'label'),
      ...(full ? properties.map(([label, text]) => line(label, text)) : []),
      line('Item Level', String(item.level)),
    ],
    full && requires ? [line('Requires', requires)] : [],
    newBase ? [] : plain(enchants, 'light'),
    enchant ? [row(modText(range(enchant.text), enchant, 'light'), enchantAction)] : [],
    newBase ? [] : plain(runes, 'light'),
    plain(implicits, 'mod'),
    skills.map((text) => el('span', 'mod', 'Grants Skill: ', el('span', 'term', text.slice(14)))),
    mods.map((m) => row(
      [modText(m.text, m.mod), m.notes ? el('span', 'meta', m.notes) : null],
      m.action,
      `${m.side === 'prefix' ? 'P' : 'S'}${m.tier ?? ''}`,
      `${m.side === 'prefix' ? 'Prefix' : 'Suffix'}${m.tier ? `, tier ${m.tier}` : ''}`,
    )),
    flags.map((flag) => modText(flag, null, 'flag')),
  ];
  return el('div', `card ${rarity}`,
    el('div', 'card-head', end('left'), el('div', 'name', ...names.map((n) => el('span', '', n))), end('right')),
    el('div', 'card-body', ...sections.filter((s) => s.length).map((s) => el('div', 'card-part', ...s))));
}

/** Says how full the item is, and what the tags beside its mods mean. */
export function cardNote(mods, limits) {
  const count = (side) => mods.filter((m) => m.side === side).length;
  const sample = mods.find((m) => m.tier);
  return el('p', 'facts', `${count('prefix')} of ${limits.prefix} prefixes, ${count('suffix')} of ${limits.suffix} suffixes.`,
    sample ? ` ${sample.side === 'prefix' ? 'P' : 'S'}${sample.tier} marks a tier ${sample.tier} ${sample.side}.` : '');
}
