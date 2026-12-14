import { useEffect, useRef, useState } from 'react';
import { useApp, useLoad, useSubmit, Money, Icon, Field, NumInput, Select, Account, Page, State, cents, milli, plain, lineTotal, money, More, findProducts, unitsOf } from './lib.jsx';
import { PartyForm, ProductForm } from './pages.jsx';

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Casablanca', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

// المسودة تبقى إذا أعاد الهاتف تحميل الصفحة قبل التسجيل
const DRAFT = 'purchase-draft';
const readDraft = () => { try { return JSON.parse(sessionStorage.getItem(DRAFT)) ?? {}; } catch { return {}; } };
const keepDraft = (d) => { try { if (d) sessionStorage.setItem(DRAFT, JSON.stringify(d)); else sessionStorage.removeItem(DRAFT); } catch { /* التخزين معطل */ } };

// فاتورة شراء واحدة توزع السلعة على المدن: لكل منتج كمية في كل مدينة.
export function Purchase() {
  const { branch, branches } = useApp(), cities = Object.entries(branches);
  const products = useLoad('/products'), parties = useLoad('/parties?kind=supplier');
  const empty = { partyId: '', ref: '', date: today(), disc: '', way: 'full', part: '', account: 'cash', from: branch, note: '' }, [draft] = useState(readDraft);
  const [f, set] = useState({ ...empty, ...draft.f }), up = (k) => (v) => set((o) => ({ ...o, [k]: v?.target ? v.target.value : v }));
  const [rows, setRows] = useState(draft.rows ?? []), [text, setText] = useState(''), [modal, setModal] = useState('');
  const [submit, busy] = useSubmit(), search = useRef(), table = useRef();

  const started = rows.length > 0 || !!f.partyId;
  useEffect(() => { keepDraft(started ? { f, rows } : null); }, [f, rows, started]);

  const all = products.data ?? [], found = text.trim() ? findProducts(all, text).slice(0, 8) : [];
  const add = (p) => {
    setText('');
    setRows((r) => (r.some((x) => x.id === p._id) ? r : [...r, { id: p._id, unit: p.baseUnit, price: p.qty ? plain(Math.round((p.value / p.qty) * 1000), 100) : '', qty: {} }]));
    // ننتقل مباشرة إلى كمية المنتج المضاف
    setTimeout(() => table.current?.querySelector(`[data-id="${p._id}"] input`)?.focus(), 50);
  };
  const enter = (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    if (found[0]) add(found[0]);
  };
  const edit = (id, o) => setRows((r) => r.map((x) => (x.id === id ? { ...x, ...o } : x)));
  const lines = rows.flatMap((r) => {
    const p = all.find((x) => x._id === r.id);
    if (!p) return [];
    const u = unitsOf(p).find((x) => x.name === r.unit) ?? unitsOf(p)[0], price = cents(r.price), qty = cities.map(([k]) => [k, milli(r.qty[k])]);
    const bad = qty.some(([, q]) => q === null), sum = qty.reduce((s, [, q]) => s + (q || 0), 0);
    return [{ ...r, p, u, pr: price, qs: qty, ok: !bad && sum > 0 && price > 0, total: qty.reduce((s, [, q]) => s + lineTotal(q || 0, price || 0), 0) }];
  });
  const subtotal = lines.reduce((s, l) => s + l.total, 0), discount = cents(f.disc), total = subtotal - (discount ?? 0);
  const paid = f.way === 'full' ? total : f.way === 'none' ? 0 : cents(f.part);
  const problem = !f.partyId ? 'اختر المورد' : !lines.length ? 'أضف منتجًا واحدًا على الأقل'
    : lines.some((l) => !l.ok) ? `أكمل الثمن والكمية: ${lines.find((l) => !l.ok).p.name}`
    : discount === null || total < 0 ? 'التخفيض غير صحيح'
    : paid === null || paid > total || (f.way === 'part' && !paid) ? 'المبلغ المؤدى غير صحيح'
    : paid > 0 && !f.from ? 'اختر المدينة التي خرج منها المال' : '';
  const go = async (e) => {
    e.preventDefault();
    const out = lines.flatMap((l) => l.qs.filter(([, q]) => q > 0).map(([city, qty]) => ({ productId: l.p._id, unit: l.u.name, qty, price: l.pr, branch: city })));
    const r = await submit('/purchases', { partyId: f.partyId, supplierRef: f.ref, supplierDate: f.date, lines: out, discount, paid, account: f.account, branch: f.from || out[0].branch, note: f.note }, { ok: 'تم تسجيل الشراء ودخلت السلعة إلى المخزون' });
    if (r) { keepDraft(null); location.hash = `#/doc/${r._id}`; }
  };

  return <Page title="فاتورة شراء" sub="السلعة التي دخلت من المورد، موزعة على المدن" actions={<>{started && <button onClick={() => { set(empty); setRows([]); }}>مسح الكل</button>}<a className="btn" href="#/purchases">كل المشتريات</a></>}>
    <State q={products}><form className="purchase" onSubmit={go}><div className="stage">
      <section className="card"><h2><i>1</i>معلومات الفاتورة</h2><div className="column">
        <Field icon="truck" label="المورد"><div className="row"><Select value={f.partyId} onChange={up('partyId')} options={[['', 'اختر المورد…'], ...(parties.data ?? []).filter((p) => p.active).map((p) => [p._id, p.balance > 0 ? `${p.name} (له ${money(p.balance)})` : p.name])]} /><button type="button" onClick={() => setModal('party')}><Icon n="plus" />جديد</button></div></Field>
        <Field icon="id" label="رقم فاتورة المورد"><input value={f.ref} onChange={up('ref')} placeholder="المكتوب على الورقة" /></Field>
        <Field icon="date" label="تاريخ الفاتورة"><input type="date" max={today()} value={f.date} onChange={up('date')} /></Field>
      </div></section>

      <section className="card"><h2><i>2</i>السلعة</h2>
        <div className="row finder"><div><input ref={search} type="search" className="search" placeholder="ابحث عن منتج بالاسم أو المرجع أو الصنف" aria-label="إضافة منتج" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={enter} autoComplete="off" />
          {text.trim() && <ul className="found">{found.map((p) => <li key={p._id}><button type="button" onClick={() => add(p)}><b><bdi>{p.name}</bdi></b><small className="muted">{rows.some((r) => r.id === p._id) ? 'مضاف' : p.ref || p.category}</small></button></li>)}{!found.length && <li className="muted">لا يوجد منتج بهذا الاسم. أضفه بزر «منتج جديد».</li>}</ul>}</div>
          <button type="button" onClick={() => setModal('product')}><Icon n="plus" />منتج جديد</button></div>
        {lines.length ? <div className="lines" ref={table}>
          <div className="line titles" aria-hidden="true"><span>المنتج</span>{cities.map(([k, t]) => <span key={k}>{t}</span>)}<span>الوحدة</span><span>ثمن الشراء</span><span>المجموع</span><span /></div>
          {lines.map((l) => { const margin = l.u.price > 0 && l.pr > 0 ? Math.round(((l.u.price - l.pr) / l.u.price) * 100) : null; return <div className="line" key={l.id} data-id={l.id}>
            <div className="what"><b><bdi>{l.p.name}</bdi></b><small className={margin !== null && margin <= 0 ? 'neg' : 'muted'}>البيع: {money(l.u.price)}{margin !== null && (margin > 0 ? ` · الهامش ${margin}%` : ' · الشراء أغلى من البيع أو يساويه')}</small></div>
            {cities.map(([k, t]) => <label key={k} className="q"><small>{t}</small><NumInput aria-label={`كمية ${t}: ${l.p.name}`} placeholder="0" value={l.qty[k] ?? ''} onChange={(v) => edit(l.id, { qty: { ...l.qty, [k]: v } })} aria-invalid={milli(l.qty[k]) === null} /></label>)}
            <label className="u"><small>الوحدة</small>{l.p.units.length ? <Select aria-label="الوحدة" value={l.u.name} onChange={(v) => edit(l.id, { unit: v, price: plain(Math.round(((l.pr || 0) * unitsOf(l.p).find((x) => x.name === v).factor) / l.u.factor), 100) })} options={unitsOf(l.p).map((x) => x.name)} /> : <span>{l.u.name}</span>}</label>
            <label className="pr"><small>ثمن الشراء</small><NumInput aria-label={`ثمن شراء ${l.p.name}`} placeholder="0" value={l.price} onChange={(v) => edit(l.id, { price: v })} aria-invalid={l.pr === null} /></label>
            <strong className="t"><Money v={l.total} cur={false} /></strong>
            <button type="button" className="icon x" aria-label={`إزالة ${l.p.name}`} onClick={() => setRows(rows.filter((r) => r.id !== l.id))}><Icon n="x" /></button>
          </div>; })}</div> : <p className="state">ابحث عن المنتج لإضافته، ثم اكتب الكمية التي دخلت إلى كل مدينة.</p>}
      </section>

      </div><div className="stage side"><section className="card"><div className="pay"><h2><i>3</i>الأداء</h2>
        <div className="seg full" role="group" aria-label="نوع الأداء">{[['full', 'مؤدى كاملًا'], ['part', 'أداء جزئي'], ['none', 'كريدي']].map(([k, t]) => <button type="button" key={k} aria-pressed={f.way === k} onClick={() => up('way')(k)}>{t}</button>)}</div>
        {f.way !== 'none' && <>{f.way === 'part' && <Field icon="coin" label="المبلغ المؤدى (درهم)"><NumInput value={f.part} onChange={up('part')} /></Field>}<Field icon="pin" label="خرج المال من"><Select value={f.from} onChange={up('from')} options={[['', 'اختر المدينة…'], ...cities]} /></Field><Field icon="cash" label="طريقة الأداء"><Account value={f.account} onChange={up('account')} /></Field></>}
        <More title="تخفيض أو ملاحظة" open={f.disc || f.note}><Field icon="percent" label="التخفيض (درهم)"><NumInput value={f.disc} onChange={up('disc')} placeholder="0" /></Field><Field icon="edit" label="ملاحظة"><input value={f.note} onChange={up('note')} /></Field></More></div>
        </section><section className="card"><div className="result"><dl>{discount > 0 && <><dt>قبل التخفيض</dt><dd><Money v={subtotal} /></dd></>}<dt className="grand">المجموع</dt><dd className="grand"><Money v={total} /></dd><dt>المؤدى</dt><dd><Money v={paid} /></dd><dt>يبقى للمورد</dt><dd><Money v={Math.max(0, total - (paid ?? 0))} /></dd></dl>
          {problem && <p className="muted">{problem}</p>}<button className="primary big" disabled={busy || !!problem}>{busy ? 'جارٍ التسجيل…' : 'تسجيل الشراء'}</button></div>
      </section></div>
    </form></State>
    {modal === 'party' && <PartyForm kind="supplier" onClose={() => setModal('')} onSaved={async (id) => { await parties.reload(); up('partyId')(id); setModal(''); }} />}
    {modal === 'product' && <ProductForm bare name={text.trim()} onClose={async (id) => { setModal(''); if (id) { await products.reload(); add({ _id: id }); } }} />}
  </Page>;
}
