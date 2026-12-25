// The practice bench: use currency on a copy of the item without spending any.
import { apply, ORBS, OMENS, whyNot } from './craft.js';
import { $, button, el, money } from './ui.js';

const GROUPS = [
  ['Orbs', (c) => c.floor !== undefined],
  ['Essences', (c) => c.kind === 'essence'],
  ['Essences and alloys that swap a mod', (c) => c.kind === 'swap'],
];
const OMEN_KINDS = { regal: 'Regal Orb', exalt: 'Exalted Orb', chaos: 'Chaos Orb', annul: 'Orb of Annulment', swap: 'essences and alloys that swap a mod' };

export function createBench({ prices, tierText, isWanted, ask }) {
  let shop = null;
  let start = null;
  let state = null;
  let history = [];
  let omens = new Set();
  let suggestion = null;
  let basePrice = null;
  let filter = '';

  const activeFor = (currency) => OMENS.filter((o) => omens.has(o.name) && o.kind === currency.kind);
  const spent = () => history.reduce((sum, h) => sum + h.cost, 0);
  const fresh = () => ({ rarity: 'Normal', mods: [] });

  function record(text, cost, next, unpriced) {
    history.push({ text, cost, before: state, unpriced });
    state = next;
    suggestion = null;
    render();
    ask(state);
  }

  function use(currency) {
    const active = activeFor(currency);
    if (whyNot(shop, state, currency, active)) return;
    const next = apply(shop, state, currency, active);
    const names = [currency.name, ...active.map((o) => o.name)];
    active.forEach((o) => omens.delete(o.name));
    const gone = state.mods.filter((m) => !next.mods.some((x) => x.mod === m.mod)).map((m) => `lost ${tierText(m.mod)}`);
    const came = next.mods.filter((m) => !state.mods.some((x) => x.mod === m.mod)).map((m) => `got ${tierText(m.mod)}`);
    const locked = next.mods.filter((m) => m.fractured && state.mods.some((x) => x.mod === m.mod && !x.fractured)).map((m) => `fractured ${tierText(m.mod)}`);
    record(`${names.join(' with ')}: ${[...gone, ...came, ...locked].join(', ') || 'nothing changed'}`,
      names.reduce((sum, n) => sum + (prices[n] ?? 0), 0), next, names.filter((n) => !prices[n]));
  }

  function restart() {
    omens.clear();
    record('Started over on a new base', basePrice ?? 0, fresh(), []);
  }

  function followSuggestion() {
    if (!suggestion?.move) return;
    if (suggestion.move.name.startsWith('Start over')) return restart();
    omens = new Set(suggestion.move.omens);
    use([...ORBS, ...shop.essences].find((c) => c.name === suggestion.move.name));
  }

  function renderItem() {
    const rows = [];
    for (const side of ['prefix', 'suffix']) {
      const mods = state.mods.filter((m) => m.mod.side === side);
      const limit = state.rarity === 'Normal' ? 0 : state.rarity === 'Magic' ? Math.min(1, shop.limits[side]) : shop.limits[side];
      rows.push(el('h3', '', el('span', '', side === 'prefix' ? 'Prefixes' : 'Suffixes'), el('span', '', `${mods.length} of ${limit}`)));
      for (const m of mods) {
        const notes = [tierText(m.mod, true), m.fractured && 'fractured', m.crafted && 'crafted', m.desecrated && 'desecrated'].filter(Boolean).join(', ');
        rows.push(el('div', 'row', el('div', '', el('span', 'mod', m.mod.text.replace(/\((-?[\d.]+)-(-?[\d.]+)\)/g, '$1–$2')), el('span', 'meta', notes)),
          isWanted(m.mod) ? el('span', 'status done', 'Wanted') : null));
      }
    }
    $('bench-item').className = state.rarity;
    $('bench-item').replaceChildren(el('div', 'name', shop.item.baseName), el('p', 'facts', `${state.rarity} · Item level ${shop.level}`), ...rows);
  }

  function renderSpend() {
    const box = $('bench-spend');
    const missing = [...new Set(history.flatMap((h) => h.unpriced))];
    const next = suggestion?.done ? el('p', 'done', 'This item has everything you want.')
      : suggestion?.move ? el('div', 'suggest', el('span', '', `The route says: ${[suggestion.move.name, ...suggestion.move.omens].join(' with ')}`), button('Do it', followSuggestion)) : null;
    box.replaceChildren(...[
      el('p', 'spent', `${history.length} ${history.length === 1 ? 'step' : 'steps'}, ${history.length ? money(spent(), prices) : 'nothing'} spent`),
      missing.length ? el('p', 'meta', `No price for ${missing.join(', ')}, so it isn’t counted.`) : null,
      next,
      el('div', 'actions', ...[
        ['Undo', () => { state = history.pop().before; suggestion = null; render(); ask(state); }, !history.length],
        ['Back to my item', () => { state = start; history = []; omens.clear(); suggestion = null; render(); ask(state); }, !history.length],
        ['New base', restart, state.rarity === 'Normal'],
      ].map(([label, run, off]) => { const b = button(label, run); b.disabled = off; return b; })),
    ].filter(Boolean));
    $('bench-log').replaceChildren(...history.slice(-30).reverse().map((h) => el('li', '', h.text)));
  }

  function renderTools() {
    const kinds = new Set([...ORBS, ...shop.essences].filter((c) => !whyNot(shop, state, c, [])).map((c) => c.kind));
    // Swaps can be usable only thanks to an omen, so always offer theirs on a Rare item.
    if (state.rarity === 'Rare' && shop.essences.some((e) => e.kind === 'swap')) kinds.add('swap');
    const usable = OMENS.filter((o) => kinds.has(o.kind));
    $('bench-omens').replaceChildren(...(usable.length ? [el('h3', '', 'Omens for the next use')] : []), ...usable.map((o) => {
      const box = el('input');
      box.type = 'checkbox';
      box.checked = omens.has(o.name);
      box.addEventListener('change', () => {
        if (box.checked) {
          // Two omens that pick a side, or two that pick what goes, can't both apply.
          for (const x of OMENS) if (x.kind === o.kind && ((x.add && o.add) || (x.remove && o.remove))) omens.delete(x.name);
          omens.add(o.name);
        } else omens.delete(o.name);
        render();
        [...document.querySelectorAll('#bench-omens input')].find((i) => i.dataset.name === o.name)?.focus();
      });
      box.dataset.name = o.name;
      return el('label', 'omen', box, el('span', '', o.name.replace('Omen of ', ''), el('span', 'meta', `${OMEN_KINDS[o.kind]}: ${o.add ? `adds a ${o.add}` : o.remove ? `removes a ${o.remove}` : o.lowest ? 'removes the lowest level mod' : o.kind === 'annul' ? 'removes two mods' : 'adds two mods'}`)));
    }));

    const groups = [];
    for (const [title, test] of GROUPS) {
      const list = [...ORBS, ...shop.essences].filter(test).filter((c) => c.name.toLowerCase().includes(filter));
      const ready = list.filter((c) => !whyNot(shop, state, c, activeFor(c)));
      if (!ready.length) continue;
      groups.push(el('h3', '', title), el('div', 'tools', ...ready.map((c) => {
        const b = button('', () => use(c), 'tool');
        b.append(el('span', '', c.name), el('span', 'meta', [c.floor === undefined && tierText(c.mod), prices[c.name] ? money(prices[c.name], prices) : 'no price'].filter(Boolean).join(', ')));
        return b;
      })));
    }
    $('bench-tools').replaceChildren(...(groups.length ? groups : [el('p', 'meta', 'Nothing matches that can be used on this item now.')]));
  }

  function render() {
    renderItem();
    renderSpend();
    renderTools();
  }

  $('bench-filter').addEventListener('input', () => {
    filter = $('bench-filter').value.trim().toLowerCase();
    if (shop) renderTools();
  });

  return {
    open(nextShop, nextState) {
      shop = nextShop;
      start = state = nextState;
      history = [];
      omens.clear();
      suggestion = null;
      render();
      ask(state);
    },
    refresh: () => shop && (renderItem(), ask(state)),
    suggest(answer) {
      suggestion = answer;
      if (shop) renderSpend();
    },
    setBasePrice: (value) => { basePrice = value; },
  };
}
