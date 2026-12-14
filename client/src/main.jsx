import { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/ibm-plex-sans-arabic/400.css';
import '@fontsource/ibm-plex-sans-arabic/500.css';
import '@fontsource/ibm-plex-sans-arabic/700.css';
import './style.css';
import { App, api, currentBranch, Field, Icon, saveBranch } from './lib.jsx';
import { Trade } from './trade.jsx';
import { Purchase } from './purchase.jsx';
import { Docs, DocPage, PublicInvoice } from './docs.jsx';
import { Inventory, NewInvoice } from './invoice.jsx';
import { Credits, Finance } from './finance.jsx';
import { Home, Products, Parties, PartyPage, Cash, Settings } from './pages.jsx';

// [المسار، الأيقونة، الاسم، متاح للبائع]
const MENU = [
  ['البيع', [['sell', 'sell', 'بيع جديد', 1], ['sales', 'list', 'المبيعات', 1], ['invoices', 'id', 'الفواتير'], ['customers', 'people', 'الزبائن', 1]]],
  ['المخزون', [['products', 'box', 'المنتجات', 1], ['purchases', 'buy', 'المشتريات'], ['suppliers', 'truck', 'الموردون'], ['inventory', 'date', 'جرد السنة']]],
  ['المالية', [['finance', 'wallet', 'ملخص المالية'], ['cash', 'cash', 'الصندوق'], ['bank', 'bank', 'البنك'], ['credits', 'debt', 'الكريدي', 1], ['expenses', 'expense', 'المصاريف']]],
  ['الإدارة', [['reports', 'home', 'التقارير'], ['settings', 'gear', 'الإعدادات']]],
];
const PARENT = { buy: 'purchases', invoice: 'invoices' };
const THEMES = [['green', 'أخضر', '#1fd08a'], ['cyan', 'سماوي', '#62d0e2'], ['orange', 'برتقالي', '#ff7a2b'], ['purple', 'بنفسجي', '#5b5286'], ['red', 'أحمر', '#d5524f']];
const stored = () => { try { return localStorage.getItem('theme'); } catch { return null; } };
const firstTheme = THEMES.some((t) => t[0] === stored()) ? stored() : 'green';
document.documentElement.dataset.theme = firstTheme;
function Themes() {
  const [cur, setCur] = useState(firstTheme);
  const pick = (k) => { setCur(k); document.documentElement.dataset.theme = k; try { localStorage.setItem('theme', k); } catch { /* التخزين معطل */ } };
  return <div className="themes" role="group" aria-label="لون الواجهة">{THEMES.map(([k, t, c]) => <button key={k} aria-label={t} title={t} aria-pressed={cur === k} onClick={() => pick(k)}><i style={{ background: c }} /></button>)}</div>;
}
const route = () => location.hash.slice(2).split('/');

function Root() {
  const [me, setMe] = useState(null), [err, setErr] = useState('');
  const [[page, id], setRoute] = useState(route);
  const [note, setNote] = useState(null), [menu, setMenu] = useState(false);
  const timer = useRef(), [low, setLow] = useState(0), [branch, pickBranch] = useState(currentBranch);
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
  useEffect(() => { if (uid) api('/products').then((l) => setLow(l.filter((p) => p.active && p.low).length), () => {}); }, [uid, page, id, branch]);
  if (err) return <div className="state"><p>{err}</p><button onClick={load}>إعادة المحاولة</button></div>;
  if (!me) return <div className="state">جارٍ التحميل…</div>;
  const admin = me.user?.role === 'admin';
  const city = admin ? (me.branches[branch] ? branch : '') : me.user?.branch;
  const ctx = { ...me, admin, toast, reloadMe: load, branch: city, setBranch };
  const Toast = note && <div className={`toast ${note.bad ? 'bad' : ''}`} role={note.bad ? 'alert' : 'status'} popover="manual" ref={(el) => el && !el.matches(':popover-open') && el.showPopover()}>{note.text}</div>;
  if (!me.user) return <App.Provider value={ctx}><Login />{Toast}</App.Provider>;
  const groups = MENU.map(([g, items]) => [g, items.filter((n) => admin || n[3])]).filter(([, items]) => items.length), nav = groups.flatMap(([, items]) => items);
  const cur = nav.some((n) => n[0] === page) || ['doc', 'party'].includes(page) || (admin && ['buy', 'invoice'].includes(page)) ? page : 'sell';
  const view = {
    sell: () => <Trade key={`sell${city}`} />, buy: () => <Purchase key="buy" />,
    sales: () => <Docs key="sales" title="المبيعات" types={[['sale,sale_return', 'الكل'], ['sale', 'البونات'], ['sale_return', 'المرتجعات'], ['payment_in', 'التحصيلات']]} add={['sell', 'بيع جديد']} />,
    invoices: () => <Docs key="invoices" title="الفواتير" types={[['invoice', 'الكل']]} add={['invoice', 'فاتورة جديدة']} />, invoice: () => <NewInvoice key={`inv${id}${city}`} id={id} />, inventory: () => <Inventory />,
    purchases: () => <Docs key="purchases" title="المشتريات" types={[['purchase,purchase_return', 'الكل'], ['purchase', 'الفواتير'], ['purchase_return', 'المرتجعات'], ['payment_out', 'الأداءات'], ['stock_transfer', 'النقل بين المدن']]} add={['buy', 'فاتورة شراء جديدة']} />,
    expenses: () => <Docs key="expenses" title="المصاريف" types={[['expense', 'الكل']]} expense />,
    doc: () => <DocPage key={id} id={id} />, party: () => <PartyPage key={id} id={id} />,
    customers: () => <Parties key="customer" kind="customer" />, suppliers: () => <Parties key="supplier" kind="supplier" />,
    products: () => <Products />, finance: () => <Finance />, credits: () => <Credits />, cash: () => <Cash key="cash" account="cash" />, bank: () => <Cash key="bank" account="bank" />, reports: () => <Home />, settings: () => <Settings />,
  }[cur];
  const Link = ([k, icon, text]) => <a key={k} href={`#/${k}`} aria-current={(PARENT[cur] ?? cur) === k ? 'page' : undefined}><Icon n={icon} /><span>{text}</span>{k === 'products' && low > 0 && <b className="badge" title="منتجات وصلت إلى حد التنبيه">{low}</b>}</a>;
  const crumb = { doc: 'تفاصيل العملية', party: 'كشف الحساب', buy: 'فاتورة شراء', invoice: 'فاتورة جديدة' }[cur] ?? nav.find((n) => n[0] === cur)[2], group = groups.find(([, items]) => items.some((n) => n[0] === (PARENT[cur] ?? cur)))?.[0];
  const tabs = (admin ? ['sell', 'sales', 'products', 'finance'] : ['sell', 'sales', 'customers', 'credits']).map((k) => nav.find((n) => n[0] === k));
  const logout = async () => { try { await api('/logout', { method: 'POST' }); sessionStorage.removeItem('purchase-draft'); location.hash = ''; load(); } catch (e) { toast(e.message, true); } };
  return <App.Provider value={ctx}>
    <aside className={menu ? 'open' : ''}>
      <div className="brand"><i>{me.shop.name.replace(/^ال/, '')[0]}</i><span>{me.shop.name}</span></div>
      <div className="who"><div className="avatar"><Icon n="user" /></div><div><b>{me.user.name}</b><small>{admin ? 'مدير' : `بائع — ${me.branches[city]}`}</small></div><button className="icon" aria-label="تسجيل الخروج" title="تسجيل الخروج" onClick={logout}><Icon n="out" /></button></div>
      <nav>{groups.map(([g, items]) => <section key={g}><h2>{g}</h2>{items.map(Link)}</section>)}</nav>
    </aside>
    {menu && <div className="shade" onClick={() => setMenu(false)} />}
    <div className="shell">
      <header className="topbar"><b>{me.shop.name}</b><span className="today">{new Intl.DateTimeFormat('ar-MA', { dateStyle: 'full', timeZone: 'Africa/Casablanca' }).format(new Date())}</span><Themes />
        <a className="bell" href="#/products" aria-label={low ? `${low} منتجات وصلت إلى حد التنبيه` : 'المخزون'}><Icon n="bell" />{low > 0 && <b className="badge">{low}</b>}</a></header>
      <div className="crumbs"><a href="#/sell" aria-label="البداية"><Icon n="house" /></a><span>/</span>{group && <><span>{group}</span><span>/</span></>}<span>{crumb}</span>{admin ? <div className="cities" role="group" aria-label="المدينة">{[['', 'الكل'], ...Object.entries(me.branches)].map(([k, t]) => <button key={k} aria-pressed={city === k} onClick={() => setBranch(k)}>{t}</button>)}</div> : <span className="here"><Icon n="pin" />{me.branches[city]}</span>}</div>
      <main>{view()}</main>
    </div>
    <div className="tabs">{tabs.map(([k, i, t]) => Link([k, i, k === 'finance' ? 'المالية' : t.split(' ')[0]]))}<button onClick={() => setMenu(!menu)} aria-expanded={menu}><Icon n="more" /><span>المزيد</span></button></div>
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
    <form className="login" onSubmit={go}>
      <div className="mark"><svg viewBox="0 0 32 32" aria-hidden="true"><path d="M7 8h18v6H7zM13.5 14h5v11h-5z" /></svg></div>
      <h1>{first ? 'إعداد المحل لأول مرة' : 'تسجيل الدخول'}</h1>
      <p className="lead">{first ? 'أنشئ حساب المدير. يمكنك إضافة البائعين بعد ذلك من الإعدادات.' : 'تسيير المخزون والمبيعات والكريدي'}</p>
      {first && <>{row('house', 'اسم المحل', inp('shopName'))}{row('user', 'اسمك', inp('name'))}</>}
      {row('user', 'اسم المستخدم', inp('username', { dir: 'ltr', autoComplete: 'username', autoCapitalize: 'none', spellCheck: false }))}
      {row('lock', 'كلمة السر', inp('password', { type: seen ? 'text' : 'password', dir: 'ltr', autoCapitalize: 'none', spellCheck: false, minLength: first ? 8 : undefined, autoComplete: first ? 'new-password' : 'current-password' }),
        <button type="button" className="icon" aria-label={seen ? 'إخفاء كلمة السر' : 'إظهار كلمة السر'} title={seen ? 'إخفاء كلمة السر' : 'إظهار كلمة السر'} onClick={() => setSeen(!seen)}><Icon n={seen ? 'eyeOff' : 'eye'} /></button>, first && '8 أحرف على الأقل')}
      {first && setup.needsKey && row('lock', 'مفتاح الإعداد', inp('setupKey', { dir: 'ltr' }), null, 'قيمة SETUP_KEY المحددة في الخادم')}
      {err && <p className="error" role="alert">{err}</p>}
      <button className="enter" disabled={busy}>{busy ? 'جارٍ الدخول…' : first ? 'إنشاء الحساب' : 'دخول'}</button>
    </form>
    <footer><span>الدروكري</span><span>{Object.values(setup?.branches ?? {}).join(' · ')}</span></footer></div>;
}

const token = /^\/i\/([0-9a-f]{32})$/.exec(location.pathname)?.[1];
createRoot(document.getElementById('root')).render(token ? <PublicInvoice token={token} /> : <Root />);
