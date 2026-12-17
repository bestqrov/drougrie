import { useState } from 'react';
import { useApp, useLoad, Money, Icon, Page, State, City, range } from './lib.jsx';
import { PayDebt } from './pages.jsx';

// كم نملك وكم لنا وكم علينا، في شاشة واحدة
export function Finance() {
  const { branch, branches } = useApp(), [today] = useState(() => range('today')), q = useLoad(`/report?${today}`), r = q.data;
  const tile = (to, icon, title, v, note, bad) => <a className={`card tile ${bad ? 'owe' : ''}`} href={`#/${to}`}><Icon n={icon} /><span>{title}</span><Money v={v} /><small>{note}</small></a>;
  return <Page title="ملخص المالية" sub={branch ? `وضعية ${branches[branch]} الآن` : 'وضعية كل المدن الآن'} actions={<><a className="btn" href="#/expenses">المصاريف</a><a className="btn primary" href="#/credits">تحصيل الكريدي</a></>}>
    <State q={q}>{r && <>
      <div className="tiles">
        {tile('cash', 'cash', 'الصندوق', r.cash, 'نقدًا في المحل')}
        {tile('bank', 'bank', 'البنك', r.bank, 'شيكات وتحويلات')}
        {tile('credits', 'debt', 'الكريدي على الزبائن', r.receivable.amount, `${r.receivable.count} زبون عليه دين`)}
        {tile('credits/suppliers', 'truck', 'ديون للموردين', r.payable.amount, `${r.payable.count} مورد، كل المدن`, true)}
      </div>
      <div className="cols">
        <section className="card"><h2>{branch ? 'مالية المدينة' : 'الرصيد بعد تسوية الديون'}</h2><dl><dt>الصندوق والبنك</dt><dd><Money v={r.cash + r.bank} /></dd><dt>لنا على الزبائن</dt><dd><Money v={r.receivable.amount} /></dd>{!branch && <><dt>علينا للموردين</dt><dd><Money v={-r.payable.amount} /></dd></>}<dt className="strong">المجموع</dt><dd className="strong"><Money v={r.cash + r.bank + r.receivable.amount - (branch ? 0 : r.payable.amount)} sign /></dd></dl>{branch && <p className="muted">ديون الموردين مشتركة بين المدن، لذلك لا تُخصم هنا. اختر «الكل» لرؤيتها.</p>}</section>
        <section className="card"><h2>حركة اليوم</h2><dl><dt>دخل</dt><dd><Money v={r.flows.in} /></dd><dt>منه تحصيل الكريدي</dt><dd><Money v={r.flows.collected} /></dd><dt>خرج</dt><dd><Money v={-r.flows.out} /></dd><dt>مصاريف اليوم</dt><dd><Money v={r.totals.expense} /></dd></dl></section>
        {r.branches.length > 1 && <section className="card"><h2>حسب المدينة</h2><dl>{r.branches.map((b) => <div key={b._id}><dt>{branches[b._id]} <small className="muted">الصندوق + البنك</small></dt><dd><Money v={b.cash + b.bank} /></dd></div>)}</dl></section>}
      </div></>}</State>
  </Page>;
}

// كل من عليه دين، مع تسجيل الأداء مباشرة. البائع يرى زبائن مدينته فقط.
export function Credits() {
  const { admin } = useApp(), [kind, setKind] = useState(admin && location.hash.endsWith('/suppliers') ? 'supplier' : 'customer'), [text, setText] = useState(''), [pay, setPay] = useState(null);
  const q = useLoad(`/parties?kind=${kind}`), customer = kind === 'customer';
  const all = (q.data ?? []).filter((p) => p.kind === kind && p.balance > 0).sort((a, b) => b.balance - a.balance), total = all.reduce((s, p) => s + p.balance, 0);
  const rows = all.filter((p) => `${p.name} ${p.phone}`.toLowerCase().includes(text.trim().toLowerCase()));
  return <Page title="الكريدي" sub={customer ? 'الزبائن الذين عليهم دين، الأكبر أولًا' : 'الموردون الذين لهم دين علينا، الأكبر أولًا'} actions={admin && <div className="seg"><button aria-pressed={customer} onClick={() => setKind('customer')}>على الزبائن</button><button aria-pressed={!customer} onClick={() => setKind('supplier')}>للموردين</button></div>}>
    <div className="trio two-up"><div className="card"><h2>{customer ? 'مجموع ما لنا' : 'مجموع ما علينا'}</h2><Money v={total} /><p>{customer ? 'ينتظر التحصيل' : 'دين مشترك بين المدن'}</p></div><div className="card"><h2>{customer ? 'عدد الزبائن' : 'عدد الموردين'}</h2><span className="num">{all.length}</span><p>{all[0] ? `الأكبر: ${all[0].name}` : 'لا أحد'}</p></div></div>
    <div className="filters"><input type="search" placeholder="الاسم أو الهاتف" aria-label="بحث" value={text} onChange={(e) => setText(e.target.value)} /></div>
    <State q={q} empty={!rows.length && (all.length ? 'لا توجد نتائج' : customer ? 'لا يوجد كريدي على الزبائن' : 'لا يوجد دين للموردين')}><div className="card table stack debts"><table><thead><tr><th>الاسم</th><th>الهاتف</th><th className="end">الدين المتبقي</th><th /></tr></thead><tbody>{rows.map((p) => <tr key={p._id}><td><a href={`#/party/${p._id}`}>{p.name}</a> <City d={p} /> {customer && p.creditLimit > 0 && p.balance >= p.creditLimit && <span className="tag red">بلغ السقف</span>}</td><td>{p.phone ? <a href={`tel:${p.phone}`}><bdi dir="ltr">{p.phone}</bdi></a> : '—'}</td><td className="end"><b><Money v={p.balance} /></b></td><td className="end"><button className="primary" onClick={() => setPay(p)}>{customer ? 'تحصيل' : 'أداء'}</button></td></tr>)}</tbody></table></div></State>
    {pay && <PayDebt p={pay} onClose={() => setPay(null)} onDone={() => { setPay(null); q.reload(); }} />}
  </Page>;
}
