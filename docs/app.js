import { familiesFor, familyKey, satisfies } from './mods.js';
import { parseItem, ItemError } from './parse.js';
import { analyze, bestTier, limitsFor } from './analyze.js';
import { essenceFamilies, stateOf, workshop } from './craft.js';
import { createBench } from './bench.js';
import { fromLink, goalIds, goalsFrom, isLink, readCrafts, sameCraft, toLink, writeCrafts } from './crafts.js';
import { budgetFor, chanceWithin, craftOrBuy } from './risk.js';
import { $, button, el, join, money, odds, times } from './ui.js';

const SAMPLE = `Item Class: Rings
Rarity: Rare
Rune Loop
Prismatic Ring
--------
Requires: Level 45
--------
Item Level: 79
--------
{ Implicit Modifier \u2014 Elemental, Fire, Cold, Lightning, Resistance }
+8(7-10)% to all Elemental Resistances
--------
{ Prefix Modifier "Vaporous" (Tier: 3) \u2014 Defences }
+143(124-151) to Evasion Rating
{ Suffix Modifier "of the Wrestler" (Tier: 7) \u2014 Attribute }
+12(9-12) to Strength
{ Suffix Modifier "of Warmth" (Tier: 3) \u2014 Mana }
8(8-12)% increased Mana Regeneration Rate
5% increased Light Radius
{ Suffix Modifier "of the Penguin" (Tier: 7) \u2014 Elemental, Cold, Resistance }
+15(11-15)% to Cold Resistance`;

let data;
let item = null;
let families = new Map();
let targets = [];
let source = '';
let essences, weights;
let market;
let shop = null;
let bench = null;
let basePrice = 5;
let startOver = true;
let budget = null;
let budgetUnit = 'Divine Orb';
let runCosts = null;
let buyPrice = null;
let buyUnit = 'Divine Orb';
let buyGoal = ''; // the item and goal that price was for
let shelf = null; // the browser's storage, which can be turned off
try {
  shelf = localStorage;
} catch { /* saving will say it didn't work */ }
let craftId = null; // the saved craft that's open, if any
let craftName = '';
let shownRoute = null;
let routeId = 0;
let routeTimer = 0;
let lastRequest = '';
const worker = new Worker('worker.js', { type: 'module' });

function save() {
  try {
    localStorage.setItem('crafter', JSON.stringify({ source, targets, goals: goalIds(families, targets), basePrice, startOver, budget, budgetUnit, buyPrice, buyUnit, buyGoal, craftId, craftName }));
  } catch { /* storage can be turned off; the page still works */ }
  keepSaved();
}

/** Shows an item. Pass wanted as goals, or as a function that works them out from the mods the item can have. */
function loadItem(text, wanted = [], craft = {}) {
  $('error').hidden = true;
  try {
    item = parseItem(data, text);
  } catch (error) {
    if (!(error instanceof ItemError)) throw error;
    $('error').textContent = error.message;
    $('error').hidden = false;
    return false;
  }
  source = text;
  craftId = craft.id || null;
  craftName = craft.name || item.title;
  $('craft-name').value = craftName;
  families = familiesFor(data, item.base);
  shop = workshop(data, essences, weights, item, limitsFor(item));
  $('odds-note').textContent = oddsNote(shop);
  essenceFamilies(shop, families).forEach((family, key) => families.set(key, family));
  targets = (typeof wanted === 'function' ? wanted(families) : wanted).filter((t) => families.get(t.key)?.tiers[t.tier - 1]);
  render();
  bench.open(shop, stateOf(item));
  return true;
}

function clearItem() {
  item = null;
  source = '';
  targets = [];
  craftId = null;
  $('text').value = '';
  render();
  $('text').focus();
}

function addTarget(key, tier) {
  if (targets.some((t) => t.key === key)) return;
  const family = families.get(key);
  targets.push({ key, tier: tier ?? bestTier(family, item.level) ?? family.tiers.length });
  render();
}

const SIDE_TITLES = { prefix: 'Prefixes', suffix: 'Suffixes', enchant: 'Corrupted enchantment' };
// The essences and alloys that give a mod no orb can add.
const sourcesOf = (family) => [...new Set(shop.essences.filter((e) => e.mods.some((m) => family.tiers.includes(m))).map((e) => e.name))];
const sideName = (side, n) => (side === 'prefix' ? (n === 1 ? 'prefix' : 'prefixes') : n === 1 ? 'suffix' : 'suffixes');
const tierOf = (m) => {
  const index = families.get(m.family)?.tiers.indexOf(m.mod) ?? -1;
  return index < 0 ? null : index + 1;
};

function describe(m) {
  const tier = tierOf(m);
  return [
    tier ? `Tier ${tier}` : m.mod ? 'Doesn’t roll on this base normally' : 'Not in the current game data',
    m.fractured && 'fractured',
    m.desecrated && 'desecrated',
    m.crafted && 'crafted',
  ].filter(Boolean).join(', ');
}

function renderItem() {
  const box = $('item');
  $('paste').hidden = Boolean(item);
  box.hidden = !item;
  if (!item) return;
  const limits = limitsFor(item);
  box.className = item.rarity;
  const names = item.title.includes(item.baseName) ? [item.title] : [item.title, item.baseName];
  box.replaceChildren(
    el('div', 'name', ...names.map((n) => el('span', '', n))),
    el('p', 'facts', [`Item level ${item.level}`, item.rarity, ...item.flags].join(' · ')),
  );
  for (const side of ['prefix', 'suffix']) {
    const mods = item.mods.filter((m) => m.side === side);
    box.append(el('h3', '', el('span', '', side === 'prefix' ? 'Prefixes' : 'Suffixes'), el('span', '', `${mods.length} of ${limits[side]}`)));
    for (const m of mods) {
      const wanted = targets.some((t) => t.key === m.family);
      const tier = tierOf(m);
      const text = m.text.replace(/([\d.,]+)\([^)]*\)/g, '$1');
      const keep = tier && !wanted ? button('Keep', () => addTarget(m.family, tier)) : null;
      keep?.setAttribute('aria-label', `Keep ${text}`);
      box.append(el('div', 'row', el('div', '', el('span', 'mod', text), el('span', 'meta', describe(m))), keep));
    }
  }
  box.append(el('div', 'item-foot', button('Paste a different item', clearItem, 'quiet')));
}

function tierLabel(mod, tier) {
  const numbers = mod.text.match(/\([+-]?[\d.]+-[+-]?[\d.]+\)|\d[\d.]*/g)?.map((n) => n.replace(/[()]/g, '').replace(/(\d)-/, '$1–')) ?? [];
  const locked = mod.level > item.level && !families.get(familyKey(mod))?.essence ? `, needs item level ${mod.level}` : '';
  return `Tier ${tier}${numbers.length ? `: ${numbers.join(' / ')}` : ''}${locked}`;
}

function renderTargets() {
  $('goal-empty').hidden = Boolean(item);
  $('goal').hidden = !item;
  if (!item) return;
  const limits = limitsFor(item);
  const box = $('targets');
  box.replaceChildren();
  if (!targets.length) box.append(el('p', 'meta', 'Search for each mod you want, or press Keep on the ones the item already has.'));
  for (const side of ['prefix', 'suffix', 'enchant']) {
    const mine = targets.filter((t) => families.get(t.key).side === side);
    if (!mine.length) continue;
    box.append(el('h3', '', el('span', '', SIDE_TITLES[side]), el('span', '', `${mine.length} of ${limits[side] ?? 1}`)));
    for (const t of mine) {
      const family = families.get(t.key);
      const select = el('select', '');
      select.setAttribute('aria-label', `Lowest tier you’d accept for ${family.label}`);
      family.tiers.forEach((mod, i) => select.append(new Option(tierLabel(mod, i + 1) + (i ? ' or better' : ''), i + 1, false, i + 1 === t.tier)));
      select.addEventListener('change', () => {
        t.tier = Number(select.value);
        render();
        document.querySelector(`[data-key="${CSS.escape(t.key)}"] select`)?.focus();
      });
      const remove = button('Remove', () => {
        targets = targets.filter((x) => x !== t);
        render();
        $('search').focus();
      });
      remove.setAttribute('aria-label', `Remove ${family.label}`);
      const row = el('div', 'row targets-row',
        el('div', '', el('span', 'mod', family.label), family.desecrated ? el('span', 'meta', 'Only from desecration') : family.enchant ? el('span', 'meta', 'Only from a Vaal Orb') : family.essence ? el('span', 'meta', `Only from ${join(sourcesOf(family), 'or')}`) : null),
        el('div', 'actions', select, remove));
      row.dataset.key = t.key;
      box.append(row);
    }
  }
}

function summary(r) {
  if (r.finished) return ['Your item already has everything you want', 'There’s nothing left to craft.', '--good'];
  if (!r.possible) return ['Not possible on this item', 'Change the goal or start from a different item.', '--bad'];
  const missing = r.wants.filter((w) => w.status === 'missing').length;
  const upgrade = r.wants.filter((w) => w.status === 'upgrade').length;
  const remove = r.slots.prefix.remove + r.slots.suffix.remove;
  const parts = [
    missing && `add ${missing} ${missing === 1 ? 'mod' : 'mods'}`,
    upgrade && `raise ${upgrade} to a better tier`,
    remove && `clear ${remove} ${remove === 1 ? 'mod' : 'mods'} you don’t need`,
  ].filter(Boolean);
  const list = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0];
  return ['Possible on this item', `You still need to ${list}.`, '--gold'];
}

const WANT = { done: 'Done', upgrade: 'Tier too low', missing: 'Missing', impossible: 'Not possible' };
const EXTRA = { clash: 'Has to go', space: 'Could make room', fits: 'Can stay', fractured: 'Locked in place' };

function renderResult() {
  const box = $('result');
  box.hidden = !item || !targets.length;
  if (box.hidden) return;
  const r = analyze(item, families, targets);
  const [title, lead, tone] = summary(r);
  box.style.setProperty('--tone', `var(${tone})`);
  $('result-title').textContent = title;
  const body = $('result-body');
  body.replaceChildren(el('p', 'lead', lead));
  if (r.problems.length) body.append(el('ul', 'problems', ...r.problems.map((p) => el('li', '', p))));
  if (r.slots.warning) body.append(el('p', 'lead', r.slots.warning));

  const wants = el('div', '', el('h3', '', 'What you want'));
  for (const w of r.wants) {
    const has = w.current && w.status !== 'done' ? `The item has Tier ${tierOf(w.current) ?? 'unknown'}. ` : '';
    const note = has + w.notes.join(' ');
    wants.append(el('div', 'row',
      el('div', '', el('span', 'mod', w.family.label), el('span', 'meta', `Tier ${w.tier}${w.tier > 1 ? ' or better' : ''}, ${w.family.enchant ? 'enchantment' : w.family.side}`)),
      el('span', `status ${w.status}`, WANT[w.status]),
      note ? el('div', 'note', note.trim()) : null));
  }

  const rest = el('div', '', el('h3', '', 'What else is on the item'));
  if (!r.extras.length) rest.append(el('p', 'meta', 'Nothing else.'));
  for (const e of r.extras) {
    rest.append(el('div', 'row',
      el('div', '', el('span', 'mod', e.mod.text.replace(/([\d.,]+)\([^)]*\)/g, '$1')), el('span', 'meta', `${describe(e.mod)}, ${e.mod.side}`)),
      el('span', `status ${e.reason}`, EXTRA[e.reason]),
      e.reason === 'clash' ? el('div', 'note', `It blocks “${e.clashWith}”.`) : null));
  }
  for (const side of ['prefix', 'suffix']) {
    const n = r.slots[side].alsoRemove;
    if (n && r.possible) rest.append(el('p', 'meta', `Remove any ${n} of the ${sideName(side, 2)} marked “Could make room”.`));
  }
  body.append(el('div', 'columns', wants, rest));
}

// ---- route ----
const goalNames = (list) => join(list.map((i) => families.get(targets[i].key).label));
const withOmens = (m) => [m.name, ...m.omens].join(' with ');

function requestRoute() {
  // A price only fits the item it was looked up for, so a new goal needs a new price.
  const goal = JSON.stringify([source, targets]);
  if (goal !== buyGoal) {
    buyGoal = goal;
    buyPrice = null;
    $('buy-price').value = '';
  }
  const panel = $('route');
  const r = item && targets.length ? analyze(item, families, targets) : null;
  panel.hidden = !r || !r.possible || r.finished;
  $('bench').hidden = !item || item.flags.some((f) => f !== 'Unidentified');
  if (panel.hidden) {
    lastRequest = '';
    routeId++;
    clearTimeout(routeTimer);
    bench.suggest(null);
    return;
  }
  const price = startOver ? basePrice : null;
  const request = JSON.stringify([source, targets, price]);
  if (request === lastRequest) return;
  lastRequest = request;
  bench.setBasePrice(basePrice);
  bench.suggest(null);
  const id = ++routeId;
  renderRisk(null);
  renderBuy(null);
  $('route-body').replaceChildren(el('p', 'lead', 'Working out the cheapest route. Hard goals can take up to half a minute…'));
  clearTimeout(routeTimer);
  routeTimer = setTimeout(() => worker.postMessage({ type: 'route', id, source, targets, basePrice: price }), 250);
}

function oddsNote({ entries, guessed }) {
  if (guessed === entries.length) return 'The odds for this item are rough guesses, because the site has no measurements for it.';
  const gap = guessed ? ` ${guessed} of the ${entries.length} mod tiers this item can roll haven’t been measured, so those are guesses.` : '';
  return `The odds come from the Prohibited Library’s measurements, made before game version 1.0.${gap}`;
}

/** Shows what luck could do to the cost, or hides that part when costs is null. */
function renderRisk(costs, average) {
  runCosts = costs;
  $('risk').hidden = !costs;
  if (!costs) return;
  const { prices } = market;
  const rows = [
    ['Half the time', 0.5],
    ['3 times in 4', 0.75],
    ['9 times in 10', 0.9],
    ['19 times in 20', 0.95],
    ['99 times in 100', 0.99],
  ].map(([label, share]) => el('tr', '', el('td', '', label), el('td', '', money(budgetFor(costs, share), prices))));
  const unlucky = budgetFor(costs, 0.95);
  $('risk-table').replaceChildren(
    el('table', '',
      el('thead', '', el('tr', '', ...['To finish this often', 'Have this much ready'].map((h) => el('th', '', h)))),
      el('tbody', '', ...rows)),
    el('p', 'meta', costs[0] === costs.at(-1)
      ? 'Luck plays no part here. It costs the same every time.'
      : `The unluckiest 1 in 20 cost ${money(unlucky, prices)} or more, which is ${(unlucky / average).toFixed(1)} times the average.`),
  );
  renderBudget();
}

const percent = (chance) => (chance < 0.01 ? 'Less than 1%' : chance > 0.99 ? 'More than 99%' : `About ${Math.round(chance * 100)}%`);

function renderBudget() {
  if (!runCosts) return;
  const box = $('budget-answer');
  if (!(budget > 0)) {
    box.replaceChildren(el('p', 'meta', 'Enter what you’re willing to spend to see your chance of finishing.'));
    return;
  }
  const { prices } = market;
  const chance = chanceWithin(runCosts, budget * prices[budgetUnit]);
  box.replaceChildren(
    el('p', 'price', `${percent(chance)} chance of finishing`),
    el('p', 'meta', chance > 0.99
      ? 'Only a very unlucky run would go over your budget.'
      : 'If the money runs out first, it’s spent and the item isn’t finished.'),
    el('p', 'meta', `This follows the route above, which is the cheapest on average, and comes from ${runCosts.length.toLocaleString('en')} practice runs using today’s prices. It counts new bases but not the item you already have.`),
  );
}

const BUY_TITLES = {
  craft: 'Crafting is cheaper on average',
  buy: 'Buying is cheaper on average',
  close: 'Too close to call',
};

/** Compares the route with buying the item finished, or hides that part when route is null. */
function renderBuy(route) {
  shownRoute = route;
  $('buy').hidden = !route;
  if (!route) return;
  const box = $('buy-answer');
  if (!buyPrice) {
    box.replaceChildren(el('p', 'meta', 'Enter what a similar finished item sells for to see whether crafting is worth it.'));
    return;
  }
  const { prices } = market;
  const { average, costs } = route;
  const price = buyPrice * prices[buyUnit];
  const { cheaper, chance } = craftOrBuy(average, costs, price);
  const gap = `Crafting costs about ${money(average, prices)} on average`;
  const lead = {
    craft: `${gap}, which is ${money(price - average, prices)} less than buying.`,
    buy: `${gap}, which is ${money(average - price, prices)} more than buying.`,
    close: `${gap}, and this estimate isn’t exact enough to separate the two. Buying is the safer choice, because the price is certain.`,
  }[cheaper];
  // With no luck involved, the average already says it all.
  const luck = chance !== null && costs[0] !== costs.at(-1);
  // A few very unlucky runs can pull the average to the other side of what usually happens.
  const twist = cheaper === 'buy' && chance > 0.5 ? ' Crafting usually wins, but bad luck costs enough to outweigh that.'
    : cheaper === 'craft' && chance < 0.5 ? ' Crafting usually loses, but the lucky runs save enough to make up for it.' : '';
  box.replaceChildren(...[
    el('p', 'price', BUY_TITLES[cheaper]),
    el('p', 'lead', lead),
    luck && el('p', 'lead', `${percent(chance)} of practice runs cost no more than buying.${twist}`),
    // Starting on a new base leaves the item you have alone.
    route.steps[0]?.kind !== 'restart' && el('p', 'meta', 'Crafting also uses up the item you have now. If you could sell it instead, take its value off the price you enter.'),
  ].filter(Boolean));
}

function renderRoute(route) {
  const body = $('route-body');
  const { prices } = market;
  if (!route) {
    const enchant = targets.some((t) => families.get(t.key).enchant);
    body.replaceChildren(el('p', 'lead', enchant && !startOver
      ? 'There’s no sure route to this. A Vaal Orb usually misses the enchantment and the item can’t be changed afterwards, so allow starting over on a new base.'
      : 'There’s no route to this with the currency covered here.'));
    return;
  }
  if (!route.settled) {
    body.replaceChildren(el('p', 'lead', 'This goal would take so many tries that there’s no useful estimate. Accept lower tiers for some mods, or allow starting over on a new base.'));
    return;
  }

  const steps = route.steps.map((s) => {
    const result = [
      s.gets.length ? `Gives ${goalNames(s.gets)}.` 
        : s.kind === 'fracture' ? 'Locks a random mod in place for good. The chance is for one that helps.'
        : s.kind === 'annul' ? 'Clears a mod you don’t want.' : s.kind === 'restart' ? 'Cheaper than fixing the item you have.' : s.kind === 'regal' || s.kind === 'alchemy' ? 'Makes the item Rare.' : 'Moves the item closer.',
      s.kind === 'desecrate' ? 'Reveal it at the Well of Souls and pick the best of the three.' : null,
      s.kind === 'vaal' ? 'Do this last, because a miss ruins the item.' : null,
      s.loses.length ? `Costs you ${goalNames(s.loses)}.` : null,
      s.otherwise && s.chance < 0.995 ? (s.otherwise.same ? 'If it misses, use another.' : `If it misses, the usual next move is ${withOmens(s.otherwise)}.`) : null,
    ].filter(Boolean).join(' ');
    return el('li', '', el('div', 'row', el('div', '', el('strong', '', withOmens(s)), el('span', 'meta', result)),
      el('span', 'figures', el('span', '', odds(s.chance)), el('span', 'meta', `${money(s.price, prices)} each`))));
  });
  const options = el('table', '',
    el('thead', '', el('tr', '', ...['Move', 'Chance it gets you closer', 'Price', 'Average to finish'].map((h) => el('th', '', h)))),
    el('tbody', '', ...route.next.map((o) => el('tr', '', el('td', '', withOmens(o)), el('td', '', odds(o.chance)), el('td', '', money(o.price, prices)), el('td', '', money(o.total, prices))))));

  body.replaceChildren(...[
    el('p', 'price', `About ${money(route.average, prices)} on average`),
    route.costs ? el('p', 'lead', `Half the time it costs ${money(budgetFor(route.costs, 0.5), prices)} or less. One time in ten it costs ${money(budgetFor(route.costs, 0.9), prices)} or more.`) : el('p', 'lead', 'It takes so many tries that luck could move this a long way, and there’s no useful estimate for a budget.'),
    route.simplified ? el('p', 'lead', 'This leaves out fracturing and some uses of desecration, because checking them took too long for this goal. There may be a cheaper way.') : null,
    el('div', 'columns',
      el('div', '', el('h3', '', 'The route, when each step works out'), el('ol', 'steps', ...steps)),
      el('div', '',
        el('h3', '', 'Best moves right now'), el('div', 'scroll', options),
        route.uses.length ? el('h3', '', 'What you’d use on average') : null,
        route.uses.length ? el('ul', 'uses', ...route.uses.slice(0, 10).map((u) => el('li', '', el('span', '', u.name), el('span', '', times(u.count))))) : null)),
  ].filter(Boolean));
  renderRisk(route.costs, route.average);
  renderBuy(route);
}

let asked = 0;
function askBench(state) {
  asked++;
  worker.postMessage({
    type: 'suggest', id: routeId, ask: asked,
    state: { rarity: state.rarity, corrupted: Boolean(state.corrupted), enchant: state.enchant?.id, mods: state.mods.map((m) => ({ mod: m.mod.id, side: m.mod.side, fractured: m.fractured, crafted: m.crafted, desecrated: m.desecrated })) },
  });
}

worker.onmessage = ({ data: answer }) => {
  if (answer.type === 'suggest') {
    if (answer.ask === asked && !answer.failed) bench.suggest(answer);
  } else if (answer.id === routeId) {
    if (answer.failed) $('route-body').replaceChildren(el('p', 'lead', 'The route couldn’t be worked out for this item. Reload the page to try again.'));
    else renderRoute(answer.route);
    if (answer.route?.settled) bench.refresh();
  }
};

$('base-price').addEventListener('change', () => {
  const value = Number($('base-price').value);
  if (value >= 0 && $('base-price').value !== '') basePrice = value;
  $('base-price').value = basePrice;
  save();
  requestRoute();
});
$('budget').addEventListener('input', () => {
  const value = Number($('budget').value);
  budget = value > 0 ? value : null;
  save();
  renderBudget();
});
$('budget-unit').addEventListener('change', () => {
  budgetUnit = $('budget-unit').value;
  save();
  renderBudget();
});
$('buy-price').addEventListener('input', () => {
  const value = Number($('buy-price').value);
  buyPrice = value > 0 ? value : null;
  save();
  renderBuy(shownRoute);
});
$('buy-unit').addEventListener('change', () => {
  buyUnit = $('buy-unit').value;
  save();
  renderBuy(shownRoute);
});
$('start-over').addEventListener('change', () => {
  startOver = $('start-over').checked;
  save();
  requestRoute();
});

// ---- saved crafts ----
const currentCraft = () => ({
  id: craftId,
  name: craftName.trim() || item.title,
  about: `${item.baseName}, item level ${item.level}`,
  source,
  goals: goalIds(families, targets),
  basePrice, startOver, budget, budgetUnit, buyPrice, buyUnit,
});

/** Copies the latest changes into the open saved craft. */
function keepSaved() {
  if (!craftId || !item) return;
  // Read the list again each time, because another tab may have changed it.
  const crafts = readCrafts(shelf);
  const index = crafts.findIndex((c) => c.id === craftId);
  if (index < 0) craftId = null;
  else {
    crafts[index] = currentCraft();
    if (!writeCrafts(shelf, crafts)) notify('Your browser is out of space, so the latest changes to this craft weren’t saved.');
  }
  renderCrafts();
}

function notify(...content) {
  $('craft-note').replaceChildren(...content);
}

function addCraft(craft) {
  const added = { ...craft, id: crypto.randomUUID() };
  return writeCrafts(shelf, [added, ...readCrafts(shelf)]) ? added.id : null;
}

function saveCraft() {
  const copy = Boolean(craftId);
  const craft = currentCraft();
  if (copy) craft.name = `${craft.name.slice(0, 73)} (copy)`;
  const id = addCraft(craft);
  if (!id) return notify('Your browser wouldn’t save this. Its storage may be full or turned off. You can still copy a link.');
  craftId = id;
  craftName = $('craft-name').value = craft.name;
  save();
  notify(copy ? 'Saved a copy. You’re now changing the copy.' : '');
}

/** Saves the item on the page before another one replaces it, unless it's saved already. Returns false if that failed. */
function setAside(next) {
  if (!item || craftId || (source === SAMPLE && !targets.length)) return '';
  const craft = currentCraft();
  if (sameCraft(craft, next) || readCrafts(shelf).some((c) => sameCraft(c, craft))) return '';
  return addCraft(craft) ? ` “${craft.name}” was open and not saved, so it’s now in your saved crafts.` : false;
}

/** Shows a craft's item and goals. Returns how many goals the current game data no longer has, or null if the item can't be read. */
function loadCraft(craft) {
  let lost = 0;
  const opened = loadItem(craft.source, () => {
    const goals = goalsFrom(families, craft.goals);
    lost = goals.lost;
    // With goals missing, open it as a new craft so the saved one keeps them.
    if (lost) craftId = null;
    return goals.targets;
  }, craft);
  return opened ? lost : null;
}

/** Opens a saved craft, or a shared one, which has no id. */
function openCraft(craft) {
  const before = { basePrice, startOver, budget, budgetUnit };
  const shared = !craft.id;
  const aside = setAside(craft);
  if (aside === false) {
    notify('Opening this would replace an item that isn’t saved, and your browser wouldn’t save it. Press “Paste a different item” first if you don’t need it.');
    return;
  }
  basePrice = craft.basePrice ?? basePrice;
  startOver = craft.startOver;
  if (!shared) ({ budget, budgetUnit } = craft);
  const lost = loadCraft(craft);
  if (lost === null) {
    ({ basePrice, startOver, budget, budgetUnit } = before);
    renderCrafts();
    notify(`${shared ? 'The item in this link' : `“${craft.name}”`} can’t be opened. ${$('error').textContent}`);
    $('error').hidden = true;
    return;
  }
  if (!shared && !lost) {
    // Showing a new goal clears the price of a finished item, so put this one back.
    ({ buyPrice, buyUnit } = craft);
    save();
  }
  fillSettings();
  renderBuy(shownRoute);
  notify([
    shared ? 'This craft was shared with you. Save it to keep it.' : `Opened “${craft.name}”.`,
    lost ? ` ${lost} of its mods can’t be on this item in the current game data, so ${lost === 1 ? 'it was' : 'they were'} left out.${shared ? '' : ' The saved craft hasn’t been changed.'}` : '',
    aside,
  ].join(''));
}

function deleteCraft(craft) {
  const crafts = readCrafts(shelf);
  const index = crafts.findIndex((c) => c.id === craft.id);
  const wasOpen = craftId === craft.id;
  if (index >= 0) {
    [craft] = crafts.splice(index, 1);
    if (!writeCrafts(shelf, crafts)) return notify('Your browser wouldn’t delete this craft.');
  }
  if (wasOpen) craftId = null;
  save();
  renderCrafts();
  notify(`Deleted “${craft.name}”. `, button('Undo', () => {
    const now = readCrafts(shelf);
    now.splice(index, 0, craft);
    if (!writeCrafts(shelf, now)) return notify('Your browser wouldn’t put this craft back.');
    if (wasOpen && source === craft.source && !craftId) craftId = craft.id;
    save();
    renderCrafts();
    notify(`“${craft.name}” is back.`);
  }, 'quiet'));
  $('craft-note').querySelector('button').focus();
}

async function copyLink() {
  const link = toLink(currentCraft()).then((hash) => `${location.origin}${location.pathname}${hash}`);
  const done = 'Link copied. It holds the item, your goal, the craft’s name and your base settings, but not your budget or the price of a finished one.';
  try {
    // Safari only allows this when the copy starts before the link is ready.
    await navigator.clipboard.write([new ClipboardItem({ 'text/plain': link.then((t) => new Blob([t], { type: 'text/plain' })) })]);
    notify(done);
  } catch {
    try {
      const field = el('input');
      field.readOnly = true;
      field.value = await link;
      field.setAttribute('aria-label', 'Link to this craft');
      notify('Your browser didn’t allow copying, so copy the link from here:', field);
      field.select();
    } catch {
      notify('This browser is too old to make links. Update it and try again.');
    }
  }
}

function renderCrafts() {
  const crafts = readCrafts(shelf);
  $('crafts').hidden = !item && !crafts.length;
  $('craft-now').hidden = !item;
  $('craft-save').textContent = craftId ? 'Save a copy' : 'Save';
  $('craft-state').textContent = craftId ? 'Saved. Changes are kept as you make them.' : 'Not saved yet.';
  $('craft-saved').hidden = !crafts.length;
  $('craft-count').textContent = `Saved crafts (${crafts.length})`;
  $('craft-list').replaceChildren(...crafts.map((c) => {
    const open = c.id === craftId;
    const show = button('Open', () => {
      openCraft(c);
      $('craft-name').focus({ preventScroll: true });
    });
    show.setAttribute('aria-label', `Open ${c.name}`);
    const remove = button('Delete', () => deleteCraft(c));
    remove.setAttribute('aria-label', `Delete ${c.name}`);
    const goals = c.goals.length === 1 ? '1 mod wanted' : `${c.goals.length || 'no'} mods wanted`;
    return el('li', 'row', el('div', '', el('span', 'craft-title', c.name), el('span', 'meta', `${c.about}, ${goals}`)),
      el('div', 'actions', open ? el('span', 'status done', 'Open now') : show, remove));
  }));
}

async function openLink() {
  if (!isLink(location.hash)) return;
  const craft = await fromLink(location.hash);
  // Take the craft out of the address, so reloading keeps your changes instead of starting again.
  history.replaceState(null, '', location.pathname + location.search);
  if (craft) openCraft({ ...craft, id: '' });
  else {
    $('crafts').hidden = false;
    notify('This share link is damaged or incomplete. Ask for it again, and check that all of it was copied.');
  }
}

$('craft-save').addEventListener('click', saveCraft);
$('craft-link').addEventListener('click', copyLink);
$('craft-name').addEventListener('input', () => {
  craftName = $('craft-name').value;
  save();
});
// Another tab saved or deleted a craft.
window.addEventListener('storage', (e) => {
  if (!bench || (e.key !== 'crafts' && e.key !== null)) return;
  if (craftId && !readCrafts(shelf).some((c) => c.id === craftId)) craftId = null;
  renderCrafts();
});

function fillSettings() {
  $('buy-price').value = buyPrice ?? '';
  $('buy-unit').value = buyUnit;
  $('budget').value = budget ?? '';
  $('budget-unit').value = budgetUnit;
  $('base-price').value = basePrice;
  $('start-over').checked = startOver;
}

function render() {
  notify();
  renderItem();
  renderTargets();
  renderResult();
  requestRoute();
  closeOptions();
  save();
  renderCrafts();
}

// ---- mod search ----
const search = $('search');
const options = $('options');
let active = 0;
const ALIASES = { res: 'resistance', resist: 'resistance', resists: 'resistance', dmg: 'damage', phys: 'physical', crit: 'critical', es: 'energy shield', ms: 'movement speed', int: 'intelligence', dex: 'dexterity', str: 'strength', regen: 'regeneration', ele: 'elemental' };

function matches() {
  const words = search.value.toLowerCase().split(/\s+/).filter(Boolean).map((w) => ALIASES[w] ?? w);
  return [...families.values()]
    .filter((f) => !targets.some((t) => t.key === f.key))
    .filter((f) => {
      const text = `${f.label} ${f.side} ${f.desecrated ? 'desecrated' : ''} ${f.enchant ? 'corrupted enchantment vaal' : ''} ${f.essence ? `${sourcesOf(f).join(' ')}` : ''}`.toLowerCase();
      return words.every((w) => text.includes(w));
    })
    .sort((a, b) => Boolean(a.enchant) - Boolean(b.enchant) || a.desecrated - b.desecrated || Boolean(a.essence) - Boolean(b.essence) || a.side.localeCompare(b.side) || a.label.length - b.label.length);
}

function closeOptions() {
  options.hidden = true;
  search.setAttribute('aria-expanded', 'false');
  search.removeAttribute('aria-activedescendant');
}

function highlight(index) {
  const rows = options.querySelectorAll('[role="option"]');
  if (!rows.length) return;
  active = (index + rows.length) % rows.length;
  rows.forEach((row, i) => row.setAttribute('aria-selected', String(i === active)));
  rows[active].scrollIntoView({ block: 'nearest' });
  search.setAttribute('aria-activedescendant', rows[active].id);
}

function choose(key) {
  search.value = '';
  addTarget(key);
  search.focus();
  closeOptions();
}

function openOptions() {
  const hits = matches();
  options.replaceChildren(...hits.map((f, i) => {
    const best = bestTier(f, item.level);
    const facts = [f.enchant ? 'Corrupted enchantment' : f.side === 'prefix' ? 'Prefix' : 'Suffix', f.desecrated && 'only from desecration', f.enchant ? 'only from a Vaal Orb' : f.essence ? `only from ${join(sourcesOf(f), 'or')}` : best ? `up to Tier ${best} at this item level` : `needs item level ${f.tiers.at(-1).level}`].filter(Boolean).join(', ');
    const row = el('li', '', el('span', 'mod', f.label), el('span', 'meta', facts));
    row.id = `option-${i}`;
    row.setAttribute('role', 'option');
    row.addEventListener('mousedown', (e) => e.preventDefault());
    row.addEventListener('click', () => choose(f.key));
    return row;
  }));
  if (!hits.length) options.append(el('li', 'none', 'This base can’t have a mod like that.'));
  options.hidden = false;
  search.setAttribute('aria-expanded', 'true');
  highlight(0);
}

search.addEventListener('input', openOptions);
search.addEventListener('focus', openOptions);
search.addEventListener('click', openOptions);
search.addEventListener('blur', closeOptions);
search.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    if (options.hidden) openOptions();
    else highlight(active + (e.key === 'ArrowDown' ? 1 : -1));
  } else if (e.key === 'Enter' && !options.hidden) {
    e.preventDefault();
    options.querySelectorAll('[role="option"]')[active]?.click();
  } else if (e.key === 'Escape') {
    closeOptions();
  }
});

$('text').addEventListener('input', () => {
  if ($('text').value.trim()) loadItem($('text').value);
  else $('error').hidden = true;
});
$('sample').addEventListener('click', () => loadItem(SAMPLE));

const load = async (name) => {
  const res = await fetch(name);
  if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
  return res.json();
};

try {
  [data, essences, weights, market] = await Promise.all(['data.json', 'essences.json', 'weights.json', 'prices.json'].map(load));
  $('version').textContent = `Path of Exile 2, game version ${data.version}`;
  $('market').textContent = `Prices are from the ${market.league} league, updated ${new Date(market.updated).toLocaleString('en', { dateStyle: 'medium', timeStyle: 'short' })}.`;
  bench = createBench({
    prices: market.prices,
    ask: askBench,
    isWanted: (mod) => targets.some((t) => {
      const goal = families.get(t.key).tiers[t.tier - 1];
      return satisfies(mod, goal);
    }),
    tierText: (mod, short) => {
      const tier = (families.get(familyKey(mod))?.tiers.indexOf(mod) ?? -1) + 1;
      const label = tier ? `Tier ${tier}` : 'no tier';
      return short ? label : `${mod.text.replace(/\((-?[\d.]+)-(-?[\d.]+)\)/g, '$1–$2').replace(/\n/g, ' / ')} (${label})`;
    },
  });
  let saved = null;
  try {
    saved = JSON.parse(localStorage.getItem('crafter'));
  } catch { /* ignore unreadable saves */ }
  if (saved?.basePrice >= 0) basePrice = saved.basePrice;
  if (saved?.startOver === false) startOver = false;
  if (saved?.budget > 0) budget = saved.budget;
  if (saved?.budgetUnit === 'Exalted Orb') budgetUnit = saved.budgetUnit;
  if (saved?.buyPrice > 0 && saved.buyGoal) ({ buyPrice, buyGoal } = saved);
  if (saved?.buyUnit === 'Exalted Orb') buyUnit = saved.buyUnit;
  fillSettings();
  if ($('text').value.trim()) loadItem($('text').value);
  else if (saved?.source && saved.goals) loadCraft({ source: saved.source, goals: saved.goals, id: saved.craftId, name: saved.craftName });
  else if (saved?.source) loadItem(saved.source, saved.targets); // kept before goals were stored as mod ids
  renderCrafts();
  window.addEventListener('hashchange', openLink);
  await openLink();
} catch (error) {
  console.error(error);
  $('error').textContent = 'The site’s data didn’t load. Reload the page to try again.';
  $('error').hidden = false;
}
