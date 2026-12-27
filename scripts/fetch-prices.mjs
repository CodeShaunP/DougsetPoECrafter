// Writes docs/prices.json: what each crafting currency costs, in Exalted Orbs.
// poe.ninja doesn't let other sites read its feed from the browser, so this runs at deploy time.
import { writeFile } from 'node:fs/promises';

const API = 'https://poe.ninja/poe2/api/economy';
const headers = { 'User-Agent': 'poe2-crafting-site/1.0' };

async function get(path) {
  const res = await fetch(`${API}/${path}`, { headers });
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  return res.json();
}

// The current challenge league comes first; skip hardcore and the permanent leagues.
const leagues = await get('leagues');
const league = leagues.find((l) => !/^(HC |Hardcore|Standard|Early Access)/.test(l.id))?.id ?? 'Standard';

const prices = {};
for (const type of ['Currency', 'Essences', 'Ritual', 'Verisium', 'Abyss']) {
  const { core, items, lines } = await get(`exchange/current/overview?league=${encodeURIComponent(league)}&type=${type}`);
  const perExalted = core.primary === 'exalted' ? 1 : core.rates.exalted;
  const names = new Map(items.map((i) => [i.id, i.name]));
  for (const line of lines) {
    const name = names.get(line.id);
    if (name && line.primaryValue > 0) prices[name] = Number((line.primaryValue * perExalted).toPrecision(4));
  }
}
for (const name of ['Exalted Orb', 'Chaos Orb', 'Divine Orb', 'Orb of Annulment', 'Regal Orb']) {
  if (!prices[name]) throw new Error(`No price for ${name}; keeping the old file`);
}
await writeFile(new URL('../docs/prices.json', import.meta.url), JSON.stringify({ league, updated: new Date().toISOString(), prices }));
console.log(`${league}: ${Object.keys(prices).length} prices`);
