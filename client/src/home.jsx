import { useState } from 'react';
import { useApp, useLoad, dateTime, Icon, Money, range, State } from './lib.jsx';
import { Home } from './pages.jsx';

const useBoard = () => { const [from] = useState(() => range('today')); return useLoad(`/dashboard?${from}`); };
const Stat = ({ to, icon, label, children, hue }) => <a className={`stat ${hue}`} href={`#/${to}`}><span>{label}</span><div><Icon n={icon} /><strong>{children}</strong></div></a>;


// المدير يرى إحصائيات المحل كله، والبائع أرقام مدينته بلا أرباح ولا مصاريف.
export const Dashboard = () => (useApp().admin ? <AdminBoard /> : <Desk />);

function AdminBoard() {
  const q = useBoard(), d = q.data;
  return <Home><State q={q}>{d && <div className="stats flat eight">
    <Stat to="sales" icon="sell" label="المبيعات" hue="green">{d.sales}</Stat>
    <Stat to="purchases" icon="buy" label="المشتريات" hue="blue">{d.purchases}</Stat>
    <Stat to="quotes" icon="quote" label="دوفيات في الانتظار" hue="violet">{d.quotes}</Stat>
    <Stat to="orders" icon="order" label="طلبيات في الانتظار" hue="red">{d.orders}</Stat>
    <Stat to="invoices" icon="id" label="الفواتير" hue="orange">{d.invoices}</Stat>
    <Stat to="customers" icon="people" label="الزبائن" hue="rose">{d.customers}</Stat>
    <Stat to="suppliers" icon="truck" label="الموردون" hue="amber">{d.suppliers}</Stat>
    <Stat to="products" icon="box" label="المنتجات" hue="teal">{d.products}</Stat>
  </div>}</State></Home>;
}

const KPI = ({ to, icon, label, hue, children, note }) => <a className={`kpi ${hue}`} href={`#/${to}`}><i><Icon n={icon} /></i><span>{label}</span><strong>{children}</strong>{note && <small>{note}</small>}</a>;
const Tile = ([to, icon, label, hint, hue]) => <a key={to} className={`d-tile ${hue}`} href={`#/${to}`}><i><Icon n={icon} /></i><b>{label}</b><small>{hint}</small></a>;
const hello = () => { const h = new Date().getHours(); return h < 12 ? 'صباح الخير' : h < 18 ? 'مرحبا' : 'مساء الخير'; };

// آخر المبيعات اليوم
function Recent() {
  const [from] = useState(() => range('today')), q = useLoad(`/docs?types=sale,sale_return,payment_in&status=confirmed&page=1&${from}`), rows = q.data?.rows ?? [];
  return <section className="card recent"><header><h2>عمليات اليوم</h2><a href="#/sales">عرض الكل</a></header>
    {q.data && !rows.length ? <p className="empty-day"><Icon n="sell" /><span>لا توجد عمليات اليوم بعد. ابدأ أول بيع!</span></p>
      : <ul>{rows.slice(0, 7).map((r) => <li key={r._id}><a href={`#/doc/${r._id}`}><i className={r.type}><Icon n={{ sale: 'sell', sale_return: 'undo', payment_in: 'cash' }[r.type]} /></i><span><b>{r.party?.name ? <bdi>{r.party.name}</bdi> : 'زبون عابر'}</b><small><bdi dir="ltr">{r.number}</bdi> · <bdi dir="ltr">{dateTime(r.at).slice(-5)}</bdi></small></span><strong><Money v={r.total} /></strong></a></li>)}</ul>}
  </section>;
}

// مكتب البائع: واجهة واحدة للبيع اليومي
function Desk() {
  const { admin, user, branch, branches } = useApp(), q = useBoard(), d = q.data;
  return <State q={q}>{d && <div className="desk">
    <section className="hero"><div><small>{hello()}،</small><h1><bdi>{user.name}</bdi></h1><p><Icon n="pin" /> {branches[branch] ?? 'كل المدن'} · {d.today.count} عمليات بيع اليوم</p></div>
      <div className="hero-acts"><a className="go" href="#/sell"><Icon n="sell" /><span>بيع جديد</span></a><a href="#/quote"><Icon n="quote" /><span>دوفي</span></a><a href="#/order"><Icon n="order" /><span>طلبية</span></a></div></section>
    <div className="kpis">
      <KPI to="sales" icon="cash" label="مجموع اليوم" hue="green" note={`${d.today.count} مبيعات`}><Money v={d.today.total} /></KPI>
      <KPI to="orders" icon="order" label="طلبيات في الانتظار" hue="blue">{d.orders}</KPI>
      <KPI to="quotes" icon="quote" label="دوفيات في الانتظار" hue="violet">{d.quotes}</KPI>
      <KPI to="customers/debt" icon="coin" label="مجموع الديون" hue="amber" note={`${d.debtors} زبائن`}><Money v={d.debt} /></KPI>
    </div>
    <div className="desk-grid"><Recent />
      <section className="d-tiles">{[
        ['credits', 'coin', 'تسجيل أداء', 'زبون يسدد دينه', 'green'], ['customers/new', 'userPlus', 'زبون جديد', 'إضافة إلى اللائحة', 'blue'],
        ['customers', 'people', 'الزبائن', `${d.customers} زبون`, 'rose'], ['products', 'box', 'المنتجات', 'الأثمنة والمخزون', 'teal'],
        ['sales/sale_return', 'undo', 'المرتجعات', 'إرجاع سلعة', 'orange'], ['orders', 'list', 'الطلبيات', 'التتبع والتسليم', 'violet'],
        admin && ['invoice', 'edit', 'فاتورة جديدة', 'مع TVA', 'red'], admin && ['invoices', 'id', 'الفواتير', `${d.invoices ?? 0} هذه السنة`, 'amber'],
      ].filter(Boolean).map(Tile)}</section></div>
  </div>}</State>;
}

export const SalesHub = Desk;
