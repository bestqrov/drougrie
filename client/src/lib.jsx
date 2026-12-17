import { lang, tr } from './i18n/lang.js';
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';

export const App = createContext(null);
export const useApp = () => useContext(App);

// المدينة التي اختارها المدير ('' = كل المدن). الخادم يتجاهلها للبائع ويستعمل مدينته.
const readBranch = () => { try { return localStorage.getItem('branch') ?? ''; } catch { return ''; } };
let branch = readBranch();
export const currentBranch = () => branch;
export function saveBranch(b) { branch = b; try { localStorage.setItem('branch', b); } catch { /* التخزين معطل */ } }

export async function api(path, { method = 'GET', body, key } = {}) {
  let r;
  try {
    if (body?.account === 'bank' && bankPay.current && !body.pay) body = { ...body, pay: bankPay.current };
    r = await fetch(`/api${path}`, { method, headers: { 'X-Branch': branch, ...(body ? { 'Content-Type': 'application/json' } : {}), ...(key ? { 'Idempotency-Key': key } : {}) }, body: body && JSON.stringify(body) });
  } catch { throw new Error('لا يوجد اتصال بالخادم. تحقق من الإنترنت ثم أعد المحاولة.'); }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) {
    if (r.status === 401 && path !== '/login') window.dispatchEvent(new Event('signed-out'));
    throw new Error(d.error ?? 'وقع خطأ غير متوقع');
  }
  return d;
}
const uuid = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');

export function useLoad(path) {
  const [s, set] = useState({ loading: true });
  const city = useApp()?.branch, want = `${city}|${path}`;
  const current = useRef(want);
  current.current = want;
  const reload = useCallback(() => {
    if (!path) return;
    return api(path).then((data) => current.current === want && set({ data }), (e) => current.current === want && set((o) => ({ ...o, loading: false, error: e.message })));
  }, [path, want]);
  useEffect(() => { set((o) => ({ ...o, loading: true, error: null })); reload(); }, [reload]);
  // عند الرجوع إلى التطبيق (مثلًا من الهاتف) نجلب آخر ما سجله الآخرون
  useEffect(() => { const h = () => { if (document.visibilityState === 'visible') reload(); }; document.addEventListener('visibilitychange', h); return () => document.removeEventListener('visibilitychange', h); }, [reload]);
  return { ...s, reload };
}
// نفس المفتاح يُعاد استعماله عند إعادة المحاولة لنفس المحتوى، فلا تُسجَّل العملية مرتين.
export function useSubmit() {
  const { toast } = useApp();
  const [busy, setBusy] = useState(false);
  const lock = useRef(false), last = useRef({});
  const submit = async (path, body, { method = 'POST', ok } = {}) => {
    if (lock.current) return null;
    lock.current = true; setBusy(true);
    const sig = branch + path + JSON.stringify(body);
    if (last.current.sig !== sig) last.current = { sig, key: uuid() };
    try {
      const r = await api(path, { method, body, key: last.current.key });
      last.current = {};
      if (ok) toast(ok);
      return r;
    } catch (e) { toast(e.message, true); return null; }
    finally { lock.current = false; setBusy(false); }
  };
  return [submit, busy];
}

const nf = (min, max) => new Intl.NumberFormat('fr-FR', { minimumFractionDigits: min, maximumFractionDigits: max });
const f2 = nf(2, 2), f3 = nf(0, 3);
export const money = (c) => f2.format((c || 0) / 100);
export const num = (m) => f3.format((m || 0) / 1000);
export const Money = ({ v, sign, cur = true }) => <span className={`num ${sign ? (v < 0 ? 'neg' : v > 0 ? 'pos' : '') : ''}`}><bdi dir="ltr">{sign && v > 0 ? '+' : ''}{money(v)}</bdi>{cur && <small> درهم</small>}</span>;
export const Qty = ({ v, unit }) => <span className="num"><bdi dir="ltr">{num(v)}</bdi>{unit && <small> {unit}</small>}</span>;
// "12,5" أو "12.5" أو أرقام عربية ← عدد صحيح بعد الضرب. null إذا كان الإدخال غير صالح.
export function parse(s, scale) {
  const t = String(s ?? '').replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[\s  ]/g, '').replace(/[,٫]/g, '.');
  if (t === '') return 0;
  if (!/^\d*\.?\d*$/.test(t) || t === '.') return null;
  return Math.round(Number(t) * scale);
}
export const cents = (s) => parse(s, 100);
export const milli = (s) => parse(s, 1000);
export const plain = (v, scale) => (v ? String(v / scale) : '');
export const lineTotal = (qty, price) => Math.round((qty * price) / 1000);

const norm = (s) => s.toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي');
export const findProducts = (list, text) => { const words = norm(text).split(/\s+/).filter(Boolean); return list.filter((p) => p.active && words.every((w) => norm(`${p.name} ${p.ref ?? ''} ${p.category} ${tr(p.category)}`).includes(w))); };
export const unitsOf = (p) => [{ name: p.baseUnit, factor: 1000, price: p.price }, ...p.units];

const opt = { timeZone: 'Africa/Casablanca' };
export const date = (d) => new Intl.DateTimeFormat('fr-FR', { ...opt, dateStyle: 'short' }).format(new Date(d));
export const dateTime = (d) => new Intl.DateTimeFormat('fr-FR', { ...opt, dateStyle: 'short', timeStyle: 'short' }).format(new Date(d));
const part = (d, o) => +new Intl.DateTimeFormat('en', { ...opt, ...o }).format(new Date(d));
export const yearOf = (d) => part(d, { year: 'numeric' });
// نفس قاعدة الخادم: بون السنة الماضية يُفوتر إلى نهاية يناير فقط
export const canInvoice = (at) => { const n = new Date(); return yearOf(at) === yearOf(n) || (yearOf(at) === yearOf(n) - 1 && part(n, { month: 'numeric' }) === 1); };
export function range(kind, from, to) {
  const d = new Date(); d.setHours(0, 0, 0, 0);
  const day = (x, n) => new Date(x.getFullYear(), x.getMonth(), x.getDate() + n);
  const local = (s) => { const [y, m, dd] = s.split('-').map(Number); return new Date(y, m - 1, dd); };
  let a, b;
  if (kind === 'today') [a, b] = [d, day(d, 1)];
  if (kind === 'yesterday') [a, b] = [day(d, -1), d];
  if (kind === 'month') [a, b] = [new Date(d.getFullYear(), d.getMonth(), 1), day(d, 1)];
  if (kind === 'last') [a, b] = [new Date(d.getFullYear(), d.getMonth() - 1, 1), new Date(d.getFullYear(), d.getMonth(), 1)];
  if (kind === 'custom') [a, b] = [from && local(from), to && day(local(to), 1)];
  const q = new URLSearchParams();
  if (a) q.set('from', a.toISOString());
  if (b) q.set('to', b.toISOString());
  return q.toString();
}

export const TYPE = { sale: 'بيع', quote: 'دوفي', order: 'طلبية', invoice: 'فاتورة', sale_return: 'مرتجع بيع', purchase: 'شراء', purchase_return: 'مرتجع شراء', payment_in: 'تحصيل من زبون', payment_out: 'أداء لمورد', expense: 'مصروف', cash_in: 'إيداع', cash_out: 'سحب', transfer: 'تحويل', adjust: 'جرد', stock_transfer: 'نقل سلعة', closing: 'إغلاق الصندوق', cancel: 'إلغاء', opening: 'رصيد افتتاحي' };
export const ACCOUNT = { cash: 'نقدًا', bank: 'بنك / شيك' };
export const UNITS = ['حبة', 'متر', 'كيلو', 'لتر', 'صندوق', 'كيس', 'علبة', 'لفة'];
export const CATEGORIES = ['الصباغة والدهان', 'الورنيش والمذيبات', 'أدوات الصباغة', 'الإسمنت ومواد البناء', 'الجبس والمعجون', 'الزليج واللصاق', 'العزل ومنع التسرب', 'السباكة والأنابيب', 'الصنابير ولوازم الحمام', 'الكهرباء والكابلات', 'الإنارة والمصابيح', 'البراغي والمسامير', 'الأقفال والمقابض', 'الحدادة واللحام', 'النجارة والخشب', 'الألومنيوم والزجاج', 'إكسسوارات الألومنيوم و PVC', 'العدة اليدوية', 'الآلات الكهربائية', 'اللصاق والسيليكون', 'مواد التنظيف', 'المبيدات', 'الأدوات المنزلية', 'البستنة والسقي', 'السلامة والوقاية', 'الغاز ولوازمه', 'الحبال والسلاسل', 'أخرى'];
// يجب أن تطابق WAIT_REASONS في الخادم
export const WAIT_REASONS = [
  'السلعة غير متوفرة في المخزون', 'في انتظار وصول السلعة من المورد', 'في انتظار نقل السلعة من المدينة الأخرى',
  'السلعة قيد التحضير (قص، خلط، تعبئة)', 'في انتظار تأكيد الزبون (لون، مقاس، كمية)', 'في انتظار التسبيق أو الأداء',
  'في انتظار التوصيل', 'الزبون طلب تأجيل التسليم', 'الزبون لم يأت لأخذها', 'لم نتمكن من الاتصال بالزبون', 'أخرى',
];
export const EXPENSES = ['الكراء', 'الكهرباء', 'الماء', 'النقل', 'الأجور', 'الصيانة', 'أخرى'];

export const fullDate = () => new Intl.DateTimeFormat(lang === 'ar' ? 'ar-MA' : 'fr-FR', { ...opt, dateStyle: 'full' }).format(new Date());

// صلاحية الدوفي أو موعد الطلبية
export const isoDay = (plus = 0) => new Intl.DateTimeFormat('en-CA', { ...opt, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(Date.now() + plus * 86400000));
export const dmy = (s) => s.split('-').reverse().join('/');

const P = {
  quote: 'M6 3h9l4 4v14H6zM15 3v4h4M9 12h7M9 16h4', order: 'M6 5h12v16H6zM9 3h6v4H9zM9 12h6M9 16h4',
  undo: 'M4 5v5h5M4.500 10a8 8 0 11-.4 4', userPlus: 'M10 11a4 4 0 100-8 4 4 0 000 8zM3 21c0-5 3-7 7-7s7 2 7 7M19 8v6M16 11h6', store: 'M4 10v10h16V10M3 10l2-6h14l2 6c0 3-4 3-4.500 0-.5 3-4.500 3-4.500 0-.5 3-4.500 3-4.500 0C7 13 3 13 3 10zM10 20v-5h4v5',
  sell: 'M4 5h2l2 10h9l2-7H7M9 20h.01M16 20h.01', home: 'M4 19V9m5 10V5m5 14v-7m5 7V8', list: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6', people: 'M9 11a3 3 0 100-6 3 3 0 000 6zM3 20c0-4 3-6 6-6s6 2 6 6M16 5a3 3 0 010 6M18 14c2 1 3 3 3 6',
  box: 'M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8', truck: 'M3 6h11v10H3zM14 10h4l3 3v3h-7M7 19a2 2 0 100-4 2 2 0 000 4zM17 19a2 2 0 100-4 2 2 0 000 4z', buy: 'M12 4v11m0 0l-4-4m4 4l4-4M4 19h16', expense: 'M4 7h16v11H4zM4 11h16M8 15h3', cash: 'M3 7h18v10H3zM12 14.5a2.5 2.5 0 100-5 2.5 2.5 0 000 5z',
  gear: 'M4 7h10M18 7h2M4 17h2M10 17h10M16 9a2 2 0 100-4 2 2 0 000 4zM8 19a2 2 0 100-4 2 2 0 000 4z', x: 'M6 6l12 12M18 6L6 18', more: 'M4 6h16M4 12h16M4 18h16', out: 'M14 4H5v16h9M10 12h11m-4-4l4 4-4 4', print: 'M7 8V4h10v4M7 17H4V8h16v9h-3M7 14h10v6H7z', back: 'M5 12h14m-6-6l6 6-6 6', plus: 'M12 5v14M5 12h14', bell: 'M6 17V11a6 6 0 0112 0v6l2 1H4zM10 21h4', edit: 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4', tag: 'M3 12V4h8l10 10-8 8zM7.5 8.5h.01', grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z', ruler: 'M3 16L16 3l5 5L8 21zM7 12l2 2M10 9l2 2M13 6l2 2', coin: 'M12 10c4 0 7-1.3 7-3s-3-3-7-3-7 1.300-7 3 3 3 7 3zM5 7v5c0 1.7 3 3 7 3s7-1.3 7-3V7M5 12v5c0 1.7 3 3 7 3s7-1.3 7-3v-5', phone: 'M6 3h4l2 5-3 2c1 3 2 4 5 5l2-3 5 2v4c0 2-2 3-4 3C10 20 4 13 3 6c0-2 1-3 3-3z', map: 'M9 4L3 6v14l6-2 6 2 6-2V4l-6 2zM9 4v14M15 6v14', id: 'M3 5h18v14H3zM7 10h4M7 14h6M16 10h2', date: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4', percent: 'M19 5L5 19M7.5 9a2 2 0 100-4 2 2 0 000 4zM16.5 19a2 2 0 100-4 2 2 0 000 4z', shield: 'M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6z', bank: 'M3 10l9-6 9 6zM5 10v8M10 10v8M14 10v8M19 10v8M3 20h18', wallet: 'M4 7h15v12H4zM4 7l11-3v3M15 13h.01', debt: 'M5 4h11l3 3v13H5zM9 10h6M9 14h3', pin: 'M12 21s7-6 7-11a7 7 0 10-14 0c0 5 7 11 7 11zM12 12.5a2.5 2.5 0 100-5 2.5 2.5 0 000 5z', house: 'M3 11l9-7 9 7M6 9v11h12V9M10 20v-6h4v6', lock: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 017 0v3M12 14.5v2', eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7zM12 15a3 3 0 100-6 3 3 0 000 6z', eyeOff: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7zM12 15a3 3 0 100-6 3 3 0 000 6zM4 20L20 4', user: 'M12 12a4 4 0 100-8 4 4 0 000 8zM4 21c0-5 4-7 8-7s8 2 8 7',
};
export const Icon = ({ n }) => <svg className={`ico i-${n}`} viewBox="0 0 24 24" aria-hidden="true"><path d={P[n]} /></svg>;

// شعار المحل، أو أول حرف من اسمه إذا لم يُرفع شعار
export const Mark = ({ shop }) => (shop.logo ? <img className="mark" src={`/api/logo?v=${shop.logo}`} alt="" /> : <i>{(shop.name || '?').replace(/^ال/, '')[0]}</i>);
export function Modal({ title, onClose, children, wide }) {
  const ref = useRef();
  useEffect(() => { const d = ref.current; d.showModal(); const first = d.querySelector('form input:not([type=checkbox]), form select');
    // على الهاتف لا نفتح لوحة المفاتيح تلقائيًا حتى تبقى الاستمارة ظاهرة
    if (first && matchMedia('(pointer:fine)').matches) first.focus(); else { d.tabIndex = -1; d.focus(); }
    return () => d.close(); }, []);
  return <dialog ref={ref} className={wide ? 'wide' : ''} aria-label={title} onCancel={(e) => { e.preventDefault(); onClose(); }}>
    <header><h2>{title}</h2><button type="button" className="icon" onClick={onClose} aria-label="إغلاق"><Icon n="x" /></button></header>
    {children}
  </dialog>;
}
export const More = ({ open, title = 'خيارات إضافية', children }) => { const [start] = useState(!!open); return <details className="more" open={start}><summary>{title}</summary><div>{children}</div></details>; };
// الأيقونة والاسم والتلميح داخل الخانة نفسها، حتى تظهر الاستمارة كاملة دون تمرير
export const Field = ({ label, hint, icon = 'edit', children }) => <label className="field"><Icon n={icon} /><span>{label}{hint && <small> · {hint}</small>}</span>{children}</label>;
// اختيار بضغطة واحدة (المدينة، الصلاحية…)
export const Choice = ({ label, hint, icon, value, onChange, options }) => <div className="field" role="group" aria-label={label}><Icon n={icon} /><span>{label}{hint && <small> · {hint}</small>}</span><div className="pills">{options.map(([k, t]) => <button type="button" key={k} aria-pressed={value === k} onClick={() => onChange(k)}>{t}</button>)}</div></div>;
// كل عملية تُسجل في مدينة واحدة: إذا كان المدير يعرض كل المدن نسأله أولًا.
export function CityGate({ children, text = 'في أي مدينة؟' }) {
  const { branch: b, branches, setBranch } = useApp();
  if (b) return children;
  return <div className="state city-gate"><p>{text}</p><div>{Object.entries(branches).map(([k, t]) => <button key={k} type="button" className="primary" onClick={() => setBranch(k)}><Icon n="pin" />{t}</button>)}</div></div>;
}
// يظهر اسم المدينة بجانب السطر فقط عند عرض كل المدن معًا
export const City = ({ d }) => { const { branch: b, branches } = useApp(); return !b && d.branch ? <span className="tag city">{cityText(d, branches)}</span> : null; };
// فاتورة الشراء قد توزع سلعتها على عدة مدن
export function cityText(d, branches) {
  if (d.toBranch) return `من ${branches[d.branch]} إلى ${branches[d.toBranch]}`;
  const used = Object.keys(branches).filter((k) => d.lines?.some((l) => l.branch === k));
  return (used.length ? used : [d.branch]).map((k) => tr(branches[k])).join(lang === 'ar' ? '، ' : ', ');
}
export const NumInput = ({ value, onChange, ...p }) => <input inputMode="decimal" dir="ltr" className="num-in" placeholder="0" autoComplete="off" value={value} onChange={(e) => onChange(e.target.value)} {...p} />;
export const Select = ({ value, onChange, options, ...p }) => <select value={value} onChange={(e) => onChange(e.target.value)} {...p}>{options.map((o) => Array.isArray(o) ? <option key={o[0]} value={o[0]}>{o[1]}</option> : <option key={o} value={o}>{o}</option>)}</select>;
export const Account = ({ value, onChange }) => <><div className="seg" role="group" aria-label="طريقة الأداء">{Object.entries(ACCOUNT).map(([k, t]) => <button type="button" key={k} aria-pressed={value === k} onClick={() => onChange(k)}>{t}</button>)}</div>{value === 'bank' && <BankPay />}</>;
// تفاصيل الأداء البنكي: تُرسل تلقائيًا مع أي طلب فيه account: 'bank'
const bankPay = { current: null };
export const PAY_METHOD = { cheque: 'شيك', transfer: 'تحويل بنكي' };
function BankPay() {
  const { toast } = useApp(), [p, set] = useState({ method: 'cheque', ref: '', image: '' }), [busy, setBusy] = useState(false);
  useEffect(() => { bankPay.current = p; }, [p]);
  useEffect(() => () => { bankPay.current = null; }, []);
  const pick = async (e) => { const f = e.target.files?.[0]; if (!f) return; setBusy(true); try { set({ ...p, image: await shrink(f) }); } catch { toast('تعذرت قراءة الصورة أو أنها كبيرة جدًا', true); } setBusy(false); };
  const file = useRef(null), what = p.method === 'cheque' ? 'رقم الشيك' : 'رقم الوصل';
  return <div className="bank-pay">
    <div className="pills" role="group" aria-label="نوع الأداء البنكي">{Object.entries(PAY_METHOD).map(([k, t]) => <button type="button" key={k} aria-pressed={p.method === k} onClick={() => set({ ...p, method: k })}>{t}</button>)}</div>
    <div className="pay-line">
      <input dir="ltr" required value={p.ref} onChange={(e) => set({ ...p, ref: e.target.value })} placeholder={what} aria-label={what} maxLength={60} />
      <button type="button" className="proof-pick" onClick={() => file.current?.click()} disabled={busy}>{p.image ? <img src={p.image} alt="صورة الوصل" /> : <Icon n="plus" />}{busy ? 'جارٍ التحميل…' : p.image ? 'تغيير الصورة' : 'صورة الوصل'}</button>
      {p.image && <button type="button" className="icon" aria-label="إزالة الصورة" onClick={() => set({ ...p, image: '' })}><Icon n="x" /></button>}
      <input ref={file} type="file" accept="image/*" capture="environment" hidden onChange={pick} />
    </div>
  </div>;
}
// تصغير الصورة إلى 1400px وJPEG حتى يبقى حجمها صغيرًا
async function shrink(file) {
  const img = await createImageBitmap(file), k = Math.min(1, 1400 / Math.max(img.width, img.height));
  const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  for (const q of [0.75, 0.6, 0.45]) { const d = c.toDataURL('image/jpeg', q); if (d.length < 1_400_000) return d; }
  throw new Error('big');
}
export const Page = ({ title, sub, actions, children }) => <><div className="head"><div><h1>{title}</h1>{sub && <p>{sub}</p>}</div><div className="actions">{actions}</div></div>{children}</>;
export function State({ q, empty, children }) {
  if (q.error) return <div className="state"><p>{q.error}</p><button onClick={q.reload}>إعادة المحاولة</button></div>;
  if (!q.data) return <div className="state">جارٍ التحميل…</div>;
  if (empty) return <div className="state">{empty}</div>;
  return children;
}
export function Period({ value, onChange }) {
  const set = (o) => onChange({ ...value, ...o });
  return <div className="period"><div className="seg">{[['today', 'اليوم'], ['yesterday', 'أمس'], ['month', 'هذا الشهر'], ['last', 'الشهر الماضي'], ['custom', 'فترة']].map(([k, t]) => <button key={k} aria-pressed={value.kind === k} onClick={() => set({ kind: k })}>{t}</button>)}</div>
    {value.kind === 'custom' && <><input type="date" aria-label="من" value={value.from ?? ''} onChange={(e) => set({ from: e.target.value })} /><input type="date" aria-label="إلى" value={value.to ?? ''} onChange={(e) => set({ to: e.target.value })} /></>}</div>;
}
