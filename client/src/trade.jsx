import { useEffect, useMemo, useRef, useState } from 'react';
import { useApp, useLoad, useSubmit, Money, Qty, Icon, Modal, Field, NumInput, Select, Account, Choice, CityGate, State, cents, milli, plain, lineTotal, money, More, isoDay, findProducts, unitsOf } from './lib.jsx';
import { PartyForm } from './pages.jsx';

// المنتجات على اليمين والبون على اليسار.
// mode: بيع أو دوفي أو طلبية. from: دوفي أو طلبية نأخذ منها السلعة والأثمنة.
const MODES = {
  sell: { title: 'بيع جديد', sub: 'اختر المنتجات ثم تابع إلى الأداء', paper: 'البون', next: 'متابعة إلى الأداء' },
  quote: { title: 'دوفي جديد', sub: 'عرض أثمنة للزبون، دون أثر على المخزون', paper: 'الدوفي', next: 'متابعة' },
  order: { title: 'طلبية جديدة', sub: 'سلعة يطلبها الزبون وتُسلَّم لاحقًا', paper: 'الطلبية', next: 'متابعة' },
};
// from = 'invoice': بيع مع فاتورة مباشرة (من صفحة «فاتورة جديدة»)
export function Trade({ mode = 'sell', from }) {
  const inv = from === 'invoice';
  return <CityGate text="في أي مدينة هذه العملية؟"><Counter mode={mode} from={inv ? undefined : from} invoice={inv} /></CityGate>;
}
function Counter({ mode, from, invoice }) {
  const M = MODES[mode], selling = mode === 'sell', src = useLoad(from ? `/docs/${from}` : null), filled = useRef(false);
  const { admin, shop } = useApp();
  const products = useLoad('/products'), parties = useLoad('/parties?kind=customer');
  const [q, setQ] = useState(''), [cart, setCart] = useState([]), [pay, setPay] = useState(false);
  const search = useRef(), seq = useRef(0);
  const list = useMemo(() => findProducts(products.data ?? [], q), [products.data, q]);

  // نملأ البون مرة واحدة بما بقي من الدوفي أو الطلبية
  useEffect(() => {
    if (filled.current || !src.data?.lines || !products.data) return;
    filled.current = true;
    setCart(src.data.lines.filter((l) => l.qty > (l.doneQty ?? 0)).flatMap((l) => {
      const p = products.data.find((x) => x._id === l.productId && x.active);
      return p && unitsOf(p).some((u) => u.name === l.unit) ? [{ id: ++seq.current, p, unit: l.unit, qty: plain(l.qty - (l.doneQty ?? 0), 1000), price: plain(l.price, 100) }] : [];
    }));
  }, [src.data, products.data]);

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
    if (hit && (hit.qty > 0 || !selling)) { add(hit); setQ(''); }
  };
  const lines = cart.map((l) => { const qty = milli(l.qty), price = cents(l.price); return { ...l, q: qty, pr: price, ok: qty > 0 && price !== null, total: lineTotal(qty || 0, price || 0) }; });
  const subtotal = lines.reduce((s, l) => s + l.total, 0);
  const ready = lines.length > 0 && lines.every((l) => l.ok);
  const done = () => { setCart([]); setPay(false); products.reload(); parties.reload(); search.current?.focus(); };

  return <div className="trade">
    <section className="pick">
      <div className="head"><div><h1>{invoice ? 'بيع مع فاتورة' : M.title}</h1><p>{invoice ? 'الزبون يشتري الآن ويأخذ الفاتورة مباشرة' : M.sub}</p></div></div>
      {src.error && <p className="notice">{src.error}</p>}{src.data && <p className="notice">من {src.data.number}{src.data.party && <> — <bdi>{src.data.party.name}</bdi></>}</p>}
      <input ref={search} autoFocus type="search" className="search" placeholder="ابحث بالاسم أو المرجع أو الصنف" aria-label="بحث عن منتج" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={enter} />
      <State q={products} empty={!list.length && (q ? 'لا يوجد منتج بهذا الاسم' : 'لا توجد منتجات بعد. أضفها من صفحة المنتجات.')}>
        <div className="card picks">{list.slice(0, 60).map((p) => <button key={p._id} className="prod" disabled={selling && p.qty <= 0} onClick={() => add(p)}>
          <span className="what"><b><bdi>{p.name}</bdi></b>{p.ref && <small className="muted"><bdi dir="ltr">{p.ref}</bdi></small>}</span>
          <small className={`left ${p.qty <= p.minStock ? 'neg' : 'muted'}`}>{p.qty > 0 ? <Qty v={p.qty} unit={p.baseUnit} /> : 'نفد من المخزون'}</small><span className="price"><Money v={p.price} /></span><Icon n="plus" />
        </button>)}</div>
        {list.length > 60 && <p className="muted">تظهر أول 60 نتيجة. اكتب جزءًا من الاسم لتضييق البحث.</p>}
      </State>
    </section>
    <section className="cart card" id="cart">
      <h2>{M.paper}</h2>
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
      <button className="primary big" disabled={!ready} onClick={() => setPay(true)}>{M.next}</button>
    </section>
    {cart.length > 0 && <button className="cart-bar" onClick={() => document.getElementById('cart').scrollIntoView({ behavior: 'smooth' })}><span>{M.paper} ({cart.length})</span><Money v={subtotal} /></button>}
    {pay && !selling && <Promised {...{ mode, lines, subtotal, parties, shop, admin }} src={src.data} onClose={() => setPay(false)} />}
    {pay && selling && <Pay {...{ lines, subtotal, parties, shop, admin, done, invoice }} src={src.data} onClose={() => setPay(false)} />}
  </div>;
}

// التخفيض المتفق عليه في الدوفي أو الطلبية، بنسبة السلعة المأخوذة الآن
const agreed = (src, subtotal) => (src?.discount ? Math.floor((src.discount * subtotal) / src.subtotal) : 0);
const overLimit = (admin, shop, src, discount, subtotal) => !admin && discount * 100 > subtotal * shop.maxDiscount && discount > agreed(src, subtotal);

function Promised({ mode, lines, subtotal, parties, shop, admin, src, onClose }) {
  const quote = mode === 'quote', [disc, setDisc] = useState(plain(agreed(src, subtotal), 100)), [pid, setPid] = useState(src?.party?._id ?? ''), [due, setDue] = useState(isoDay(quote ? 15 : 3)), [tva, setTva] = useState(src?.withTva ?? false), [note, setNote] = useState(src?.note ?? ''), [adv, setAdv] = useState(''), [account, setAccount] = useState('cash'), [add, setAdd] = useState(false);
  const [submit, busy] = useSubmit(), discount = cents(disc), total = subtotal - (discount ?? 0), net = tva ? total + Math.round(total / 5) : total, advance = cents(adv);
  const problem = discount === null || total < 0 ? 'التخفيض غير صحيح' : advance === null || advance > net ? 'التسبيق غير صحيح' : overLimit(admin, shop, src, discount, subtotal) ? `أقصى تخفيض مسموح لك هو ${shop.maxDiscount}%` : !quote && !pid ? 'اختر الزبون لتسجيل الطلبية' : '';
  const go = async (e) => {
    e.preventDefault();
    const r = await submit('/promises', { type: mode, from: src?._id, lines: lines.map((l) => ({ productId: l.p._id, unit: l.unit, qty: l.q, price: l.pr })), discount, partyId: pid || undefined, due, withTva: tva, note, ...(advance > 0 && { advance, account }) }, { ok: quote ? 'تم تسجيل الدوفي' : 'تم تسجيل الطلبية' });
    if (r) location.hash = `#/doc/${r._id}`;
  };
  return <><Modal title={MODES[mode].title} onClose={onClose}><form onSubmit={go}>
    <div className="total"><span>{tva ? 'المجموع مع الضريبة' : 'المجموع'}</span><Money v={net} /></div>
    <Field icon="user" label="الزبون" hint={quote ? 'اختياري' : undefined}><div className="row"><Select value={pid} onChange={setPid} options={[['', quote ? 'زبون عابر' : 'اختر…'], ...(parties.data ?? []).filter((p) => p.active).map((p) => [p._id, p.name])]} /><button type="button" onClick={() => setAdd(true)}><Icon n="plus" />جديد</button></div></Field>
    <Field icon="date" label={quote ? 'صالح إلى' : 'موعد التسليم'}><input type="date" min={isoDay()} value={due} onChange={(e) => setDue(e.target.value)} /></Field>
    <Choice icon="percent" label="الضريبة TVA 20%" value={tva} onChange={setTva} options={[[false, 'بدون'], [true, 'إظهارها في الورقة']]} />
    {!quote && <Field icon="coin" label="التسبيق (درهم)" hint="اختياري"><NumInput value={adv} onChange={setAdv} /></Field>}
    {advance > 0 && <Field icon="cash" label="طريقة الأداء"><Account value={account} onChange={setAccount} /></Field>}
    {advance > 0 && advance <= net && <div className="total due"><span>الباقي عند التسليم</span><Money v={net - advance} /></div>}
    <More title="تخفيض أو ملاحظة" open={!!(disc || note)}><Field icon="tag" label="التخفيض (درهم)"><NumInput value={disc} onChange={setDisc} /></Field><Field icon="edit" label="ملاحظة"><input value={note} onChange={(e) => setNote(e.target.value)} /></Field></More>
    {problem && <p className="error">{problem}</p>}
    <button className="primary big" disabled={busy || !!problem}>{busy ? 'جارٍ التسجيل…' : 'حفظ'}</button>
  </form></Modal>{add && <PartyForm kind="customer" onClose={() => setAdd(false)} onSaved={async (id) => { await parties.reload(); setPid(id); setAdd(false); }} />}</>;
}

function Pay({ lines, subtotal, parties, shop, admin, done, src, onClose, invoice }) {
  const [inv, setInv] = useState(!!invoice), [way, setWay] = useState('full'), [given, setGiven] = useState(''), [disc, setDisc] = useState(plain(agreed(src, subtotal), 100)), [pid, setPid] = useState(src?.party?._id ?? ''), [account, setAccount] = useState('cash'), [note, setNote] = useState(''), [add, setAdd] = useState(false);
  const [submit, busy] = useSubmit();
  const discount = cents(disc), full = subtotal - (discount ?? 0);
  // التسبيق مؤدى من قبل، فلا يُطلب الآن إلا الباقي
  const advance = Math.max(0, Math.min((src?.advance ?? 0) - (src?.advanceUsed ?? 0), full)), withInv = admin && inv && !advance;
  // مع الفاتورة يُطلب المبلغ مع الضريبة 20%
  const tva = withInv ? Math.round(full / 5) : 0, total = full - advance + tva;
  const g = cents(given);
  const paid = way === 'full' ? total : way === 'none' ? 0 : g;
  const party = parties.data?.find((p) => p._id === pid);
  const due = total - (paid ?? 0);
  const change = way === 'full' && g > total ? g - total : 0;
  const problem = discount === null || total < 0 ? 'التخفيض غير صحيح'
    : overLimit(admin, shop, src, discount, subtotal) ? `أقصى تخفيض مسموح لك هو ${shop.maxDiscount}%`
    : paid === null || paid > total ? 'المبلغ المؤدى غير صحيح'
    : way === 'part' && !paid ? 'أدخل المبلغ المؤدى'
    : withInv && !party ? 'اختر الزبون لإصدار الفاتورة'
    : due > 0 && !party ? 'اختر الزبون لتسجيل الكريدي'
    : due > 0 && party.creditLimit && party.balance + advance + due > party.creditLimit ? `يتجاوز سقف الكريدي للزبون (${money(party.creditLimit)} درهم)` : '';
  const go = async (e) => {
    e.preventDefault();
    // الأداء يذهب أولًا إلى البون، والباقي إلى الضريبة في الفاتورة
    const blPaid = Math.min(paid, total - tva), invoice = withInv ? { invoice: true, tvaPaid: paid - blPaid } : {};
    const r = await submit('/sales', { from: src?._id, lines: lines.map((l) => ({ productId: l.p._id, unit: l.unit, qty: l.q, price: l.pr })), discount, paid: withInv ? blPaid : paid, advance, account, partyId: pid || undefined, note, ...invoice }, { ok: withInv ? 'تم تسجيل البيع والفاتورة' : 'تم تسجيل البيع' });
    if (r) { done(); location.hash = `#/doc/${r._id}`; }
  };
  return <><Modal title="الأداء" onClose={onClose}><form onSubmit={go}>
    {advance > 0 && <div className="total change"><span>التسبيق المؤدى من قبل</span><Money v={advance} /></div>}
    {admin && !advance && <label className="check inv-check"><input type="checkbox" checked={inv} onChange={(e) => setInv(e.target.checked)} />إصدار فاتورة مباشرة (مع الضريبة 20%)</label>}
    {withInv && <div className="total change"><span>الضريبة TVA 20%</span><Money v={tva} /></div>}
    <div className="total"><span>{withInv ? 'المبلغ الواجب مع الضريبة' : 'المبلغ الواجب'}</span><Money v={total} /></div>
    <div className="seg full" role="group" aria-label="نوع الأداء">{[['full', 'أداء كامل'], ['part', 'أداء جزئي'], ['none', 'كريدي']].map(([k, t]) => <button type="button" key={k} aria-pressed={way === k} onClick={() => { setWay(k); setGiven(''); }}>{t}</button>)}</div>
    <Field icon="user" label={`الزبون${way === 'full' && !withInv ? ' (اختياري)' : ''}`}><div className="row"><Select value={pid} onChange={setPid} options={[['', way === 'full' && !withInv ? 'زبون عابر' : 'اختر…'], ...(parties.data ?? []).filter((p) => p.active).map((p) => [p._id, p.balance > 0 ? `${p.name} — عليه ${money(p.balance)}` : p.name])]} /><button type="button" onClick={() => setAdd(true)}><Icon n="plus" />جديد</button></div></Field>
    {way === 'part' && <Field icon="coin" label="المبلغ المؤدى الآن (درهم)"><NumInput value={given} onChange={setGiven} autoFocus /></Field>}
    {way === 'full' && account === 'cash' && <Field icon="coin" label="المبلغ المستلم (اختياري، لحساب الباقي)"><NumInput value={given} onChange={setGiven} /></Field>}
    {change > 0 && <div className="total change"><span>الباقي للزبون</span><Money v={change} /></div>}
    {due > 0 && <div className="total due"><span>يُضاف إلى دين الزبون</span><Money v={due} /></div>}
    {way !== 'none' && <Field icon="cash" label="طريقة الأداء"><Account value={account} onChange={setAccount} /></Field>}
    <More title="تخفيض أو ملاحظة" open={!!disc}><Field icon="percent" label="التخفيض (درهم)"><NumInput value={disc} onChange={setDisc} /></Field><Field icon="edit" label="ملاحظة"><input value={note} onChange={(e) => setNote(e.target.value)} /></Field></More>
    {problem && <p className="error">{problem}</p>}
    <button className="primary big" disabled={busy || !!problem}>{busy ? 'جارٍ التسجيل…' : withInv ? 'تأكيد البيع والفاتورة' : 'تأكيد البيع'}</button>
  </form></Modal>{add && <PartyForm kind="customer" onClose={() => setAdd(false)} onSaved={async (id) => { await parties.reload(); setPid(id); setAdd(false); }} />}</>;
}
