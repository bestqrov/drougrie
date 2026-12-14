import { Fragment } from 'react';
import { lang, tr } from './lang.js';

const ATTRS = ['placeholder', 'title', 'aria-label', 'data-l'];
const kids = (c) => {
  if (typeof c === 'string') return tr(c);
  if (!Array.isArray(c)) return c;
  const n = c.map(kids);
  return n.some((x, i) => x !== c[i]) ? n : c;
};
// يترجم ما يظهر فقط: نص العناصر وخصائصها. <bdi> فيه أسماء يكتبها المستخدم، فلا يُترجم.
export function shown(type, props) {
  if (lang === 'ar' || !props || (typeof type !== 'string' && type !== Fragment) || type === 'bdi') return props;
  let p = props;
  const put = (k, v) => { if (v !== p[k]) { if (p === props) p = { ...props }; p[k] = v; } };
  if (p.children !== undefined) put('children', kids(p.children));
  for (const k of ATTRS) if (typeof p[k] === 'string') put(k, tr(p[k]));
  return p;
}
