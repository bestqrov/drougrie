// النصوص مكتوبة بالعربية في الكود؛ fr.js يترجمها عند العرض (انظر jsx-runtime.js).
// النص الذي فيه متغير يُكتب في القاموس بـ {0} {1}، مثل: 'أداء من {0}'.
import { FR } from './fr.js';

const stored = () => { try { return localStorage.getItem('lang'); } catch { return null; } };
export const lang = stored() === 'ar' ? 'ar' : 'fr';
export const setLang = (l) => { try { localStorage.setItem('lang', l); } catch { /* التخزين معطل */ } location.reload(); };
if (typeof document !== 'undefined') Object.assign(document.documentElement, { lang, dir: lang === 'ar' ? 'rtl' : 'ltr' });

const ARABIC = /[\u0600-\u06ff]/, esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), bare = (k) => k.replace(/\{\d\}/g, '');
const patterns = Object.keys(FR).filter((k) => /\{\d\}/.test(k)).sort((a, b) => bare(b).length - bare(a).length).map((k) => [new RegExp(`^${k.split(/\{\d\}/).map(esc).join('([\\s\\S]*?)')}$`), FR[k]]);
const cache = new Map();
export function toFrench(s) {
  if (!ARABIC.test(s)) return s;
  if (cache.has(s)) return cache.get(s);
  const [, before, text, after] = /^(\s*)([\s\S]*?)(\s*)$/.exec(s);
  let out = FR[text];
  if (out === undefined) for (const [re, fr] of patterns) {
    const m = re.exec(text);
    if (m) { out = fr.replace(/\{(\d)\}/g, (_, i) => toFrench(m[+i + 1])); break; }
  }
  const r = out === undefined ? s : before + out + after;
  if (cache.size > 5000) cache.clear();
  cache.set(s, r);
  return r;
}
export const tr = (s) => (lang === 'fr' && typeof s === 'string' ? toFrench(s) : s);
