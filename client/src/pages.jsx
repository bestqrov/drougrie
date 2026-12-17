import { Fragment, useEffect, useState } from 'react';
import { api, useApp, useLoad, useSubmit, Money, Qty, Icon, Modal, Field, NumInput, Select, Account, Choice, City, CityGate, Page, State, Period, range, cents, milli, plain, date, dateTime, money, More, TYPE, UNITS, CATEGORIES } from './lib.jsx';
import { tr } from './i18n/lang.js';
import { print } from './docs.jsx';
import { canPickFolder, forgetFolder, getFolder, isStale, pickFolder, saveBackup } from './backup.js';
import { Donut, Gauge, Ring, Trend, ratio, series } from './charts.jsx';

// ---------- لوحة القيادة: إحصائيات المحل كله ----------
export function Home({ children }) {
  const [per, setPer] = useState({ kind: 'month' });
  const q = useLoad(`/report?${range(per.kind, per.from, per.to)}`), r = q.data;
  // يوم واحد لا يكفي لرسم بياني، فنعرض معه آخر 14 يومًا.
  const oneDay = ['today', 'yesterday'].includes(per.kind);
  const [recent] = useState(() => { const d = new Date(); return new URLSearchParams({ from: new Date(d.getFullYear(), d.getMonth(), d.getDate() - 13).toISOString() }).toString(); });
  const trend = useLoad(oneDay ? `/report?${recent}` : null);
  const span = new URLSearchParams(oneDay ? recent : range(per.kind, per.from, per.to)), src = oneDay ? trend.data : r;
  const rows = src && series(src.days, span.get('from'), span.get('to'));
  return <Page title="لوحة القيادة" sub="المبيعات والأرباح والمصاريف ووضعية المحل" actions={<Period value={per} onChange={setPer} />}>{children}<State q={q}>{r && <Report r={r} rows={rows} title={oneDay ? 'آخر 14 يومًا' : 'الفترة المختارة'} />}</State></Page>;
}
function Report({ r, rows, title }) {
  const { branches } = useApp();
  const t = r.totals, gross = t.sales - t.cost, net = gross - t.expense + t.other;
  return <>
    <div className="trio">
      <div className="card"><h2>المبيعات</h2><Money v={t.sales} /><p>{t.count} بون، نقدًا وبالكريدي، بعد خصم المرتجعات</p></div>
      <div className="card"><h2>ربح السلع</h2><Money v={gross} /><p>المبيعات ناقص تكلفة السلع المباعة</p></div>
      <div className="card"><h2>السيولة الآن</h2><Money v={r.cash + r.bank} /><p>الصندوق <Money v={r.cash} cur={false} /> + البنك <Money v={r.bank} cur={false} /></p></div>
    </div>
    {r.branches.length > 1 && <section className="card table compare"><h2>مقارنة المدن</h2><table><thead><tr><th>المدينة</th><th className="end">المبيعات</th><th className="end">ربح السلع</th><th className="end">المصاريف</th><th className="end">الصندوق الآن</th><th className="end">البنك الآن</th><th className="end">قيمة المخزون</th></tr></thead><tbody>{r.branches.map((b) => <tr key={b._id}><td><b>{branches[b._id]}</b></td><td className="end"><Money v={b.sales} cur={false} /></td><td className="end"><Money v={b.sales - b.cost} cur={false} /></td><td className="end"><Money v={b.expense} cur={false} /></td><td className="end"><Money v={b.cash} cur={false} /></td><td className="end"><Money v={b.bank} cur={false} /></td><td className="end"><Money v={b.stockValue} cur={false} /></td></tr>)}</tbody></table></section>}
    <div className="board">
      {rows?.length ? <Trend rows={rows} title={title} /> : <div className="card state">لا توجد بيانات للرسم</div>}
      <Gauge title="هامش الربح" sub="ربح السلع من المبيعات" value={ratio(gross, t.sales)} />
    </div>
    <div className="rings">
      <Donut title="توزيع المصاريف" rows={r.cats} empty="لا توجد مصاريف في هذه الفترة" />
      <Ring title="المصاريف من الربح" value={ratio(t.expense, gross)} color="#d5524f"><Money v={t.expense} /> من أصل <Money v={gross} /></Ring>
      <Ring title="تحصيل الكريدي من الدخل" value={ratio(r.flows.collected, r.flows.in)} color="#17a56b"><Money v={r.flows.collected} /> من أصل <Money v={r.flows.in} /></Ring>
      <Ring title="الصندوق من السيولة" value={ratio(r.cash, r.cash + r.bank)} color="#d99a1c"><Money v={r.cash} /> من أصل <Money v={r.cash + r.bank} /></Ring>
    </div>
    <div className="cols">
      <section className="card"><h2>النتيجة المالية للفترة</h2><dl>
        <dt>المبيعات</dt><dd><Money v={t.sales} /></dd><dt>تكلفة السلع المباعة</dt><dd><Money v={-t.cost} /></dd><dt>المصاريف</dt><dd><Money v={-t.expense} /></dd><dt>فروق الجرد والصندوق</dt><dd><Money v={t.other} /></dd><dt className="strong">النتيجة الصافية التقديرية</dt><dd className="strong"><Money v={net} sign /></dd></dl></section>
      <section className="card"><h2>حركة النقود في الفترة</h2><dl><dt>دخل</dt><dd><Money v={r.flows.in} /></dd><dt>منه تحصيل الكريدي</dt><dd><Money v={r.flows.collected} /></dd><dt>خرج</dt><dd><Money v={r.flows.out} /></dd><dt>الضريبة TVA في فواتير الفترة</dt><dd><Money v={t.tva} /></dd></dl><p className="muted">هذه الضريبة ليست ربحًا، لذلك لا تدخل في النتيجة.</p></section>
      <section className="card"><h2>الوضعية الآن</h2><dl><dt>ديون على الزبائن ({r.receivable.count})</dt><dd><Money v={r.receivable.amount} /></dd><dt>ديون للموردين، كل المدن ({r.payable.count})</dt><dd><Money v={r.payable.amount} /></dd><dt>قيمة المخزون بالتكلفة</dt><dd><Money v={r.stockValue} /></dd></dl><p className="muted"><a href="#/inventory">جرد السنة بالتفصيل</a></p></section>
      <section className="card"><h2>منتجات يجب شراؤها</h2>{r.low.length ? <dl className="scroll">{r.low.map((p) => <div key={p.branch + p._id}><dt>{p.name} <City d={p} /></dt><dd className={p.qty <= 0 ? 'neg' : ''}><Qty v={p.qty} unit={p.baseUnit} /></dd></div>)}</dl> : <p className="muted">لا يوجد منتج تحت حد التنبيه</p>}</section>
      <section className="card"><h2>الأكثر مبيعًا</h2>{r.top.length ? <dl>{r.top.map((p) => <div key={p._id}><dt>{p.name} <small className="muted"><Qty v={p.qty} unit={p.unit} /></small></dt><dd><Money v={p.sales} /></dd></div>)}</dl> : <p className="muted">لا توجد مبيعات في هذه الفترة</p>}</section>
      <section className="card"><h2>المصاريف حسب التصنيف</h2>{r.cats.length ? <dl>{r.cats.map((c) => <div key={c._id}><dt>{c._id}</dt><dd><Money v={c.amount} /></dd></div>)}</dl> : <p className="muted">لا توجد مصاريف في هذه الفترة</p>}</section>
    </div>
    {rows?.length > 0 && <section className="card table"><h2>تفاصيل الرسم: {title}</h2><table><thead><tr><th>التاريخ</th><th className="end">المبيعات</th><th className="end">ربح السلع</th><th className="end">المصاريف</th></tr></thead><tbody>{[...rows].reverse().map((d) => <tr key={d.id}><td><bdi dir="ltr">{d.label}</bdi></td><td className="end"><Money v={d.sales} cur={false} /></td><td className="end"><Money v={d.profit} cur={false} /></td><td className="end"><Money v={d.expense} cur={false} /></td></tr>)}</tbody></table></section>}
  </>;
}

// ---------- المنتجات ----------
// كل صنف بلون ثابت، حتى يُعرف من أول نظرة
const HUES = ['#2563eb', '#0e8a8a', '#7048c8', '#c46d06', '#0b8a57', '#c2410c', '#be185d', '#4d7c0f'];
const hueOf = (c, all) => HUES[Math.max(0, all.indexOf(c)) % HUES.length];
export function Products() {
  const { admin, branch, branches } = useApp();
  const q = useLoad('/products');
  const [text, setText] = useState(''), [show, setShow] = useState('active'), [cat, setCat] = useState(''), [modal, setModal] = useState(null);
  const all = q.data ?? [], NONE = tr('بدون صنف'), catOf = (p) => p.category || NONE;
  const cats = [...new Set(all.filter((p) => p.active).map(catOf))].sort((a, b) => (a === NONE) - (b === NONE) || a.localeCompare(b, 'ar'));
  const needle = text.trim().toLowerCase();
  const rows = all.filter((p) => (show === 'off' ? !p.active : p.active && (show !== 'low' || p.low)) && (!cat || catOf(p) === cat) && `${p.name} ${p.ref ?? ''} ${p.category} ${tr(p.category)}`.toLowerCase().includes(needle));
  const groups = Object.entries(rows.reduce((o, p) => { (o[catOf(p)] ??= []).push(p); return o; }, {})).sort(([a], [b]) => (a === NONE) - (b === NONE) || a.localeCompare(b, 'ar'));
  const active = all.filter((p) => p.active), low = active.filter((p) => p.low).length, value = active.reduce((s, p) => s + (p.value ?? 0), 0);
  const close = (saved) => { setModal(null); if (saved) q.reload(); };
  return <Page title="المنتجات" sub="الأثمنة والكميات المتوفرة والجرد، مرتبة حسب الصنف" actions={admin && <><button disabled={!all.length} onClick={() => setModal({ k: 'move' })}><Icon n="truck" />نقل بين المدن</button><button className="primary" onClick={() => setModal({ k: 'edit' })}><Icon n="plus" />منتج جديد</button></>}>
    {all.length > 0 && <div className="p-stats">
      <div><Icon n="grid" /><span>المنتجات</span><b>{active.length}</b></div>
      <div><Icon n="tag" /><span>الأصناف</span><b>{cats.length}</b></div>
      <button type="button" className={low ? 'bad' : ''} aria-pressed={show === 'low'} onClick={() => setShow(show === 'low' ? 'active' : 'low')}><Icon n="bell" /><span>مخزون منخفض</span><b>{low}</b></button>
      {admin && <div><Icon n="coin" /><span>قيمة المخزون</span><b><Money v={value} cur={false} /></b></div>}
    </div>}
    <div className="filters"><input type="search" placeholder="الاسم أو المرجع أو الصنف" aria-label="بحث" value={text} onChange={(e) => setText(e.target.value)} /><div className="seg">{[['active', 'الكل'], ['low', 'مخزون منخفض'], ['off', 'معطلة']].map(([k, t]) => <button key={k} aria-pressed={show === k} onClick={() => setShow(k)}>{t}</button>)}</div></div>
    {cats.length > 1 && <div className="cat-chips" role="group" aria-label="الصنف"><button aria-pressed={!cat} onClick={() => setCat('')}>كل الأصناف</button>{cats.map((c) => <button key={c} aria-pressed={cat === c} style={{ '--h': hueOf(c, cats) }} onClick={() => setCat(cat === c ? '' : c)}><i />{c}<small>{active.filter((p) => catOf(p) === c).length}</small></button>)}</div>}
    <State q={q} empty={!rows.length && (all.length ? 'لا توجد نتائج' : 'لا توجد منتجات بعد. ابدأ بإضافة أول منتج.')}>
      {groups.map(([c, list]) => <section key={c} className="p-group" style={{ '--h': hueOf(c, cats) }}>
        <header><i><Icon n="tag" /></i><h2>{c}</h2><span className="count">{list.length} منتج</span>{list.some((p) => p.low) && <span className="tag red">{list.filter((p) => p.low).length} منخفض</span>}{admin && <span className="sum">قيمة المخزون: <b><Money v={list.reduce((s, p) => s + (p.value ?? 0), 0)} /></b></span>}</header>
        <div className={`p-rows ${admin ? 'adm' : ''}`}>
          <div className="p-head"><span>المنتج</span><span>المتوفر</span><span className="end">ثمن البيع</span>{admin && <><span className="end">متوسط التكلفة</span><span /></>}</div>
          {list.slice(0, 300).map((p) => { const out = p.qty <= 0, warn = p.low && (branch || p.qty <= p.minStock); return <div key={p._id} className="p-row">
            <div className="p-name"><b><bdi>{p.name}</bdi></b>{p.ref && <code dir="ltr">{p.ref}</code>}</div>
            <div className="p-qty"><span className={`qty ${out ? 'out' : warn ? 'low' : 'ok'}`}><Qty v={p.qty} unit={p.baseUnit} /></span>{!branch && <span className="cities">{Object.entries(p.byBranch ?? {}).map(([k, v]) => <small key={k} className={v <= p.minStock ? 'neg' : ''}>{branches[k]} <b><Qty v={v} /></b></small>)}</span>}</div>
            <div className="p-price end"><b><Money v={p.price} cur={false} /></b>{p.units.map((u) => <small key={u.name} className="block muted">{u.name}: {money(u.price)}</small>)}</div>
            {admin && <><div className="p-cost end muted">{p.qty ? <Money v={Math.round((p.value / p.qty) * 1000)} cur={false} /> : '—'}</div>
              <div className="p-acts"><button onClick={() => setModal({ k: 'edit', p })} title={tr('تعديل')}><Icon n="edit" /><span>تعديل</span></button><button onClick={() => setModal({ k: 'count', p })} title={tr('جرد')}><Icon n="ruler" /><span>جرد</span></button><button onClick={() => setModal({ k: 'moves', p })} title={tr('الحركات')}><Icon n="list" /><span>الحركات</span></button></div></>}
          </div>; })}
        </div>
      </section>)}
      {rows.length > 300 && <p className="muted">تظهر أول 300 نتيجة في كل صنف. استعمل البحث.</p>}
    </State>
    {modal?.k === 'edit' && <ProductForm p={modal.p} onClose={close} />}{modal?.k === 'move' && <MoveStock products={q.data} onClose={close} />}{modal?.k === 'count' && <Count p={modal.p} onClose={close} />}{modal?.k === 'moves' && <Moves p={modal.p} onClose={close} />}
  </Page>;
}
function MoveStock({ products, onClose }) {
  const { branch, branches } = useApp(), ids = Object.keys(branches);
  const [from, setFrom] = useState(branch || ids[0]), [to, setTo] = useState(ids.find((b) => b !== (branch || ids[0]))), [rows, setRows] = useState([{ id: '', qty: '' }]), [note, setNote] = useState(''), [submit, busy] = useSubmit();
  const have = products.filter((p) => p.active && p.byBranch[from] > 0), names = Object.entries(branches);
  const pickFrom = (b) => { setFrom(b); if (to === b) setTo(ids.find((x) => x !== b)); setRows([{ id: '', qty: '' }]); };
  const lines = rows.map((r) => { const p = have.find((x) => x._id === r.id), qty = milli(r.qty); return { p, qty, ok: p && qty > 0 && qty <= p.byBranch[from] }; });
  const edit = (i, o) => setRows(rows.map((r, j) => (j === i ? { ...r, ...o } : r)));
  return <Modal title="نقل سلعة بين المدن" onClose={() => onClose()}><form onSubmit={async (e) => { e.preventDefault(); if (await submit('/stock/transfer', { from, to, note, lines: lines.map(({ p, qty }) => ({ productId: p._id, unit: p.baseUnit, qty })) }, { ok: 'تم نقل السلعة' })) onClose(true); }}>
    <div className="two"><Field icon="pin" label="من"><Select value={from} onChange={pickFrom} options={names} /></Field><Field icon="pin" label="إلى"><Select value={to} onChange={setTo} options={names.filter(([k]) => k !== from)} /></Field></div>
    {!have.length ? <p className="notice">لا توجد سلعة متوفرة في {branches[from]}</p> : <fieldset><legend>السلعة</legend>{rows.map((r, i) => <div key={i}><div className="row move"><Select aria-label="المنتج" value={r.id} onChange={(id) => edit(i, { id })} options={[['', 'اختر المنتج…'], ...have.filter((p) => p._id === r.id || !rows.some((x) => x.id === p._id)).map((p) => [p._id, p.name])]} /><NumInput aria-label="الكمية" placeholder="الكمية" value={r.qty} onChange={(qty) => edit(i, { qty })} />{rows.length > 1 && <button type="button" className="icon" aria-label="إزالة" onClick={() => setRows(rows.filter((_, j) => j !== i))}><Icon n="x" /></button>}</div>{lines[i].p && <small className={lines[i].qty > lines[i].p.byBranch[from] ? 'neg' : 'muted'}>المتوفر في {branches[from]}: <Qty v={lines[i].p.byBranch[from]} unit={lines[i].p.baseUnit} /></small>}</div>)}
      <button type="button" disabled={rows.length >= have.length} onClick={() => setRows([...rows, { id: '', qty: '' }])}><Icon n="plus" />إضافة منتج</button></fieldset>}
    <Field icon="edit" label="ملاحظة"><input value={note} onChange={(e) => setNote(e.target.value)} placeholder="السائق، رقم الإرسالية…" /></Field>
    <button className="primary big" disabled={busy || !lines.every((l) => l.ok)}>تأكيد النقل</button>
  </form></Modal>;
}
export function ProductForm({ p, onClose, bare, name }) {
  const { branch, branches } = useApp(), [city, setCity] = useState(branch);
  const [f, set] = useState({ name: p?.name ?? name ?? '', ref: p?.ref ?? '', category: p?.category ?? '', baseUnit: p?.baseUnit ?? 'حبة', price: plain(p?.price, 100), minStock: plain(p?.minStock, 1000), active: p?.active ?? true, qty: '', cost: '', units: (p?.units ?? []).map((u) => ({ name: u.name, factor: plain(u.factor, 1000), price: plain(u.price, 100) })) });
  const [submit, busy] = useSubmit(), [del, setDel] = useState(false);
  const up = (k) => (v) => set({ ...f, [k]: v?.target ? v.target.value : v }), unit = (i, o) => set({ ...f, units: f.units.map((u, j) => (j === i ? { ...u, ...o } : u)) });
  const body = { ...f, branch: city || undefined, price: cents(f.price), minStock: milli(f.minStock), qty: milli(f.qty), cost: cents(f.cost), units: f.units.map((u) => ({ name: u.name, factor: milli(u.factor), price: cents(u.price) })) };
  const gain = body.price > 0 && body.cost > 0 ? body.price - body.cost : null;
  const bad = [body.price, body.minStock, body.qty, body.cost].includes(null) || body.units.some((u) => !u.factor || u.price === null) || (!p && body.qty > 0 && !city);
  return <Modal title={p ? 'تعديل منتج' : 'منتج جديد'} onClose={() => onClose()}><form onSubmit={async (e) => { e.preventDefault(); const r = await submit(p ? `/products/${p._id}` : '/products', body, { method: p ? 'PUT' : 'POST', ok: 'تم الحفظ' }); if (r) onClose(r._id); }}>
    <Field icon="box" label="اسم المنتج"><input autoFocus required value={f.name} onChange={up('name')} placeholder="مثال: صباغة بيضاء 5 لتر" /></Field>
    <Field icon="id" label="المرجع" hint="يظهر في البون"><input dir="ltr" value={f.ref} onChange={up('ref')} placeholder="SIL NR" /></Field>
    <Field icon="grid" label="الصنف"><Select value={f.category} onChange={up('category')} options={[['', 'اختر الصنف…'], ...(p?.category && !CATEGORIES.includes(p.category) ? [p.category] : []), ...CATEGORIES]} /></Field>
    <div className="three"><Field icon="ruler" label="الوحدة الأساسية"><Select value={f.baseUnit} onChange={up('baseUnit')} options={UNITS} /></Field><Field icon="tag" label={`ثمن بيع ال${f.baseUnit} (درهم)`}><NumInput required value={f.price} onChange={up('price')} placeholder="0,00" /></Field></div>
    {!p && !bare && !branch && <Choice icon="pin" label="المدينة" hint="أين توجد هذه الكمية؟" value={city} onChange={setCity} options={Object.entries(branches)} />}
    {!p && !bare && <div className="two"><Field icon="list" label="الكمية الموجودة الآن"><NumInput value={f.qty} onChange={up('qty')} placeholder="0" /></Field><Field icon="coin" label={`تكلفة شراء ال${f.baseUnit} (درهم)`} hint="لحساب الربح"><NumInput value={f.cost} onChange={up('cost')} placeholder="0" required={body.qty > 0} /></Field></div>}
    <More open={p && (p.minStock > 0 || p.units.length > 0)}><Field icon="bell" label="نبهني عند وصول المخزون إلى" hint="في كل مدينة"><NumInput value={f.minStock} onChange={up('minStock')} placeholder="0" /></Field>
      <fieldset><legend>وحدات إضافية للبيع أو الشراء</legend>{f.units.map((u, i) => <div className="row inputs" key={i}><Select aria-label="الوحدة" value={u.name} onChange={(v) => unit(i, { name: v })} options={UNITS} /><span>=</span><NumInput aria-label="عدد الوحدات الأساسية" value={u.factor} onChange={(v) => unit(i, { factor: v })} placeholder="100" /><span>{f.baseUnit}</span><NumInput aria-label="ثمن البيع" value={u.price} onChange={(v) => unit(i, { price: v })} placeholder="ثمن البيع" /><button type="button" className="icon" aria-label="إزالة الوحدة" onClick={() => set({ ...f, units: f.units.filter((_, j) => j !== i) })}><Icon n="x" /></button></div>)}
      <button type="button" onClick={() => set({ ...f, units: [...f.units, { name: UNITS.find((u) => u !== f.baseUnit && !f.units.some((x) => x.name === u)), factor: '', price: '' }] })} disabled={f.units.length >= UNITS.length - 1}><Icon n="plus" />إضافة وحدة (مثلًا: لفة = 100 متر)</button></fieldset>
      {p && <label className="check"><input type="checkbox" checked={f.active} onChange={(e) => set({ ...f, active: e.target.checked })} />المنتج متاح للبيع</label>}
      {p && (del ? <div className="row"><span>حذف «{p.name}» نهائيًا؟</span><button type="button" className="danger" disabled={busy} onClick={async () => { if (await submit(`/products/${p._id}`, {}, { method: 'DELETE', ok: 'تم الحذف' })) onClose(true); else setDel(false); }}>نعم، احذف</button><button type="button" onClick={() => setDel(false)}>لا</button></div> : <button type="button" className="quiet" onClick={() => setDel(true)}>حذف المنتج</button>)}</More>
    {gain !== null && <p className={`gain ${gain > 0 ? "" : "loss"}`}>{gain > 0 ? 'الربح في ال' : 'انتبه، لا ربح في ال'}{f.baseUnit}: <Money v={gain} /> <bdi dir="ltr">({Math.round((gain / body.price) * 100)}%)</bdi></p>}
    <button className="primary big" disabled={busy || bad}>{!p && !bare && body.qty > 0 && !city ? 'اختر المدينة' : 'حفظ'}</button>
  </form></Modal>;
}
function Count({ p, onClose }) {
  const { branch, branches } = useApp();
  return <Modal title={`جرد: ${p.name}${branch ? ` — ${branches[branch]}` : ''}`} onClose={() => onClose()}><CityGate text="جرد أي مدينة؟"><CountForm p={{ ...p, qty: p.byBranch[branch] }} onClose={onClose} /></CityGate></Modal>;
}
function CountForm({ p, onClose }) {
  const [v, setV] = useState(''), [cost, setCost] = useState(''), [note, setNote] = useState(''), [submit, busy] = useSubmit();
  const qty = milli(v), need = p.qty === 0;
  return <form onSubmit={async (e) => { e.preventDefault(); if (await submit(`/products/${p._id}/count`, { qty, cost: cents(cost), note }, { ok: 'تم تحديث المخزون' })) onClose(true); }}>
    <div className="total"><span>المسجل في النظام</span><Qty v={p.qty} unit={p.baseUnit} /></div>
    <Field icon="list" label={`الكمية الموجودة فعليًا (${p.baseUnit})`}><NumInput autoFocus required value={v} onChange={setV} /></Field>
    {need && <Field icon="coin" label={`تكلفة ال${p.baseUnit} (درهم)`}><NumInput required value={cost} onChange={setCost} /></Field>}
    {v !== '' && qty !== null && qty !== p.qty && <p className="notice">الفرق: <Qty v={qty - p.qty} unit={p.baseUnit} /></p>}
    <Field icon="edit" label="السبب"><input value={note} onChange={(e) => setNote(e.target.value)} placeholder="تلف، ضياع، خطأ في العد…" /></Field>
    <button className="primary big" disabled={busy || v === '' || qty === null || (need && cents(cost) === null)}>تأكيد الجرد</button>
  </form>;
}
function Moves({ p, onClose }) {
  const q = useLoad(`/products/${p._id}/moves`);
  return <Modal title={`حركات: ${p.name}`} wide onClose={() => onClose()}><State q={q} empty={q.data && !q.data.length && 'لا توجد حركات'}><div className="table"><table><thead><tr><th>التاريخ</th><th>العملية</th><th className="end">الكمية</th><th className="end">الرصيد</th><th>المستخدم</th></tr></thead><tbody>{q.data?.map((m) => <tr key={m._id}><td><bdi dir="ltr">{dateTime(m.at)}</bdi></td><td>{TYPE[m.kind]} <a href={`#/doc/${m.docId}`}><bdi dir="ltr">{m.number}</bdi></a> <City d={m} /></td><td className={`end ${m.qty < 0 ? 'neg' : 'pos'}`}><Qty v={m.qty} /></td><td className="end"><Qty v={m.qtyAfter} /></td><td>{m.user.name}</td></tr>)}</tbody></table></div></State></Modal>;
}

// ---------- الزبائن والموردون ----------
export function Parties({ kind, start }) {
  const customer = kind === 'customer', q = useLoad(`/parties?kind=${kind}`);
  const [text, setText] = useState(''), [debt, setDebt] = useState(start === 'debt'), [add, setAdd] = useState(start === 'new');
  const rows = (q.data ?? []).filter((p) => (!debt || p.balance > 0) && `${p.name} ${p.phone}`.toLowerCase().includes(text.trim().toLowerCase())).sort((a, b) => b.balance - a.balance);
  const total = (q.data ?? []).reduce((s, p) => s + Math.max(0, p.balance), 0);
  return <Page title={customer ? 'الزبائن' : 'الموردون'} sub={customer ? 'حسابات الزبائن والديون المتبقية عليهم' : 'حسابات الموردين وما يجب أداؤه لهم'} actions={<button className="primary" onClick={() => setAdd(true)}><Icon n="plus" />{customer ? 'زبون جديد' : 'مورد جديد'}</button>}>
    <div className="filters"><input type="search" placeholder="الاسم أو الهاتف" aria-label="بحث" value={text} onChange={(e) => setText(e.target.value)} /><div className="seg"><button aria-pressed={!debt} onClick={() => setDebt(false)}>الكل</button><button aria-pressed={debt} onClick={() => setDebt(true)}>{customer ? 'عليهم دين' : 'لهم دين'}</button></div><span className="grow">{customer ? 'مجموع الديون على الزبائن' : 'مجموع الديون للموردين'}: <b><Money v={total} /></b></span></div>
    <State q={q} empty={!rows.length && (q.data?.length ? 'لا توجد نتائج' : customer ? 'لا يوجد زبائن بعد' : 'لا يوجد موردون بعد')}><div className="card table"><table><thead><tr><th>الاسم</th><th>الهاتف</th><th className="end">الدين المتبقي</th></tr></thead><tbody>{rows.map((p) => <tr key={p._id} className="link" onClick={() => { location.hash = `#/party/${p._id}`; }}><td><a href={`#/party/${p._id}`}>{p.name}</a> <City d={p} />{!p.active && <span className="tag red">معطل</span>}</td><td><bdi dir="ltr">{p.phone || '—'}</bdi></td><td className={`end ${p.balance > 0 ? 'neg' : ''}`}><Money v={p.balance} /></td></tr>)}</tbody></table></div></State>
    {add && <PartyForm kind={kind} onClose={() => setAdd(false)} onSaved={(id) => { location.hash = `#/party/${id}`; }} />}
  </Page>;
}
export function PartyForm({ kind, p, onClose, onSaved }) {
  const { admin } = useApp(), customer = kind === 'customer';
  const [f, set] = useState({ name: p?.name ?? '', phone: p?.phone ?? '', address: p?.address ?? '', ice: p?.ice ?? '', creditLimit: plain(p?.creditLimit, 100), opening: '', active: p?.active ?? true });
  const [submit, busy] = useSubmit(), up = (k) => (v) => set({ ...f, [k]: v?.target ? v.target.value : v });
  const creditLimit = cents(f.creditLimit), opening = cents(f.opening);
  const Gate = p || !customer ? Fragment : CityGate;
  return <Modal title={p ? 'تعديل الحساب' : customer ? 'زبون جديد' : 'مورد جديد'} onClose={onClose}><Gate><form onSubmit={async (e) => { e.preventDefault(); const r = await submit(p ? `/parties/${p._id}` : '/parties', { ...f, kind, creditLimit, opening }, { method: p ? 'PUT' : 'POST', ok: 'تم الحفظ' }); if (r) onSaved(r._id); }}>
    <Field icon="user" label="الاسم"><input autoFocus required value={f.name} onChange={up('name')} placeholder={customer ? 'اسم الزبون أو الشركة' : 'اسم المورد أو الشركة'} /></Field>
    <Field icon="phone" label="الهاتف"><input type="tel" dir="ltr" value={f.phone} onChange={up('phone')} placeholder="0612345678" /></Field>
    {admin && <div className="two">{customer && <Field icon="shield" label="سقف الكريدي (درهم)" hint="اتركه فارغًا بدون سقف"><NumInput value={f.creditLimit} onChange={up('creditLimit')} /></Field>}{!p && <Field icon="coin" label={customer ? 'دين قديم عليه (درهم)' : 'دين قديم له (درهم)'} hint="من الكناش، قبل بدء التطبيق"><NumInput value={f.opening} onChange={up('opening')} /></Field>}</div>}
    <More title="العنوان و ICE" open={p && (p.address || p.ice)}><Field icon="map" label="العنوان"><input value={f.address} onChange={up('address')} /></Field><Field icon="id" label="ICE (للشركات)"><input dir="ltr" value={f.ice} onChange={up('ice')} /></Field></More>
    {p && <label className="check"><input type="checkbox" checked={f.active} onChange={(e) => set({ ...f, active: e.target.checked })} />الحساب مفعل</label>}
    <button className="primary big" disabled={busy || creditLimit === null || opening === null}>حفظ</button>
  </form></Gate></Modal>;
}
export function PartyPage({ id }) {
  const { admin, shop, branches } = useApp(), q = useLoad(`/parties/${id}`), p = q.data?.party;
  const [modal, setModal] = useState('');
  const customer = p?.kind === 'customer', done = () => { setModal(''); q.reload(); };
  return <State q={q}>{p && <>
    <div className="head noprint"><button className="icon" onClick={() => history.back()} aria-label="رجوع"><Icon n="back" /></button><h1>{p.name}</h1><div className="actions">{p.balance > 0 && (customer || admin) && <button className="primary" onClick={() => setModal('pay')}>{customer ? 'تسجيل أداء' : 'أداء للمورد'}</button>}{customer && admin && <a className="btn" href={`#/invoice/${p._id}`}><Icon n="list" />فاتورة من البونات</a>}<button onClick={() => print('a4')}><Icon n="print" />كشف حساب</button>{admin && <button onClick={() => setModal('edit')}>تعديل</button>}</div></div>
    <h2 className="onlyprint">{shop.name} — كشف حساب {p.name} — <bdi dir="ltr">{date(new Date())}</bdi></h2>
    <div className="card balance"><div><span>{p.balance < 0 ? (customer ? 'رصيد لصالح الزبون' : 'رصيد لصالحنا') : 'الدين المتبقي'}</span><Money v={Math.abs(p.balance)} /></div><p className="muted">{[branches[p.branch], p.phone, p.address, p.creditLimit ? `سقف الكريدي ${money(p.creditLimit)} درهم` : ''].filter(Boolean).map(tr).join(' · ')}</p></div>
    {q.data.moves.length ? <div className="card table"><table><thead><tr><th>التاريخ</th><th>العملية</th><th className="end">دين</th><th className="end">أداء</th><th className="end">الرصيد</th></tr></thead><tbody>{[...q.data.moves].reverse().map((m) => <tr key={m._id}><td><bdi dir="ltr">{date(m.at)}</bdi></td><td>{TYPE[m.kind]} {m.docId && (customer && !admin && ['cancel', 'invoice'].includes(m.kind) ? <bdi dir="ltr">{m.number}</bdi> : <a href={`#/doc/${m.docId}`}><bdi dir="ltr">{m.number}</bdi></a>)}</td><td className="end">{m.amount > 0 && <Money v={m.amount} cur={false} />}</td><td className="end">{m.amount < 0 && <Money v={-m.amount} cur={false} />}</td><td className="end"><Money v={m.after} cur={false} /></td></tr>)}</tbody></table></div> : <div className="state">لا توجد عمليات بالكريدي على هذا الحساب</div>}
    {modal === 'pay' && <PayDebt p={p} onClose={() => setModal('')} onDone={done} />}{modal === 'edit' && <PartyForm p={p} kind={p.kind} onClose={() => setModal('')} onSaved={done} />}
  </>}</State>;
}
export function PayDebt({ p, onClose, onDone }) {
  const [v, setV] = useState(''), [account, setAccount] = useState('cash'), [note, setNote] = useState(''), [submit, busy] = useSubmit();
  const { branches, branch } = useApp(), amount = cents(v), over = amount > p.balance, Gate = p.kind === 'customer' ? Fragment : CityGate;
  return <Modal title={p.kind === 'customer' ? `أداء من ${p.name}` : `أداء إلى ${p.name}`} onClose={onClose}><Gate><form onSubmit={async (e) => { e.preventDefault(); if (await submit('/payments', { kind: p.kind, partyId: p._id, amount, account, note }, { ok: 'تم تسجيل الأداء' })) onDone(); }}>
    <p className="muted">{p.kind === 'customer' ? 'يدخل إلى' : 'يخرج من'} صندوق أو بنك {branches[p.branch ?? branch]}</p>
    <div className="total"><span>الدين الحالي</span><Money v={p.balance} /></div>
    <Field icon="coin" label="المبلغ (درهم)"><div className="row"><NumInput autoFocus value={v} onChange={setV} /><button type="button" onClick={() => setV(plain(p.balance, 100))}>الكل</button></div></Field>
    {amount > 0 && !over && <p className="notice">يبقى بعد الأداء: <Money v={p.balance - amount} /></p>}{over && <p className="error">المبلغ أكبر من الدين</p>}
    <Field icon="cash" label="طريقة الأداء"><Account value={account} onChange={setAccount} /></Field><Field icon="edit" label="ملاحظة"><input value={note} onChange={(e) => setNote(e.target.value)} placeholder="رقم الشيك…" /></Field>
    <button className="primary big" disabled={busy || !(amount > 0) || over}>تسجيل الأداء</button>
  </form></Gate></Modal>;
}

// ---------- الصندوق ----------
// صفحة واحدة للحسابين: الصندوق (نقدًا) والبنك (شيكات وتحويلات)
export function Cash({ account }) {
  const bank = account === 'bank', { branch, branches } = useApp(), [per, setPer] = useState({ kind: bank ? 'month' : 'today' }), [modal, setModal] = useState('');
  const q = useLoad(`/cash?account=${account}&${range(per.kind, per.from, per.to)}`), d = q.data, done = () => { setModal(''); q.reload(); };
  return <Page title={bank ? 'البنك' : 'الصندوق'} sub={bank ? 'الشيكات والتحويلات المسجلة' : 'النقود الداخلة والخارجة وإغلاق اليوم'} actions={<><button onClick={() => setModal('cash_in')}>إيداع</button><button onClick={() => setModal('cash_out')}>سحب</button><button onClick={() => setModal('transfer')}>{bank ? 'تحويل إلى الصندوق' : 'تحويل إلى البنك'}</button>{!bank && <button className="primary" onClick={() => setModal('close')} disabled={!d}>إغلاق الصندوق</button>}</>}>
    <div className="filters"><Period value={per} onChange={setPer} /></div>
    <State q={q}>{d && <>
      <div className="trio"><div className="card"><h2>الرصيد الآن{branch ? ` — ${branches[branch]}` : ' — كل المدن'}</h2><Money v={d[account]} /><p>{bank ? 'حسب ما سُجل في التطبيق' : d.lastClosing ? <>آخر إغلاق <bdi dir="ltr">{dateTime(d.lastClosing.at)}</bdi>، الفرق <Money v={d.lastClosing.diff} /></> : 'لم يُغلق بعد'}</p></div>
        <div className="card"><h2>دخل في الفترة</h2><Money v={d.in} /><p>مبيعات وتحصيلات وإيداعات</p></div><div className="card"><h2>خرج في الفترة</h2><Money v={-d.out} /><p>مشتريات ومصاريف وسحوبات</p></div></div>
      {d.moves.length ? <div className="card table stack moves"><table><thead><tr><th>التاريخ</th><th>العملية</th><th>الملاحظة</th><th className="end">المبلغ</th><th className="end">الرصيد</th></tr></thead><tbody>{d.moves.map((m) => <tr key={m._id}><td><bdi dir="ltr">{dateTime(m.at)}</bdi></td><td>{TYPE[m.kind]} <a href={`#/doc/${m.docId}`}><bdi dir="ltr">{m.number}</bdi></a> <City d={m} /></td><td className="muted">{m.note}</td><td className="end"><Money v={m.amount} sign cur={false} /></td><td className="end"><Money v={m.after} cur={false} /></td></tr>)}</tbody></table>{d.moves.length === 300 && <p className="muted">تظهر آخر 300 حركة. اختر فترة أقصر لرؤية الباقي.</p>}</div> : <div className="state">لا توجد حركات في هذه الفترة</div>}
    </>}</State>
    {modal === 'close' && <CloseCash d={d} onClose={() => setModal('')} onDone={done} />}{modal && modal !== 'close' && <CashForm type={modal} account={account} onClose={() => setModal('')} onDone={done} />}
  </Page>;
}
function CashForm({ type, account, onClose, onDone }) {
  const [v, setV] = useState(''), [note, setNote] = useState(''), [submit, busy] = useSubmit(), amount = cents(v), bank = account === 'bank';
  return <Modal title={{ cash_in: bank ? 'إيداع في البنك' : 'إيداع في الصندوق', cash_out: bank ? 'سحب من البنك' : 'سحب من الصندوق', transfer: bank ? 'تحويل من البنك إلى الصندوق' : 'تحويل من الصندوق إلى البنك' }[type]} onClose={onClose}><CityGate text="في أي مدينة؟"><form onSubmit={async (e) => { e.preventDefault(); if (await submit('/cash/move', { type, amount, account, note }, { ok: 'تم التسجيل' })) onDone(); }}>
    {type !== 'transfer' && <p className="muted">{type === 'cash_in' ? 'مال أضفته من جيبك، وليس بيعًا.' : 'مال أخذته لنفسك. مصاريف المحل تُسجل في صفحة المصاريف.'}</p>}
    <Field icon="coin" label="المبلغ (درهم)"><NumInput autoFocus value={v} onChange={setV} /></Field>
    <Field icon="edit" label="ملاحظة"><input value={note} onChange={(e) => setNote(e.target.value)} /></Field><button className="primary big" disabled={busy || !(amount > 0)}>تأكيد</button>
  </form></CityGate></Modal>;
}
function CloseCash({ d, onClose, onDone }) {
  const { branch, branches } = useApp();
  return <Modal title={`إغلاق الصندوق${branch ? ` — ${branches[branch]}` : ''}`} onClose={onClose}><CityGate text="إغلاق صندوق أي مدينة؟">{d.branch === branch ? <CloseForm cash={d.cash} onDone={onDone} /> : <div className="state">جارٍ التحميل…</div>}</CityGate></Modal>;
}
function CloseForm({ cash, onDone }) {
  const [v, setV] = useState(''), [note, setNote] = useState(''), [submit, busy] = useSubmit(), counted = cents(v), diff = counted - cash;
  return <form onSubmit={async (e) => { e.preventDefault(); if (await submit('/cash/close', { counted, note }, { ok: 'تم إغلاق الصندوق' })) onDone(); }}>
    <div className="total"><span>الرصيد النظري</span><Money v={cash} /></div><Field icon="coin" label="المبلغ الموجود فعليًا (درهم)"><NumInput autoFocus value={v} onChange={setV} /></Field>
    {v !== '' && counted !== null && <div className={`total ${diff ? 'due' : 'change'}`}><span>{diff === 0 ? 'الصندوق مضبوط' : diff < 0 ? 'ناقص' : 'زائد'}</span><Money v={Math.abs(diff)} /></div>}
    <Field icon="edit" label="ملاحظة"><input value={note} onChange={(e) => setNote(e.target.value)} /></Field><p className="muted">يُسجل الفرق ويصبح المبلغ المعدود هو رصيد الصندوق.</p><button className="primary big" disabled={busy || v === '' || counted === null}>تأكيد الإغلاق</button>
  </form>;
}

// ---------- الإعدادات ----------
export function Settings() {
  const { admin } = useApp(), [tab, setTab] = useState(admin ? 'shop' : 'me');
  // البائع يرى حسابه فقط
  const tabs = admin ? [['shop', 'المحل'], ['users', 'المستخدمون'], ['audit', 'سجل العمليات'], ['me', 'حسابي']] : [['me', 'حسابي']];
  return <Page title="الإعدادات" sub={admin ? 'معلومات المحل والمستخدمون وسجل العمليات' : 'حسابك وكلمة السر'} actions={tabs.length > 1 && <div className="seg">{tabs.map(([k, t]) => <button key={k} aria-pressed={tab === k} onClick={() => setTab(k)}>{t}</button>)}</div>}>{{ shop: <Shop />, users: <Users />, audit: <Audit />, me: <MyAccount /> }[tab]}</Page>;
}
// كل مستخدم يغير كلمة سره بنفسه
function MyAccount() {
  const { user, admin, branches } = useApp(), empty = { current: '', password: '', again: '' }, [f, set] = useState(empty), [submit, busy] = useSubmit(), same = f.password === f.again;
  const save = async (e) => { e.preventDefault(); if (same && await submit('/password', { current: f.current, password: f.password }, { ok: 'تم تغيير كلمة السر' })) set(empty); };
  const inp = (k, auto) => <input type="password" dir="ltr" required minLength={k === 'current' ? 1 : 8} autoComplete={auto} value={f[k]} onChange={(e) => set({ ...f, [k]: e.target.value })} />;
  return <div className="settings">
    <Box color="blue" icon="user" title={user.name} sub={admin ? 'مدير — كل المدن' : `بائع — ${branches[user.branch] ?? ''}`}><p className="muted">اسم المستخدم: <b dir="ltr">{user.username}</b></p></Box>
    <Box as="form" color="violet" icon="lock" title="تغيير كلمة السر" sub="بعد التغيير تُغلق جلساتك في الأجهزة الأخرى" onSubmit={save}>
      <Field icon="lock" label="كلمة السر الحالية">{inp('current', 'current-password')}</Field>
      <Field icon="lock" label="كلمة سر جديدة" hint="8 أحرف على الأقل">{inp('password', 'new-password')}</Field>
      <Field icon="lock" label="أعد كتابة كلمة السر الجديدة">{inp('again', 'new-password')}</Field>
      {!same && f.again && <p className="neg">كلمتا السر غير متطابقتين</p>}
      <button className="primary big" disabled={busy || !same}>حفظ كلمة السر</button>
    </Box>
  </div>;
}
// بطاقة إعدادات بلون وأيقونة خاصين بها
const Box = ({ color, icon, title, sub, children, as: Tag = 'section', ...p }) => <Tag className={`set-card c-${color}`} {...p}><header><span className="set-ico"><Icon n={icon} /></span><div><h2>{title}</h2>{sub && <p>{sub}</p>}</div></header><div className="set-body">{children}</div></Tag>;

// تصغير الصورة في المتصفح قبل الإرسال: الشعار لا يحتاج أكثر من 400 بكسل
const shrink = (file) => new Promise((ok, no) => {
  const img = new Image(), url = URL.createObjectURL(file);
  img.onload = () => { const k = Math.min(1, 400 / Math.max(img.width, img.height)), c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url); ok(c.toDataURL('image/webp', 0.9)); };
  img.onerror = () => { URL.revokeObjectURL(url); no(new Error('الصورة غير صالحة أو كبيرة جدًا')); };
  img.src = url;
});
function Logo() {
  const { shop, reloadMe, toast } = useApp(), [busy, setBusy] = useState(false);
  const send = async (image) => { setBusy(true); try { await api('/logo', { method: 'PUT', body: { image } }); toast(image ? 'تم تغيير الشعار' : 'تم حذف الشعار'); reloadMe(); } catch (e) { toast(e.message, true); } setBusy(false); };
  const pick = async (e) => { const file = e.target.files[0]; e.target.value = ''; if (file) try { await send(await shrink(file)); } catch (x) { toast(x.message, true); } };
  return <div className="logo-box">
    <div className="logo-prev">{shop.logo ? <img src={`/api/logo?v=${shop.logo}`} alt="الشعار" /> : <i>{shop.name.replace(/^ال/, '')[0]}</i>}</div>
    <div><b>شعار المحل</b><p className="muted">يظهر في القائمة وفي البونات والفواتير. PNG أو JPG، ويُفضل مربعًا بخلفية بيضاء أو شفافة.</p>
      <div className="row"><label className={`btn primary ${busy ? 'off' : ''}`}><Icon n="plus" />{shop.logo ? 'تغيير الشعار' : 'رفع شعار'}<input type="file" accept="image/png,image/jpeg,image/webp" hidden disabled={busy} onChange={pick} /></label>{shop.logo && <button type="button" className="danger" disabled={busy} onClick={() => send(null)}>حذف</button>}</div></div>
  </div>;
}
// النسخة الاحتياطية في حاسوب المدير: مجلد يختاره مرة واحدة، أو تحميل عادي
function Backup() {
  const { shop, reloadMe, toast } = useApp(), [dir, setDir] = useState(null), [busy, setBusy] = useState(false);
  useEffect(() => { if (canPickFolder) getFolder().then(setDir); }, []);
  const run = async (fn) => { setBusy(true); try { await fn(); } catch (e) { if (e.name !== 'AbortError') toast(e.message, true); } setBusy(false); };
  const now = () => run(async () => { const r = await saveBackup(); toast(r === 'folder' ? `تم حفظ النسخة في المجلد ${dir?.name ?? ''}` : 'تم تحميل النسخة'); reloadMe(); });
  const choose = () => run(async () => { const d = await pickFolder(); setDir(d); await saveBackup(); toast(`تم حفظ النسخة في المجلد ${d.name}`); reloadMe(); });
  const forget = () => run(async () => { await forgetFolder(); setDir(null); });
  const old = isStale(shop.lastBackup, 3);
  return <div className="drive">
    <p className={`drive-on ${old ? 'late' : ''}`}><Icon n={old ? 'bell' : 'shield'} /><span>{shop.lastBackup ? <>آخر نسخة: <bdi dir="ltr">{dateTime(shop.lastBackup)}</bdi></> : 'لم تُحفظ أي نسخة بعد.'}</span></p>
    {canPickFolder ? (dir
      ? <p className="muted">النسخ تُحفظ في المجلد <b dir="auto">{dir.name}</b> في هذا الحاسوب، تلقائيًا مرة في اليوم عند فتح التطبيق. <button type="button" className="quiet" disabled={busy} onClick={choose}>تغيير المجلد</button> <button type="button" className="quiet" disabled={busy} onClick={forget}>إيقاف</button></p>
      : <><p className="muted">اختر مجلدًا في هذا الحاسوب، والأفضل داخل Google Drive for Desktop، وستُحفظ فيه نسخة تلقائيًا مرة في اليوم عند فتح التطبيق.</p><button type="button" className="drive-btn btn" disabled={busy} onClick={choose}><Icon n="plus" />اختيار مجلد للنسخ التلقائي</button></>)
      : <p className="muted">احفظ النسخة واحتفظ بها خارج هذا الجهاز (مفتاح USB أو بريدك الإلكتروني). سيذكّرك التطبيق إذا مرت 3 أيام بدون نسخة.</p>}
    <div className="row"><button type="button" className="primary" disabled={busy} onClick={now}><Icon n="shield" />نسخة الآن</button></div>
  </div>;
}

// النسخة اليومية من الخادم إلى بريد المدير (Gmail + App password)
function MailBackup() {
  const q = useLoad('/mail-backup'), [f, set] = useState(null), [submit, busy] = useSubmit(), m = q.data;
  const edit = () => set({ user: m.user, pass: '', to: m.to.filter((t) => t !== m.user).join(', ') });
  const save = async (e) => { e.preventDefault(); if (await submit('/mail-backup', f, { method: 'PUT', ok: 'تم الحفظ' })) { set(null); q.reload(); } };
  const send = async () => { await submit('/mail-backup/send', {}, { ok: 'تم إرسال النسخة بالبريد' }); q.reload(); };
  const stop = async () => { if (confirm(tr('إيقاف إرسال النسخ بالبريد؟')) && await submit('/mail-backup', null, { method: 'DELETE', ok: 'تم الإيقاف' })) q.reload(); };
  return <div className="mail-box"><h3><Icon n="wallet" />نسخة يومية بالبريد الإلكتروني</h3><State q={q}>{m && (f
    ? <form className="drive" onSubmit={save}>
      <Field icon="user" label="بريد Gmail" hint="الذي تُرسل منه النسخ"><input type="email" dir="ltr" required autoComplete="off" value={f.user} onChange={(e) => set({ ...f, user: e.target.value })} /></Field>
      <Field icon="lock" label="كلمة سر التطبيق" hint={m.configured ? 'اتركها فارغة للإبقاء على الحالية' : '16 حرفًا من Google'}><input type="password" dir="ltr" autoComplete="new-password" required={!m.configured} value={f.pass} onChange={(e) => set({ ...f, pass: e.target.value })} /></Field>
      <Field icon="user" label="بريد إضافي" hint="اختياري، مفصول بفاصلة"><input dir="ltr" value={f.to} onChange={(e) => set({ ...f, to: e.target.value })} /></Field>
      <details className="more"><summary>كيف أحصل على كلمة سر التطبيق؟</summary><ol className="steps"><li>فعّل «التحقق بخطوتين» في حساب Google.</li><li>افتح <a href="https://myaccount.google.com/apppasswords" target="_blank" rel="noreferrer" dir="ltr">myaccount.google.com/apppasswords</a></li><li>اكتب اسمًا (مثلًا Droguerie) واضغط «Créer».</li><li>انسخ الحروف الـ16 هنا.</li></ol></details>
      <div className="row"><button className="primary" disabled={busy}>حفظ</button><button type="button" className="quiet" onClick={() => set(null)}>إلغاء</button></div></form>
    : !m.configured ? <><p className="muted">الخادم يرسل نسخة كاملة كل يوم إلى بريدك، حتى لو كان الحاسوب مطفأ.</p><button type="button" className="drive-btn btn" onClick={edit}><Icon n="plus" />إعداد البريد</button></>
    : <><p className={`drive-on ${m.error ? 'late' : ''}`}><Icon n={m.error ? 'bell' : 'shield'} /><span>تُرسل كل يوم إلى <b dir="ltr">{m.to.join(', ')}</b></span></p>
      {m.last ? <p className="muted">آخر إرسال: <bdi dir="ltr">{dateTime(m.last.at)}</bdi>{!m.last.attached && ' — الملف كبير جدًا للبريد'}</p> : <p className="muted">لم تُرسل أي نسخة بعد.</p>}
      {m.error && <p className="tag red block">فشل آخر إرسال: <bdi dir="ltr">{dateTime(m.error.at)}</bdi>. تحقق من كلمة سر التطبيق.</p>}
      <div className="row"><button type="button" className="primary" disabled={busy} onClick={send}><Icon n="shield" />إرسال الآن</button><button type="button" disabled={busy} onClick={edit}>تعديل</button><button type="button" className="quiet" disabled={busy} onClick={stop}>إيقاف</button></div></>)}</State></div>;
}

// أول مرة يفتح المدير التطبيق في Chrome على الحاسوب: نشرح له ربط مجلد Google Drive
export function DriveSetup({ onClose }) {
  const { toast, reloadMe } = useApp(), [busy, setBusy] = useState(false);
  const later = () => { try { localStorage.setItem('driveSetupLater', String(Date.now())); } catch { /* التخزين معطل */ } onClose(); };
  const choose = async () => { setBusy(true); try { const d = await pickFolder(); await saveBackup(); toast(`تم حفظ النسخة في المجلد ${d.name}`); reloadMe(); onClose(); } catch (e) { if (e.name !== 'AbortError') toast(e.message, true); } setBusy(false); };
  return <Modal title="احمِ بياناتك في Google Drive" onClose={later}><div className="drive setup">
    <p>مرة واحدة فقط: بعدها تُحفظ نسخة من كل بيانات المحل في Google Drive الخاص بك، كل يوم عند فتح التطبيق.</p>
    <ol className="steps"><li>حمّل وثبّت <a href="https://www.google.com/drive/download/" target="_blank" rel="noreferrer">Google Drive for Desktop</a> على هذا الحاسوب.</li><li>ادخل إليه بحساب Gmail الخاص بك.</li><li>اضغط «اختيار المجلد» أسفله، ثم اختر <b dir="ltr">Google Drive › My Drive</b> (أو أنشئ داخله مجلدًا باسم Droguerie).</li></ol>
    <div className="row"><button type="button" className="primary" disabled={busy} onClick={choose}><Icon n="plus" />اختيار المجلد</button><button type="button" className="quiet" onClick={later}>لاحقًا</button></div>
  </div></Modal>;
}

function Shop() {
  const { shop, reloadMe } = useApp(), [f, set] = useState({ ...shop, maxDiscount: String(shop.maxDiscount) }), [submit, busy] = useSubmit();
  const inp = (k, p) => <input value={f[k] ?? ''} onChange={(e) => set({ ...f, [k]: e.target.value })} {...p} />;
  const save = async (e) => { e.preventDefault(); if (await submit('/settings', { ...f, maxDiscount: parseInt(f.maxDiscount) || 0 }, { method: 'PUT', ok: 'تم الحفظ' })) reloadMe(); };
  return <div className="settings">
    <Box color="blue" icon="house" title="هوية المحل" sub="الاسم والشعار كما يظهران للزبائن"><Logo /><Field icon="house" label="اسم المحل">{inp('name', { required: true, form: 'shop-form' })}</Field></Box>
    <form id="shop-form" className="settings-form" onSubmit={save}>
      <Box color="teal" icon="phone" title="الاتصال" sub="يُطبع في رأس كل بون وفاتورة"><div className="two"><Field icon="phone" label="الهاتف">{inp('phone', { dir: 'ltr' })}</Field><Field icon="map" label="العنوان">{inp('address')}</Field></div><Field icon="edit" label="نص أسفل البون">{inp('footer')}</Field></Box>
      <Box color="violet" icon="id" title="المعلومات القانونية" sub="إجبارية في الفواتير"><div className="two"><Field icon="id" label="ICE">{inp('ice', { dir: 'ltr' })}</Field><Field icon="id" label="IF" hint="التعريف الضريبي">{inp('taxId', { dir: 'ltr' })}</Field><Field icon="id" label="RC" hint="السجل التجاري">{inp('rc', { dir: 'ltr' })}</Field><Field icon="id" label="Patente" hint="الضريبة المهنية">{inp('patente', { dir: 'ltr' })}</Field></div></Box>
      <Box color="amber" icon="percent" title="قواعد البيع" sub="حدود البائعين"><Field icon="percent" label="أقصى تخفيض للبائع (%)"><NumInput value={f.maxDiscount} onChange={(v) => set({ ...f, maxDiscount: v })} /></Field></Box>
      <div className="save-bar"><button className="primary big" disabled={busy}>حفظ المعلومات</button></div>
    </form>
    <Box color="green" icon="shield" title="النسخ الاحتياطي" sub="كل البيانات ما عدا كلمات السر"><Backup /><MailBackup /></Box>
  </div>;
}
function Users() {
  const q = useLoad('/users'), { toast, user, reloadMe, branches } = useApp(), [f, set] = useState(null), [busy, setBusy] = useState(false);
  const save = async (e) => { e.preventDefault(); setBusy(true); try { await api(f._id ? `/users/${f._id}` : '/users', { method: f._id ? 'PUT' : 'POST', body: f }); toast('تم الحفظ'); if (f._id === user._id) reloadMe(); set(null); q.reload(); } catch (x) { toast(x.message, true); } setBusy(false); };
  return <State q={q}><div className="card table"><div className="row"><h2>المستخدمون</h2><button className="primary" onClick={() => set({ name: '', username: '', password: '', role: 'seller', branch: '', active: true })}><Icon n="plus" />مستخدم جديد</button></div><table><thead><tr><th>الاسم</th><th>اسم المستخدم</th><th>الصلاحية</th><th>المدينة</th><th /></tr></thead><tbody>{q.data?.map((u) => <tr key={u._id}><td>{u.name} {!u.active && <span className="tag red">معطل</span>}</td><td><bdi dir="ltr">{u.username}</bdi></td><td>{u.role === 'admin' ? 'مدير' : 'بائع'}</td><td>{u.role === 'admin' ? 'كل المدن' : branches[u.branch] ?? <span className="tag red">غير محددة</span>}</td><td className="end"><button onClick={() => set({ ...u, password: '' })}>تعديل</button></td></tr>)}</tbody></table></div>
    {f && <Modal title={f._id ? 'تعديل مستخدم' : 'مستخدم جديد'} onClose={() => set(null)}><form onSubmit={save}><Field icon="user" label="الاسم"><input autoFocus required value={f.name} onChange={(e) => set({ ...f, name: e.target.value })} /></Field>{!f._id && <Field icon="id" label="اسم المستخدم"><input required dir="ltr" autoCapitalize="none" autoComplete="off" value={f.username} onChange={(e) => set({ ...f, username: e.target.value })} /></Field>}
      <Field icon="lock" label={f._id ? 'كلمة سر جديدة' : 'كلمة السر'} hint={f._id ? 'اتركها فارغة للإبقاء على الحالية' : '8 أحرف على الأقل'}><input type="password" dir="ltr" autoComplete="new-password" minLength={8} required={!f._id} value={f.password} onChange={(e) => set({ ...f, password: e.target.value })} /></Field>
      <Choice icon="shield" label="الصلاحية" hint={f.role === 'seller' ? 'لا يرى الأرباح والتكلفة' : 'يرى ويعدل كل شيء'} value={f.role} onChange={(role) => set({ ...f, role })} options={[['seller', 'بائع'], ['admin', 'مدير']]} />{f.role === 'seller' && <Choice icon="pin" label="المدينة" hint="لا يرى البائع غيرها" value={f.branch} onChange={(b) => set({ ...f, branch: b })} options={Object.entries(branches)} />}{f._id && <label className="check"><input type="checkbox" checked={f.active} onChange={(e) => set({ ...f, active: e.target.checked })} />الحساب مفعل</label>}<button className="primary big" disabled={busy || (f.role === 'seller' && !f.branch)}>حفظ</button></form></Modal>}</State>;
}
const LABEL = { name: 'الاسم', ref: 'المرجع', category: 'الصنف', baseUnit: 'الوحدة', units: 'الوحدات', price: 'الثمن', minStock: 'حد التنبيه', active: 'مفعل', phone: 'الهاتف', address: 'العنوان', ice: 'ICE', taxId: 'IF', rc: 'RC', patente: 'Patente', creditLimit: 'سقف الكريدي', footer: 'نص الفاتورة', maxDiscount: 'أقصى تخفيض', role: 'الصلاحية', branch: 'المدينة' };
const showValue = (k, v) => (['price', 'creditLimit'].includes(k) ? money(v) : k === 'minStock' ? v / 1000 : k === 'units' ? v.map((u) => `${u.name}=${u.factor / 1000} (${money(u.price)})`).map(tr).join(' / ') || 'لا شيء' : typeof v === 'boolean' ? (v ? 'نعم' : 'لا') : k === 'role' ? (v === 'admin' ? 'مدير' : 'بائع') : v || 'فارغ');
function Audit() {
  const { branches } = useApp(), show = (k, v) => (k === 'branch' ? branches[v] ?? 'كل المدن' : showValue(k, v));
  const [page, setPage] = useState(0), q = useLoad(`/audit?page=${page}`);
  const diff = (r) => (r.before && r.after ? Object.keys(r.after).filter((k) => LABEL[k] && JSON.stringify(r.before[k]) !== JSON.stringify(r.after[k])) : []);
  return <State q={q}><div className="card table"><table><thead><tr><th>التاريخ</th><th>المستخدم</th><th>العملية</th><th>التفاصيل</th></tr></thead><tbody>{q.data?.rows.map((r) => <tr key={r._id}><td><bdi dir="ltr">{dateTime(r.at)}</bdi></td><td>{r.user.name}</td><td>{r.action}</td><td>{r.label}{diff(r).map((k) => <small key={k} className="block muted">{LABEL[k]}: {show(k, r.before[k])} ← {show(k, r.after[k])}</small>)}</td></tr>)}</tbody></table></div><div className="pager">{page > 0 && <button onClick={() => setPage(page - 1)}>الأحدث</button>}{q.data?.more && <button onClick={() => setPage(page + 1)}>الأقدم</button>}</div></State>;
}
