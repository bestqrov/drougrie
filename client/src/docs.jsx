import { useEffect, useState } from 'react';
import { canInvoice, useApp, useLoad, useSubmit, Money, Qty, Icon, Modal, Field, NumInput, Select, Account, City, cityText, CityGate, Page, State, Period, range, cents, milli, money, date, dateTime, TYPE, ACCOUNT, EXPENSES, num } from './lib.jsx';

import { DeliveryNote, Invoice } from './bl.jsx';

export function Status({ d }) {
  if (d.status === 'cancelled') return <span className="tag red">ملغاة</span>;
  if (!['sale', 'purchase'].includes(d.type)) return <span className="tag">{TYPE[d.type]}</span>;
  if (d.paid >= d.total) return <span className="tag green">مؤداة</span>;
  return <span className="tag amber">{d.paid ? 'أداء جزئي' : 'كريدي'}</span>;
}

export function Docs({ title, types, add, expense }) {
  const [type, setType] = useState(types[0][0]), [per, setPer] = useState({ kind: 'month' }), [text, setText] = useState(''), [q, setQ] = useState(''), [page, setPage] = useState(0), [form, setForm] = useState(false);
  useEffect(() => { const t = setTimeout(() => { setQ(text); setPage(0); }, 300); return () => clearTimeout(t); }, [text]);
  const docs = useLoad(`/docs?types=${type}&page=${page}&q=${encodeURIComponent(q)}&${range(per.kind, per.from, per.to)}`);
  return <Page title={title} sub={expense ? 'كل ما صرفه المحل' : 'اضغط على أي عملية لرؤية تفاصيلها'} actions={expense ? <button className="primary" onClick={() => setForm(true)}><Icon n="plus" />مصروف جديد</button> : <a className="btn primary" href={`#/${add[0]}`}><Icon n="plus" />{add[1]}</a>}>
    <div className="filters"><input type="search" placeholder="الرقم أو الاسم أو الملاحظة" aria-label="بحث" value={text} onChange={(e) => setText(e.target.value)} />
      {types.length > 1 && <div className="seg">{types.map(([k, t]) => <button key={k} aria-pressed={type === k} onClick={() => { setType(k); setPage(0); }}>{t}</button>)}</div>}
      <Period value={per} onChange={(v) => { setPer(v); setPage(0); }} /></div>
    <State q={docs} empty={docs.data && !docs.data.rows.length && 'لا توجد عمليات في هذه الفترة'}>
      <div className="card table stack docs"><table><thead><tr><th>الرقم</th><th>التاريخ</th><th>{expense ? 'التصنيف' : 'الاسم'}</th><th>الحالة</th><th className="end">المبلغ</th></tr></thead>
        <tbody>{docs.data?.rows.map((d) => <tr key={d._id} className="link" onClick={() => { location.hash = `#/doc/${d._id}`; }}>
          <td><a href={`#/doc/${d._id}`}><bdi dir="ltr">{d.number}</bdi></a></td><td><bdi dir="ltr">{dateTime(d.at)}</bdi></td><td>{d.category ?? d.party?.name ?? (d.type === 'stock_transfer' ? 'نقل' : 'زبون عابر')} <City d={d} />{d.note && <small className="muted"> — {d.note}</small>}{d.type === 'sale' && d.invoice && <span className="tag">مفوتر</span>}</td><td><Status d={d} /></td><td className="end"><Money v={d.total} cur={false} /></td>
        </tr>)}</tbody></table></div>
      <div className="pager">{page > 0 && <button onClick={() => setPage(page - 1)}>الأحدث</button>}{docs.data?.more && <button onClick={() => setPage(page + 1)}>الأقدم</button>}</div>
    </State>
    {form && <ExpenseForm onClose={() => setForm(false)} onSaved={() => { setForm(false); docs.reload(); }} />}
  </Page>;
}

function ExpenseForm({ onClose, onSaved }) {
  const [f, set] = useState({ category: EXPENSES[0], amount: '', account: 'cash', note: '' });
  const [submit, busy] = useSubmit();
  const amount = cents(f.amount);
  return <Modal title="مصروف جديد" onClose={onClose}><CityGate text="مصروف أي مدينة؟"><form onSubmit={async (e) => { e.preventDefault(); if (await submit('/expenses', { ...f, amount }, { ok: 'تم تسجيل المصروف' })) onSaved(); }}>
    <Field icon="tag" label="التصنيف"><Select value={f.category} onChange={(v) => set({ ...f, category: v })} options={EXPENSES} /></Field>
    <Field icon="coin" label="المبلغ (درهم)"><NumInput autoFocus value={f.amount} onChange={(v) => set({ ...f, amount: v })} /></Field>
    <Field icon="cash" label="مؤدى من"><Account value={f.account} onChange={(v) => set({ ...f, account: v })} /></Field>
    <Field icon="edit" label="ملاحظة"><input value={f.note} onChange={(e) => set({ ...f, note: e.target.value })} /></Field>
    <button className="primary big" disabled={busy || !(amount > 0)}>تسجيل المصروف</button>
  </form></CityGate></Modal>;
}

function Paper({ doc, shop, branches }) {
  const named = ['sale', 'sale_return', 'purchase', 'purchase_return'].includes(doc.type);
  const title = { sale_return: 'مرتجع بيع', purchase: 'فاتورة شراء', purchase_return: 'مرتجع شراء', payment_in: 'وصل أداء', payment_out: 'وصل أداء لمورد' }[doc.type] ?? TYPE[doc.type];
  return <article className="paper card">
    <header><div><h2>{shop.name}</h2>{doc.branch && <p>{cityText(doc, branches)}</p>}{shop.address && <p>{shop.address}</p>}{shop.phone && <p>الهاتف: <bdi dir="ltr">{shop.phone}</bdi></p>}{shop.ice && <p>ICE: {shop.ice}</p>}</div>
      <div><h2>{title}</h2><p><bdi dir="ltr">{doc.number}</bdi></p><p><bdi dir="ltr">{dateTime(doc.at)}</bdi></p>{doc.ref && <p>عن: <bdi dir="ltr">{doc.ref.number}</bdi></p>}</div></header>
    {doc.status === 'cancelled' && <p className="void">ملغاة</p>}
    {doc.party && <p>{doc.type.startsWith('p') && doc.type !== 'payment_in' ? 'المورد' : 'الزبون'}: <b>{doc.party.name}</b>{doc.party.ice && <> — ICE: {doc.party.ice}</>}{doc.supplierRef && <> — رقم فاتورة المورد: <bdi>{doc.supplierRef}</bdi></>}{doc.supplierDate && <> — بتاريخ <bdi dir="ltr">{doc.supplierDate.split('-').reverse().join('/')}</bdi></>}</p>}
    {doc.category && <p>التصنيف: <b>{doc.category}</b></p>}
    {doc.lines && <table><thead><tr><th>المنتج</th><th>الكمية</th><th className="end">الثمن</th><th className="end">المجموع</th></tr></thead><tbody>{doc.lines.map((l, i) => <tr key={i}><td>{l.name}{l.branch && <small className="muted"> — {branches[l.branch]}</small>}</td><td><Qty v={l.qty} unit={l.unit} /></td><td className="end"><Money v={l.price} cur={false} /></td><td className="end"><Money v={l.total} cur={false} /></td></tr>)}</tbody></table>}
    <dl>{doc.discount > 0 && <><dt>المجموع قبل التخفيض</dt><dd><Money v={doc.subtotal} /></dd><dt>التخفيض</dt><dd><Money v={doc.discount} /></dd></>}
      {doc.type === 'closing' && <><dt>الرصيد النظري</dt><dd><Money v={doc.expected} /></dd><dt>الفرق</dt><dd><Money v={doc.diff} sign /></dd></>}
      <dt className="strong">المبلغ</dt><dd className="strong"><Money v={doc.total} /></dd>
      {named && <><dt>{doc.type.endsWith('return') ? 'المسترجع' : 'المؤدى'} ({ACCOUNT[doc.account]}{doc.lines?.some((l) => l.branch) && `، ${branches[doc.branch]}`})</dt><dd><Money v={doc.paid} /></dd>{doc.total > doc.paid && <><dt>{doc.type.endsWith('return') ? 'خُصم من الدين' : 'الباقي'}</dt><dd><Money v={doc.total - doc.paid} /></dd></>}</>}
      {doc.type.startsWith('payment') && <><dt>طريقة الأداء</dt><dd>{ACCOUNT[doc.account]}</dd><dt>الدين المتبقي</dt><dd><Money v={doc.balanceAfter} /></dd></>}</dl>
    {doc.note && <p>ملاحظة: {doc.note}</p>}
  </article>;
}
export function print(size, title) {
  const old = document.title;
  if (title) document.title = title; // اسم ملف PDF
  const s = document.createElement('style');
  s.textContent = size === 'ticket' ? '@page{size:80mm auto;margin:3mm}' : `@page{size:${size === 'a5' ? 'A5 portrait' : 'A4'};margin:${size === 'a5' ? '8mm 8mm 11mm' : '14mm'};@bottom-right{content:counter(page) '/' counter(pages);font:7pt sans-serif;color:#555}}`;
  document.head.append(s);
  document.body.classList.toggle('ticket', size === 'ticket'); document.body.classList.toggle('a4', size === 'a4');
  window.addEventListener('afterprint', () => { document.title = old; s.remove(); document.body.classList.remove('ticket', 'a4'); }, { once: true });
  window.print();
}
const waPhone = (p) => { const d = (p ?? '').replace(/\D/g, ''); return /^0\d{9}$/.test(d) ? `212${d.slice(1)}` : /^212\d{9}$/.test(d) ? d : ''; };

export function DocPage({ id }) {
  const { admin, shop, branches } = useApp();
  const q = useLoad(`/docs/${id}`), d = q.data;
  const [modal, setModal] = useState('');
  const wa = () => {
    const text = [`${shop.name}`, `${TYPE[d.type]} رقم ${d.number} — ${date(d.at)}`, ...(d.lines ?? []).map((l) => `• ${l.name}: ${num(l.qty)} ${l.unit} = ${money(l.total)}`), `المجموع: ${money(d.total)} درهم`, d.type === 'sale' && d.total > d.paid && `الباقي: ${money(d.total - d.paid)} درهم`, d.type === 'payment_in' && `الدين المتبقي: ${money(d.balanceAfter)} درهم`, d.token && `${d.type === 'invoice' ? 'الفاتورة' : 'البون'}: ${location.origin}/i/${d.token}`].filter(Boolean).join('\n');
    window.open(`https://wa.me/${waPhone(d.party?.phone)}?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
  };
  const reversible = d?.status === 'confirmed' && admin;
  return <State q={q}>{d && <div className="doc">
    <div className="head noprint"><button className="icon" onClick={() => history.back()} aria-label="رجوع"><Icon n="back" /></button><h1><bdi dir="ltr">{d.number}</bdi> <Status d={d} /></h1><div className="actions">
      {d.type === 'sale' && <a className="btn primary" href="#/sell">بيع جديد</a>}
      {d.type === 'sale' && admin && d.status === 'confirmed' && !d.invoice && canInvoice(d.at) && <a className="btn" href={`#/invoice/bl-${d._id}`}><Icon n="list" />فاتورة</a>}
      {d.type === 'sale' ? <button onClick={() => print('a5', d.number)}><Icon n="print" />طباعة البون A5</button> : d.type === 'invoice' ? null : <button onClick={() => print('ticket')}><Icon n="print" />تذكرة</button>}<button onClick={() => print('a4', d.number)}><Icon n="print" />A4 / PDF</button>
      {['sale', 'sale_return', 'payment_in', 'invoice'].includes(d.type) && <button onClick={wa}>واتساب</button>}
      {reversible && !d.invoice && ['sale', 'purchase'].includes(d.type) && d.lines.some((l) => l.qty > l.retQty) && <button onClick={() => setModal('return')}>إرجاع سلعة</button>}
      {reversible && !d.hasReturn && !d.invoice && ['sale', 'purchase', 'payment_in', 'payment_out', 'expense', 'invoice'].includes(d.type) && <button className="danger" onClick={() => setModal('cancel')}>إلغاء العملية</button>}
    </div></div>
    {d.cancelledBy && <p className="notice noprint">أُلغيت بالعملية <a href={`#/doc/${d.cancelledBy._id}`}><bdi dir="ltr">{d.cancelledBy.number}</bdi></a> من طرف {d.cancelledBy.user.name} — السبب: {d.cancelledBy.reason}</p>}
    {d.ref && <p className="notice noprint">العملية الأصلية: <a href={`#/doc/${d.ref._id}`}><bdi dir="ltr">{d.ref.number}</bdi></a></p>}
    {d.invoice && <p className="notice noprint">هذا البون داخل الفاتورة {admin ? <a href={`#/doc/${d.invoice._id}`}><bdi dir="ltr">{d.invoice.number}</bdi></a> : <bdi dir="ltr">{d.invoice.number}</bdi>}{admin && '. لتعديله ألغِ الفاتورة أولًا.'}</p>}
    {d.type === 'invoice' && !d.party.ice && <p className="notice noprint">لا يوجد ICE لهذا الزبون في الفاتورة. إن كان شركة، ألغِ الفاتورة وأضف ICE في حسابه ثم أعد إنشاءها.</p>}
    {d.type === 'sale' ? <DeliveryNote doc={d} shop={shop} /> : d.type === 'invoice' ? <Invoice doc={d} shop={shop} /> : <Paper doc={d} shop={shop} branches={branches} />}
    <p className="muted noprint">سجلها {d.user.name}{admin && d.type === 'sale' && <> — التكلفة <Money v={d.r.cost} />، الربح <Money v={d.r.sales - d.r.cost} /></>}</p>
    {modal === 'cancel' && <Cancel d={d} onClose={() => setModal('')} onDone={() => { setModal(''); q.reload(); }} />}
    {modal === 'return' && <Return d={d} onClose={() => setModal('')} />}
  </div>}</State>;
}

function Cancel({ d, onClose, onDone }) {
  const [reason, setReason] = useState(''), [submit, busy] = useSubmit();
  return <Modal title={`إلغاء ${d.number}`} onClose={onClose}><form onSubmit={async (e) => { e.preventDefault(); if (await submit(`/docs/${d._id}/cancel`, { reason }, { ok: 'تم الإلغاء بعملية عكسية' })) onDone(); }}>
    <p>{d.type === 'invoice' ? 'تُزال الضريبة من دين الزبون، وترجع البونات قابلة للفوترة. البيع والمخزون لا يتغيران.' : <>ستُسجَّل عملية عكسية بتاريخ اليوم تعيد {d.lines ? 'المخزون والدين والصندوق' : 'الدين والصندوق'} كما كانوا.</>} تبقى العملية الأصلية ظاهرة في السجل.</p>
    {d.paid > 0 && <p className="notice">{['sale', 'payment_in', 'invoice'].includes(d.type) ? 'يخرج من' : 'يرجع إلى'} {d.account === 'cash' ? 'الصندوق' : 'البنك'}: <Money v={d.paid} /></p>}
    <Field icon="edit" label="سبب الإلغاء"><input autoFocus required value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
    <button className="danger big" disabled={busy || !reason.trim()}>تأكيد الإلغاء</button>
  </form></Modal>;
}

function Return({ d, onClose }) {
  const { branches } = useApp();
  const [qs, setQs] = useState({}), [cash, setCash] = useState(!d.party || d.paid >= d.total), [account, setAccount] = useState('cash'), [note, setNote] = useState(''), [submit, busy] = useSubmit();
  const sel = d.lines.map((l, index) => ({ index, qty: milli(qs[index]), l }));
  const bad = sel.some((s) => s.qty === null || s.qty > s.l.qty - s.l.retQty), picked = sel.filter((s) => s.qty > 0);
  const total = picked.reduce((s, { qty, l }) => s + (qty === l.qty - l.retQty ? l.net - l.retNet : Math.min(Math.round((l.net * qty) / l.qty), l.net - l.retNet)), 0);
  return <Modal title="إرجاع سلعة" onClose={onClose}><form onSubmit={async (e) => { e.preventDefault(); const r = await submit(`/docs/${d._id}/return`, { lines: picked.map(({ index, qty }) => ({ index, qty })), paid: cash ? total : 0, account, note }, { ok: 'تم تسجيل المرتجع' }); if (r) location.hash = `#/doc/${r._id}`; }}>
    {d.lines.map((l, i) => l.qty > l.retQty && <Field key={i} label={<>{l.name}{l.branch && ` (${branches[l.branch]})`} — المتبقي <Qty v={l.qty - l.retQty} unit={l.unit} /></>}><NumInput placeholder="0" value={qs[i] ?? ''} onChange={(v) => setQs({ ...qs, [i]: v })} /></Field>)}
    <div className="total"><span>قيمة المرتجع</span><Money v={total} /></div>
    {d.party && <div className="seg full"><button type="button" aria-pressed={!cash} onClick={() => setCash(false)}>خصم من الدين</button><button type="button" aria-pressed={cash} onClick={() => setCash(true)}>إرجاع المبلغ</button></div>}
    {cash && <Field icon="coin" label="المبلغ عبر"><Account value={account} onChange={setAccount} /></Field>}
    <Field icon="edit" label="السبب"><input value={note} onChange={(e) => setNote(e.target.value)} /></Field>
    {bad && <p className="error">الكمية غير صحيحة أو أكبر من المتبقي</p>}
    <button className="primary big" disabled={busy || bad || !picked.length}>تأكيد المرتجع</button>
  </form></Modal>;
}

export function PublicInvoice({ token }) {
  const q = useLoad(`/public/invoice/${token}`);
  return <div className="public"><State q={q}>{q.data && <>{q.data.doc.type === 'invoice' ? <Invoice doc={q.data.doc} shop={q.data.shop} /> : <DeliveryNote doc={q.data.doc} shop={q.data.shop} />}<button className="primary big noprint" onClick={() => print(q.data.doc.type === 'invoice' ? 'a4' : 'a5', q.data.doc.number)}><Icon n="print" />طباعة أو حفظ PDF</button></>}</State></div>;
}
