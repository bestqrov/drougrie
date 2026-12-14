import { useState } from 'react';
import { useApp, useLoad, dateTime, Icon, Money, range, State } from './lib.jsx';

const useBoard = () => { const [from] = useState(() => range('today')); return useLoad(`/dashboard?${from}`); };
const Stat = ({ to, icon, label, children, hue }) => <a className={`stat ${hue}`} href={`#/${to}`}><span>{label}</span><div><Icon n={icon} /><strong>{children}</strong></div></a>;
const Round = ([to, icon, label, hue]) => <a key={to} className={`round ${hue}`} href={`#/${to}`}><i><Icon n={icon} /></i><span>{label}</span></a>;

export function Dashboard() {
  const { admin, shop, branch, branches } = useApp(), q = useBoard(), d = q.data;
  const go = admin
    ? [['sell', 'sell', 'بيع', 'violet'], ['buy', 'store', 'شراء', 'amber'], ['quote', 'quote', 'دوفي', 'sky'], ['order', 'order', 'طلبية', 'red'], ['invoice', 'list', 'فاتورة', 'blue'], ['expenses', 'expense', 'مصروف', 'plum'], ['products', 'box', 'المخزون', 'teal'], ['credits', 'debt', 'الكريدي', 'rose'], ['cash', 'cash', 'الصندوق', 'green'], ['reports', 'home', 'التقارير', 'orange']]
    : [['sell', 'sell', 'بيع', 'violet'], ['sales', 'list', 'المبيعات', 'blue'], ['quote', 'quote', 'دوفي', 'sky'], ['order', 'order', 'طلبية', 'red'], ['customers', 'people', 'الزبائن', 'rose'], ['products', 'box', 'المخزون', 'teal'], ['credits', 'debt', 'الكريدي', 'amber']];
  return <div className="hero">
    <div className="plate"><i>{(shop.name || '?').replace(/^ال/, '')[0]}</i><h1>{shop.name}</h1><p>{branch ? branches[branch] : 'كل المدن'}</p></div>
    <State q={q}>{d && <div className="stats">
      <Stat to="customers" icon="people" label="الزبائن" hue="rose">{d.customers}</Stat>
      {admin && <Stat to="suppliers" icon="truck" label="الموردون" hue="orange">{d.suppliers}</Stat>}
      <Stat to="sales" icon="sell" label="المبيعات" hue="green">{d.sales}</Stat>
      {admin && <Stat to="purchases" icon="buy" label="المشتريات" hue="blue">{d.purchases}</Stat>}
      <Stat to="products" icon="box" label="المنتجات" hue="violet">{d.products}</Stat>
    </div>}</State>
    <nav className="rounds" aria-label="اختصارات">{go.map(Round)}</nav>
  </div>;
}

const Group = ({ title, hue, links }) => <section className={`group ${hue}`}><h2>{title}</h2><div>{links.filter(Boolean).map(([to, icon, label]) => <a key={label} href={`#/${to}`}><span>{label}</span><Icon n={icon} /></a>)}</div></section>;

// كل ما يخص البيع والزبائن في صفحة واحدة
export function SalesHub() {
  const { admin } = useApp(), q = useBoard(), d = q.data;
  return <State q={q}>{d && <>
    <div className="stats flat">
      <Stat to="sales" icon="sell" label="مبيعات اليوم" hue="green">{d.today.count}</Stat>
      <Stat to="sales" icon="cash" label="مجموع اليوم" hue="blue"><Money v={d.today.total} /></Stat>
      <Stat to="customers" icon="people" label="الزبائن" hue="rose">{d.customers}</Stat>
      {admin && <Stat to="invoices" icon="list" label="فواتير السنة" hue="orange">{d.invoices}</Stat>}
      <Stat to="quotes" icon="quote" label="دوفيات في الانتظار" hue="violet">{d.quotes}</Stat>
      <Stat to="orders" icon="order" label="طلبيات في الانتظار" hue="red">{d.orders}</Stat>
    </div>
    <div className="hub">
      <section className="card brief"><h1>البيع</h1><dl><dt>الزبائن</dt><dd>{d.customers}</dd><dt>زبائن عليهم دين</dt><dd>{d.debtors}</dd><dt>مجموع الديون</dt><dd><Money v={d.debt} /></dd></dl>
        {d.last && <a href={`#/doc/${d.last._id}`}><span>آخر بيع</span><b><bdi dir="ltr">{d.last.number}</bdi> · <Money v={d.last.total} /></b><small>{d.last.name ? <bdi>{d.last.name}</bdi> : 'زبون عابر'} · <bdi dir="ltr">{dateTime(d.last.at)}</bdi></small></a>}</section>
      <Group title="الزبون" hue="blue" links={[['customers/new', 'userPlus', 'إضافة زبون'], ['customers', 'people', 'لائحة الزبائن'], ['credits', 'coin', 'تسجيل أداء'], ['customers/debt', 'debt', 'الديون'], ['order', 'order', 'طلبية جديدة'], ['orders', 'list', 'لائحة الطلبيات']]} />
      <Group title="البيع" hue="red" links={[['sell', 'sell', 'بيع جديد'], ['sales', 'list', 'لائحة المبيعات'], ['quote', 'quote', 'دوفي جديد'], ['quotes', 'list', 'لائحة الدوفيات'], admin && ['invoice', 'edit', 'فاتورة جديدة'], admin && ['invoices', 'id', 'لائحة الفواتير'], ['sales/sale_return', 'undo', 'المرتجعات'], ['sales/sale:cancelled', 'x', 'مبيعات ملغاة'], ['sales/payment_in', 'cash', 'التحصيلات']]} />
    </div></>}</State>;
}
