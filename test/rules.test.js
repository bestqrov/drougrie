import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { MongoClient, ObjectId } from 'mongodb';
import { startMongo } from '../scripts/mongo.js';
import { connect, close, col } from '../server/db.js';
import { createApp } from '../server/app.js';
import { importCatalogue } from '../scripts/import-catalogue.js';
import { canInvoice } from '../server/util.js';
import { toFrench } from '../client/src/i18n/lang.js';
import { texts } from '../scripts/texts.js';
import { dirhams } from '../client/src/words.js';

let mongo, server, base, admin, seller;
function client(branch = 'marrakech') {
  let cookie = '';
  return async (method, path, body, key) => {
    const r = await fetch(base + path, { method, headers: { cookie, 'x-branch': branch, ...(body ? { 'content-type': 'application/json' } : {}), ...(key ? { 'idempotency-key': key } : {}) }, body: body && JSON.stringify(body) });
    if (r.headers.get('set-cookie')) cookie = r.headers.get('set-cookie').split(';')[0];
    return { status: r.status, ...(await r.json().then((d) => ({ d }))) };
  };
}
const ok = (r) => { assert.equal(r.status, 200, JSON.stringify(r.d)); return r.d; };
const bad = (r, status) => { assert.equal(r.status, status, JSON.stringify(r.d)); return r.d.error; };
let n = 0;
const TRUCK = { mode: 'car', date: new Date().toISOString().slice(0, 10), driver: 'سعيد', phone: '0600000000' };
const mk = async (o = {}) => ok(await admin('POST', '/products', { name: `p${++n}`, baseUnit: 'حبة', units: [], price: 2000, ...o }))._id;
const prod = async (id) => ok(await admin('GET', '/products')).find((p) => p._id === id);
const report = async () => ok(await admin('GET', '/report'));
const party = async (kind, o = {}) => ok(await admin('POST', '/parties', { kind, name: `x${++n}`, ...o }))._id;
const balance = async (id) => ok(await admin('GET', `/parties/${id}`)).party.balance;

before(async () => {
  mongo = await startMongo();
  await connect(mongo.getUri(), 'test');
  server = createApp().listen(0);
  base = `http://127.0.0.1:${server.address().port}/api`;
  admin = client(); seller = client();
  ok(await admin('POST', '/setup', { name: 'مدير', username: 'boss', password: 'password1' }));
  ok(await admin('POST', '/users', { name: 'بائع', username: 'sel', password: 'password2', role: 'seller', branch: 'marrakech' }));
  ok(await seller('POST', '/login', { username: 'sel', password: 'password2' }));
  ok(await admin('POST', '/cash/move', { type: 'cash_in', amount: 10000000, account: 'cash' }));
}, { timeout: 600000 });
after(async () => { server?.close(); server?.closeAllConnections(); await close(); await mongo?.stop(); });

test('1+2+5: الفواتير تؤثر على المخزون والربح بالمتوسط المرجح', async () => {
  const s = await party('supplier'), id = await mk();
  for (const price of [1000, 2000]) ok(await admin('POST', '/purchases', { partyId: s, paid: 0, lines: [{ productId: id, unit: 'حبة', qty: 10000, price }] }));
  assert.deepEqual([(await prod(id)).qty, (await prod(id)).value], [20000, 30000]);
  const b = (await report()).totals;
  ok(await admin('POST', '/sales', { paid: 10000, lines: [{ productId: id, unit: 'حبة', qty: 5000 }] }));
  const a = (await report()).totals;
  assert.equal(a.sales - b.sales, 10000);
  assert.equal(a.cost - b.cost, 7500); // 5 × 15 درهم، وليس آخر ثمن 20
  assert.equal((await prod(id)).qty, 15000);
  assert.equal(await balance(s), 30000);
});

test('6: الكريدي يُحسب مبيعًا دون صندوق، والأداء الجزئي تحصيل مستقل', async () => {
  const id = await mk({ price: 100000, qty: 1000, cost: 70000 }), c = await party('customer');
  const r0 = await report();
  ok(await seller('POST', '/sales', { partyId: c, paid: 0, lines: [{ productId: id, unit: 'حبة', qty: 1000 }] }));
  const r1 = await report();
  assert.equal(r1.totals.sales - r0.totals.sales, 100000);
  assert.equal(r1.cash, r0.cash);
  ok(await seller('POST', '/payments', { kind: 'customer', partyId: c, amount: 40000 }));
  const r2 = await report();
  assert.equal(r2.totals.sales, r1.totals.sales);
  assert.equal(r2.totals.cost, r1.totals.cost);
  assert.equal(r2.cash - r1.cash, 40000);
  assert.equal(await balance(c), 60000);
  bad(await seller('POST', '/payments', { kind: 'customer', partyId: c, amount: 60001 }), 400);
});

test('3: الإلغاء عملية عكسية موثقة تعيد كل الأرصدة، مرة واحدة فقط', async () => {
  const id = await mk({ qty: 10000, cost: 1000 }), c = await party('customer');
  const r0 = await report();
  const s = ok(await admin('POST', '/sales', { partyId: c, paid: 1000, discount: 500, lines: [{ productId: id, unit: 'حبة', qty: 3000 }] }));
  bad(await admin('POST', `/docs/${s._id}/cancel`, {}), 400);
  const [x, y] = await Promise.all([1, 2].map(() => admin('POST', `/docs/${s._id}/cancel`, { reason: 'خطأ' })));
  assert.deepEqual([x.status, y.status].sort(), [200, 409]);
  const r1 = await report(), p = await prod(id);
  for (const k of ['sales', 'cost', 'other']) assert.equal(r1.totals[k], r0.totals[k]);
  assert.equal(r1.cash, r0.cash);
  assert.deepEqual([p.qty, p.value, await balance(c)], [10000, 10000, 0]);
  const d = ok(await admin('GET', `/docs/${s._id}`));
  assert.equal(d.status, 'cancelled');
  assert.match(d.cancelledBy.number, /^AN-/);
});

test('المرتجعات: لا تتجاوز المباع، والتخفيض موزع بالضبط', async () => {
  const id = await mk({ qty: 10000, cost: 999 }), c = await party('customer');
  const s = ok(await admin('POST', '/sales', { partyId: c, paid: 0, discount: 100, lines: [{ productId: id, unit: 'حبة', qty: 3000 }] }));
  for (let i = 0; i < 3; i++) ok(await admin('POST', `/docs/${s._id}/return`, { paid: 0, lines: [{ index: 0, qty: 1000 }] }));
  bad(await admin('POST', `/docs/${s._id}/return`, { paid: 0, lines: [{ index: 0, qty: 1000 }] }), 400);
  assert.equal(await balance(c), 0);
  assert.deepEqual([(await prod(id)).qty, (await prod(id)).value], [10000, 9990]);
  bad(await admin('POST', `/docs/${s._id}/cancel`, { reason: 'x' }), 409);
});

test('إلغاء شراء بعد البيع منه: النتيجة المالية تبقى متوازنة', async () => {
  const s = await party('supplier'), id = await mk();
  const buy = async (price) => ok(await admin('POST', '/purchases', { partyId: s, paid: 0, lines: [{ productId: id, unit: 'حبة', qty: 10000, price }] }));
  const r0 = await report();
  await buy(1000); const second = await buy(2000);
  ok(await admin('POST', '/sales', { paid: 20000, lines: [{ productId: id, unit: 'حبة', qty: 10000 }] }));
  ok(await admin('POST', `/docs/${second._id}/cancel`, { reason: 'خطأ' }));
  const r1 = await report(), net = (r) => r.totals.sales - r.totals.cost + r.totals.other;
  assert.equal(net(r1) - net(r0), 10000); // بيع 200 − شراء 100
  assert.deepEqual([(await prod(id)).qty, (await prod(id)).value], [0, 0]);
});

test('4: كل تعديل مسجل بالقيمة القديمة والجديدة', async () => {
  const id = await mk();
  ok(await admin('PUT', `/products/${id}`, { name: 'معدل', baseUnit: 'حبة', units: [], price: 3333 }));
  const e = ok(await admin('GET', '/audit')).rows[0];
  assert.deepEqual([e.before.price, e.after.price, e.user.name], [2000, 3333, 'مدير']);
});

test('7: كميات عشرية وتحويل الوحدات', async () => {
  const id = await mk({ baseUnit: 'متر', price: 350, units: [{ name: 'لفة', factor: 100000, price: 30000 }], qty: 200000, cost: 200 });
  ok(await admin('POST', '/sales', { paid: 875, lines: [{ productId: id, unit: 'متر', qty: 2500 }] }));
  ok(await admin('POST', '/sales', { paid: 30000, lines: [{ productId: id, unit: 'لفة', qty: 1000 }] }));
  assert.equal((await prod(id)).qty, 97500);
  bad(await admin('POST', '/sales', { paid: 15000, lines: [{ productId: id, unit: 'لفة', qty: 500 }] }), 400);
  bad(await admin('PUT', `/products/${id}`, { name: 'x', baseUnit: 'كيلو', units: [], price: 1 }), 409);
});

test('8: منتج له حركات لا يُحذف، ويُعطَّل', async () => {
  const id = await mk({ qty: 1000, cost: 100 }), free = await mk();
  bad(await admin('DELETE', `/products/${id}`), 409);
  assert.ok(await prod(id));
  ok(await admin('DELETE', `/products/${free}`));
  ok(await admin('PUT', `/products/${id}`, { name: 'off', baseUnit: 'حبة', units: [], price: 2000, active: false }));
  bad(await admin('POST', '/sales', { paid: 2000, lines: [{ productId: id, unit: 'حبة', qty: 1000 }] }), 409);
});

test('9: صلاحيات البائع', async () => {
  const id = await mk({ qty: 10000, cost: 100 }), line = { productId: id, unit: 'حبة', qty: 1000 };
  for (const p of ['/report', '/cash', '/audit', '/users', '/backup', '/parties?kind=supplier', '/docs?types=purchase']) bad(await seller('GET', p), 403);
  bad(await seller('POST', '/expenses', { category: 'الماء', amount: 100 }), 403);
  bad(await seller('POST', '/sales', { paid: 1, lines: [{ ...line, price: 1 }] }), 403);
  bad(await seller('POST', '/sales', { paid: 1000, discount: 1000, lines: [line] }), 403);
  const s = ok(await seller('POST', '/sales', { paid: 2000, lines: [line] }));
  bad(await seller('POST', `/docs/${s._id}/cancel`, { reason: 'x' }), 403);
  const d = ok(await seller('GET', `/docs/${s._id}`));
  assert.equal(d.r, undefined); assert.equal(d.lines[0].cost, undefined);
  assert.equal(ok(await seller('GET', '/products'))[0].value, undefined);
  bad(await client()('GET', '/products'), 401);
  const token = ok(await admin('GET', `/docs/${s._id}`)).token;
  assert.ok(!JSON.stringify(ok(await client()('GET', `/public/invoice/${token}`))).includes('cost'));
});

test('10: أرقام فريدة تحت الضغط، ولا بيع فوق المخزون، ولا تكرار لنفس الطلب', async () => {
  const id = await mk({ qty: 8000, cost: 100 }), b = { paid: 2000, lines: [{ productId: id, unit: 'حبة', qty: 1000 }] };
  const rs = await Promise.all(Array.from({ length: 12 }, () => seller('POST', '/sales', b)));
  const good = rs.filter((r) => r.status === 200);
  assert.equal(good.length, 8);
  assert.ok(rs.every((r) => [200, 409].includes(r.status)));
  assert.equal(new Set(good.map((r) => r.d.number)).size, 8);
  const id2 = await mk({ qty: 8000, cost: 100 }); b.lines[0].productId = id2;
  const [x, y] = await Promise.all([1, 2].map(() => seller('POST', '/sales', b, 'same-key')));
  assert.equal(ok(x).number, ok(y).number);
  assert.equal((await prod(id2)).qty, 7000);
});

test('سقف الكريدي، الصندوق لا ينزل تحت الصفر، والإغلاق يسجل الفرق', async () => {
  const id = await mk({ qty: 10000, cost: 100 }), c = await party('customer', { creditLimit: 3000 }), line = { productId: id, unit: 'حبة', qty: 1000 };
  ok(await seller('POST', '/sales', { partyId: c, paid: 0, lines: [line] }));
  bad(await seller('POST', '/sales', { partyId: c, paid: 0, lines: [line] }), 409);
  bad(await seller('POST', '/sales', { paid: 0, lines: [line] }), 400);
  bad(await admin('POST', '/expenses', { category: 'الكراء', amount: 999999999 }), 409);
  const { cash } = await report();
  const cl = ok(await admin('POST', '/cash/close', { counted: cash - 500 }));
  assert.equal(ok(await admin('GET', `/docs/${cl._id}`)).diff, -500);
  assert.equal((await report()).cash, cash - 500);
});

test('المدن: مخزون وصندوق وزبائن كل مدينة مستقلون', async () => {
  const aga = client('agadir'), all = client(''), sel2 = client('marrakech'); // البائع يرسل مدينة أخرى ويُتجاهل ذلك
  for (const c of [aga, all]) ok(await c('POST', '/login', { username: 'boss', password: 'password1' }));
  bad(await admin('POST', '/users', { name: 'x', username: 'nocity', password: 'password3', role: 'seller' }), 400);
  ok(await admin('POST', '/users', { name: 'بائع أكادير', username: 'aga', password: 'password3', role: 'seller', branch: 'agadir' }));
  ok(await sel2('POST', '/login', { username: 'aga', password: 'password3' }));
  const id = await mk({ qty: 10000, cost: 1000 }), line = { productId: id, unit: 'حبة', qty: 1000 }, body = { paid: 2000, lines: [line] };
  const seen = async (c) => ok(await c('GET', '/products')).find((p) => p._id === id);
  assert.equal((await seen(sel2)).qty, 0); assert.equal((await seen(sel2)).byBranch, undefined);
  bad(await sel2('POST', '/sales', body), 409);
  bad(await sel2('POST', '/sales', { ...body, branch: 'marrakech' }), 409);
  bad(await all('POST', '/sales', body), 400); // «الكل» لا تكفي لتسجيل عملية

  // النقل: نفس التكلفة، بلا أثر على النتيجة
  const before = ok(await all('GET', '/report'));
  bad(await seller('POST', '/stock/transfer', { from: 'marrakech', to: 'agadir', lines: [line], transport: TRUCK }), 403);
  bad(await admin('POST', '/stock/transfer', { from: 'agadir', to: 'marrakech', lines: [line], transport: TRUCK }), 409);
  const t = ok(await all('POST', '/stock/transfer', { from: 'marrakech', to: 'agadir', lines: [{ ...line, qty: 4000 }], transport: TRUCK }));
  ok(await sel2('POST', `/docs/${t._id}/receive`, { lines: [{ qty: 4000 }] }));
  const after = ok(await all('GET', '/report'));
  assert.deepEqual(after.totals, before.totals); assert.equal(after.stockValue, before.stockValue);
  assert.deepEqual((await seen(all)).byBranch, { marrakech: 6000, agadir: 4000 });
  assert.deepEqual([(await seen(aga)).qty, (await seen(aga)).value], [4000, 4000]);
  for (const c of [admin, aga]) assert.ok(ok(await c('GET', '/docs?types=stock_transfer')).rows.some((d) => d._id === t._id));

  // بيع أكادير يدخل صندوق أكادير فقط، ولا يراه بائع مراكش
  const mar = (await report()).cash, s = ok(await sel2('POST', '/sales', body));
  assert.equal((await report()).cash, mar);
  assert.equal(ok(await aga('GET', '/cash')).cash, 2000);
  assert.equal((await seen(admin)).qty, 6000);
  bad(await seller('GET', `/docs/${s._id}`), 404); ok(await sel2('GET', `/docs/${s._id}`));
  assert.ok(!ok(await seller('GET', '/docs?types=sale')).rows.some((d) => d._id === s._id));

  // زبائن وديون
  const c = ok(await sel2('POST', '/parties', { kind: 'customer', name: 'زبون أكادير' }))._id;
  ok(await sel2('POST', '/sales', { ...body, paid: 0, partyId: c }));
  bad(await seller('GET', `/parties/${c}`), 404);
  bad(await seller('POST', '/payments', { kind: 'customer', partyId: c, amount: 100 }), 404);
  bad(await seller('POST', '/sales', { ...body, paid: 0, partyId: c }), 404);
  assert.ok(!ok(await seller('GET', '/parties?kind=customer')).some((p) => p._id === c));
  ok(await admin('POST', '/payments', { kind: 'customer', partyId: c, amount: 500 })); // المدير من مراكش: يدخل صندوق أكادير
  assert.equal(ok(await aga('GET', '/cash')).cash, 2500);
  ok(await admin('POST', `/docs/${s._id}/cancel`, { reason: 'خطأ' })); // الإلغاء يرجع إلى مدينة البيع
  assert.equal((await seen(aga)).qty, 3000); assert.equal((await seen(admin)).qty, 6000);
  assert.equal(ok(await aga('GET', '/cash')).cash, 500);
});

test('فاتورة الشراء مرتبطة بمدينة واحدة: السلعة تدخل لمخزونها والمال يخرج من صندوقها', async () => {
  const aga = client('agadir'), all = client('');
  for (const c of [aga, all]) ok(await c('POST', '/login', { username: 'boss', password: 'password1' }));
  ok(await aga('POST', '/cash/move', { type: 'cash_in', amount: 100000, account: 'cash' }));
  const s = await party('supplier'), id = await mk(), debt = () => balance(s);
  const at = async (c) => { const p = ok(await c('GET', '/products')).find((x) => x._id === id); return [p.qty, p.value]; };
  const cash = async (c) => ok(await c('GET', '/cash')).cash, m0 = await cash(admin), a0 = await cash(aga);
  const line = (qty, branch) => ({ productId: id, unit: 'حبة', qty, price: 1000, ...(branch && { branch }) });
  bad(await all('POST', '/purchases', { partyId: s, paid: 0, lines: [line(1000)] }), 400); // «الكل» لا تكفي: اختر المدينة
  bad(await all('POST', '/purchases', { partyId: s, paid: 0, branch: 'marrakech', supplierDate: '2026-99-99', lines: [line(1000)] }), 400);
  bad(await seller('POST', '/purchases', { partyId: s, paid: 0, branch: 'marrakech', lines: [line(1000)] }), 403);
  bad(await all('POST', '/purchases', { partyId: s, paid: 0, branch: 'marrakech', lines: [line(1000), line(2000, 'agadir')] }), 400); // لا توزيع على مدينتين
  const d = ok(await all('POST', '/purchases', { partyId: s, paid: 30000, discount: 10000, branch: 'agadir', supplierDate: '2026-12-01', lines: [line(100000)] }));
  assert.deepEqual([await at(admin), await at(aga)], [[0, 0], [100000, 90000]]); // كلها في أكادير
  assert.deepEqual([await cash(admin), await cash(aga), await debt()], [m0, a0 - 30000, 60000]); // المال من أكادير
  assert.ok(ok(await aga('GET', '/docs?types=purchase')).rows.some((x) => x._id === d._id));
  assert.ok(!ok(await admin('GET', '/docs?types=purchase')).rows.some((x) => x._id === d._id)); // لا تظهر في مراكش
  ok(await all('POST', `/docs/${d._id}/return`, { paid: 0, lines: [{ index: 0, qty: 10000 }] }));
  assert.deepEqual([await at(aga), await debt()], [[90000, 81000], 51000]);
  const d2 = ok(await all('POST', '/purchases', { partyId: s, paid: 0, branch: 'marrakech', lines: [line(2000)] }));
  assert.deepEqual((await at(admin))[0], 2000);
  ok(await all('POST', `/docs/${d2._id}/cancel`, { reason: 'خطأ' }));
  assert.deepEqual([(await at(admin))[0], (await at(aga))[0], await debt()], [0, 90000, 51000]);
});
test('المالية: حركات الصندوق والبنك منفصلة', async () => {
  const c0 = ok(await admin('GET', '/cash?account=cash')), b0 = ok(await admin('GET', '/cash?account=bank'));
  ok(await admin('POST', '/cash/move', { type: 'transfer', amount: 1500, account: 'cash' }));
  const c1 = ok(await admin('GET', '/cash?account=cash')), b1 = ok(await admin('GET', '/cash?account=bank'));
  assert.deepEqual([c1.out - c0.out, c1.in - c0.in, b1.in - b0.in, b1.bank - b0.bank, c1.cash - c0.cash], [-1500, 0, 1500, 1500, -1500]);
  assert.ok(b1.moves.length && b1.moves.every((m) => m.account === 'bank') && c1.moves.every((m) => m.account === 'cash'));
  bad(await admin('GET', '/cash?account=x'), 400);
  bad(await seller('GET', '/cash?account=bank'), 403);
});

test('بيانات ما قبل المدن تنتقل إلى مراكش مرة واحدة', async () => {
  const name = 'legacy', db = new MongoClient(mongo.getUri()); await db.connect();
  const d = db.db(name);
  await d.collection('products').insertOne({ name: 'قديم', qty: 5000, value: 700 });
  await d.collection('accounts').insertMany([{ _id: 'cash', balance: 900 }, { _id: 'bank', balance: 50 }]);
  await d.collection('docs').insertOne({ type: 'sale', number: 'FV-1' });
  for (let i = 0; i < 2; i++) { await close(); await connect(mongo.getUri(), name); }
  const p = await col('products').findOne({});
  assert.deepEqual([p.stock, p.qty], [{ marrakech: { qty: 5000, value: 700 } }, undefined]);
  assert.deepEqual(Object.fromEntries((await col('accounts').find().toArray()).map((a) => [a._id, a.balance])), { 'marrakech:cash': 900, 'marrakech:bank': 50, 'agadir:cash': 0, 'agadir:bank': 0 });
  assert.equal((await col('docs').findOne({})).branch, 'marrakech');
  await close(); await connect(mongo.getUri(), 'test'); await db.close();
});

test('مجموع الحركات يساوي الأرصدة دائمًا', async () => {
  const sum = async (c, by, f) => Object.fromEntries((await col(c).aggregate([{ $group: { _id: by.length > 1 ? { $concat: by.flatMap((k, i) => [...(i ? [':'] : []), { $toString: `$${k}` }]) } : `$${by[0]}`, s: { $sum: `$${f}` } } }]).toArray()).map((x) => [x._id, x.s]));
  const q = await sum('stockMoves', ['branch', 'productId'], 'qty'), v = await sum('stockMoves', ['branch', 'productId'], 'value'), b = await sum('partyMoves', ['partyId'], 'amount'), a = await sum('cashMoves', ['branch', 'account'], 'amount');
  for (const p of await col('products').find().toArray()) for (const b of ['marrakech', 'agadir']) assert.deepEqual([p.stock[b]?.qty ?? 0, p.stock[b]?.value ?? 0], [q[`${b}:${p._id}`] ?? 0, v[`${b}:${p._id}`] ?? 0]);
  for (const p of await col('parties').find().toArray()) assert.equal(p.balance, b[p._id] ?? 0);
  for (const p of await col('accounts').find().toArray()) assert.equal(p.balance, a[p._id] ?? 0);
});

test('المبلغ بالحروف الفرنسية', () => {
  for (const [n, w] of [[379500, 'trois mille sept cent quatre-vingt-quinze dirhams'], [100, 'un dirham'], [8000, 'quatre-vingts dirhams'], [20000, 'deux cents dirhams'], [7100, 'soixante et onze dirhams'], [9100, 'quatre-vingt-onze dirhams'], [2105, 'vingt et un dirhams et cinq centimes'], [8000000, 'quatre-vingt mille dirhams'], [100000, 'mille dirhams'], [20000000, 'deux cent mille dirhams'], [100000000, 'un million de dirhams'], [50, 'zéro dirham et cinquante centimes']]) assert.equal(dirhams(n), w);
});

test('المرجع: فريد، يظهر في البون، والاستيراد لا يكرر', async () => {
  const id = await mk({ ref: 'SIL NR', qty: 1000, cost: 100 });
  bad(await admin('POST', '/products', { name: 'x', baseUnit: 'حبة', units: [], price: 1, ref: 'SIL NR' }), 409);
  await mk(); await mk(); // بدون مرجع: لا تعارض
  const d = ok(await admin('GET', `/docs/${ok(await admin('POST', '/sales', { paid: 2000, lines: [{ productId: id, unit: 'حبة', qty: 1000 }] }))._id}`));
  assert.match(d.number, /^BL-MRK-\d{4}-\d{5}$/); assert.equal(d.lines[0].ref, 'SIL NR');
  assert.deepEqual(await importCatalogue(), { added: 38, skipped: 1 });
  assert.deepEqual(await importCatalogue(), { added: 0, skipped: 39 });
  assert.equal(ok(await admin('GET', '/products')).find((p) => p.ref === 'R-L-M').price, 105);
});

test('الفاتورة: تجمع البونات وتزيد الضريبة، والسنة الماضية إلى نهاية يناير فقط', async () => {
  const at = (s) => new Date(s), yes = (a, b) => assert.equal(canInvoice(at(a), at(b)), true), no = (a, b) => assert.equal(canInvoice(at(a), at(b)), false);
  yes('2026-03-01', '2026-12-31'); yes('2026-12-31', '2027-01-31T20:00:00Z'); no('2026-12-31', '2027-02-01T12:00:00Z'); no('2026-05-01', '2028-01-05'); yes('2027-01-02', '2027-02-05');
  const id = await mk({ qty: 100000, cost: 500 }), c = await party('customer', { ice: '001' }), other = await party('customer');
  const line = (q) => [{ productId: id, unit: 'حبة', qty: q * 1000 }], sell = async (o) => ok(await admin('POST', '/sales', { partyId: c, paid: 0, lines: line(5), ...o }))._id;
  const a = await sell(), b = await sell({ discount: 1001 }), old = await sell(), anon = await sell({ partyId: undefined, paid: 10000 });
  ok(await admin('POST', `/docs/${a}/return`, { lines: [{ index: 0, qty: 1000 }], paid: 0 }));
  const before = await report(), stock = (await prod(id)).qty, debt = await balance(c); // 8000 + 8999 + 10000
  assert.equal(debt, 26999);
  assert.equal(ok(await admin('GET', `/invoiceable/${c}`)).length, 3);
  bad(await seller('POST', '/invoices', { partyId: c, sales: [a] }), 403);
  bad(await admin('POST', '/invoices', { partyId: other, sales: [a] }), 409);
  bad(await admin('POST', '/invoices', { partyId: c, sales: [] }), 400);
  const set = (d) => col('docs').updateOne({ _id: new ObjectId(old) }, { $set: { at: d } }), y = new Date().getFullYear();
  await set(new Date(y - 2, 5, 1));
  assert.match(bad(await admin('POST', '/invoices', { partyId: c, sales: [old] }), 409), /انتهى أجل/);
  assert.match(bad(await admin('POST', '/invoices', { partyId: c, sales: [a, old] }), 409), /سنتين|انتهى أجل/);
  assert.equal(ok(await admin('GET', `/invoiceable/${c}`)).length, 2);
  const f = ok(await admin('POST', '/invoices', { partyId: c, sales: [a, b], paid: 0 }))._id, d = ok(await admin('GET', `/docs/${f}`));
  assert.deepEqual([d.subtotal, d.discount, d.ht, d.tva, d.total, d.lines.length], [18000, 1001, 16999, 3400, 20399, 2]);
  assert.match(d.number, /^FAC-MRK-\d{4}-00001$/);
  assert.equal(await balance(c), debt + 3400);
  const now = await report();
  assert.deepEqual([now.totals.sales, now.cash, now.totals.tva, (await prod(id)).qty], [before.totals.sales, before.cash, 3400, stock]); // لا بيع مضاعف
  bad(await admin('POST', '/invoices', { partyId: c, sales: [a] }), 409);
  bad(await admin('POST', `/docs/${a}/cancel`, { reason: 'x' }), 409);
  bad(await admin('POST', `/docs/${b}/return`, { lines: [{ index: 0, qty: 1000 }], paid: 0 }), 409);
  bad(await seller('GET', `/docs/${f}`), 404);
  const pub = await (await fetch(`${base}/public/invoice/${d.token}`)).json();
  assert.equal(pub.doc.total, 20399); assert.equal(JSON.stringify(pub).includes('cost'), false);
  ok(await admin('POST', `/docs/${f}/cancel`, { reason: 'x' }));
  assert.equal(await balance(c), debt); assert.equal((await report()).totals.tva, 0);
  const g = ok(await admin('POST', '/invoices', { partyId: c, sales: [a, b], paid: 3400 }))._id; // الضريبة مؤداة نقدًا
  assert.equal(await balance(c), debt); assert.equal((await report()).cash, before.cash + 3400);
  ok(await admin('POST', `/docs/${g}/cancel`, { reason: 'x' }));
  assert.deepEqual([await balance(c), (await report()).cash], [debt, before.cash]);
  const [p, q] = await Promise.all([1, 2].map(() => admin('POST', '/invoices', { partyId: c, sales: [a, b] })));
  assert.deepEqual([p.status, q.status].sort(), [200, 409]);
  ok(await admin('POST', '/invoices', { partyId: other, sales: [anon] })); // بون زبون عابر
});

test('جرد السنة: من الحركات، وكل سنة وحدها', async () => {
  const id = await mk({ qty: 10000, cost: 100 }), y = new Date().getFullYear(), get = async (yy, who = admin) => ok(await who('GET', `/inventory/${yy}`)).rows.find((r) => r._id === id);
  await col('stockMoves').updateMany({ productId: new ObjectId(id) }, { $set: { at: new Date(y - 1, 5, 1) } });
  ok(await admin('POST', '/sales', { paid: 6000, lines: [{ productId: id, unit: 'حبة', qty: 3000 }] }));
  const tr = ok(await admin('POST', '/stock/transfer', { from: 'marrakech', to: 'agadir', lines: [{ productId: id, unit: 'حبة', qty: 2000 }], transport: TRUCK }));
  ok(await admin('POST', `/docs/${tr._id}/receive`, { lines: [{ qty: 2000 }] }));
  const v = (r) => [r.start, r.in, r.out, r.end, r.value];
  assert.deepEqual(v(await get(y - 1)), [0, 10000, 0, 10000, 1000]);
  assert.deepEqual(v(await get(y)), [10000, 0, -5000, 5000, 500]);
  const all = client(''); ok(await all('POST', '/login', { username: 'boss', password: 'password1' }));
  assert.deepEqual(v(await get(y, all)), [10000, 0, -3000, 7000, 700]);
  bad(await seller('GET', `/inventory/${y}`), 403);
});

test('كل نص عربي في الواجهة والخادم له ترجمة فرنسية', () => {
  const missing = [...texts()].filter(([t]) => [...t].length > 1 && t !== '٠١٢٣٤٥٦٧٨٩' && /[؀-ۿ]/.test(toFrench(t)) ).map(([t, f]) => `${f}: ${t}`);
  assert.deepEqual(missing, []);
  assert.equal(toFrench('المخزون غير كافٍ في أكادير: SIL NR (المتوفر 3 حبة)'), 'Stock insuffisant à Agadir : SIL NR (disponible 3 pièce)');
  assert.equal(toFrench(' بون)'), ' BL)'); assert.equal(toFrench('محمد'), 'محمد');
});

test('لوحة القيادة: أرقام المدينة فقط، والبائع لا يرى الموردين', async () => {
  const a = ok(await admin('GET', '/dashboard')), s = ok(await seller('GET', '/dashboard'));
  assert.equal(a.sales, await col('docs').countDocuments({ type: 'sale', status: 'confirmed', branch: 'marrakech' }));
  assert.deepEqual([s.sales, s.debt, 'suppliers' in s, 'invoices' in s], [a.sales, a.debt, false, false]);
  assert.ok(ok(await admin('GET', '/docs?types=sale&status=cancelled')).rows.every((d) => d.status === 'cancelled'));
});

test('الدوفي والطلبية: بلا أثر، ثم يتحولان إلى بيع بأثمنتهما', async () => {
  const id = await mk({ qty: 100000, cost: 500 }), c = await party('customer'), other = await party('customer');
  const l = (q, price) => [{ productId: id, unit: 'حبة', qty: q * 1000, ...(price && { price }) }], doc = async (i) => ok(await admin('GET', `/docs/${i}`));
  const before = await report(), stock = (await prod(id)).qty;
  bad(await seller('POST', '/promises', { type: 'quote', lines: l(10, 1500) }), 403); // البائع لا يغير الثمن
  bad(await admin('POST', '/promises', { type: 'order', lines: l(1) }), 400); // طلبية بلا زبون
  const q = ok(await admin('POST', '/promises', { type: 'quote', partyId: c, lines: l(10, 1500), discount: 3000, due: '2030-01-01', withTva: true }))._id;
  const now = await report();
  assert.deepEqual([now.totals, now.cash, (await prod(id)).qty, await balance(c)], [before.totals, before.cash, stock, 0]);
  assert.match((await doc(q)).number, /^DV-/);
  // دوفي ← طلبية، والبائع يحتفظ بالثمن والتخفيض المتفق عليهما
  bad(await seller('POST', '/promises', { type: 'order', from: q, partyId: other, lines: l(10, 1500) }), 409);
  const o = ok(await seller('POST', '/promises', { type: 'order', from: q, partyId: c, lines: l(10, 1500), discount: 3000 }))._id;
  assert.equal((await doc(q)).stage, 'done');
  bad(await admin('POST', '/promises', { type: 'order', from: q, partyId: c, lines: l(1, 1500) }), 409);
  bad(await admin('POST', `/docs/${q}/cancel`, { reason: 'x' }), 409);
  // تسليم على مرتين
  const s1 = ok(await seller('POST', '/sales', { from: o, partyId: c, paid: 0, lines: l(4, 1500), discount: 1200 }))._id;
  assert.deepEqual([(await doc(o)).stage, (await doc(o)).lines[0].doneQty, await balance(c)], ['open', 4000, 4800]);
  bad(await seller('POST', '/sales', { from: o, partyId: c, paid: 0, lines: l(1, 1500), discount: 1200 }), 403);
  bad(await seller('POST', '/sales', { partyId: c, paid: 0, lines: l(1, 1500) }), 403); // بدون طلبية: الثمن المسجل فقط
  const s2 = ok(await seller('POST', '/sales', { from: o, partyId: c, paid: 0, lines: l(6, 1500), discount: 1800 }))._id;
  assert.equal((await doc(o)).stage, 'done'); assert.equal((await prod(id)).qty, stock - 10000);
  bad(await admin('POST', '/sales', { from: o, partyId: c, paid: 0, lines: l(1, 1500) }), 409);
  // إلغاء البيع يعيد فتح الطلبية
  ok(await admin('POST', `/docs/${s2}/cancel`, { reason: 'x' }));
  assert.deepEqual([(await doc(o)).stage, (await doc(o)).lines[0].doneQty, (await doc(o)).next.length], ['open', 4000, 1]);
  bad(await seller('POST', `/docs/${s1}/cancel`, { reason: 'x' }), 403);
  bad(await seller('POST', `/docs/${o}/cancel`, { reason: 'x' }), 409);
  ok(await admin('POST', `/docs/${s1}/cancel`, { reason: 'x' }));
  ok(await seller('POST', `/docs/${o}/cancel`, { reason: 'x' })); // البائع يلغي طلبية مدينته
  assert.deepEqual([(await doc(q)).stage, await balance(c), (await prod(id)).qty], ['open', 0, stock]);
  ok(await seller('POST', '/sales', { from: q, partyId: c, paid: 0, lines: l(10, 1500), discount: 3000 }));
  assert.equal(ok(await seller('GET', '/docs?types=quote&stage=open')).rows.length, 0);
  const aga = client('agadir'); ok(await aga('POST', '/login', { username: 'boss', password: 'password1' }));
  const far = ok(await aga('POST', '/promises', { type: 'quote', lines: l(1) }))._id;
  bad(await seller('GET', `/docs/${far}`), 404); bad(await seller('POST', `/docs/${far}/cancel`, { reason: 'x' }), 403); bad(await seller('POST', '/sales', { from: far, paid: 2000, lines: l(1) }), 404);
  const two = ok(await admin('POST', '/promises', { type: 'order', partyId: c, lines: l(5) }))._id;
  const r = await Promise.all([1, 2].map(() => admin('POST', '/sales', { from: two, partyId: c, paid: 0, lines: l(5) })));
  assert.deepEqual(r.map((x) => x.status).sort(), [200, 409]); // لا تسليم مرتين
});

test('التسبيق: يدخل الصندوق، يُخصم من البون، ويعود بالإلغاء', async () => {
  const id = await mk({ qty: 100000, cost: 500 }), c = await party('customer'), l = (q) => [{ productId: id, unit: 'حبة', qty: q * 1000 }];
  const doc = async (i) => ok(await admin('GET', `/docs/${i}`)), cash = async () => (await report()).cash, start = await cash(), sales = (await report()).totals.sales;
  bad(await admin('POST', '/promises', { type: 'quote', partyId: c, lines: l(1), advance: 100 }), 400);
  bad(await admin('POST', '/promises', { type: 'order', partyId: c, lines: l(10), advance: 20001 }), 400);
  const o = ok(await seller('POST', '/promises', { type: 'order', partyId: c, lines: l(10), advance: 5000 }))._id; // 200 درهم، 50 تسبيق
  assert.deepEqual([await cash(), await balance(c), (await report()).totals.sales], [start + 5000, -5000, sales]); // ليس بيعًا بعد
  ok(await seller('POST', `/docs/${o}/advance`, { amount: 3000, account: 'cash' }));
  bad(await seller('POST', `/docs/${o}/advance`, { amount: 12001, account: 'cash' }), 400);
  const [r1, r2] = (await doc(o)).deposits;
  bad(await admin('POST', `/docs/${o}/cancel`, { reason: 'x' }), 409);
  bad(await seller('POST', `/docs/${r1._id}/cancel`, { reason: 'x' }), 403);
  // تسليم 3 (60 درهمًا) كلها من التسبيق، ثم الباقي
  bad(await seller('POST', '/sales', { from: o, partyId: c, paid: 1, advance: 6000, lines: l(3) }), 400);
  const s1 = ok(await seller('POST', '/sales', { from: o, partyId: c, paid: 0, advance: 6000, lines: l(3) }))._id;
  assert.equal(await balance(c), -2000);
  bad(await seller('POST', '/sales', { from: o, partyId: c, paid: 0, advance: 2001, lines: l(7) }), 400); // لم يبق إلا 20
  bad(await seller('POST', '/sales', { partyId: c, paid: 0, advance: 1, lines: l(1) }), 400);
  bad(await admin('POST', `/docs/${r1._id}/cancel`, { reason: 'x' }), 409);
  const s2 = ok(await seller('POST', '/sales', { from: o, partyId: c, paid: 12000, advance: 2000, lines: l(7) }))._id;
  assert.deepEqual([await balance(c), await cash(), (await doc(o)).stage, (await doc(o)).advanceUsed], [0, start + 20000, 'done', 8000]);
  for (const s of [s2, s1]) ok(await admin('POST', `/docs/${s}/cancel`, { reason: 'x' }));
  assert.deepEqual([await balance(c), await cash(), (await doc(o)).advanceUsed], [-8000, start + 8000, 0]);
  for (const r of [r1, r2]) ok(await admin('POST', `/docs/${r._id}/cancel`, { reason: 'x' }));
  assert.deepEqual([await balance(c), await cash(), (await doc(o)).advance], [0, start, 0]);
  ok(await admin('POST', `/docs/${o}/cancel`, { reason: 'x' }));
});

test('الأداء البنكي: رقم الشيك أو الوصل وصورته', async () => {
  const id = await mk({ price: 10000, qty: 3000, cost: 5000 }), c = await party('customer');
  ok(await seller('POST', '/sales', { partyId: c, paid: 0, lines: [{ productId: id, unit: 'حبة', qty: 3000 }] }));
  bad(await seller('POST', '/payments', { kind: 'customer', partyId: c, amount: 100, account: 'bank', pay: { method: 'cheque', ref: '' } }), 400);
  bad(await seller('POST', '/payments', { kind: 'customer', partyId: c, amount: 100, account: 'bank', pay: { method: 'transfer', ref: 'V1', image: 'data:text/html;base64,AAAA' } }), 400);
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const r = ok(await seller('POST', '/payments', { kind: 'customer', partyId: c, amount: 100, account: 'bank', pay: { method: 'transfer', ref: 'VIR-77', image: png } }));
  const d = ok(await seller('GET', `/docs/${r._id}`));
  assert.equal(d.pay.method, 'transfer'); assert.equal(d.pay.ref, 'VIR-77'); assert.ok(d.pay.proof);
  const ch = ok(await seller('POST', '/payments', { kind: 'customer', partyId: c, amount: 100, account: 'cash', pay: { method: 'cheque', ref: 'X' } }));
  assert.equal(ok(await seller('GET', `/docs/${ch._id}`)).pay, undefined);
});

test('كل مستخدم يغير كلمة سره بنفسه، والجلسات الأخرى تُغلق', async () => {
  ok(await admin('POST', '/users', { name: 'بائع2', username: 'pwuser', password: 'oldpass11', role: 'seller', branch: 'agadir' }));
  const a = client('agadir'), b = client('agadir');
  ok(await a('POST', '/login', { username: 'pwuser', password: 'oldpass11' }));
  ok(await b('POST', '/login', { username: 'pwuser', password: 'oldpass11' }));
  bad(await a('POST', '/password', { current: 'wrong', password: 'newpass22' }), 403);
  bad(await a('POST', '/password', { current: 'oldpass11', password: 'short' }), 400);
  ok(await a('POST', '/password', { current: 'oldpass11', password: 'newpass22' }));
  ok(await a('GET', '/dashboard'));
  bad(await b('GET', '/dashboard'), 401);
  bad(await client()('POST', '/login', { username: 'pwuser', password: 'oldpass11' }), 401);
  ok(await client()('POST', '/login', { username: 'pwuser', password: 'newpass22' }));
  bad(await client()('POST', '/password', { current: 'x', password: 'newpass33' }), 401);
});

test('البنك لا ينزل تحت الصفر', async () => {
  const { bank } = ok(await admin('GET', '/cash?account=bank'));
  bad(await admin('POST', '/expenses', { amount: bank + 1, category: 'أخرى', note: 'x', account: 'bank' }), 409);
  bad(await admin('POST', '/cash/move', { type: 'transfer', amount: bank + 1, account: 'bank' }), 409);
});

test('محاولات الدخول محدودة أيضًا لكل اسم مستخدم', async () => {
  const { limitLogin } = await import('../server/auth.js');
  for (let i = 0; i < 10; i++) limitLogin({ ip: `10.0.0.${i}` }, 'target').bad();
  assert.throws(() => limitLogin({ ip: '10.9.9.9' }, 'target'), { status: 429 });
  assert.doesNotThrow(() => limitLogin({ ip: '10.9.9.9' }, 'other'));
});

test('الشعار: المدير وحده يرفعه، ويظهر في الفاتورة العامة', async () => {
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  bad(await seller('PUT', '/logo', { image: png }), 403);
  bad(await admin('PUT', '/logo', { image: 'data:text/html;base64,AAAA' }), 400);
  ok(await admin('PUT', '/logo', { image: png }));
  const { shop } = ok(await admin('GET', '/me'));
  assert.ok(shop.logo);
  const r = await fetch(`${base}/logo`);
  assert.equal(r.headers.get('content-type'), 'image/png');
  ok(await admin('PUT', '/logo', { image: null }));
  assert.equal((await fetch(`${base}/logo`)).status, 404);
});


test('النسخة اليومية بالبريد: كلمة السر لا تخرج، والملف يصل مضغوطًا', async () => {
  const net = await import('node:net'), { gunzipSync } = await import('node:zlib');
  let got = '', auth = '';
  const smtp = net.createServer((s) => {
    let data = false, buf = '';
    s.write('220 hi\r\n');
    s.on('data', (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf('\r\n')) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 2);
        if (data) { if (line === '.') { data = false; s.write('250 ok\r\n'); } else got += `${line}\n`; continue; }
        if (line.startsWith('AUTH')) { auth = line; s.write(Buffer.from(line.slice(11), 'base64').toString().endsWith('abcdabcdabcdabcd') ? '235 ok\r\n' : '535 bad\r\n'); }
        else if (line === 'DATA') { data = true; s.write('354 go\r\n'); }
        else if (line === 'QUIT') { s.end('221 bye\r\n'); }
        else s.write('250 ok\r\n');
      }
    });
  }).listen(0);
  Object.assign(process.env, { SMTP_HOST: '127.0.0.1', SMTP_PORT: String(smtp.address().port), SMTP_INSECURE: '1' });
  try {
    bad(await seller('GET', '/mail-backup'), 403);
    bad(await admin('POST', '/mail-backup/send', {}), 409);
    bad(await admin('PUT', '/mail-backup', { user: 'boss@gmail.com', pass: '123' }), 400);
    ok(await admin('PUT', '/mail-backup', { user: 'Boss@gmail.com', pass: 'abcd abcd abcd abcd', to: 'a@x.ma, b@x.ma' }));
    const st = ok(await admin('GET', '/mail-backup'));
    assert.deepEqual([st.configured, st.user, st.to, 'pass' in st], [true, 'boss@gmail.com', ['a@x.ma', 'b@x.ma'], false]);
    assert.ok(!JSON.stringify(ok(await admin('GET', '/backup'))).includes('abcdabcd'));
    const last = ok(await admin('POST', '/mail-backup/send', {}));
    assert.ok(last.attached && auth.startsWith('AUTH PLAIN'));
    const part = got.split(/--b[0-9a-f]+/)[2], file = part.split('\n\n')[1].replace(/\s/g, '');
    assert.ok(Array.isArray(JSON.parse(gunzipSync(Buffer.from(file, 'base64'))).products));
    ok(await admin('PUT', '/mail-backup', { user: 'boss@gmail.com', pass: 'wxyzwxyzwxyzwxyz' }));
    bad(await admin('POST', '/mail-backup/send', {}), 502);
    assert.ok(ok(await admin('GET', '/mail-backup')).error);
    ok(await admin('DELETE', '/mail-backup'));
  } finally { smtp.close(); for (const k of ['SMTP_HOST', 'SMTP_PORT', 'SMTP_INSECURE']) delete process.env[k]; }
});

test('مصروف «أخرى»: الشرح إجباري', async () => {
  bad(await admin('POST', '/expenses', { category: 'أخرى', amount: 100, note: '  ' }), 400);
  ok(await admin('POST', '/expenses', { category: 'أخرى', amount: 100, note: 'إصلاح الباب' }));
  ok(await admin('POST', '/expenses', { category: 'الماء', amount: 100 }));
});

test('بيع مع فاتورة مباشرة: بون وفاتورة في عملية واحدة', async () => {
  const id = await mk({ price: 10000, qty: 10000, cost: 5000 }), c = await party('customer', { ice: '001' });
  const line = [{ productId: id, unit: 'حبة', qty: 2000 }];
  bad(await seller('POST', '/sales', { partyId: c, paid: 20000, lines: line, invoice: true, tvaPaid: 4000 }), 403);
  bad(await admin('POST', '/sales', { paid: 20000, lines: line, invoice: true }), 400);
  const qty = (await prod(id)).qty;
  const r = ok(await admin('POST', '/sales', { partyId: c, paid: 20000, lines: line, invoice: true, tvaPaid: 4000 }));
  const inv = ok(await admin('GET', `/docs/${r._id}`));
  assert.deepEqual([inv.type, inv.ht, inv.tva, inv.total, inv.paid, inv.sales.length], ['invoice', 20000, 4000, 24000, 4000, 1]);
  assert.equal((await prod(id)).qty, qty - 2000);
  assert.equal(await balance(c), 0);
  // أداء جزئي: الباقي دين على الزبون، مع الضريبة
  ok(await admin('POST', '/sales', { partyId: c, paid: 5000, lines: line, invoice: true, tvaPaid: 0 }));
  assert.equal(await balance(c), 19000);
  // فشل الفاتورة يلغي البيع كله
  const before = (await prod(id)).qty;
  bad(await admin('POST', '/sales', { partyId: c, paid: 20000, lines: line, invoice: true, tvaPaid: 99999 }), 400);
  assert.equal((await prod(id)).qty, before);
});

test('سبب انتظار الطلبية: لائحة محددة، و«أخرى» بشرح', async () => {
  const id = await mk({ qty: 5000, cost: 1000 }), c = await party('customer');
  const o = ok(await seller('POST', '/promises', { type: 'order', partyId: c, lines: [{ productId: id, unit: 'حبة', qty: 1000 }] }));
  bad(await seller('POST', `/docs/${o._id}/wait`, { reason: 'سبب مخترع' }), 400);
  bad(await seller('POST', `/docs/${o._id}/wait`, { reason: 'أخرى' }), 400);
  ok(await seller('POST', `/docs/${o._id}/wait`, { reason: 'الزبون لم يأت لأخذها' }));
  ok(await seller('POST', `/docs/${o._id}/wait`, { reason: 'أخرى', note: 'العطلة' }));
  const d = ok(await seller('GET', `/docs/${o._id}`));
  assert.deepEqual([d.wait.reason, d.wait.note, d.waits.length], ['أخرى', 'العطلة', 2]);
  const other = client('agadir');
  ok(await other('POST', '/login', { username: 'boss', password: 'password1' }));
  ok(await seller('POST', '/sales', { from: o._id, partyId: c, paid: 2000, lines: [{ productId: id, unit: 'حبة', qty: 1000 }] }));
  bad(await seller('POST', `/docs/${o._id}/wait`, { reason: 'في انتظار التوصيل' }), 409);
});

test('النقل بين المدن: معلومات النقل، في الطريق، ثم الاستلام مع الناقص', async () => {
  const id = await mk({ qty: 10000, cost: 1000 }), line = { productId: id, unit: 'حبة', qty: 5000 };
  const aga = client('agadir'); ok(await aga('POST', '/login', { username: 'boss', password: 'password1' }));
  ok(await admin('POST', '/users', { name: 'بائع أكادير', username: 'trx', password: 'password9', role: 'seller', branch: 'agadir' }));
  const selA = client('agadir'); ok(await selA('POST', '/login', { username: 'trx', password: 'password9' }));
  // معلومات النقل إجبارية حسب الوسيلة
  bad(await admin('POST', '/stock/transfer', { from: 'marrakech', to: 'agadir', lines: [line] }), 400);
  bad(await admin('POST', '/stock/transfer', { from: 'marrakech', to: 'agadir', lines: [line], transport: { ...TRUCK, mode: 'truck' } }), 400);
  bad(await admin('POST', '/stock/transfer', { from: 'marrakech', to: 'agadir', lines: [line], transport: { mode: 'company', date: TRUCK.date, phone: '0522000000', company: 'CTM' } }), 400);
  const r0 = await report();
  const t = ok(await admin('POST', '/stock/transfer', { from: 'marrakech', to: 'agadir', lines: [line], cost: 15000, transport: { mode: 'company', date: TRUCK.date, eta: `${TRUCK.date}T18:30`, phone: '0522000000', company: 'CTM', receipt: 'R-778', packages: 3 } }));
  // في الطريق: خرجت من مراكش ولم تدخل أكادير
  assert.deepEqual((await prod(id)).byBranch, { marrakech: 5000, agadir: 0 });
  assert.ok(ok(await selA('GET', '/transfers/transit')).some((d) => d._id === t._id));
  const seen = ok(await selA('GET', `/docs/${t._id}`));
  assert.deepEqual([seen.transport.company, seen.transport.receipt, seen.total, seen.lines[0].price], ['CTM', 'R-778', undefined, undefined]);
  assert.equal((await report()).totals.expense - r0.totals.expense, 15000); // ثمن النقل مصروف
  bad(await seller('POST', `/docs/${t._id}/receive`, { lines: [{ qty: 5000 }] }), 403); // بائع مراكش
  bad(await selA('POST', `/docs/${t._id}/receive`, { lines: [{ qty: 4000 }] }), 400); // ناقص بدون سبب
  ok(await selA('POST', `/docs/${t._id}/receive`, { lines: [{ qty: 4000 }], note: 'علبة مكسورة', condition: 'damaged' }));
  bad(await selA('POST', `/docs/${t._id}/receive`, { lines: [{ qty: 4000 }] }), 409);
  assert.deepEqual((await prod(id)).byBranch, { marrakech: 5000, agadir: 4000 });
  assert.equal((await report()).totals.other - r0.totals.other, -1000); // حبة ضائعة بتكلفتها
  const both = client(''); ok(await both('POST', '/login', { username: 'boss', password: 'password1' }));
  const inv = async (who) => ok(await who('GET', `/inventory/${new Date().getFullYear()}`)).rows.find((r) => r._id === id).end;
  assert.deepEqual([await inv(both), await inv(admin), await inv(aga)], [9000, 5000, 4000]);
  // إلغاء إرسالية في الطريق يرجع السلعة
  const t2 = ok(await admin('POST', '/stock/transfer', { from: 'marrakech', to: 'agadir', lines: [{ ...line, qty: 2000 }], transport: TRUCK }));
  assert.equal((await prod(id)).byBranch.marrakech, 3000);
  ok(await admin('POST', `/docs/${t2._id}/cancel`, { reason: 'تأجيل' }));
  assert.equal((await prod(id)).byBranch.marrakech, 5000);
  bad(await admin('POST', `/docs/${t._id}/cancel`, { reason: 'x' }), 409);
});

test('الشركاء: كل شريك يكتب في مدينته، ويقرأ الأخرى. ترقيم وأثمنة لكل مدينة', async () => {
  ok(await admin('POST', '/users', { name: 'شريك أكادير', username: 'p-aga', password: 'password7', role: 'admin', branch: 'agadir' }));
  const pa = client('agadir'), look = client('marrakech'), all = client('');
  for (const c of [pa, look, all]) ok(await c('POST', '/login', { username: 'p-aga', password: 'password7' }));
  const id = await mk({ qty: 5000, cost: 1000, price: 2000 });
  ok(await pa('POST', '/cash/move', { type: 'cash_in', amount: 50000, account: 'cash' }));
  // يقرأ مراكش
  assert.ok(ok(await look('GET', '/report')));
  assert.ok(ok(await look('GET', '/cash')));
  // لا يكتب في مراكش، مهما أرسل
  bad(await look('POST', '/expenses', { category: 'الماء', amount: 100, branch: 'marrakech' }), 403);
  bad(await look('POST', '/cash/move', { type: 'cash_in', amount: 100, account: 'cash', branch: 'marrakech' }), 403);
  bad(await pa('POST', '/sales', { paid: 2000, branch: 'marrakech', lines: [{ productId: id, unit: 'حبة', qty: 1000 }] }), 403);
  const sm = ok(await admin('POST', '/sales', { paid: 2000, lines: [{ productId: id, unit: 'حبة', qty: 1000 }] }));
  bad(await pa('POST', `/docs/${sm._id}/cancel`, { reason: 'x' }), 403);
  bad(await pa('POST', `/products/${id}/count`, { qty: 0, branch: 'marrakech' }), 403);
  // يكتب في أكادير حتى وهو يعرض «الكل» أو مراكش: العملية تذهب لمدينته
  const e = ok(await look('POST', '/expenses', { category: 'الماء', amount: 100 }));
  const ed = ok(await pa('GET', `/docs/${e._id}`));
  assert.equal(ed.branch, 'agadir'); assert.match(ed.number, /^DP-AGA-\d{4}-\d{5}$/);
  // ثمن أكادير مستقل
  ok(await pa('PUT', `/products/${id}`, { name: 'p-shared', baseUnit: 'حبة', units: [], price: 2500 }));
  const seenBy = async (c) => ok(await c('GET', '/products')).find((p) => p._id === id);
  assert.deepEqual([(await seenBy(pa)).price, (await seenBy(admin)).price, (await seenBy(pa)).name], [2500, 2000, 'p-shared']);
  // حد التنبيه مستقل لكل مدينة
  ok(await pa('PUT', `/products/${id}`, { name: 'p-shared', baseUnit: 'حبة', units: [], price: 2500, minStock: 9000 }));
  assert.deepEqual([(await seenBy(pa)).minStock, (await seenBy(admin)).minStock], [9000, 0]);
  // منتج جديد من الشريك: مخزونه وحده في مدينته
  const nw = ok(await pa('POST', '/products', { name: 'p-aga-new', baseUnit: 'حبة', units: [], price: 100, minStock: 2000, qty: 1000, cost: 50 }));
  const np = ok(await all('GET', '/products')).find((p) => p._id === nw._id);
  assert.deepEqual([np.byBranch.agadir, np.byBranch.marrakech, np.mins.agadir, np.mins.marrakech, np.low], [1000, 0, 2000, 0, true]);
  ok(await pa('POST', `/products/${id}/count`, { qty: 3000, cost: 1000 }));
  const sa = ok(await pa('POST', '/sales', { paid: 2500, lines: [{ productId: id, unit: 'حبة', qty: 1000 }] }));
  const d = ok(await pa('GET', `/docs/${sa._id}`));
  assert.deepEqual([d.lines[0].price, d.branch], [2500, 'agadir']); assert.match(d.number, /^BL-AGA-/);
  // المستخدمون: مدينته فقط، ولا مدير عام
  bad(await pa('POST', '/users', { name: 'x', username: 'x-mrk', password: 'password7', role: 'seller', branch: 'marrakech' }), 403);
  bad(await pa('POST', '/users', { name: 'x', username: 'x-boss', password: 'password7', role: 'admin' }), 403);
  ok(await pa('POST', '/users', { name: 'بائع أكادير 2', username: 'x-aga', password: 'password7', role: 'seller', branch: 'agadir' }));
  const boss = ok(await pa('GET', '/users')).find((u) => u.username === 'boss');
  bad(await pa('PUT', `/users/${boss._id}`, { name: 'x', role: 'seller', branch: 'agadir' }), 403);
});

test('المدير يغير اسم الدخول لمستخدم، والاسم القديم لم يعد يعمل', async () => {
  const u = ok(await admin('POST', '/users', { name: 'بائع', username: 'old.name', password: 'password9', role: 'seller', branch: 'marrakech' }));
  ok(await admin('PUT', `/users/${u._id}`, { name: 'بائع', username: 'New.Name', role: 'seller', branch: 'marrakech', active: true }));
  bad(await client('marrakech')('POST', '/login', { username: 'old.name', password: 'password9' }), 401);
  ok(await client('marrakech')('POST', '/login', { username: 'new.name', password: 'password9' }));
  bad(await admin('PUT', `/users/${u._id}`, { name: 'بائع', username: 'boss', role: 'seller', branch: 'marrakech', active: true }), 409);
});
