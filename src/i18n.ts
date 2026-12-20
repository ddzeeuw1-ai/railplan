// Interface languages. The app is written in English; another language is a list that maps
// English text, as it appears on screen, to that language. A key may hold placeholders such as
// {n} or {name}: they stand for any text (a number, a name) and come back in the translation.
// Placeholder values are translated too when they are themselves on the list, so
// "{kind} placed." with "Forest" gives "Bos geplaatst.". A key that starts with "~ " is only used
// for placeholder values, never for a whole text: "~ {a} and {b}" translates the "station and
// yard" inside "Loop with station and yard" without turning every sentence with "and" into a mix.

export type Strings = Record<string, string>;
export interface Language {
  /** Language code, as in <html lang>: en, nl… */
  code: string;
  /** The language's own name, shown in the language menu. */
  name: string;
  /** Decimal separator for numbers that fill a placeholder: '.' (default) or ','. */
  decimal?: '.' | ',';
  strings: Strings;
}

interface Pattern { re: RegExp; greedy: RegExp; names: string[]; out: string; weight: number; inner: boolean }

const HOLE = /\{(\w+)\}/g;
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Text as it is looked up: runs of white space become one space, and the ends are trimmed. */
export const normal = (s: string) => s.replace(/\s+/g, ' ').trim();
/** The placeholder names in a text, in order. */
export const holes = (s: string) => [...s.matchAll(HOLE)].map((m) => m[1]);

/** Translates English interface text into one language. */
export class Translator {
  private exact = new Map<string, string>();
  private patterns: Pattern[] = [];
  private memo = new Map<string, string | null>();

  readonly lang: Language;

  constructor(lang: Language) {
    this.lang = lang;
    for (const [en, out] of Object.entries(lang.strings)) {
      const inner = en.startsWith('~ ');
      const key = normal(inner ? en.slice(2) : en);
      const names = holes(key);
      if (!names.length) { this.exact.set(key, out); continue; }
      let src = '';
      let last = 0;
      for (const m of key.matchAll(HOLE)) { src += escape(key.slice(last, m.index)) + '(.+?)'; last = m.index! + m[0].length; }
      src += escape(key.slice(last));
      this.patterns.push({ re: new RegExp(`^${src}$`, 's'), greedy: new RegExp(`^${src.replaceAll('(.+?)', '(.+)')}$`, 's'), names, out, weight: key.replace(HOLE, '').length, inner });
    }
    // The most specific pattern (the most fixed text) wins.
    this.patterns.sort((a, b) => b.weight - a.weight);
  }

  /** The translation of a text, or undefined when the list does not have it. White space at the ends is kept. */
  text(s: string): string | undefined {
    const key = normal(s);
    if (!key || !/\p{L}/u.test(key)) return undefined;
    const out = this.find(key, 0);
    if (out === undefined) return undefined;
    const lead = /^\s/.test(s) ? ' ' : '', tail = /\s$/.test(s) ? ' ' : '';
    return lead + out + tail;
  }

  private find(key: string, depth: number): string | undefined {
    const hit = this.exact.get(key);
    if (hit !== undefined) return hit;
    if (depth > 3) return undefined;
    if (depth === 0 && this.memo.has(key)) return this.memo.get(key) ?? undefined;
    // The first pattern whose placeholder values are all on the list wins; failing that, the
    // first that matches at all. Each pattern is tried with short and with long values, so
    // "{name} with {what}" splits "Loop with inlet with station" after "Loop with inlet".
    let out: string | undefined, rough: string | undefined;
    search: for (const p of this.patterns) {
      if (p.inner && depth === 0) continue;
      for (const re of [p.re, p.greedy]) {
        const m = re.exec(key);
        if (!m) continue;
        let whole = true;
        const values = new Map(p.names.map((n, i) => {
          const v = this.value(m[i + 1], depth);
          if (v === undefined) whole = false;
          return [n, v ?? m[i + 1]];
        }));
        const text = p.out.replace(HOLE, (all, n: string) => values.get(n) ?? all);
        if (whole) { out = text; break search; }
        rough ??= text;
      }
    }
    // Several sentences that the list has one by one ("Loop that follows the shape of the table.
    // A station…"): translate each, if every one is on the list.
    if (out === undefined) {
      const parts = key.split(/(?<=[.!?])\s+(?=[A-Z0-9“"(])/);
      if (parts.length > 1) {
        const done = parts.map((p) => this.find(p, depth + 1));
        if (done.every((d) => d !== undefined)) out = done.join(' ');
      }
    }
    // Only a whole text may come out partly translated; a part must be translated in full,
    // so that the text around it gets the chance to try another split.
    if (depth === 0) out ??= rough;
    if (depth === 0) {
      if (this.memo.size > 4000) this.memo.clear();
      this.memo.set(key, out ?? null);
    }
    return out;
  }

  /** A placeholder's value, translated, or undefined when the list does not have it (a name, an article number). */
  private value(v: string, depth: number): string | undefined {
    if (/^-?[\d.,]+$/.test(v)) return this.lang.decimal === ',' ? v.replace(/(\d)\.(\d)/g, '$1,$2') : v;
    const hit = this.find(v, depth + 1);
    if (hit !== undefined) return hit;
    // "forest" inside a sentence: use the entry for "Forest" and keep the small letter.
    const up = v.charAt(0).toUpperCase() + v.slice(1);
    if (up !== v) {
      const cap = this.exact.get(up);
      if (cap !== undefined) return cap.charAt(0).toLowerCase() + cap.slice(1);
    }
    return undefined;
  }
}

/** Problems in a language list: placeholders that the translation drops or invents. */
export function check(lang: Language): string[] {
  const out: string[] = [];
  for (const [en, tr] of Object.entries(lang.strings)) {
    const a = holes(en).sort().join(), b = holes(tr).sort().join();
    if (/^~ ?$/.test(en.trim())) out.push(`${lang.code}: an empty key`);
    if (a !== b) out.push(`${lang.code}: "${en}" has {${a}} but the translation has {${b}}`);
    if (!normal(tr)) out.push(`${lang.code}: "${en}" has an empty translation`);
  }
  return out;
}
