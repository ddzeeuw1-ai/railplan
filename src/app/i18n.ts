// Shows the interface in the chosen language. The app writes its text in English; this module
// translates the page as it is drawn: the static page once, and every panel, message and tooltip
// as the app changes it (a MutationObserver). Switching language restores the English and
// translates it again, so nothing needs a reload. Languages are listed in src/lang/index.ts.
import { type Language, Translator } from '../i18n.ts';
import { LANGUAGES } from '../lang/index.ts';

const KEY = 'railplan.language';
/** Not translated: drawings, the 3D view, code, the command log, and anything marked translate="no".
 *  What is typed in a text box is never touched either; its placeholder is. */
const SKIP = 'script,style,svg,canvas,code,#dig-log,[translate="no"]';
const ATTRS = ['title', 'placeholder', 'aria-label', 'data-label', 'data-default', 'label', 'alt'];

const pick = (code: string | null | undefined) => LANGUAGES.find((l) => l.code === code);
function initial(): Language {
  try { const saved = pick(localStorage.getItem(KEY)); if (saved) return saved; } catch { /* no storage */ }
  const nav = typeof navigator === 'undefined' ? [] : (navigator.languages ?? [navigator.language]);
  for (const n of nav) { const l = pick(n?.slice(0, 2).toLowerCase()); if (l) return l; }
  return LANGUAGES[0];
}

let lang = initial();
let tr: Translator | null = lang.code === 'en' ? null : new Translator(lang);

/** Translates one English text into the current language (for text that never reaches the page, such as the window title). */
export const t = (s: string) => tr?.text(s) ?? s;

/** What the page showed in English, for every text and attribute the translation changed. */
const texts = new WeakMap<Text, { en: string; shown: string }>();
const attrs = new WeakMap<Element, Map<string, { en: string; shown: string }>>();
/** Text that has no translation yet: collected when the address ends in #i18n, to help translators. */
const missing = new Set<string>();
const collect = typeof location !== 'undefined' && location.hash === '#i18n';

function translated(en: string): string {
  if (!tr) return en;
  const out = tr.text(en);
  if (out === undefined && collect && /\p{L}{2}/u.test(en)) missing.add(en.replace(/\s+/g, ' ').trim());
  return out ?? en;
}

/** While switching: the language being left, from its text back to English, for text the app
 *  wrote itself from text that was already translated (such as a tooltip copied from a label). */
let back: Map<string, string> | null = null;
const english = (cur: string) => {
  const en = back?.get(cur.replace(/\s+/g, ' ').trim());
  return en === undefined ? cur : cur.replace(/\S[\s\S]*\S|\S/, en);
};

function doText(node: Text) {
  if (node.parentElement?.tagName === 'TEXTAREA') return;
  const cur = node.data;
  const was = texts.get(node);
  const en = was && was.shown === cur ? was.en : english(cur);
  const out = translated(en);
  if (out !== cur) node.data = out;
  if (out !== en || was) texts.set(node, { en, shown: out });
}

function doAttr(el: Element, name: string) {
  const cur = el.getAttribute(name);
  if (cur === null) return;
  let map = attrs.get(el);
  const was = map?.get(name);
  const en = was && was.shown === cur ? was.en : english(cur);
  const out = translated(en);
  if (out !== cur) el.setAttribute(name, out);
  if (out !== en || was) { if (!map) attrs.set(el, (map = new Map())); map.set(name, { en, shown: out }); }
}

const skipped = (el: Element | null) => !el || !!el.closest(SKIP);

function walk(root: Node) {
  if (root.nodeType === Node.TEXT_NODE) { if (!skipped(root.parentElement)) doText(root as Text); return; }
  if (root.nodeType !== Node.ELEMENT_NODE && root.nodeType !== Node.DOCUMENT_FRAGMENT_NODE) return;
  if (root.nodeType === Node.ELEMENT_NODE && skipped(root as Element)) return;
  const it = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (n.nodeType === Node.ELEMENT_NODE && (n as Element).matches(SKIP) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  for (let n: Node | null = it.currentNode; n; n = it.nextNode()) {
    if (n.nodeType === Node.TEXT_NODE) doText(n as Text);
    else if (n.nodeType === Node.ELEMENT_NODE) for (const a of ATTRS) if ((n as Element).hasAttribute(a)) doAttr(n as Element, a);
  }
}

let observer: MutationObserver | null = null;
function onChange(list: MutationRecord[]) {
  for (const m of list) {
    if (m.type === 'characterData') { if (!skipped(m.target.parentElement)) doText(m.target as Text); }
    else if (m.type === 'attributes') { if (!skipped(m.target as Element)) doAttr(m.target as Element, m.attributeName!); }
    else m.addedNodes.forEach(walk);
  }
  // Our own changes come back as records: drop them.
  observer?.takeRecords();
}

const titleEn = typeof document === 'undefined' ? '' : document.title;
function apply() {
  document.documentElement.lang = lang.code;
  document.title = t(titleEn);
  walk(document.body);
  observer?.takeRecords();
  document.querySelectorAll<HTMLSelectElement>('select[data-language]').forEach((s) => { s.value = lang.code; });
}

/** Translates what the app has just changed, before the browser would get round to it (for printing). */
export function translateNow() { if (observer) onChange(observer.takeRecords()); }

/** Switches the interface to another language and remembers the choice in this browser. */
export function setLanguage(code: string) {
  const next = pick(code);
  if (!next || next === lang) return;
  back = new Map(Object.entries(lang.strings).filter(([en]) => !en.includes('{') && !en.startsWith('~ ')).map(([en, out]) => [out.replace(/\s+/g, ' ').trim(), en]));
  lang = next;
  tr = lang.code === 'en' ? null : new Translator(lang);
  try { localStorage.setItem(KEY, lang.code); } catch { /* used until the page is closed */ }
  apply();
  back = null;
}

/** Translates the page and keeps translating what the app changes. Fills every language menu (select[data-language]). */
export function init() {
  document.querySelectorAll<HTMLSelectElement>('select[data-language]').forEach((s) => {
    s.setAttribute('translate', 'no');
    s.innerHTML = LANGUAGES.map((l) => `<option value="${l.code}" lang="${l.code}">${l.name}</option>`).join('');
    s.addEventListener('change', () => setLanguage(s.value));
  });
  apply();
  observer = new MutationObserver(onChange);
  observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  if (collect) Object.assign(window, { railplanMissing: () => [...missing].sort() });
}
