import { useMemo, useRef, useState } from 'react';
import { useApp, useLoad, useSubmit, Money, Qty, Icon, Modal, Field, NumInput, Select, Account, CityGate, State, cents, milli, plain, lineTotal, money, More, findProducts, unitsOf } from './lib.jsx';
import { PartyForm } from './pages.jsx';

// المنتجات على اليمين والبون على اليسار.
export function Trade() {
  return <CityGate text="في أي مدينة هذا البيع؟"><Counter /></CityGate>;
}
function Counter() {
  const { admin, shop } = useApp();
  const products = useLoad('/products'), parties = useLoad('/parties?kind=customer');
  const [q, setQ] = useState(''), [cart, setCart] = useState([]), [pay, setPay] = useState(false);
  const search = useRef(), seq = useRef(0);
  const list = useMemo(() => findProducts(products.data ?? [], q), [products.data, q]);

  const add = (p) => {
    const u = unitsOf(p)[0];
    setCart((c) => {
      const i = c.findIndex((l) => l.p._id === p._id && l.unit === u.name);
      if (i >= 0) return c.map((l, j) => (j === i ? { ...l, qty: String(((milli(l.qty) ?? 0) + 1000) / 1000) } : l));
      return [...c, { id: ++seq.current, p, unit: u.name, qty: '1', price: plain(u.price, 100) }];
    });
  };
  const edit = (id, o) => setCart((c) => c.map((l) => (l.id === id ? { ...l, ...o } : l)));
  const setUnit = (l, name) => { const u = unitsOf(l.p).find((x) => x.name === name); edit(l.id, { unit: name, price: plain(u.price, 100) }); };
  const enter = (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const hit = list.length === 1 ? list[0] : null;
    if (hit && hit.qty > 0) { add(hit); setQ(''); }
  };
  const lines = cart.map((l) => { const qty = milli(l.qty), price = cents(l.price); return { ...l, q: qty, pr: price, ok: qty > 0 && price !== null, total: lineTotal(qty || 0, price || 0) }; });
  const subtotal = lines.reduce((s, l) => s + l.total, 0);
  const ready = lines.length > 0 && lines.every((l) => l.ok);
  const done = () => { setCart([]); setPay(false); products.reload(); parties.reload(); search.current?.focus(); };

  return <div className="trade">
    <section className="pick">
      <div className="head"><div><h1>بيع جديد</h1><p>اختر المنتجات ثم تابع إلى الأداء</p></div></div>
      <input ref={search} autoFocus type="search" className="search" placeholder="ابحث بالاسم أو المرجع أو الصنف" aria-label="بحث عن منتج" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={enter} />
      <State q={products} empty={!list.length && (q ? 'لا يوجد منتج بهذا الاسم' : 'لا توجد منتجات بعد. أضفها من صفحة المنتجات.')}>
        <div className="grid">{list.slice(0, 60).map((p) => <button key={p._id} className="prod" disabled={p.qty <= 0} onClick={() => add(p)}>
          <b><bdi>{p.name}</bdi></b>{p.ref && <small className="muted"><bdi dir="ltr">{p.ref}</bdi></small>}<span className="price"><Money v={p.price} /></span>
          <small className={p.qty <= p.minStock ? 'neg' : 'muted'}>{p.qty > 0 ? <>متوفر: <Qty v={p.qty} unit={p.baseUnit} /></> : 'نفد من المخزون'}</small>
        </button>)}</div>
        {list.length > 60 && <p className="muted">تظهر أول 60 نتيجة. اكتب جزءًا من الاسم لتضييق البحث.</p>}
      </State>
    </section>
    <section className="cart card" id="cart">
      <h2>البون</h2>
      {!cart.length && <div className="state">اضغط على منتج لإضافته</div>}
      <ul>{lines.map((l) => <li key={l.id}>
        <div className="row"><b><bdi>{l.p.name}</bdi></b><button className="icon" aria-label={`إزالة ${l.p.name}`} onClick={() => setCart((c) => c.filter((x) => x.id !== l.id))}><Icon n="x" /></button></div>
        <div className="row inputs">
          <NumInput aria-label="الكمية" value={l.qty} onChange={(v) => edit(l.id, { qty: v })} onFocus={(e) => e.target.select()} aria-invalid={!(l.q > 0)} />
          {l.p.units.length ? <Select aria-label="الوحدة" value={l.unit} onChange={(v) => setUnit(l, v)} options={unitsOf(l.p).map((u) => u.name)} /> : <span className="unit">{l.unit}</span>}
          <span>×</span>
          {admin ? <NumInput aria-label="الثمن" value={l.price} onChange={(v) => edit(l.id, { price: v })} onFocus={(e) => e.target.select()} aria-invalid={l.pr === null} /> : <Money v={l.pr} cur={false} />}
          <strong><Money v={l.total} cur={false} /></strong>
        </div>
      </li>)}</ul>
      <div className="sum"><span>المجموع</span><Money v={subtotal} /></div>
      <button className="primary big" disabled={!ready} onClick={() => setPay(true)}>متابعة إلى الأداء</button>
    </section>
    {cart.length > 0 && <button className="cart-bar" onClick={() => document.getElementById('cart').scrollIntoView({ behavior: 'smooth' })}><span>البون ({cart.length})</span><Money v={subtotal} /></button>}
    {pay && <Pay {...{ lines, subtotal, parties, shop, admin, done }} onClose={() => setPay(false)} />}
  </div>;
}

function Pay({ lines, subtotal, parties, shop, admin, done, onClose }) {
  const [way, setWay] = useState('full'), [given, setGiven] = useState(''), [disc, setDisc] = useState(''), [pid, setPid] = useState(''), [account, setAccount] = useState('cash'), [note, setNote] = useState(''), [add, setAdd] = useState(false);
  const [submit, busy] = useSubmit();
  const discount = cents(disc), total = subtotal - (discount ?? 0);
  const g = cents(given);
  const paid = way === 'full' ? total : way === 'none' ? 0 : g;
  const party = parties.data?.find((p) => p._id === pid);
  const due = total - (paid ?? 0);
  const change = way === 'full' && g > total ? g - total : 0;
  const problem = discount === null || total < 0 ? 'التخفيض غير صحيح'
    : !admin && discount * 100 > subtotal * shop.maxDiscount ? `أقصى تخفيض مسموح لك هو ${shop.maxDiscount}%`
    : paid === null || paid > total ? 'المبلغ المؤدى غير صحيح'
    : way === 'part' && !paid ? 'أدخل المبلغ المؤدى'
    : due > 0 && !party ? 'اختر الزبون لتسجيل الكريدي'
    : due > 0 && party.creditLimit && party.balance + due > party.creditLimit ? `يتجاوز سقف الكريدي للزبون (${money(party.creditLimit)} درهم)` : '';
  const go = async (e) => {
    e.preventDefault();
    const r = await submit('/sales', { lines: lines.map((l) => ({ productId: l.p._id, unit: l.unit, qty: l.q, price: l.pr })), discount, paid, account, partyId: pid || undefined, note }, { ok: 'تم تسجيل البيع' });
    if (r) { done(); location.hash = `#/doc/${r._id}`; }
  };
  return <><Modal title="الأداء" onClose={onClose}><form onSubmit={go}>
    <div className="total"><span>المبلغ الواجب</span><Money v={total} /></div>
    <div className="seg full" role="group" aria-label="نوع الأداء">{[['full', 'أداء كامل'], ['part', 'أداء جزئي'], ['none', 'كريدي']].map(([k, t]) => <button type="button" key={k} aria-pressed={way === k} onClick={() => { setWay(k); setGiven(''); }}>{t}</button>)}</div>
    <Field icon="user" label={`الزبون${way === 'full' ? ' (اختياري)' : ''}`}><div className="row"><Select value={pid} onChange={setPid} options={[['', way === 'full' ? 'زبون عابر' : 'اختر…'], ...(parties.data ?? []).filter((p) => p.active).map((p) => [p._id, p.balance > 0 ? `${p.name} — عليه ${money(p.balance)}` : p.name])]} /><button type="button" onClick={() => setAdd(true)}><Icon n="plus" />جديد</button></div></Field>
    {way === 'part' && <Field icon="coin" label="المبلغ المؤدى الآن (درهم)"><NumInput value={given} onChange={setGiven} autoFocus /></Field>}
    {way === 'full' && account === 'cash' && <Field icon="coin" label="المبلغ المستلم (اختياري، لحساب الباقي)"><NumInput value={given} onChange={setGiven} /></Field>}
    {change > 0 && <div className="total change"><span>الباقي للزبون</span><Money v={change} /></div>}
    {due > 0 && <div className="total due"><span>يُضاف إلى دين الزبون</span><Money v={due} /></div>}
    {way !== 'none' && <Field icon="cash" label="طريقة الأداء"><Account value={account} onChange={setAccount} /></Field>}
    <More title="تخفيض أو ملاحظة"><Field icon="percent" label="التخفيض (درهم)"><NumInput value={disc} onChange={setDisc} /></Field><Field icon="edit" label="ملاحظة"><input value={note} onChange={(e) => setNote(e.target.value)} /></Field></More>
    {problem && <p className="error">{problem}</p>}
    <button className="primary big" disabled={busy || !!problem}>{busy ? 'جارٍ التسجيل…' : 'تأكيد البيع'}</button>
  </form></Modal>{add && <PartyForm kind="customer" onClose={() => setAdd(false)} onSaved={async (id) => { await parties.reload(); setPid(id); setAdd(false); }} />}</>;
}
