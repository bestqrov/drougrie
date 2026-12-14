import { useState } from 'react';
import { useApp, useLoad, dateTime, Icon, Money, Page, range, State } from './lib.jsx';
import { Home } from './pages.jsx';

const useBoard = () => { const [from] = useState(() => range('today')); return useLoad(`/dashboard?${from}`); };
const Stat = ({ to, icon, label, children, hue }) => <a className={`stat ${hue}`} href={`#/${to}`}><span>{label}</span><div><Icon n={icon} /><strong>{children}</strong></div></a>;

const Last = ({ d }) => d.last && <a href={`#/doc/${d.last._id}`}><span>آخر بيع</span><b><bdi dir="ltr">{d.last.number}</bdi> · <Money v={d.last.total} /></b><small>{d.last.name ? <bdi>{d.last.name}</bdi> : 'زبون عابر'} · <bdi dir="ltr">{dateTime(d.last.at)}</bdi></small></a>;

// المدير يرى إحصائيات المحل كله، والبائع أرقام مدينته بلا أرباح ولا مصاريف.
export function Dashboard() {
  const { admin, branch, branches } = useApp(), q = useBoard(), d = q.data;
  if (admin) return <Home><State q={q}>{d && <div className="stats flat eight">
    <Stat to="sales" icon="sell" label="المبيعات" hue="green">{d.sales}</Stat>
    <Stat to="purchases" icon="buy" label="المشتريات" hue="blue">{d.purchases}</Stat>
    <Stat to="quotes" icon="quote" label="دوفيات في الانتظار" hue="violet">{d.quotes}</Stat>
    <Stat to="orders" icon="order" label="طلبيات في الانتظار" hue="red">{d.orders}</Stat>
    <Stat to="invoices" icon="id" label="فواتير السنة" hue="orange">{d.invoices}</Stat>
    <Stat to="customers" icon="people" label="الزبائن" hue="rose">{d.customers}</Stat>
    <Stat to="suppliers" icon="truck" label="الموردون" hue="amber">{d.suppliers}</Stat>
    <Stat to="products" icon="box" label="المنتجات" hue="teal">{d.products}</Stat>
  </div>}</State></Home>;
  return <Page title="لوحة القيادة" sub={branches[branch]}><State q={q}>{d && <>
    <div className="stats flat eight">
      <Stat to="sales" icon="sell" label="مبيعات اليوم" hue="green">{d.today.count}</Stat>
      <Stat to="sales" icon="cash" label="مجموع اليوم" hue="blue"><Money v={d.today.total} /></Stat>
      <Stat to="quotes" icon="quote" label="دوفيات في الانتظار" hue="violet">{d.quotes}</Stat>
      <Stat to="orders" icon="order" label="طلبيات في الانتظار" hue="red">{d.orders}</Stat>
      <Stat to="customers" icon="people" label="الزبائن" hue="rose">{d.customers}</Stat>
      <Stat to="credits" icon="debt" label="زبائن عليهم دين" hue="orange">{d.debtors}</Stat>
      <Stat to="credits" icon="coin" label="مجموع الديون" hue="amber"><Money v={d.debt} /></Stat>
      <Stat to="products" icon="box" label="المنتجات" hue="teal">{d.products}</Stat>
    </div>
    {d.last && <section className="card brief"><Last d={d} /></section>}</>}</State></Page>;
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
        <Last d={d} /></section>
      <Group title="الزبون" hue="blue" links={[['customers/new', 'userPlus', 'إضافة زبون'], ['customers', 'people', 'لائحة الزبائن'], ['credits', 'coin', 'تسجيل أداء'], ['customers/debt', 'debt', 'الديون'], ['order', 'order', 'طلبية جديدة'], ['orders', 'list', 'لائحة الطلبيات']]} />
      <Group title="البيع" hue="red" links={[['sell', 'sell', 'بيع جديد'], ['sales', 'list', 'لائحة المبيعات'], ['quote', 'quote', 'دوفي جديد'], ['quotes', 'list', 'لائحة الدوفيات'], admin && ['invoice', 'edit', 'فاتورة جديدة'], admin && ['invoices', 'id', 'لائحة الفواتير'], ['sales/sale_return', 'undo', 'المرتجعات'], ['sales/sale:cancelled', 'x', 'مبيعات ملغاة'], ['sales/payment_in', 'cash', 'التحصيلات']]} />
    </div></>}</State>;
}
