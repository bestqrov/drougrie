import { useState } from 'react';
import { lang } from './i18n/lang.js';
import { Money, money, date } from './lib.jsx';

// ألوان البيانات ثابتة ولا تتبع لون الواجهة، حتى يبقى لكل سلسلة نفس اللون دائمًا.
const HUES = ['#d5524f', '#0b84a5', '#d99a1c', '#7a68b3'];
const polar = (cx, cy, r, a) => [cx + r * Math.cos(a), cy + r * Math.sin(a)];
const arc = (cx, cy, r, a, b) => { const [x, y] = polar(cx, cy, r, a), [x2, y2] = polar(cx, cy, r, b); return `M${x} ${y}A${r} ${r} 0 ${b - a > Math.PI ? 1 : 0} 1 ${x2} ${y2}`; };
const clamp = (v) => Math.min(1, Math.max(0, v));
const pct = (v) => (v === null ? '—' : `${Math.round(v * 100)}%`);
export const ratio = (a, b) => (b > 0 ? a / b : null);

export function Gauge({ title, sub, value }) {
  const v = clamp(value ?? 0), a = Math.PI * (1 + v), [x, y] = polar(100, 100, 74, a);
  return <section className="card gauge"><h2>{title}</h2><p className="muted">{sub}</p><strong className="figure"><bdi dir="ltr">{pct(value)}</bdi></strong>
    <svg viewBox="0 0 200 124" aria-hidden="true"><path d={arc(100, 100, 72, Math.PI, 2 * Math.PI)} className="track" strokeWidth="34" />{v > 0 && <path d={arc(100, 100, 72, Math.PI, a)} className="value" strokeWidth="34" />}
      <path d={`M100 100L${x} ${y}`} className="needle" /><circle cx="100" cy="100" r="6" /><text x="28" y="121">0%</text><text x="172" y="121">100%</text></svg></section>;
}

export function Ring({ title, value, color, children }) {
  const v = clamp(value ?? 0);
  return <section className="card ring"><div className="dial"><svg viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="52" className="track" strokeWidth="11" />{v > 0 && <circle cx="60" cy="60" r="52" pathLength="100" strokeDasharray={`${v * 100} 100`} transform="rotate(-90 60 60)" fill="none" stroke={color} strokeWidth="11" />}</svg><strong><bdi dir="ltr">{pct(value)}</bdi></strong></div><h2>{title}</h2><p className="muted">{children}</p></section>;
}

// أكبر ثلاثة تصنيفات، والباقي مجموع في «غيرها». القائمة الكاملة موجودة أسفل الصفحة.
export function Donut({ title, rows, empty }) {
  const parts = rows.length > 4 ? [...rows.slice(0, 3), { _id: 'غيرها', amount: rows.slice(3).reduce((s, c) => s + c.amount, 0) }] : rows;
  const total = parts.reduce((s, c) => s + c.amount, 0);
  let at = 0;
  return <section className="card ring"><div className="dial"><svg viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="52" className="track" strokeWidth="11" />{total > 0 && parts.map((c, i) => { const p = (c.amount / total) * 100, o = at; at += p; return <circle key={c._id} cx="60" cy="60" r="52" pathLength="100" strokeDasharray={`${parts.length > 1 ? Math.max(0.3, p - 1) : 100} 100`} strokeDashoffset={-o} transform="rotate(-90 60 60)" fill="none" stroke={HUES[i]} strokeWidth="11" />; })}</svg><strong className="small"><Money v={total} /></strong></div><h2>{title}</h2>
    {total > 0 ? <ul className="legend">{parts.map((c, i) => <li key={c._id}><i style={{ background: HUES[i] }} />{c._id} <bdi dir="ltr">{pct(c.amount / total)}</bdi></li>)}</ul> : <p className="muted">{empty}</p>}</section>;
}

const DAY = 86400000;
// يملأ الأيام الفارغة بالصفر، ويجمع بالشهر عندما تكون الفترة طويلة.
export function series(days, from, to) {
  const key = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Casablanca', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  const today = key(new Date()), end = to ? [key(new Date(new Date(to) - 1)), today].sort()[0] : today, start = from ? key(new Date(from)) : days[0]?._id ?? end;
  const zero = { sales: 0, cost: 0, expense: 0 }, map = new Map(days.map((d) => [d._id, d]));
  const monthly = (new Date(end) - new Date(start)) / DAY > 62, out = new Map();
  for (let t = +new Date(start); t <= +new Date(end); t += DAY) {
    const id = new Date(t).toISOString().slice(0, 10), k = monthly ? id.slice(0, 7) : id, d = map.get(id) ?? zero, o = out.get(k) ?? { id: k, ...zero };
    out.set(k, { id: k, sales: o.sales + d.sales, cost: o.cost + d.cost, expense: o.expense + d.expense });
  }
  return [...out.values()].map((d) => ({ ...d, profit: d.sales - d.cost, label: monthly ? d.id.split('-').reverse().join('/') : date(`${d.id}T12:00:00Z`) }));
}
function ticks(lo, hi) {
  if (hi === lo) hi = lo + 10000; // لا مبيعات بعد: محور فارغ بدل قسمة على صفر
  const raw = (hi - lo) / 4 || 2500, p = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].find((m) => m * p >= raw) * p, out = [];
  for (let i = Math.floor(lo / step); i <= Math.ceil(hi / step); i++) out.push(i * step);
  return out;
}
const short = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 });
const axis = (c) => (Math.abs(c) >= 100000 ? `${short.format(c / 100000)}k` : short.format(c / 100));
const LINES = [['profit', 'ربح السلع', HUES[1]], ['expense', 'المصاريف', HUES[0]]];

export function Trend({ rows, title }) {
  const [hover, setHover] = useState(null);
  const W = 720, H = 280, L = 52, B = 28, T = 12, all = rows.flatMap((d) => [d.sales, d.profit, d.expense]);
  const tk = ticks(Math.min(0, ...all), Math.max(0, ...all)), lo = tk[0], hi = tk.at(-1);
  const y = (v) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B), step = (W - L) / rows.length, x = (i) => L + step * (i + 0.5), bar = Math.min(34, step * 0.62);
  const every = Math.ceil(rows.length / 7), h = rows[hover], total = rows.reduce((s, d) => s + d.sales, 0);
  return <section className="card trend"><header><strong className="figure"><Money v={total} /></strong><div><h2>المبيعات</h2><p className="muted">{title}</p></div>
    <ul className="legend"><li><i className="sales" />المبيعات</li>{LINES.map(([k, t, c]) => <li key={k}><i style={{ background: c }} />{t}</li>)}</ul></header>
    <div className="plot" dir="ltr" onPointerLeave={() => setHover(null)}><svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${title}: المبيعات وربح السلع والمصاريف. الأرقام في الجدول أسفل الصفحة.`}>
      {tk.map((v) => <g key={v}><path d={`M${L} ${y(v)}H${W}`} className={v === 0 ? 'base' : 'gridline'} /><text x={L - 8} y={y(v) + 4} textAnchor="end">{axis(v)}</text></g>)}
      {rows.map((d, i) => <g key={d.id}><rect x={x(i) - bar / 2} y={Math.min(y(d.sales), y(0))} width={bar} height={Math.abs(y(0) - y(d.sales))} rx="2" className={hover === i ? 'bar on' : 'bar'} />{(rows.length - 1 - i) % every === 0 && <text x={x(i)} y={H - 8} textAnchor="middle">{d.label.slice(0, d.id.length > 7 ? 5 : 7)}</text>}</g>)}
      {LINES.map(([k, , c]) => <g key={k} stroke={c} fill={c}><path d={rows.map((d, i) => `${i ? 'L' : 'M'}${x(i)} ${y(d[k])}`).join('')} fill="none" strokeWidth="2" />{rows.map((d, i) => (rows.length <= 31 || hover === i) && <circle key={d.id} cx={x(i)} cy={y(d[k])} r={hover === i ? 6 : 4.5} stroke="#fff" strokeWidth="1.5" />)}</g>)}
      {rows.map((d, i) => <rect key={d.id} x={L + step * i} y="0" width={step} height={H} fill="transparent" onPointerEnter={() => setHover(i)} onPointerDown={() => setHover(i)} />)}
    </svg>
    {h && <div className="tip" dir={lang === 'ar' ? 'rtl' : 'ltr'} style={{ left: `${Math.min(84, Math.max(16, (x(hover) / W) * 100))}%` }}><b><bdi dir="ltr">{h.label}</bdi></b><span>المبيعات <bdi dir="ltr">{money(h.sales)}</bdi></span>{LINES.map(([k, t, c]) => <span key={k}><i style={{ background: c }} />{t} <bdi dir="ltr">{money(h[k])}</bdi></span>)}</div>}</div>
  </section>;
}
