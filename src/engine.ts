// Pure drift engine: parse lockable rows from Confluence storage XHTML, compare values tolerance-aware, restore one cell.
import type { Check, Row } from './types';

const ENTITIES: Record<string, string> = {
  nbsp: ' ', plusmn: '±', deg: '°', le: '≤', ge: '≥', lt: '<', gt: '>', amp: '&', quot: '"', apos: "'",
  ndash: '–', mdash: '—', middot: '·', times: '×', minus: '−', micro: 'µ',
};

const decode = (s: string) =>
  s.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-z]+);/g, (m, e: string) => {
    if (e[0] !== '#') return ENTITIES[e] ?? m;
    const n = e[1] === 'x' ? parseInt(e.slice(2), 16) : +e.slice(1);
    return n <= 0x10ffff ? String.fromCodePoint(n) : m;
  });

/** Visible text of an XHTML fragment: tags (macros too) dropped, entities decoded, whitespace collapsed. */
const text = (html: string) => decode(html.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Normalised parameter key: lowercase, punctuation stripped, whitespace collapsed. "Weld Current:" -> "weld current". */
function keyOf(label: string): string {
  return label.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

interface Hit extends Row {
  start: number; // source range of the HTML that restoreCell rewrites
  end: number;
  line: boolean; // "Label: value" paragraph/list item (else a table row)
}

// A <p>/<li> whose content holds no other <p>/<li>, so nested lists and <li><p> resolve to the innermost element.
const LINE = /<(p|li)\b[^>]*>((?:(?!<\/?(?:p|li)\b)[\s\S])*?)<\/\1>/dg;

/** The one implementation of where rows live; parseRows and restoreCell both read it. First occurrence of a key wins. */
function scan(storage: string): Hit[] {
  const hits: Hit[] = [];
  const add = (label: string, value: string, [start, end]: [number, number], line: boolean) => {
    const key = keyOf(label);
    if (key && value) hits.push({ key, label, value, start, end, line });
  };

  // shortcut: no nested tables or merged cells, upgrade to a DOM parser if real pages need it
  for (const tr of storage.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/dg)) {
    const cells = [...tr[1].matchAll(/<(t[dh])\b[^>]*>([\s\S]*?)<\/\1>/dg)];
    if (cells.length < 2 || cells.every((c) => c[1] === 'th')) continue;
    const at = tr.indices![1][0];
    const [s, e] = cells[1].indices![2];
    add(text(cells[0][2]), text(cells[1][2]), [at + s, at + e], false);
  }

  // Same-length mask keeps offsets valid while hiding the <p>s inside tables.
  const masked = storage.replace(/<table\b[\s\S]*?<\/table>/g, (t) => ' '.repeat(t.length));
  for (const m of masked.matchAll(LINE)) {
    const lv = /^([^:]{2,60}):\s+(.+)$/.exec(text(m[2]));
    if (lv) add(lv[1].trim(), lv[2], m.indices![2], true);
  }

  const seen = new Set<string>();
  return hits.sort((a, b) => a.start - b.start).filter((h) => !seen.has(h.key) && seen.add(h.key));
}

/** Lockable rows in Confluence storage XHTML: 2+ column table rows (col 0 = label, col 1 = value) and "Label: value" paragraphs/list items. */
export function parseRows(storage: string): Row[] {
  return scan(storage).map(({ key, label, value }) => ({ key, label, value }));
}

/** Rewrites only the value cell of the row whose key matches; every other byte of the storage XHTML is unchanged. Throws if the row is gone. */
export function restoreCell(storage: string, key: string, value: string): string {
  const hit = scan(storage).find((h) => h.key === key);
  if (!hit) throw new Error(`Row "${key}" not found`);
  const inner = hit.line ? `${esc(hit.label)}: ${esc(value)}` : `<p>${esc(value)}</p>`;
  return storage.slice(0, hit.start) + inner + storage.slice(hit.end);
}

// ---------- values ----------

interface Band {
  min: number; // -Infinity for "≤ x"
  max: number; // Infinity for "≥ x"
  unit: string; // canonical
}

const UNITS: Record<string, string> = {
  a: 'A', amp: 'A', amps: 'A', ampere: 'A',
  v: 'V', volt: 'V', volts: 'V',
  mpm: 'm/min',
  'l/min': 'L/min', lpm: 'L/min',
  '°c': '°C', c: '°C', degc: '°C', 'deg c': '°C', '° c': '°C',
  'n·m': 'N·m', nm: 'N·m', 'n.m': 'N·m', 'n-m': 'N·m', 'n m': 'N·m',
  sec: 's', secs: 's', seconds: 's',
  'r/min': 'rpm',
  kn: 'kN', n: 'N', hz: 'Hz',
};
// Unknown units (and mm, cm/min, bar, psi, %, s, rpm, m/min) compare lowercased and literal.
const unitOf = (u: string) => {
  const k = u.trim().toLowerCase();
  return UNITS[k] ?? k;
};

const band = (min: number, max: number, unit: string): Band => ({ min, max, unit: unitOf(unit) });

/** Numeric band of a value like "185 A ± 5", or undefined when it is plain text. */
function parseValue(raw: string): Band | undefined {
  // shortcut: no decimal commas or unit conversion (mm vs in)
  const s = raw.replace(/[−–—]/g, '-').replace(/\+\s*\/?\s*-/g, '±').replace(/\s+/g, ' ').trim();
  const N = String.raw`(-?\d*\.?\d+)`;
  const U = String.raw`([^\d±]*?)`;
  const m = (re: string) => new RegExp(`^${re}$`, 'i').exec(s);
  let r: RegExpExecArray | null;
  if ((r = m(`${N} ?${U} ?± ?${N} ?${U}`))) {
    const [n, t, u1, u2] = [+r[1], +r[3], r[2].trim(), r[4].trim()];
    const d = u2 === '%' && u1 && unitOf(u1) !== '%' ? (Math.abs(n) * t) / 100 : t; // "185 A ± 2%" is relative
    return band(n - d, n + d, u1 || u2);
  }
  if ((r = m(`${N} ?${U} ?\\+ ?${N} ?/? ?- ?${N} ?${U}`))) return band(+r[1] - +r[4], +r[1] + +r[3], r[2].trim() || r[5]);
  if ((r = m(`${N} ?${U} ?(?:-|to) ?${N} ?${U}`))) return band(Math.min(+r[1], +r[3]), Math.max(+r[1], +r[3]), r[2].trim() || r[4]);
  if ((r = m(`(?:≤|<=?|max\\.?) ?${N} ?${U}`) ?? m(`${N} ?${U} max\\.?`))) return band(-Infinity, +r[1], r[2]);
  // No "15 min" suffix form: that reads as 15 minutes.
  if ((r = m(`(?:≥|>=?|min\\.?|at least) ?${N} ?${U}`))) return band(+r[1], Infinity, r[2]);
  if ((r = m(`${N} ?${U}`))) return band(+r[1], +r[1], r[2]);
  return undefined;
}

const num = (n: number) => String(+n.toFixed(6));
const show = (b: Band) => {
  const v =
    b.min === b.max ? num(b.min)
    : b.min === -Infinity ? `≤ ${num(b.max)}`
    : b.max === Infinity ? `≥ ${num(b.min)}`
    : `${num(b.min)}–${num(b.max)}`;
  return b.unit ? `${v} ${b.unit}` : v;
};
const flat = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();
const EPS = 1e-9;

/** Tolerance-aware comparison of a locked value with the value on the page now (undefined = row gone = MISSING). */
export function compare(lockedRaw: string, observedRaw: string | undefined): Check {
  if (observedRaw === undefined) return { status: 'MISSING', reason: 'Row removed from the page', observedRaw };
  const result = (ok: boolean, reason: string): Check => ({ status: ok ? 'OK' : 'DRIFT', reason, observedRaw });
  const [l, o] = [parseValue(lockedRaw), parseValue(observedRaw)];
  if (!l || !o)
    return flat(lockedRaw) === flat(observedRaw)
      ? result(true, 'matches the locked value')
      : result(false, `changed from "${lockedRaw}" to "${observedRaw}"`);
  if (l.unit !== o.unit) return result(false, `unit changed from ${l.unit || 'none'} to ${o.unit || 'none'}`);
  const low = o.min < l.min - EPS;
  const high = o.max > l.max + EPS;
  if (low && high) return result(false, `tolerance widened to ${show(o)} (locked ${show(l)})`);
  if (low) return result(false, `${show(o)} is below the locked minimum ${show({ ...l, max: l.min })}`);
  if (high) return result(false, `${show(o)} is above the locked maximum ${show({ ...l, min: l.max })}`);
  return result(true, `within locked ${show(l)}`);
}
