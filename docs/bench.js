// The practice bench: use currency on a copy of the item without spending any.
import { addDesecrated, apply, desecrate, OMENS, whyNot } from './craft.js';
import { $, button, el, money } from './ui.js';

const GROUPS = [
  ['Orbs', (c) => c.floor !== undefined && c.kind !== 'desecrate'],
  ['Bones, to desecrate the item', (c) => c.kind === 'desecrate'],
  ['Essences', (c) => c.kind === 'essence'],
  ['Essences and alloys that swap a mod', (c) => c.kind === 'swap'],
];
const OMEN_KINDS = { regal: 'Regal Orb', exalt: 'Exalted Orb', chaos: 'Chaos Orb', annul: 'Orb of Annulment', desecrate: 'bones', vaal: 'Vaal Orb', swap: 'essences and alloys that swap a mod' };
const VAAL = {
  nothing: 'corrupted, with no other change', reroll: 'corrupted, some mods rerolled', enchant: 'corrupted, enchantment added',
  affix: 'corrupted, a mod added or removed', extra: 'corrupted, with a socket or quality instead of a mod change',
};
function omenText(o) {
  if (o.remove === 'desecrated') return 'removes the desecrated mod';
  if (o.add) return `adds a ${o.add}`;
  if (o.remove) return `removes a ${o.remove}`;
  if (o.lich) return `offers a mod of ${o.lich}`;
  if (o.again) return 'lets you reroll the choices once';
  if (o.change) return 'always changes something';
  if (o.lowest) return 'removes the lowest level mod';
  return o.kind === 'annul' ? 'removes two mods' : 'adds two mods';
}

export function createBench({ prices, tierText, isWanted, ask }) {
  let shop = null;
  let start = null;
  let state = null;
  let history = [];
  let omens = new Set();
  let suggestion = null;
  let reveal = null; // a bone's mods, waiting for the player to pick one
  let basePrice = null;
  let filter = '';

  const activeFor = (currency) => OMENS.filter((o) => omens.has(o.name) && o.kind === currency.kind);
  const spent = () => history.reduce((sum, h) => sum + h.cost, 0);
  const plain = (mod) => mod.text.replace(/\((-?[\d.]+)-(-?[\d.]+)\)/g, '$1–$2');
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
    const names = [currency.name, ...active.map((o) => o.name)];
    active.forEach((o) => omens.delete(o.name));
    if (currency.kind !== 'desecrate') return finish(names, apply(shop, state, currency, active));
    const { item, draw } = desecrate(shop, state, currency, active);
    reveal = { names, item, draw, shown: draw(), again: active.some((o) => o.again) };
    render();
    $('bench-tools').querySelector('button')?.focus();
  }

  function finish(names, next) {
    reveal = null;
    const gone = state.mods.filter((m) => !next.mods.some((x) => x.mod === m.mod)).map((m) => `lost ${tierText(m.mod)}`);
    const came = next.mods.filter((m) => !state.mods.some((x) => x.mod === m.mod)).map((m) => `got ${tierText(m.mod)}`);
    const locked = next.mods.filter((m) => m.fractured && state.mods.some((x) => x.mod === m.mod && !x.fractured)).map((m) => `fractured ${tierText(m.mod)}`);
    record(`${names.join(' with ')}: ${[...(next.corrupted ? [VAAL[next.corrupted]] : []), ...gone, ...came, ...locked, ...(next.enchant ? [`got ${plain(next.enchant)}`] : [])].join(', ') || 'nothing changed'}`,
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
    use([...shop.orbs, ...shop.essences].find((c) => c.name === suggestion.move.name));
  }

  function renderItem() {
    const rows = [];
    for (const side of ['prefix', 'suffix']) {
      const mods = state.mods.filter((m) => m.mod.side === side);
      const limit = state.rarity === 'Normal' ? 0 : state.rarity === 'Magic' ? Math.min(1, shop.limits[side]) : shop.limits[side];
      rows.push(el('h3', '', el('span', '', side === 'prefix' ? 'Prefixes' : 'Suffixes'), el('span', '', `${mods.length} of ${limit}`)));
      for (const m of mods) {
        const notes = [tierText(m.mod, true), m.fractured && 'fractured', m.crafted && 'crafted', m.desecrated && 'desecrated'].filter(Boolean).join(', ');
        rows.push(el('div', 'row', el('div', '', el('span', 'mod', plain(m.mod)), el('span', 'meta', notes)),
          isWanted(m.mod) ? el('span', 'status done', 'Wanted') : null));
      }
    }
    if (state.enchant) {
      rows.unshift(el('h3', '', 'Corrupted enchantment'), el('div', 'row', el('span', 'mod', plain(state.enchant)), isWanted(state.enchant) ? el('span', 'status done', 'Wanted') : null));
    }
    $('bench-item').className = state.rarity;
    $('bench-item').replaceChildren(el('div', 'name', shop.item.baseName), el('p', 'facts', `${state.rarity} · Item level ${shop.level}${state.corrupted ? ' · Corrupted' : ''}`), ...rows);
  }

  function renderSpend() {
    const box = $('bench-spend');
    const missing = [...new Set(history.flatMap((h) => h.unpriced))];
    const next = reveal ? null : suggestion?.done ? el('p', 'done', 'This item has everything you want.')
      : suggestion?.move ? el('div', 'suggest', el('span', '', `The route says: ${[suggestion.move.name, ...suggestion.move.omens].join(' with ')}`), button('Do it', followSuggestion)) : null;
    box.replaceChildren(...[
      el('p', 'spent', `${history.length} ${history.length === 1 ? 'step' : 'steps'}, ${history.length ? money(spent(), prices) : 'nothing'} spent`),
      missing.length ? el('p', 'meta', `No price for ${missing.join(', ')}, so it isn’t counted.`) : null,
      next,
      el('div', 'actions', ...[
        ['Undo', () => { state = history.pop().before; suggestion = null; render(); ask(state); }, !history.length],
        ['Back to my item', () => { state = start; history = []; omens.clear(); suggestion = null; render(); ask(state); }, !history.length],
        ['New base', restart, state.rarity === 'Normal' && !state.corrupted],
      ].map(([label, run, off]) => { const b = button(label, run); b.disabled = off || Boolean(reveal); return b; })),
    ].filter(Boolean));
    $('bench-log').replaceChildren(...history.slice(-30).reverse().map((h) => el('li', '', h.text)));
  }

  function renderReveal() {
    const { shown, again, names, item, draw } = reveal;
    $('bench-omens').replaceChildren();
    $('bench-tools').replaceChildren(...[
      el('h3', '', 'Pick the mod to keep'),
      el('p', 'meta', 'These are the choices at the Well of Souls. You have to take one.'),
      el('div', 'tools', ...shown.map((mod) => {
        const b = button('', () => finish(names, addDesecrated(item, mod)), 'tool');
        b.append(el('span', '', tierText(mod)), el('span', 'meta', [mod.side, mod.domain === 'desecrated' && 'desecrated only', isWanted(mod) && 'wanted'].filter(Boolean).join(', ')));
        return b;
      })),
      again ? el('div', 'reroll', button('Reroll the choices once', () => {
        // The first three stay available.
        reveal = { ...reveal, again: false, shown: [...new Set([...shown, ...draw()])] };
        render();
      })) : null,
    ].filter(Boolean));
  }

  function renderTools() {
    if (reveal) return renderReveal();
    if (state.corrupted) {
      $('bench-omens').replaceChildren();
      $('bench-tools').replaceChildren(el('p', 'meta', 'This item is corrupted, so it can’t be crafted any further. Undo, or start on a new base.'));
      return;
    }
    const kinds = new Set([...shop.orbs, ...shop.essences].filter((c) => !whyNot(shop, state, c, [])).map((c) => c.kind));
    // Swaps can be usable only thanks to an omen, so always offer theirs on a Rare item.
    if (state.rarity === 'Rare' && shop.essences.some((e) => e.kind === 'swap')) kinds.add('swap');
    const usable = OMENS.filter((o) => kinds.has(o.kind) && (!o.lich || shop.lichOmens));
    $('bench-omens').replaceChildren(...(usable.length ? [el('h3', '', 'Omens for the next use')] : []), ...usable.map((o) => {
      const box = el('input');
      box.type = 'checkbox';
      box.checked = omens.has(o.name);
      box.addEventListener('change', () => {
        if (box.checked) {
          // Two omens that pick a side, or two that pick what goes, can't both apply.
          for (const x of OMENS) if (x.kind === o.kind && ((x.add && o.add) || (x.remove && o.remove) || (x.lich && o.lich))) omens.delete(x.name);
          omens.add(o.name);
        } else omens.delete(o.name);
        render();
        [...document.querySelectorAll('#bench-omens input')].find((i) => i.dataset.name === o.name)?.focus();
      });
      box.dataset.name = o.name;
      return el('label', 'omen', box, el('span', '', o.name.replace('Omen of ', ''), el('span', 'meta', `${OMEN_KINDS[o.kind]}: ${omenText(o)}`)));
    }));

    const groups = [];
    for (const [title, test] of GROUPS) {
      const list = [...shop.orbs, ...shop.essences].filter(test).filter((c) => c.name.toLowerCase().includes(filter));
      const ready = list.filter((c) => !whyNot(shop, state, c, activeFor(c)));
      if (!ready.length) continue;
      groups.push(el('h3', '', title), el('div', 'tools', ...ready.map((c) => {
        const b = button('', () => use(c), 'tool');
        b.append(el('span', '', c.name), el('span', 'meta', [c.floor === undefined && c.mods.map((m) => tierText(m)).join(' or '), prices[c.name] ? money(prices[c.name], prices) : 'no price'].filter(Boolean).join(', ')));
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
      reveal = null;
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
