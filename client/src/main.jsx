import { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/ibm-plex-sans-arabic/400.css';
import '@fontsource/ibm-plex-sans-arabic/500.css';
import '@fontsource/ibm-plex-sans-arabic/700.css';
import './style.css';
import { lang, setLang, tr } from './i18n/lang.js';
import { App, api, currentBranch, Field, Mark, fullDate, Icon, Modal, Qty, saveBranch, useSubmit } from './lib.jsx';
import { Dashboard, SalesHub } from './home.jsx';
import { canPickFolder, getFolder, isStale, saveBackup } from './backup.js';
import { Trade } from './trade.jsx';
import { Purchase } from './purchase.jsx';
import { Docs, DocPage, PublicInvoice } from './docs.jsx';
import { Inventory, NewInvoice } from './invoice.jsx';
import { Credits, Finance } from './finance.jsx';
import { Products, Parties, PartyPage, Cash, Settings, DriveSetup } from './pages.jsx';

// [المسار، الأيقونة، الاسم، متاح للبائع]
const MENU = [
  ['الرئيسية', [['home', 'grid', 'لوحة القيادة', 1], ['hub', 'store', 'فضاء البيع', 1]]],
  ['البيع', [['sell', 'sell', 'بيع جديد', 1], ['sales', 'list', 'المبيعات', 1], ['quotes', 'quote', 'الدوفيات', 1], ['orders', 'order', 'الطلبيات', 1], ['invoices', 'id', 'الفواتير'], ['customers', 'people', 'الزبائن', 1]]],
  ['المخزون', [['products', 'box', 'المنتجات', 1], ['purchases', 'buy', 'المشتريات'], ['suppliers', 'truck', 'الموردون'], ['inventory', 'date', 'جرد السنة']]],
  ['المالية', [['finance', 'wallet', 'ملخص المالية'], ['cash', 'cash', 'الصندوق'], ['bank', 'bank', 'البنك'], ['credits', 'debt', 'الكريدي', 1], ['expenses', 'expense', 'المصاريف']]],
  ['الإدارة', [['settings', 'gear', 'الإعدادات']]],
];
const PARENT = { buy: 'purchases', invoice: 'invoices', quote: 'quotes', order: 'orders' };
const THEMES = [['blue', 'أزرق', '#3b82f6'], ['green', 'أخضر', '#1fd08a'], ['cyan', 'سماوي', '#62d0e2'], ['orange', 'برتقالي', '#ff7a2b'], ['purple', 'بنفسجي', '#5b5286'], ['red', 'أحمر', '#d5524f']];
const stored = () => { try { return localStorage.getItem('theme'); } catch { return null; } };
const firstTheme = THEMES.some((t) => t[0] === stored()) ? stored() : 'blue';
document.documentElement.dataset.theme = firstTheme;
function Themes() {
  const [cur, setCur] = useState(firstTheme);
  const pick = (k) => { setCur(k); document.documentElement.dataset.theme = k; try { localStorage.setItem('theme', k); } catch { /* التخزين معطل */ } };
  return <div className="themes" role="group" aria-label="لون الواجهة">{THEMES.map(([k, t, c]) => <button key={k} aria-label={t} title={t} aria-pressed={cur === k} onClick={() => pick(k)}><i style={{ background: c }} /></button>)}</div>;
}
const route = () => location.hash.slice(2).split('/');

const Langs = () => <div className="langs" role="group" aria-label="اللغة">{[['fr', 'FR'], ['ar', 'ع']].map(([k, t]) => <button type="button" key={k} lang={k} aria-pressed={lang === k} onClick={() => lang !== k && setLang(k)}><bdi>{t}</bdi></button>)}</div>;

function Root() {
  const [me, setMe] = useState(null), [err, setErr] = useState('');
  const [[page, id], setRoute] = useState(route);
  const [note, setNote] = useState(null), [menu, setMenu] = useState(false);
  const timer = useRef(), [lows, setLows] = useState([]), [bellOpen, setBellOpen] = useState(false), [pw, setPw] = useState(false), [driveSetup, setDriveSetup] = useState(false), low = lows.length, [branch, pickBranch] = useState(currentBranch);
  const setBranch = useCallback((b) => { saveBranch(b); pickBranch(b); }, []);
  const load = useCallback(() => api('/me').then((m) => { setMe(m); setErr(''); }, (e) => setErr(e.message)), []);
  const toast = useCallback((text, bad) => { clearTimeout(timer.current); setNote({ text, bad }); timer.current = setTimeout(() => setNote(null), bad ? 7000 : 3500); }, []);
  useEffect(() => {
    load();
    const h = () => { setRoute(route()); setMenu(false); scrollTo(0, 0); }, out = () => load();
    addEventListener('hashchange', h); addEventListener('signed-out', out);
    return () => { removeEventListener('hashchange', h); removeEventListener('signed-out', out); };
  }, [load]);
  const uid = me?.user?._id;
  useEffect(() => { if (uid) api('/products').then((l) => setLows(l.filter((p) => p.active && p.low).sort((a, b) => a.qty - b.qty)), () => {}); }, [uid, page, id, branch]);
  // نسخة احتياطية تلقائية مرة في اليوم، إذا اختار المدير مجلدًا وما زال الإذن قائمًا
  const isAdmin = me?.user?.role === 'admin', lastBackup = me?.shop?.lastBackup;
  // على الحاسوب (Chrome/Edge) بدون مجلد: نعرض شرح Google Drive، ثم كل 7 أيام إذا اختار «لاحقًا»
  useEffect(() => { if (isAdmin && canPickFolder && matchMedia('(pointer:fine)').matches) getFolder().then((d) => { let t = 0; try { t = +localStorage.getItem('driveSetupLater') || 0; } catch { /* */ } if (!d && Date.now() - t > 7 * 864e5) setDriveSetup(true); }); }, [uid]);
  useEffect(() => { if (isAdmin && isStale(lastBackup)) saveBackup({ ask: false }).then((r) => { if (r) { toast('تم حفظ نسخة احتياطية في الحاسوب'); load(); } }, () => {}); }, [uid]);
  const backupNow = () => saveBackup().then((r) => { toast(r === 'folder' ? 'تم حفظ نسخة احتياطية في الحاسوب' : 'تم تحميل النسخة'); load(); }, (e) => e.name !== 'AbortError' && toast(e.message, true));
  if (err) return <div className="state"><p>{err}</p><button onClick={load}>إعادة المحاولة</button></div>;
  if (!me) return <div className="state">جارٍ التحميل…</div>;
  const admin = me.user?.role === 'admin';
  const city = admin ? (me.branches[branch] ? branch : '') : me.user?.branch;
  const ctx = { ...me, admin, toast, reloadMe: load, branch: city, setBranch };
  const Toast = note && <div className={`toast ${note.bad ? 'bad' : ''}`} role={note.bad ? 'alert' : 'status'} popover="manual" ref={(el) => el && !el.matches(':popover-open') && el.showPopover()}>{note.text}</div>;
  if (!me.user) return <App.Provider value={ctx}><Login />{Toast}</App.Provider>;
  const groups = MENU.map(([g, items]) => [g, items.filter((n) => admin || n[3])]).filter(([, items]) => items.length), nav = groups.flatMap(([, items]) => items);
  const cur = nav.some((n) => n[0] === page) || ['doc', 'party', 'quote', 'order'].includes(page) || (admin && ['buy', 'invoice'].includes(page)) ? page : 'home';
  const view = {
    home: () => <Dashboard />, hub: () => <SalesHub />,
    sell: () => <Trade key={`sell${city}${id}`} from={id} />, quote: () => <Trade key={`quote${city}`} mode="quote" />, order: () => <Trade key={`order${city}${id}`} mode="order" from={id} />,
    quotes: () => <Docs key="quotes" title="الدوفيات" types={[['quote:confirmed:open', 'في الانتظار'], ['quote:confirmed:done', 'تم تحويلها'], ['quote', 'الكل']]} add={['quote', 'دوفي جديد']} />,
    orders: () => <Docs key="orders" title="الطلبيات" types={[['order:confirmed:open', 'في الانتظار'], ['order:confirmed:done', 'المسلَّمة'], ['order', 'الكل']]} add={['order', 'طلبية جديدة']} />, buy: () => <Purchase key="buy" />,
    sales: () => <Docs key={`sales${id}`} start={id} title="المبيعات" types={[['sale,sale_return', 'الكل'], ['sale', 'البونات'], ['sale_return', 'المرتجعات'], ['sale:cancelled', 'الملغاة'], ['payment_in', 'التحصيلات']]} add={['sell', 'بيع جديد']} />,
    invoices: () => <Docs key="invoices" title="الفواتير" types={[['invoice', 'الكل']]} add={['invoice', 'فاتورة جديدة']} />, invoice: () => <NewInvoice key={`inv${id}${city}`} id={id} />, inventory: () => <Inventory />,
    purchases: () => <Docs key="purchases" title="المشتريات" types={[['purchase,purchase_return', 'الكل'], ['purchase', 'الفواتير'], ['purchase_return', 'المرتجعات'], ['payment_out', 'الأداءات'], ['stock_transfer', 'النقل بين المدن']]} add={['buy', 'فاتورة شراء جديدة']} />,
    expenses: () => <Docs key="expenses" title="المصاريف" types={[['expense', 'الكل']]} expense />,
    doc: () => <DocPage key={id} id={id} />, party: () => <PartyPage key={id} id={id} />,
    customers: () => <Parties key={`customer${id}`} start={id} kind="customer" />, suppliers: () => <Parties key="supplier" kind="supplier" />,
    products: () => <Products />, finance: () => <Finance />, credits: () => <Credits />, cash: () => <Cash key="cash" account="cash" />, bank: () => <Cash key="bank" account="bank" />, settings: () => <Settings />,
  }[cur];
  const Link = ([k, icon, text]) => <a key={k} href={`#/${k}`} aria-current={(PARENT[cur] ?? cur) === k ? 'page' : undefined}>{icon && <Icon n={icon} />}<span>{text}</span>{k === 'products' && low > 0 && <b className="badge" title="منتجات وصلت إلى حد التنبيه">{low}</b>}</a>;
  const sections = groups.map(([g, items]) => <section key={g}><h2>{g}</h2>{items.map(([k, , t]) => Link([k, null, t]))}</section>);
  const crumb = { doc: 'تفاصيل العملية', party: 'كشف الحساب', buy: 'فاتورة شراء', invoice: 'فاتورة جديدة', quote: 'دوفي جديد', order: 'طلبية جديدة' }[cur] ?? nav.find((n) => n[0] === cur)[2], group = groups.find(([, items]) => items.some((n) => n[0] === (PARENT[cur] ?? cur)))?.[0];
  const tabs = (admin ? ['home', 'sell', 'sales', 'products'] : ['home', 'sell', 'sales', 'credits']).map((k) => nav.find((n) => n[0] === k));
  const logout = async () => { try { await api('/logout', { method: 'POST' }); sessionStorage.removeItem('purchase-draft'); location.hash = ''; load(); } catch (e) { toast(e.message, true); } };
  const Cities = () => (admin ? <div className="cities" role="group" aria-label="المدينة">{[['', 'الكل'], ...Object.entries(me.branches)].map(([k, t]) => <button key={k} aria-pressed={city === k} onClick={() => setBranch(k)}>{t}</button>)}</div> : <span className="here"><Icon n="pin" />{me.branches[city]}</span>);
  return <App.Provider value={ctx}>
    {pw && <Password onClose={() => setPw(false)} />}{driveSetup && !pw && <DriveSetup onClose={() => setDriveSetup(false)} />}
    <aside className={menu ? 'open' : ''}>
      <div className="brand"><Mark shop={me.shop} /><span>{me.shop.name}</span></div>
      <div className="who"><div className="avatar"><Icon n="user" /></div><div><b>{me.user.name}</b><small>{admin ? 'مدير' : `بائع — ${me.branches[city]}`}</small></div><button className="icon" aria-label="تغيير كلمة السر" title="تغيير كلمة السر" onClick={() => setPw(true)}><Icon n="lock" /></button><button className="icon" aria-label="تسجيل الخروج" title="تسجيل الخروج" onClick={logout}><Icon n="out" /></button></div>
      <nav>{sections}</nav><Themes />
    </aside>
    {menu && <div className="shade" onClick={() => setMenu(false)} />}
    <div className="shell">
      <header className="topbar"><a className="logo" href="#/home"><Mark shop={me.shop} /><b>{me.shop.name}</b></a><span className="today">{fullDate()}</span><Cities /><Themes /><Langs />
        <div className="bell-wrap"><button type="button" className={`bell ${low ? 'ring' : ''}`} aria-expanded={bellOpen} aria-label={low ? `${low} منتجات وصلت إلى حد التنبيه` : 'المخزون'} onClick={() => setBellOpen(!bellOpen)}><Icon n="bell" />{low > 0 && <b className="badge">{low}</b>}</button>
          {bellOpen && <><div className="bell-shade" onClick={() => setBellOpen(false)} /><div className="bell-list" role="dialog" aria-label="منتجات يجب تزويدها"><h3>منتجات يجب تزويدها</h3>{low ? <ul>{lows.slice(0, 50).map((p) => <li key={p._id}><a href="#/products" onClick={() => setBellOpen(false)}><span><b><bdi>{p.name}</bdi></b>{p.ref && <small><bdi dir="ltr">{p.ref}</bdi></small>}</span><span className="neg"><Qty v={p.qty} unit={p.baseUnit} /></span></a></li>)}</ul> : <p className="muted">لا شيء. المخزون كافٍ.</p>}{low > 50 && <p className="muted">و {low - 50} منتجات أخرى</p>}</div></>}</div><span className="hello"><b>{me.user.name}</b><small>{admin ? 'مدير' : 'بائع'}</small></span></header>
      <div className="crumbs"><a href="#/home" aria-label="البداية"><Icon n="house" /></a><span>/</span>{group && <><span>{group}</span><span>/</span></>}<span>{crumb}</span><Cities /></div>
      <div className="body"><nav className="side-menu" aria-label="القائمة">{sections}<button className="pw" onClick={() => setPw(true)}>تغيير كلمة السر</button><button onClick={logout}>خروج</button></nav>
      <main>{admin && cur !== 'settings' && isStale(me.shop.lastBackup, 3) && <div className="backup-nag" role="status"><Icon n="bell" /><span>{me.shop.lastBackup ? 'مرت أكثر من 3 أيام على آخر نسخة احتياطية.' : 'لم تُحفظ أي نسخة احتياطية بعد.'}</span><button type="button" className="primary" onClick={backupNow}>حفظ نسخة الآن</button></div>}{view()}</main></div>
    </div>
    <div className="tabs">{tabs.map(([k, i, t]) => Link([k, i, { home: 'الرئيسية', sell: 'بيع' }[k] ?? t]))}<button onClick={() => setMenu(!menu)} aria-expanded={menu}><Icon n="more" /><span>المزيد</span></button></div>
    {Toast}
  </App.Provider>;
}

function Login() {
  const [f, set] = useState({}), [err, setErr] = useState(''), [busy, setBusy] = useState(false), [setup, setSetup] = useState(null), [seen, setSeen] = useState(false);
  useEffect(() => { api('/me').then(setSetup).catch(() => {}); }, []);
  const first = setup?.needsSetup;
  const inp = (k, p = {}) => <input required value={f[k] ?? ''} onChange={(e) => set({ ...f, [k]: e.target.value })} {...p} />;
  const go = async (e) => {
    e.preventDefault(); setBusy(true); setErr('');
    try { await api(first ? '/setup' : '/login', { method: 'POST', body: f }); location.reload(); } catch (x) { setErr(x.message); setBusy(false); }
  };
  const row = (icon, label, input, extra, hint) => <div className="entry"><label><Icon n={icon} /><span><small>{label}</small>{input}</span></label>{extra}{hint && <p>{hint}</p>}</div>;
  return <div className="gate"><svg className="waves" viewBox="0 0 1440 900" preserveAspectRatio="none" aria-hidden="true"><path d="M1440 130C1190 190 1130 330 1040 520S760 800 620 900H1440Z" /><path d="M0 700C130 560 330 530 500 610S760 820 800 900H0Z" /></svg>
    <Langs /><form className={`login ${first ? 'first' : ''}`} onSubmit={go}>
      <div className="mark"><svg viewBox="0 0 32 32" aria-hidden="true"><path d="M7 8h18v6H7zM13.5 14h5v11h-5z" /></svg></div>
      <h1>{first ? 'إعداد المحل لأول مرة' : 'تسجيل الدخول'}</h1>
      <p className="lead">{first ? 'أنشئ حساب المدير. يمكنك إضافة البائعين بعد ذلك من الإعدادات.' : 'تسيير المخزون والمبيعات والكريدي'}</p>
      {setup?.needsKey && !window.isSecureContext && <p className="error" role="alert">هذا الرابط غير آمن، ولن يعمل الدخول منه. <a href={`https://${location.host}${location.pathname}`}>افتح الموقع عبر HTTPS</a></p>}
      {first && <>{row('house', 'اسم المحل', inp('shopName'))}{row('user', 'اسمك', inp('name'))}</>}
      {row('user', 'اسم المستخدم', inp('username', { dir: 'ltr', autoComplete: 'username', autoCapitalize: 'none', spellCheck: false }))}
      {row('lock', 'كلمة السر', inp('password', { type: seen ? 'text' : 'password', dir: 'ltr', autoCapitalize: 'none', spellCheck: false, minLength: first ? 8 : undefined, autoComplete: first ? 'new-password' : 'current-password' }),
        <button type="button" className="icon" aria-label={seen ? 'إخفاء كلمة السر' : 'إظهار كلمة السر'} title={seen ? 'إخفاء كلمة السر' : 'إظهار كلمة السر'} onClick={() => setSeen(!seen)}><Icon n={seen ? 'eyeOff' : 'eye'} /></button>, first && '8 أحرف على الأقل')}
      {first && setup.needsKey && row('lock', 'مفتاح الإعداد', inp('setupKey', { dir: 'ltr' }), null, 'قيمة SETUP_KEY المحددة في الخادم')}
      {err && <p className="error" role="alert">{err}</p>}
      <button className="enter" disabled={busy}>{busy ? 'جارٍ الدخول…' : first ? 'إنشاء الحساب' : 'دخول'}</button>
    </form>
    <footer><span>الدروكري</span><span>{Object.values(setup?.branches ?? {}).map(tr).join(' · ')}</span></footer></div>;
}

const token = /^\/i\/([0-9a-f]{32})$/.exec(location.pathname)?.[1];
createRoot(document.getElementById('root')).render(token ? <PublicInvoice token={token} /> : <Root />);

// كل مستخدم يغير كلمة سره بنفسه
function Password({ onClose }) {
  const [f, set] = useState({ current: '', password: '', again: '' }), [submit, busy] = useSubmit(), same = f.password === f.again;
  const save = async (e) => { e.preventDefault(); if (same && await submit('/password', { current: f.current, password: f.password }, { ok: 'تم تغيير كلمة السر' })) onClose(); };
  const inp = (k, auto) => <input type="password" dir="ltr" required minLength={k === 'current' ? 1 : 8} autoComplete={auto} value={f[k]} onChange={(e) => set({ ...f, [k]: e.target.value })} />;
  return <Modal title="تغيير كلمة السر" onClose={onClose}><form onSubmit={save}>
    <Field icon="lock" label="كلمة السر الحالية">{inp('current', 'current-password')}</Field>
    <Field icon="lock" label="كلمة سر جديدة" hint="8 أحرف على الأقل">{inp('password', 'new-password')}</Field>
    <Field icon="lock" label="أعد كتابة كلمة السر الجديدة">{inp('again', 'new-password')}</Field>
    {!same && f.again && <p className="neg">كلمتا السر غير متطابقتين</p>}
    <button className="primary big" disabled={busy || !same}>حفظ</button></form></Modal>;
}
