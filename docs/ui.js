// Small helpers for building the page.
export const $ = (id) => document.getElementById(id);

export function el(tag, className, ...children) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...children.flat().filter((c) => c != null && c !== false));
  return node;
}

export function button(label, onClick, className = '') {
  const b = el('button', className, label);
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
}

export function join(list, word = 'and') {
  return list.length > 1 ? `${list.slice(0, -1).join(', ')} ${word} ${list.at(-1)}` : list[0] ?? '';
}

const round = (n) => (n >= 1000 ? Math.round(n / 10 ** (Math.floor(Math.log10(n)) - 2)) * 10 ** (Math.floor(Math.log10(n)) - 2) : Number(n.toPrecision(n >= 100 ? 3 : 2))).toLocaleString('en');

/** "12 exalted" or "3.4 divine", whichever reads better. */
export function money(exalted, prices) {
  const divine = prices['Divine Orb'];
  return divine && exalted >= divine ? `${round(exalted / divine)} divine` : `${round(exalted)} exalted`;
}

export function odds(chance) {
  if (chance > 0.995) return 'Certain';
  if (chance >= 0.1) return `About ${Math.round(chance * 100)}%`;
  if (chance <= 0) return 'No direct progress';
  return `About 1 in ${round(1 / chance)}`;
}

export const times = (n) => (n < 0.95 ? 'less than one' : n < 10 ? String(Math.round(n * 2) / 2) : round(n));
