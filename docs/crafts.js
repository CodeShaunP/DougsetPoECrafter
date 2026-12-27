// Saved crafts and share links. A craft is an item, its goal and the settings that go with them.
// Goals are kept as mod ids, because tier numbers can shift when a patch adds or removes tiers.

const KEY = 'crafts';
const LINK = '#craft=';
const LONGEST = 100_000; // far more than any item needs, so a bad link can't fill the memory
const UNITS = ['Exalted Orb', 'Divine Orb'];

export const goalIds = (families, targets) => targets.map((t) => families.get(t.key).tiers[t.tier - 1].id);

/** Turns mod ids back into goals. Counts the ones the current game data doesn't have for this base. */
export function goalsFrom(families, ids) {
  const targets = [];
  let lost = 0;
  for (const id of ids) {
    const family = [...families.values()].find((f) => f.tiers.some((m) => m.id === id));
    if (!family) lost++;
    else if (!targets.some((t) => t.key === family.key)) targets.push({ key: family.key, tier: family.tiers.findIndex((m) => m.id === id) + 1 });
  }
  return { targets, lost };
}

export const sameCraft = (a, b) => a.source === b.source && a.goals.length === b.goals.length && a.goals.every((id) => b.goals.includes(id));

const text = (value, longest) => (typeof value === 'string' ? value.slice(0, longest) : '');
const amount = (value) => (Number.isFinite(value) && value > 0 ? value : null);
const unit = (value) => (UNITS.includes(value) ? value : 'Divine Orb');

/** Checks a craft that came from a link or from storage. Returns null if it can't be used. */
export function cleanCraft(c) {
  if (typeof c?.source !== 'string' || !c.source || !Array.isArray(c.goals)) return null;
  return {
    id: text(c.id, 40),
    name: text(c.name, 80),
    about: text(c.about, 200),
    source: c.source,
    goals: c.goals.filter((id) => typeof id === 'string').slice(0, 30),
    basePrice: c.basePrice === 0 ? 0 : amount(c.basePrice),
    startOver: c.startOver !== false,
    budget: amount(c.budget),
    budgetUnit: unit(c.budgetUnit),
    buyPrice: amount(c.buyPrice),
    buyUnit: unit(c.buyUnit),
  };
}

export function readCrafts(storage) {
  try {
    const list = JSON.parse(storage.getItem(KEY));
    return Array.isArray(list) ? list.map(cleanCraft).filter((c) => c?.id) : [];
  } catch {
    return [];
  }
}

/** Returns false if the browser refused, because storage is full or turned off. */
export function writeCrafts(storage, crafts) {
  try {
    storage.setItem(KEY, JSON.stringify(crafts));
    return true;
  } catch {
    return false;
  }
}

const pipe = (bytes, stream) => new Blob([bytes]).stream().pipeThrough(stream);

/** The part of a share link after the page's address. Budgets and prices of finished items stay out. */
export async function toLink({ name, source, goals, basePrice, startOver }) {
  const json = JSON.stringify({ name, source, goals, basePrice, startOver });
  const packed = new Uint8Array(await new Response(pipe(json, new CompressionStream('deflate-raw'))).arrayBuffer());
  return LINK + btoa(String.fromCharCode(...packed)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export const isLink = (hash) => hash.startsWith(LINK);

/** Returns the craft in a share link, or null if the link is damaged. */
export async function fromLink(hash) {
  try {
    if (hash.length > LONGEST) return null;
    const packed = Uint8Array.from(atob(hash.slice(LINK.length).replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
    const reader = pipe(packed, new DecompressionStream('deflate-raw')).getReader();
    const decoder = new TextDecoder();
    let json = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      json += decoder.decode(value, { stream: true });
      if (json.length > LONGEST) {
        await reader.cancel();
        return null;
      }
    }
    return cleanCraft(JSON.parse(json + decoder.decode()));
  } catch {
    return null;
  }
}
