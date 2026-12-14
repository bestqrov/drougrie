// يستخرج كل النصوص العربية من الكود، ليتأكد الاختبار أن لكل نص ترجمة فرنسية.
import { readdirSync, readFileSync } from 'node:fs';
import { parseAst } from 'vite';

const root = new URL('../', import.meta.url), ARABIC = /[\u0600-\u06ff]/;
export function texts() {
  const out = new Map();
  for (const dir of ['client/src/', 'server/']) for (const f of readdirSync(new URL(dir, root)).filter((x) => /\.jsx?$/.test(x))) {
    const add = (s) => { const t = s.trim(); if (ARABIC.test(t) && !out.has(t)) out.set(t, dir + f); };
    const walk = (n) => {
      if (!n || typeof n !== 'object') return;
      if (Array.isArray(n)) return n.forEach(walk);
      if (n.type === 'Literal' && typeof n.value === 'string') add(n.value);
      if (n.type === 'JSXText') add(n.value.replace(/\s*\n\s*/g, ' '));
      if (n.type === 'TemplateLiteral') add(n.quasis.map((q, i) => (i ? `{${i - 1}}` : '') + q.value.cooked).join(''));
      for (const k in n) if (k !== 'type') walk(n[k]);
    };
    walk(parseAst(readFileSync(new URL(dir + f, root), 'utf8'), { lang: 'jsx' }));
  }
  return out;
}
