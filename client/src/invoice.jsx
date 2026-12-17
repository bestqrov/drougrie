import { useState } from 'react';
import { useApp, useLoad, useSubmit, Account, date, Field, Icon, Money, num, Page, Qty, Select, State, yearOf } from './lib.jsx';
import { print } from './docs.jsx';

// id فارغ = اختيار الزبون، أو رقم الزبون، أو bl-<رقم البون> لفوترة بون واحد
export function NewInvoice({ id }) {
  const bl = id?.startsWith('bl-') ? id.slice(3) : '';
  const one = useLoad(bl ? `/docs/${bl}` : null), parties = useLoad('/parties?kind=customer');
  const [picked, setPicked] = useState(bl ? '' : id ?? ''), pid = one.data?.party?._id ?? picked;
  const anon = one.data && !one.data.party;
  const list = useLoad(pid && !anon ? `/invoiceable/${pid}` : null);
  const customers = (parties.data ?? []).filter((p) => p.active && (!anon || p.branch === one.data.branch)), party = parties.data?.find((p) => p._id === pid);
  const rows = anon ? [{ _id: bl, number: one.data.number, at: one.data.at, year: String(yearOf(one.data.at)), ht: one.data.lines.reduce((s, l) => s + l.net - l.retNet, 0) }] : pid && list.data ? list.data : null;
  const ready = !bl || one.data;
  return <Page title="فاتورة جديدة" sub="اجمع بونات الزبون في فاتورة واحدة، والضريبة 20% تُحسب وحدها" actions={!bl && <a className="btn primary" href="#/sell/invoice"><Icon n="plus" />بيع مع فاتورة مباشرة</a>}>
    {bl && one.error ? <div className="state"><p>{one.error}</p></div> : !ready ? <div className="state">جارٍ التحميل…</div> : <div className="inv">
      <section className="card">
        {(!bl || anon) && <Field icon="user" label="الزبون"><Select value={pid} onChange={setPicked} options={[['', 'اختر الزبون…'], ...customers.map((p) => [p._id, p.name])]} /></Field>}
        {bl && !anon && <p>الزبون: <b>{one.data.party.name}</b></p>}
        {party && !party.ice && <p className="notice">لا يوجد ICE لهذا الزبون. إن كان شركة، <a href={`#/party/${pid}`}>أضفه من حسابه</a> قبل إنشاء الفاتورة.</p>}
        {!pid && !anon ? <p className="muted">اختر الزبون لتظهر بوناته التي لم تُفوتر بعد.</p> : list.error ? <p className="error">{list.error}</p> : !rows ? <p className="muted">جارٍ التحميل…</p> : !rows.length ? <p className="muted">لا توجد بونات قابلة للفوترة لهذا الزبون. إذا كان يشتري الآن، استعمل <a href="#/sell/invoice">بيع مع فاتورة مباشرة</a>.</p>
          : <Pick key={pid + rows.length} rows={rows} only={bl} pid={pid} />}
      </section></div>}
  </Page>;
}

function Pick({ rows, only, pid }) {
  const years = [...new Set(rows.map((r) => r.year))].sort().reverse(), now = String(yearOf(new Date()));
  const [year, setYear] = useState(rows.find((r) => r._id === only)?.year ?? years[0]);
  const [off, setOff] = useState(() => new Set(only ? rows.filter((r) => r._id !== only).map((r) => r._id) : []));
  const [cash, setCash] = useState(false), [account, setAccount] = useState('cash'), [submit, busy] = useSubmit();
  const shown = rows.filter((r) => r.year === year), sel = shown.filter((r) => !off.has(r._id));
  const ht = sel.reduce((s, r) => s + r.ht, 0), tva = Math.round(ht / 5);
  const flip = (i) => { const n = new Set(off); if (!n.delete(i)) n.add(i); setOff(n); };
  return <form onSubmit={async (e) => { e.preventDefault(); const r = await submit('/invoices', { partyId: pid, sales: sel.map((x) => x._id), paid: cash ? tva : 0, account }, { ok: 'تم إنشاء الفاتورة' }); if (r) location.replace(`#/doc/${r._id}`); }}>
    {years.length > 1 && <div className="seg">{years.map((y) => <button type="button" key={y} aria-pressed={y === year} onClick={() => setYear(y)}>بونات {y}</button>)}</div>}
    {year !== now && <p className="notice">بونات {year} تُفوتر إلى 31 يناير فقط، ولا تُجمع مع بونات {now}.</p>}
    <div className="bls">{shown.map((r) => <label key={r._id}><input type="checkbox" checked={!off.has(r._id)} onChange={() => flip(r._id)} /><b><bdi dir="ltr">{r.number}</bdi></b><bdi dir="ltr" className="muted">{date(r.at)}</bdi><Money v={r.ht} /></label>)}</div>
    <dl><dt>المجموع بدون ضريبة ({sel.length} بون)</dt><dd><Money v={ht} /></dd><dt>الضريبة TVA 20%</dt><dd><Money v={tva} /></dd><dt className="strong">المجموع مع الضريبة</dt><dd className="strong"><Money v={ht + tva} /></dd></dl>
    <Field icon="coin" label="مبلغ الضريبة"><div className="seg full"><button type="button" aria-pressed={!cash} onClick={() => setCash(false)}>يُضاف إلى الدين</button><button type="button" aria-pressed={cash} onClick={() => setCash(true)}>أداه الآن</button></div></Field>
    {cash && <Field icon="cash" label="طريقة الأداء"><Account value={account} onChange={setAccount} /></Field>}
    <button className="primary big" disabled={busy || !sel.length || !pid}>{pid ? 'إنشاء الفاتورة' : 'اختر الزبون'}</button>
  </form>;
}

export function Inventory() {
  const { shop, branch, branches } = useApp(), [year, setYear] = useState(() => String(yearOf(new Date()))), q = useLoad(`/inventory/${year}`), d = q.data;
  const now = String(yearOf(new Date())), end = year === now ? 'الآن' : 'آخر السنة', place = branch ? branches[branch] : 'كل المدن';
  const cats = d ? Object.entries(d.rows.reduce((o, r) => { (o[r.category || 'بدون صنف'] ??= []).push(r); return o; }, {})) : [];
  return <Page title="جرد السنة" sub="كل سنة وحدها: ما كان في أولها، ما دخل، ما خرج، وما بقي" actions={<button disabled={!d?.rows.length} onClick={() => print('a4', `inventaire-${year}`)}><Icon n="print" />A4 / PDF</button>}>
    <div className="filters"><div className="seg">{(d?.years ?? [year]).map((y) => <button key={y} aria-pressed={y === year} onClick={() => setYear(y)}>{y}</button>)}</div>{d && <span className="grow">قيمة المخزون — {end}: <b><Money v={d.rows.reduce((s, r) => s + r.value, 0)} /></b></span>}</div>
    <h2 className="onlyprint">{shop.name} — جرد {year} — {place} — <bdi dir="ltr">{date(new Date())}</bdi></h2>
    <State q={q} empty={d && !d.rows.length && 'لا توجد حركات مخزون في هذه السنة'}>
      <div className="card table yearly"><table><thead><tr><th>المنتج</th><th className="end">أول السنة</th><th className="end">دخل</th><th className="end">خرج</th><th className="end">{end}</th><th className="end">القيمة بالتكلفة</th></tr></thead>
        {cats.map(([c, rows]) => <tbody key={c}><tr className="cat"><th colSpan={5}>{c}</th><th className="end"><Money v={rows.reduce((s, r) => s + r.value, 0)} cur={false} /></th></tr>{rows.map((r) => <tr key={r._id}><td><bdi>{r.name}</bdi>{r.ref && <small className="block muted"><bdi dir="ltr">{r.ref}</bdi></small>}</td><td data-l="أول السنة" className="end">{num(r.start)}</td><td data-l="دخل" className="end">{num(r.in)}</td><td data-l="خرج" className="end">{num(-r.out)}</td><td data-l={end} className="end"><b><Qty v={r.end} unit={r.unit} /></b></td><td className="end"><Money v={r.value} cur={false} /></td></tr>)}</tbody>)}</table></div>
    </State>
  </Page>;
}
