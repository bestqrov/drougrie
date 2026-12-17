// نقل السلعة بين المدن: الإرسال مع معلومات النقل، ثم الاستلام في المدينة الأخرى.
import { useState } from 'react';
import { useApp, useLoad, useSubmit, Choice, Field, Icon, Modal, Money, NumInput, Qty, Select, Account, cents, milli, plain, dateTime, isoDay } from './lib.jsx';

// يجب أن تطابق VEHICLES في الخادم
export const VEHICLES = { car: 'سيارة', van: 'شاحنة صغيرة', truck: 'شاحنة كبيرة', company: 'شركة نقل', other: 'أخرى' };
const CONDITION = { good: 'سليمة', damaged: 'فيها كسر أو ضرر', missing: 'ناقصة' };
const when = (s) => s && `${s.slice(0, 10).split('-').reverse().join('/')}${s.length > 10 ? ` ${s.slice(11)}` : ''}`;

export function TransferForm({ products, onClose }) {
  const { branch, branches } = useApp(), ids = Object.keys(branches), names = Object.entries(branches);
  const [from, setFrom] = useState(branch || ids[0]), [to, setTo] = useState(ids.find((b) => b !== (branch || ids[0]))), [rows, setRows] = useState([{ id: '', qty: '' }]), [note, setNote] = useState('');
  const [t, setT] = useState({ mode: 'car', date: isoDay(), eta: '', driver: '', phone: '', plate: '', company: '', receipt: '', packages: '' }), [cost, setCost] = useState(''), [costAccount, setCostAccount] = useState('cash');
  const [submit, busy] = useSubmit();
  const have = products.filter((p) => p.active && p.byBranch[from] > 0);
  const pickFrom = (b) => { setFrom(b); if (to === b) setTo(ids.find((x) => x !== b)); setRows([{ id: '', qty: '' }]); };
  const lines = rows.map((r) => { const p = have.find((x) => x._id === r.id), qty = milli(r.qty); return { p, qty, ok: p && qty > 0 && qty <= p.byBranch[from] }; });
  const edit = (i, o) => setRows(rows.map((r, j) => (j === i ? { ...r, ...o } : r)));
  const company = t.mode === 'company', heavy = ['van', 'truck'].includes(t.mode), c = cents(cost);
  const inp = (k, p = {}) => <input value={t[k]} onChange={(e) => setT({ ...t, [k]: e.target.value })} {...p} />;
  const go = async (e) => {
    e.preventDefault();
    const transport = { ...t, packages: parseInt(t.packages) || 0 };
    if (await submit('/stock/transfer', { from, to, note, transport, ...(c > 0 && { cost: c, costAccount }), lines: lines.map(({ p, qty }) => ({ productId: p._id, unit: p.baseUnit, qty })) }, { ok: 'تم إرسال السلعة' })) onClose(true);
  };
  return <Modal title="نقل سلعة بين المدن" wide onClose={() => onClose()}><form onSubmit={go} className="transfer-form">
    <div className="two"><Field icon="pin" label="من"><Select value={from} onChange={pickFrom} options={names} /></Field><Field icon="pin" label="إلى"><Select value={to} onChange={setTo} options={names.filter(([k]) => k !== from)} /></Field></div>
    {!have.length ? <p className="notice">لا توجد سلعة متوفرة في {branches[from]}</p> : <fieldset><legend>السلعة</legend>{rows.map((r, i) => <div key={i}><div className="row move"><Select aria-label="المنتج" value={r.id} onChange={(id) => edit(i, { id })} options={[['', 'اختر المنتج…'], ...have.filter((p) => p._id === r.id || !rows.some((x) => x.id === p._id)).map((p) => [p._id, p.name])]} /><NumInput aria-label="الكمية" placeholder="الكمية" value={r.qty} onChange={(qty) => edit(i, { qty })} />{rows.length > 1 && <button type="button" className="icon" aria-label="إزالة" onClick={() => setRows(rows.filter((_, j) => j !== i))}><Icon n="x" /></button>}</div>{lines[i].p && <small className={lines[i].qty > lines[i].p.byBranch[from] ? 'neg' : 'muted'}>المتوفر في {branches[from]}: <Qty v={lines[i].p.byBranch[from]} unit={lines[i].p.baseUnit} /></small>}</div>)}
      <button type="button" disabled={rows.length >= have.length} onClick={() => setRows([...rows, { id: '', qty: '' }])}><Icon n="plus" />إضافة منتج</button></fieldset>}
    <fieldset><legend>النقل</legend>
      <Choice icon="truck" label="وسيلة النقل" value={t.mode} onChange={(mode) => setT({ ...t, mode })} options={Object.entries(VEHICLES)} />
      <div className="two"><Field icon="date" label="تاريخ الإرسال"><input type="date" required value={t.date} onChange={(e) => setT({ ...t, date: e.target.value })} /></Field><Field icon="date" label="وقت الوصول المتوقع" hint="اختياري"><input type="datetime-local" min={`${t.date}T00:00`} value={t.eta} onChange={(e) => setT({ ...t, eta: e.target.value })} /></Field></div>
      {company && <div className="two"><Field icon="house" label="اسم شركة النقل">{inp('company', { required: true, placeholder: 'CTM، Sotreg…' })}</Field><Field icon="id" label="رقم وصل الإرسال">{inp('receipt', { required: true, dir: 'ltr' })}</Field></div>}
      <div className="two"><Field icon="user" label="اسم السائق" hint={company ? 'اختياري' : undefined}>{inp('driver', { required: !company })}</Field><Field icon="phone" label={company ? 'هاتف شركة النقل' : 'هاتف السائق'}>{inp('phone', { required: true, type: 'tel', dir: 'ltr' })}</Field></div>
      <div className="two"><Field icon="id" label="رقم تسجيل العربة" hint={heavy ? undefined : 'اختياري'}>{inp('plate', { required: heavy, dir: 'ltr', placeholder: '12345-A-6' })}</Field><Field icon="grid" label="عدد الطرود" hint="اختياري"><input inputMode="numeric" value={t.packages} onChange={(e) => setT({ ...t, packages: e.target.value.replace(/\D/g, '') })} /></Field></div>
      <div className="two"><Field icon="coin" label="ثمن النقل (درهم)" hint="اختياري، يُسجل مصروفًا"><NumInput value={cost} onChange={setCost} /></Field>{c > 0 && <Field icon="cash" label="مؤدى من"><Account value={costAccount} onChange={setCostAccount} /></Field>}</div>
    </fieldset>
    <Field icon="edit" label="ملاحظة" hint="اختياري"><input value={note} onChange={(e) => setNote(e.target.value)} /></Field>
    <p className="muted">تخرج السلعة الآن من {branches[from]}، وتدخل إلى {branches[to]} عندما يؤكد البائع هناك وصولها.</p>
    <button className="primary big" disabled={busy || !lines.every((l) => l.ok) || (c === null)}>تأكيد الإرسال</button>
  </form></Modal>;
}

// ورقة الإرسالية: معلومات النقل والسلعة، وما وصل فعلًا
export function TransferPaper({ doc, shop, admin, branches }) {
  const t = doc.transport, r = doc.received;
  return <article className="paper card transfer">
    <header><div><h2>{shop.name}</h2><p>إرسالية سلعة</p></div><div><h2><bdi dir="ltr">{doc.number}</bdi></h2><p><bdi dir="ltr">{dateTime(doc.at)}</bdi></p></div></header>
    <div className="route"><span><small>من</small><b>{branches[doc.branch]}</b></span><Icon n="truck" /><span><small>إلى</small><b>{branches[doc.toBranch]}</b></span></div>
    {t && <dl className="t-info">
      <dt>الوسيلة</dt><dd>{VEHICLES[t.mode]}</dd>
      <dt>تاريخ الإرسال</dt><dd><bdi dir="ltr">{when(t.date)}</bdi></dd>
      {t.eta && <><dt>الوصول المتوقع</dt><dd><bdi dir="ltr">{when(t.eta)}</bdi></dd></>}
      {t.company && <><dt>شركة النقل</dt><dd>{t.company}</dd><dt>رقم الوصل</dt><dd><bdi dir="ltr">{t.receipt}</bdi></dd></>}
      {t.driver && <><dt>السائق</dt><dd>{t.driver}</dd></>}
      <dt>الهاتف</dt><dd><a href={`tel:${t.phone.replace(/\s/g, '')}`} dir="ltr">{t.phone}</a></dd>
      {t.plate && <><dt>الماتريكول</dt><dd><bdi dir="ltr">{t.plate}</bdi></dd></>}
      {t.packages > 0 && <><dt>عدد الطرود</dt><dd>{t.packages}</dd></>}
      {doc.shipping && <><dt>ثمن النقل</dt><dd><Money v={doc.shipping.amount} /> — <a href={`#/doc/${doc.shipping._id}`} className="noprint"><bdi dir="ltr">{doc.shipping.number}</bdi></a></dd></>}
    </dl>}
    <table><thead><tr><th>المنتج</th><th>المرسل</th>{r && <th>المستلم</th>}{admin && <th className="end">التكلفة</th>}</tr></thead>
      <tbody>{doc.lines.map((l, i) => <tr key={i}><td>{l.name}</td><td><Qty v={l.qty} unit={l.unit} /></td>{r && <td className={l.gotQty < l.qty ? 'neg' : ''}><Qty v={l.gotQty ?? l.qty} unit={l.unit} /></td>}{admin && <td className="end"><Money v={l.cost} cur={false} /></td>}</tr>)}</tbody></table>
    {r && <p className={r.short?.length ? 'notice' : 'muted'}>استلمها {r.user.name} في <bdi dir="ltr">{dateTime(r.at)}</bdi> — {CONDITION[r.condition]}{r.note && <> — {r.note}</>}{admin && r.lost > 0 && <> — الخسارة: <Money v={r.lost} /></>}</p>}
    {doc.note && <p>ملاحظة: {doc.note}</p>}
    <div className="signs onlyprint"><span>توقيع المرسل</span><span>توقيع السائق</span><span>توقيع المستلم</span></div>
  </article>;
}

// تأكيد الاستلام: الكمية التي وصلت فعلًا لكل منتج
export function ReceiveForm({ d, onClose, onDone }) {
  const [got, setGot] = useState(d.lines.map((l) => plain(l.qty, 1000))), [note, setNote] = useState(''), [condition, setCondition] = useState('good'), [submit, busy] = useSubmit();
  const qty = got.map((g) => milli(g)), bad = qty.some((q, i) => q === null || q > d.lines[i].qty), short = !bad && qty.some((q, i) => q < d.lines[i].qty);
  const go = async (e) => { e.preventDefault(); if (await submit(`/docs/${d._id}/receive`, { lines: qty.map((q) => ({ qty: q })), note, condition: short && condition === 'good' ? 'missing' : condition }, { ok: 'تم تأكيد الاستلام' })) onDone(); };
  return <Modal title={`استلام ${d.number}`} onClose={onClose}><form onSubmit={go}>
    <p className="muted">عُدّ السلعة التي وصلت، وغيّر الكمية إذا كان شيء ناقصًا أو مكسورًا.</p>
    <div className="recv">{d.lines.map((l, i) => <label key={i} className="row"><span><b>{l.name}</b><small className="block muted">المرسل: <Qty v={l.qty} unit={l.unit} /></small></span><NumInput aria-label={`المستلم: ${l.name}`} value={got[i]} onChange={(v) => setGot(got.map((g, j) => (j === i ? v : g)))} /></label>)}</div>
    {bad && <p className="error">الكمية المستلمة لا يمكن أن تتجاوز المرسلة</p>}
    <Choice icon="shield" label="حالة السلعة" value={condition} onChange={setCondition} options={Object.entries(CONDITION)} />
    <Field icon="edit" label={short ? 'سبب النقص' : 'ملاحظة'} hint={short ? 'إجباري' : 'اختياري'}><input required={short} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
    <button className="primary big" disabled={busy || bad || (short && !note.trim())}>تأكيد الاستلام</button>
  </form></Modal>;
}

// شريط في أعلى الصفحات: سلعة في الطريق إلى مدينتك
export function TransitBanner({ page }) {
  const { branches, branch, admin } = useApp(), q = useLoad(`/transfers/transit?p=${page}`);
  const rows = (q.data ?? []).filter((d) => admin || d.toBranch === branch);
  if (!rows.length) return null;
  return <div className="transit" role="status">{rows.slice(0, 3).map((d) => <a key={d._id} href={`#/doc/${d._id}`}><Icon n="truck" /><span><b>سلعة في الطريق إلى {branches[d.toBranch]}</b> — <bdi dir="ltr">{d.number}</bdi> من {branches[d.branch]}{d.transport?.eta && <> — الوصول المتوقع <bdi dir="ltr">{when(d.transport.eta)}</bdi></>}</span><em>{admin || d.toBranch === branch ? 'تأكيد الاستلام' : 'التفاصيل'}</em></a>)}{rows.length > 3 && <small>و {rows.length - 3} إرساليات أخرى</small>}</div>;
}
