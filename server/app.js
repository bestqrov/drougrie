import express from 'express';
import helmet from 'helmet';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { col, transact } from './db.js';
import * as L from './ledger.js';
import * as A from './auth.js';
import * as M from './mail.js';
import { AppError, fail, int, str, oid, oneOf, TZ, stockOf, canInvoice, yearOf, BRANCHES, BRANCH_IDS } from './util.js';

const body = (req) => (req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {});
const pick = (o, keys) => Object.fromEntries(keys.map((k) => [k, o[k]]));
const isAdmin = (req) => req.user.role === 'admin';
// الشريك: مدير مرتبط بمدينة. يقرأ كل المدن، ويكتب في مدينته فقط.
const homeOf = (req) => (isAdmin(req) && BRANCH_IDS.includes(req.user.branch) ? req.user.branch : null);
const SALE_TYPES = ['sale', 'sale_return', 'payment_in', 'quote', 'order'];

// التكلفة والربح لا تصل أبدًا إلى متصفح البائع
// البائع يرى مخزون مدينته فقط؛ المدير يرى المدينة المختارة أو المجموع، مع كمية كل مدينة.
const viewProduct = (req, { stock, branchPrices, branchMin, ...p }) => {
  // الثمن المعروض هو ثمن المدينة المختارة؛ المدير يرى أيضًا ثمن كل مدينة
  Object.assign(p, L.cityPrices({ ...p, branchPrices }, req.branch));
  if (isAdmin(req)) p.prices = Object.fromEntries(BRANCH_IDS.map((b) => [b, L.cityPrices({ ...p, branchPrices }, b).price]));
  const at = (b) => stockOf({ stock }, b), ids = req.branch ? [req.branch] : BRANCH_IDS, sum = (k) => ids.reduce((s, b) => s + at(b)[k], 0);
  const min = (b) => L.cityMin({ ...p, branchMin }, b);
  Object.assign(p, { qty: sum('qty'), low: ids.some((b) => at(b).qty <= min(b)), minStock: req.branch ? min(req.branch) : Math.min(...BRANCH_IDS.map(min)) });
  if (isAdmin(req)) p.mins = Object.fromEntries(BRANCH_IDS.map((b) => [b, min(b)]));
  if (isAdmin(req)) Object.assign(p, { value: sum('value'), byBranch: Object.fromEntries(BRANCH_IDS.map((b) => [b, at(b).qty])) });
  return p;
};
const inBranch = (req) => (req.branch ? { branch: req.branch } : {});
const viewDoc = (req, d) => {
  if (!isAdmin(req)) {
    delete d.r; d.lines?.forEach((l) => { delete l.cost; delete l.retCost; });
    // في النقل، الثمن هو التكلفة: لا يصل إلى البائع
    if (d.type === 'stock_transfer') { delete d.total; delete d.received?.lost; d.lines?.forEach((l) => { delete l.price; delete l.total; delete l.net; }); }
  }
  return d;
};
function dates(q) {
  const at = {};
  for (const [k, op] of [['from', '$gte'], ['to', '$lt']]) if (q[k]) {
    const d = new Date(String(q[k]));
    if (isNaN(d)) fail('تاريخ غير صحيح');
    at[op] = d;
  }
  return Object.keys(at).length ? { at } : {};
}
const skip = (q) => Math.min(Math.max(parseInt(q.page) || 0, 0), 10000) * 50;

function readProduct(b) {
  const baseUnit = oneOf(b.baseUnit, L.UNITS, 'الوحدة');
  if (!Array.isArray(b.units) || b.units.length > 10) fail('قيمة غير صحيحة: الوحدات');
  const units = b.units.map((u) => ({ name: oneOf(u?.name, L.UNITS, 'الوحدة الإضافية'), factor: int(u.factor, 'التحويل', 1, 1e9), price: int(u.price, 'ثمن الوحدة') }));
  if (new Set([baseUnit, ...units.map((u) => u.name)]).size !== units.length + 1) fail('لا تكرر نفس الوحدة');
  return { name: str(b.name, 'اسم المنتج', { required: true }), ref: str(b.ref, 'المرجع', { max: 60 }), category: str(b.category, 'الصنف', { max: 80 }), baseUnit, units, price: int(b.price, 'ثمن البيع'), minStock: int(b.minStock ?? 0, 'حد التنبيه', 0, 1e9), active: b.active !== false };
}

export function createApp() {
  const app = express();
  if (process.env.NODE_ENV === 'production') app.set('trust proxy', 1);
  // بدون إلغاء upgrade-insecure-requests تظهر صفحة بيضاء عند فتح الموقع قبل تفعيل HTTPS
  app.use(helmet({ contentSecurityPolicy: { directives: { 'img-src': ["'self'", 'data:'], 'style-src': ["'self'", "'unsafe-inline'"], 'upgrade-insecure-requests': null } } }));
  const api = express.Router();
  app.use('/api', api);
  api.use(express.json({ limit: '2mb' }), (_q, r, n) => { r.set('Cache-Control', 'no-store'); n(); }, A.loadUser);

  // يستعملها Docker وCoolify لمعرفة أن الخادم متصل بالقاعدة
  api.get('/health', async (_q, res) => { await col('settings').findOne({ _id: 'shop' }); res.json({ ok: true }); });
  // ---- الدخول ----
  api.get('/me', async (req, res) => res.json({
    user: req.user ? pick(req.user, ['_id', 'name', 'username', 'role', 'branch']) : null,
    branches: BRANCHES,
    needsSetup: !req.user && !(await col('users').findOne({})),
    needsKey: process.env.NODE_ENV === 'production',
    shop: req.user ? await col('settings').findOne({ _id: 'shop' }) : null,
  }));
  const newUser = async (b, role) => ({ name: str(b.name, 'الاسم', { required: true, max: 80 }), username: str(b.username, 'اسم المستخدم', { required: true, max: 40 }).toLowerCase(), role, active: true, pass: await A.hashPassword(b.password) });
  api.post('/setup', async (req, res) => {
    const b = body(req), lim = A.limitLogin(req);
    if (await col('users').findOne({})) fail('تم إنشاء حساب المدير من قبل', 409);
    if (process.env.NODE_ENV === 'production') {
      const key = process.env.SETUP_KEY ?? '';
      // مفتاح قصير أو المثال المكتوب في .env.example يسهل تخمينه
      if (key.length < 12 || key === 'change-me') fail('SETUP_KEY ضعيف أو غير محدد في الخادم. اكتب مفتاحًا من 12 حرفًا على الأقل في Coolify.', 503);
      if (!A.sameSecret(b.setupKey, key)) { lim.bad(); fail('مفتاح الإعداد غير صحيح', 403); }
    }
    const u = await newUser(b, 'admin');
    await transact({ _id: 'system', name: u.name, role: 'admin' }, null, async (ctx) => {
      if (await col('counters').findOne({ _id: 'setup' }, { session: ctx.session })) fail('تم الإعداد من قبل', 409);
      await col('counters').insertOne({ _id: 'setup' }, { session: ctx.session });
      await col('users').insertOne(u, { session: ctx.session });
      if (b.shopName) await col('settings').updateOne({ _id: 'shop' }, { $set: { name: str(b.shopName, 'اسم المحل') } }, { session: ctx.session });
    });
    await A.startSession(res, u._id);
    res.json({ ok: true });
  });
  api.post('/login', async (req, res) => {
    const b = body(req), username = String(b.username ?? '').trim().toLowerCase().slice(0, 40), lim = A.limitLogin(req, username);
    const u = await col('users').findOne({ username, active: true });
    if (!(await A.checkPassword(b.password, u?.pass))) { lim.bad(); fail('اسم المستخدم أو كلمة السر غير صحيحة', 401); }
    lim.good();
    await A.startSession(res, u._id);
    res.json({ ok: true });
  });
  api.post('/logout', async (req, res) => { await A.endSession(req, res); res.json({ ok: true }); });

  // رابط الفاتورة الذي يُرسل للزبون عبر واتساب
  api.get('/public/invoice/:token', async (req, res) => {
    if (!/^[0-9a-f]{32}$/.test(req.params.token)) fail('الفاتورة غير موجودة', 404);
    const d = await col('docs').findOne({ token: req.params.token, type: { $in: ['sale', 'invoice', 'quote', 'order'] } });
    if (!d) fail('الفاتورة غير موجودة', 404);
    res.json({
      branches: BRANCHES,
      shop: pick(await col('settings').findOne({ _id: 'shop' }), ['name', 'logo', 'phone', 'address', 'ice', 'taxId', 'rc', 'patente', 'footer']),
      doc: { ...pick(d, ['type', 'number', 'status', 'at', 'subtotal', 'discount', 'total', 'paid', 'account', 'branch', 'year', 'ht', 'rate', 'tva', 'due', 'withTva', 'advance']), sales: d.sales?.map((s) => pick(s, ['number', 'at'])), party: d.party && pick(d.party, ['name', 'ice', 'address']), user: {}, lines: d.lines.map((l) => pick(l, ['bl', 'ref', 'name', 'unit', 'qty', 'price', 'total'])) },
    });
  });

  // الشعار عام: يظهر في الفاتورة التي تُرسل للزبون
  api.get('/logo', async (_req, res) => {
    const f = await col('files').findOne({ _id: 'logo' });
    if (!f) fail('لا يوجد شعار', 404);
    const [, type, data] = f.image.match(/^data:(image\/[\w+]+);base64,(.*)$/);
    res.type(type).set('Cache-Control', 'public, max-age=31536000, immutable').send(Buffer.from(data, 'base64'));
  });

  api.use(A.needUser, (req, _res, next) => {
    const asked = req.get('X-Branch');
    req.branch = isAdmin(req) ? (BRANCH_IDS.includes(asked) ? asked : null) : req.user.branch;
    if (!isAdmin(req) && !BRANCH_IDS.includes(req.branch)) return next(new AppError('حسابك غير مرتبط بأي مدينة. اطلب من المدير تحديدها.', 403));
    next();
  });
  // كل مستخدم يغير كلمة سره بنفسه، بعد إدخال الحالية. تُغلق جلساته الأخرى.
  api.post('/password', async (req, res) => {
    const b = body(req), lim = A.limitLogin(req, `pw:${req.user._id}`);
    const { pass } = await col('users').findOne({ _id: req.user._id });
    if (!(await A.checkPassword(b.current, pass))) { lim.bad(); fail('كلمة السر الحالية غير صحيحة', 403); }
    const next = await A.hashPassword(b.password);
    await transact(req.user, null, async (c) => {
      await col('users').updateOne({ _id: req.user._id }, { $set: { pass: next } }, { session: c.session });
      await col('sessions').deleteMany({ userId: req.user._id }, { session: c.session });
      await L.audit(c, 'تغيير كلمة السر', req.user.name);
    });
    await A.startSession(res, req.user._id);
    res.json({ ok: true });
  });
  const op = (fn) => async (req, res) => res.json(await transact({ ...req.user, branch: req.branch, home: homeOf(req) }, req.get('Idempotency-Key')?.slice(0, 80), (ctx) => { const b = body(req); if (b.pay && typeof b.pay === 'object') ctx.pay = b.pay; return fn(ctx, b, req); }));
  const admin = A.needAdmin;

  // ---- العمليات ----
  api.post('/sales', op((c, b) => L.sale(c, b)));
  api.post('/promises', op((c, b) => L.promise(c, b)));
  api.post('/docs/:id/advance', op((c, b, q) => L.advance(c, q.params.id, b)));
  api.post('/payments', op((c, b) => L.payment(c, b)));
  api.post('/docs/:id/receive', op((c, b, q) => L.receiveTransfer(c, q.params.id, b)));
  api.post('/docs/:id/wait', op((c, b, q) => L.setWait(c, q.params.id, b)));
  api.post('/invoices', admin, op((c, b) => L.invoice(c, b)));
  api.post('/purchases', admin, op((c, b) => L.purchase(c, b)));
  api.post('/expenses', admin, op((c, b) => L.expense(c, b)));
  api.post('/cash/move', admin, op((c, b) => L.cashMove(c, b)));
  api.post('/stock/transfer', admin, op((c, b) => L.transferStock(c, b)));
  api.post('/cash/close', admin, op((c, b) => L.closeCash(c, b)));
  api.post('/docs/:id/return', admin, op((c, b, q) => L.returnDoc(c, q.params.id, b)));
  api.post('/docs/:id/cancel', op((c, b, q) => L.cancelDoc(c, q.params.id, b)));

  api.get('/docs', async (req, res) => {
    let types = String(req.query.types ?? '').split(',').filter(Boolean);
    if (!isAdmin(req)) types = types.filter((t) => SALE_TYPES.includes(t));
    if (!types.length) fail('ليست لديك صلاحية', 403);
    const q = { type: { $in: types }, ...dates(req.query), ...(req.query.status && { status: oneOf(req.query.status, ['confirmed', 'cancelled'], 'الحالة') }), ...(req.query.stage && { stage: oneOf(req.query.stage, ['open', 'done'], 'الحالة') }) };
    const s = String(req.query.q ?? '').trim().slice(0, 80).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (req.branch) q.$and = [{ $or: [{ branch: req.branch }, { toBranch: req.branch }, { 'lines.branch': req.branch }] }];
    if (s) q.$or = [{ number: { $regex: s, $options: 'i' } }, { 'party.name': { $regex: s, $options: 'i' } }, { note: { $regex: s, $options: 'i' } }];
    const rows = await col('docs').find(q, { projection: { token: 0 } }).sort({ at: -1, _id: -1 }).skip(skip(req.query)).limit(51).toArray();
    res.json({ rows: rows.slice(0, 50).map((d) => viewDoc(req, d)), more: rows.length > 50 });
  });
  // الإرساليات التي في الطريق: القادمة إلى المدينة والخارجة منها
  api.get('/transfers/transit', async (req, res) => {
    const where = req.branch ? { $or: [{ branch: req.branch }, { toBranch: req.branch }] } : {};
    const rows = await col('docs').find({ type: 'stock_transfer', status: 'confirmed', stage: 'transit', ...where }, { projection: { number: 1, at: 1, branch: 1, toBranch: 1, transport: 1, 'lines.name': 1 } }).sort({ at: 1 }).limit(100).toArray();
    res.json(rows);
  });
  // بونات الزبون التي لم تدخل في أي فاتورة وما زال أجلها مفتوحًا
  api.get('/invoiceable/:partyId', admin, async (req, res) => {
    const now = new Date(), rows = await col('docs').find({ type: 'sale', status: 'confirmed', 'party._id': oid(req.params.partyId), invoice: { $exists: false }, at: { $gte: new Date(now.getFullYear() - 1, 0, 0) } }).sort({ at: 1, _id: 1 }).toArray();
    res.json(rows.filter((d) => canInvoice(d.at, now)).map((d) => ({ _id: d._id, number: d.number, at: d.at, year: yearOf(d.at), ht: L.invoiceLines(d).reduce((s, l) => s + l.net, 0) })).filter((d) => d.ht));
  });
  // جرد السنة: يُحسب من الحركات، فلا يتغير بعد مرور السنة
  api.get('/inventory/:year', admin, async (req, res) => {
    const year = oneOf(req.params.year, Array.from({ length: 100 }, (_, i) => String(2000 + i)), 'السنة'), y = { $dateToString: { date: '$at', format: '%Y', timezone: TZ } };
    const sumIf = (field, ...conds) => ({ $sum: { $cond: [{ $and: conds }, field, 0] } }), inYear = { $eq: ['$y', year] };
    const rows = await col('stockMoves').aggregate([
      { $match: inBranch(req) }, { $set: { y } }, { $match: { y: { $lte: year } } },
      // النقل بين المدن لا يُعد دخولًا ولا خروجًا عند عرض كل المدن
      ...(req.branch ? [] : [{ $match: { kind: { $ne: 'stock_transfer' } } }]),
      { $group: { _id: '$productId', name: { $last: '$name' }, start: sumIf('$qty', { $lt: ['$y', year] }), in: sumIf('$qty', inYear, { $gt: ['$qty', 0] }), out: sumIf('$qty', inYear, { $lt: ['$qty', 0] }), end: { $sum: '$qty' }, value: { $sum: '$value' } } },
      { $lookup: { from: 'products', localField: '_id', foreignField: '_id', as: 'p' } }, { $set: { p: { $first: '$p' } } },
      { $project: { name: { $ifNull: ['$p.name', '$name'] }, ref: '$p.ref', category: '$p.category', unit: '$p.baseUnit', start: 1, in: 1, out: 1, end: 1, value: 1 } }, { $sort: { name: 1 } },
    ]).toArray();
    const first = await col('stockMoves').findOne({}, { sort: { _id: 1 } }), now = +yearOf(new Date());
    res.json({ year, years: Array.from({ length: now - (first ? +yearOf(first.at) : now) + 1 }, (_, i) => String(now - i)), rows: rows.filter((r) => r.start || r.in || r.out || r.end) });
  });
  api.get('/proofs/:id', async (req, res) => {
    const p = await col('proofs').findOne({ _id: oid(req.params.id) });
    if (!p || (!isAdmin(req) && p.branch !== req.branch)) fail('الصورة غير موجودة', 404);
    const [, type, data] = p.image.match(/^data:(image\/\w+);base64,(.*)$/);
    res.type(type).set('Cache-Control', 'private, max-age=86400').send(Buffer.from(data, 'base64'));
  });
  api.get('/docs/:id', async (req, res) => {
    const d = await col('docs').findOne({ _id: oid(req.params.id) });
    // البائع يرى عملياته، والإرساليات الخارجة من مدينته أو القادمة إليها
    const mine = SALE_TYPES.includes(d?.type) ? d.branch === req.branch : d?.type === 'stock_transfer' && [d.branch, d.toBranch].includes(req.branch);
    if (!d || (!isAdmin(req) && !mine)) fail('العملية غير موجودة', 404);
    res.json(viewDoc(req, d));
  });

  // ---- المنتجات ----
  api.get('/products', async (req, res) => res.json((await col('products').find().sort({ name: 1 }).toArray()).map((p) => viewProduct(req, p))));
  api.post('/products', admin, op(async (c, b) => {
    const p = { ...readProduct(b), stock: {} }, city = c.home ?? (BRANCH_IDS.includes(b.branch) ? b.branch : null);
    // منتج جديد: حد التنبيه لمدينته فقط
    if (city) Object.assign(p, { branchMin: { [city]: p.minStock }, minStock: 0 });
    await col('products').insertOne(p, { session: c.session });
    await L.audit(c, 'إضافة منتج', p.name);
    if (b.qty) await L.countStock(c, p._id, { qty: b.qty, cost: b.cost, branch: b.branch }, true);
    return { _id: p._id };
  }));
  api.put('/products/:id', admin, op(async (c, b, q) => {
    const _id = oid(q.params.id), o = { session: c.session };
    const old = await col('products').findOne({ _id }, o);
    if (!old) fail('المنتج غير موجود', 404);
    const p = readProduct(b);
    if (p.baseUnit !== old.baseUnit && (await col('stockMoves').findOne({ productId: _id }, o))) fail('لا يمكن تغيير الوحدة الأساسية لمنتج له حركات', 409);
    // الشريك (أو المدير في مدينة مختارة) يغير ثمن مدينته فقط؛ الاسم والوحدات مشتركة
    const city = c.home ?? q.branch, shown = { ...p }, was = pick(old, Object.keys(p));
    if (city) {
      Object.assign(was, { price: L.cityPrices(old, city).price, city: BRANCHES[city] });
      shown.city = BRANCHES[city];
      const own = { price: p.price, units: Object.fromEntries(p.units.map((u) => [u.name, u.price])) };
      p.price = old.price;
      p.units = p.units.map((u) => ({ ...u, price: old.units.find((x) => x.name === u.name)?.price ?? u.price }));
      p[`branchPrices.${city}`] = own;
      was.minStock = L.cityMin(old, city);
      p[`branchMin.${city}`] = p.minStock;
      p.minStock = old.minStock ?? 0;
    }
    await col('products').updateOne({ _id }, { $set: p }, o);
    await L.audit(c, 'تعديل منتج', p.name, was, shown);
    return { _id };
  }));
  api.delete('/products/:id', admin, op(async (c, _b, q) => {
    const _id = oid(q.params.id), o = { session: c.session };
    // الكتابة على المنتج أولًا تمنع تسجيل حركة له في نفس اللحظة
    const p = await col('products').findOneAndDelete({ _id }, o);
    if (!p) fail('المنتج غير موجود', 404);
    if (await col('stockMoves').findOne({ productId: _id }, o)) fail('لا يمكن حذف منتج له حركات سابقة. يمكنك تعطيله.', 409);
    await L.audit(c, 'حذف منتج بدون حركات', p.name, p);
    return { ok: true };
  }));
  api.post('/products/:id/count', admin, op((c, b, q) => L.countStock(c, oid(q.params.id), b)));
  api.get('/products/:id/moves', admin, async (req, res) => res.json(await col('stockMoves').find({ productId: oid(req.params.id), ...inBranch(req) }).sort({ _id: -1 }).limit(200).toArray()));

  // ---- الزبائن والموردون ----
  const partyFields = (b) => ({ name: str(b.name, 'الاسم', { required: true }), phone: str(b.phone, 'الهاتف', { max: 30 }), address: str(b.address, 'العنوان'), ice: str(b.ice, 'ICE', { max: 30 }), creditLimit: int(b.creditLimit ?? 0, 'سقف الكريدي'), active: b.active !== false });
  const guardKind = (req, kind) => { if (kind !== 'customer' && !isAdmin(req)) fail('ليست لديك صلاحية', 403); };
  api.get('/parties', async (req, res) => {
    const kind = oneOf(req.query.kind, ['customer', 'supplier'], 'النوع');
    guardKind(req, kind);
    res.json(await col('parties').find({ kind, ...(kind === 'customer' && inBranch(req)) }).sort({ name: 1 }).toArray());
  });
  api.post('/parties', op(async (c, b, q) => {
    const kind = oneOf(b.kind, ['customer', 'supplier'], 'النوع');
    guardKind(q, kind);
    if (!isAdmin(q) && (b.creditLimit || b.opening)) fail('سقف الكريدي والرصيد الافتتاحي خاصان بالمدير', 403);
    const p = { kind, ...partyFields(b), ...(kind === 'customer' && { branch: L.branchOf(c, b) }), balance: 0 };
    await col('parties').insertOne(p, { session: c.session });
    await L.openingDebt(c, p, int(b.opening ?? 0, 'الرصيد الافتتاحي'));
    await L.audit(c, kind === 'customer' ? 'إضافة زبون' : 'إضافة مورد', p.name, null, { opening: b.opening ?? 0 });
    return { _id: p._id };
  }));
  api.put('/parties/:id', admin, op(async (c, b, q) => {
    const _id = oid(q.params.id), o = { session: c.session };
    const old = await col('parties').findOne({ _id }, o);
    if (!old) fail('الحساب غير موجود', 404);
    if (old.kind === 'customer') L.own(c, old.branch);
    const p = partyFields(b);
    await col('parties').updateOne({ _id }, { $set: p }, o);
    await L.audit(c, 'تعديل حساب', p.name, pick(old, Object.keys(p)), p);
    return { _id };
  }));
  api.get('/parties/:id', async (req, res) => {
    const p = await col('parties').findOne({ _id: oid(req.params.id) });
    if (!p || (!isAdmin(req) && p.kind === 'customer' && p.branch !== req.branch)) fail('الحساب غير موجود', 404);
    guardKind(req, p.kind);
    res.json({ party: p, moves: await col('partyMoves').find({ partyId: p._id }).sort({ _id: 1 }).limit(5000).toArray() });
  });

  // ---- الصندوق والتقارير ----
  api.get('/dashboard', async (req, res) => {
    const b = inBranch(req), docs = (type, o = {}) => ({ type, status: 'confirmed', ...b, ...o }), count = (c, q) => col(c).countDocuments(q);
    const year = { $expr: { $eq: [{ $dateToString: { date: '$at', format: '%Y', timezone: TZ } }, yearOf(new Date())] } };
    const [customers, products, sales, quotes, orders, [debts], [today], last, suppliers, purchases, invoices] = await Promise.all([
      count('parties', { kind: 'customer', active: true, ...b }), count('products', { active: true }), count('docs', docs('sale')), count('docs', docs('quote', { stage: 'open' })), count('docs', docs('order', { stage: 'open' })),
      col('parties').aggregate([{ $match: { kind: 'customer', balance: { $gt: 0 }, ...b } }, { $group: { _id: null, count: { $sum: 1 }, total: { $sum: '$balance' } } }]).toArray(),
      col('docs').aggregate([{ $match: docs('sale', dates(req.query)) }, { $group: { _id: null, count: { $sum: 1 }, total: { $sum: '$total' } } }]).toArray(),
      col('docs').findOne(docs('sale'), { sort: { at: -1, _id: -1 }, projection: { number: 1, total: 1, at: 1, 'party.name': 1 } }),
      ...(isAdmin(req) ? [count('parties', { kind: 'supplier', active: true }), count('docs', docs('purchase')), count('docs', docs('invoice', year))] : []),
    ]);
    res.json({ customers, products, sales, quotes, orders, debtors: debts?.count ?? 0, debt: debts?.total ?? 0, today: { count: today?.count ?? 0, total: today?.total ?? 0 }, last: last && { _id: last._id, number: last.number, total: last.total, at: last.at, name: last.party?.name }, suppliers, purchases, invoices });
  });
  const balances = (rows, branch) => {
    const sum = (a) => rows.filter((r) => (branch ? r._id === `${branch}:${a}` : r._id.endsWith(`:${a}`))).reduce((s, r) => s + r.balance, 0);
    return { cash: sum('cash'), bank: sum('bank') };
  };
  api.get('/cash', admin, async (req, res) => {
    const acc = balances(await col('accounts').find().toArray(), req.branch);
    const match = { ...dates(req.query), ...inBranch(req), ...(req.query.account && { account: oneOf(req.query.account, ['cash', 'bank'], 'الحساب') }) };
    const [flow] = await col('cashMoves').aggregate([{ $match: match }, { $group: { _id: null, in: { $sum: { $max: ['$amount', 0] } }, out: { $sum: { $min: ['$amount', 0] } } } }]).toArray();
    const moves = await col('cashMoves').find(match).sort({ at: -1, _id: -1 }).limit(300).toArray();
    res.json({ ...acc, branch: req.branch, in: flow?.in ?? 0, out: flow?.out ?? 0, moves, lastClosing: await col('docs').findOne({ type: 'closing', ...inBranch(req) }, { sort: { at: -1 } }) });
  });
  api.get('/report', admin, async (req, res) => {
    const m = { $match: { ...dates(req.query), ...inBranch(req) } };
    const sums = { sales: { $sum: '$r.sales' }, cost: { $sum: '$r.cost' }, expense: { $sum: '$r.expense' }, other: { $sum: '$r.other' }, tva: { $sum: '$tva' } };
    const [tot, days, cats, flows, accounts, debts, products, cities, top] = await Promise.all([
      col('docs').aggregate([m, { $group: { _id: null, ...sums, count: { $sum: { $cond: [{ $and: [{ $eq: ['$type', 'sale'] }, { $eq: ['$status', 'confirmed'] }] }, 1, 0] } } } }]).toArray(),
      col('docs').aggregate([m, { $group: { _id: { $dateToString: { date: '$at', format: '%Y-%m-%d', timezone: TZ } }, ...sums } }, { $sort: { _id: 1 } }]).toArray(),
      col('docs').aggregate([{ $match: { ...m.$match, type: 'expense', status: 'confirmed' } }, { $group: { _id: '$category', amount: { $sum: '$total' } } }, { $sort: { amount: -1 } }]).toArray(),
      col('cashMoves').aggregate([{ $match: { ...m.$match, kind: { $ne: 'transfer' } } }, { $group: { _id: null, in: { $sum: { $max: ['$amount', 0] } }, out: { $sum: { $min: ['$amount', 0] } }, collected: { $sum: { $cond: [{ $eq: ['$kind', 'payment_in'] }, '$amount', 0] } } } }]).toArray(),
      col('accounts').find().toArray(),
      col('parties').aggregate([{ $match: { balance: { $gt: 0 }, ...(req.branch && { $or: [{ kind: 'supplier' }, { branch: req.branch }] }) } }, { $group: { _id: '$kind', amount: { $sum: '$balance' }, count: { $sum: 1 } } }]).toArray(),
      col('products').find().project({ name: 1, baseUnit: 1, minStock: 1, branchMin: 1, active: 1, stock: 1 }).toArray(),
      col('docs').aggregate([m, { $group: { _id: '$branch', ...sums } }]).toArray(),
      col('docs').aggregate([{ $match: { ...m.$match, type: 'sale', status: 'confirmed' } }, { $unwind: '$lines' }, { $group: { _id: '$lines.productId', name: { $last: '$lines.name' }, unit: { $last: '$lines.baseUnit' }, qty: { $sum: { $subtract: ['$lines.baseQty', { $ifNull: ['$lines.retBase', 0] }] } }, sales: { $sum: { $subtract: ['$lines.net', '$lines.retNet'] } } } }, { $match: { qty: { $gt: 0 } } }, { $sort: { sales: -1 } }, { $limit: 8 }]).toArray(),
    ]);
    const acc = balances(accounts, req.branch), ids = req.branch ? [req.branch] : BRANCH_IDS;
    const stockValue = (b) => products.reduce((s, p) => s + stockOf(p, b).value, 0);
    const low = ids.flatMap((branch) => products.filter((p) => p.active && stockOf(p, branch).qty <= L.cityMin(p, branch)).map((p) => ({ _id: p._id, branch, name: p.name, baseUnit: p.baseUnit, qty: stockOf(p, branch).qty }))).sort((a, b) => a.qty - b.qty).slice(0, 50);
    const branches = ids.map((b) => ({ sales: 0, cost: 0, expense: 0, other: 0, ...cities.find((c) => c._id === b), _id: b, ...balances(accounts, b), stockValue: stockValue(b) }));
    res.json({ totals: tot[0] ?? { sales: 0, cost: 0, expense: 0, other: 0, count: 0 }, days, cats, flows: flows[0] ?? { in: 0, out: 0, collected: 0 }, cash: acc.cash, bank: acc.bank, receivable: debts.find((d) => d._id === 'customer') ?? { amount: 0, count: 0 }, payable: debts.find((d) => d._id === 'supplier') ?? { amount: 0, count: 0 }, stockValue: branches.reduce((s, b) => s + b.stockValue, 0), branches, low, top });
  });

  // ---- الإدارة ----
  api.put('/settings', admin, op(async (c, b) => {
    const s = { name: str(b.name, 'اسم المحل', { required: true }), phone: str(b.phone, 'الهاتف'), address: str(b.address, 'العنوان'), ice: str(b.ice, 'ICE', { max: 30 }), taxId: str(b.taxId, 'IF', { max: 30 }), rc: str(b.rc, 'RC', { max: 30 }), patente: str(b.patente, 'Patente', { max: 30 }), footer: str(b.footer, 'نص أسفل الفاتورة'), maxDiscount: int(b.maxDiscount, 'أقصى تخفيض', 0, 100) };
    const old = await col('settings').findOneAndUpdate({ _id: 'shop' }, { $set: s }, { session: c.session });
    await L.audit(c, 'تعديل الإعدادات', s.name, old, s);
    return { ok: true };
  }));
  // البائع في مدينة. المدير: شريك مرتبط بمدينة، أو مدير عام بدون مدينة.
  const branchFor = (b, role) => (role === 'seller' ? oneOf(b.branch, BRANCH_IDS, 'مدينة البائع') : b.branch ? oneOf(b.branch, BRANCH_IDS, 'مدينة الشريك') : null);
  // الشريك يدير مستخدمي مدينته فقط، ولا ينشئ مديرًا عامًا
  const canManage = (req, branch) => { const h = homeOf(req); if (h && branch !== h) fail('يمكنك إدارة مستخدمي مدينتك فقط', 403); };
  api.get('/users', admin, async (_q, res) => res.json(await col('users').find({}, { projection: { pass: 0 } }).toArray()));
  api.post('/users', admin, async (req, res) => {
    const b = body(req), role = oneOf(b.role, ['admin', 'seller'], 'الصلاحية'), u = { ...(await newUser(b, role)), branch: branchFor(b, role) };
    canManage(req, u.branch);
    await transact(req.user, null, async (c) => { await col('users').insertOne(u, { session: c.session }); await L.audit(c, 'إضافة مستخدم', `${u.name} (${u.role === 'admin' ? 'مدير' : 'بائع'})`); });
    res.json({ _id: u._id });
  });
  api.put('/users/:id', admin, async (req, res) => {
    const b = body(req), _id = oid(req.params.id);
    const set = { name: str(b.name, 'الاسم', { required: true, max: 80 }), role: oneOf(b.role, ['admin', 'seller'], 'الصلاحية'), active: b.active !== false };
    set.branch = branchFor(b, set.role);
    if (b.username !== undefined) set.username = str(b.username, 'اسم المستخدم', { required: true, max: 40 }).toLowerCase();
    canManage(req, set.branch);
    const before = await col('users').findOne({ _id }, { projection: { branch: 1 } });
    if (before) canManage(req, before.branch);
    if (_id.equals(req.user._id) && (set.role !== 'admin' || !set.active || (set.branch ?? null) !== (req.user.branch ?? null))) fail('لا يمكنك تعطيل حسابك أو إزالة صلاحيتك بنفسك', 409);
    const pass = b.password ? await A.hashPassword(b.password) : null;
    await transact(req.user, null, async (c) => {
      const old = await col('users').findOneAndUpdate({ _id }, { $set: pass ? { ...set, pass } : set }, { session: c.session, projection: { pass: 0 } });
      if (!old) fail('المستخدم غير موجود', 404);
      if (pass || !set.active) await col('sessions').deleteMany({ userId: _id }, { session: c.session });
      await L.audit(c, pass ? 'تعديل مستخدم وكلمة السر' : 'تعديل مستخدم', set.name, pick(old, ['name', 'username', 'role', 'branch', 'active']), set);
    });
    res.json({ ok: true });
  });
  api.get('/audit', admin, async (req, res) => {
    const rows = await col('audit').find().sort({ at: -1, _id: -1 }).skip(skip(req.query)).limit(51).toArray();
    res.json({ rows: rows.slice(0, 50), more: rows.length > 50 });
  });
  api.put('/logo', admin, async (req, res) => {
    const image = body(req).image;
    if (image !== null && (typeof image !== 'string' || !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(image) || image.length > 400_000)) fail('الصورة غير صالحة أو كبيرة جدًا');
    await transact(req.user, null, async (c) => {
      const o = { session: c.session };
      if (image) await col('files').updateOne({ _id: 'logo' }, { $set: { image } }, { ...o, upsert: true });
      else await col('files').deleteOne({ _id: 'logo' }, o);
      await col('settings').updateOne({ _id: 'shop' }, image ? { $set: { logo: String(Date.now()) } } : { $unset: { logo: '' } }, o);
      await L.audit(c, image ? 'تغيير الشعار' : 'حذف الشعار', '');
    });
    res.json({ ok: true });
  });
  // النسخة الاحتياطية: تُحفظ في حاسوب المدير. نسجل تاريخها لنذكّره إذا طال الوقت.
  api.get('/backup', admin, async (_q, res) => {
    const out = await M.backupData();
    await col('settings').updateOne({ _id: 'shop' }, { $set: { lastBackup: out.exportedAt } });
    res.attachment(M.backupName(out.exportedAt)).json(out);
  });
  // ونسخة يومية من الخادم بالبريد. كلمة السر لا تخرج أبدًا من الخادم.
  api.get('/mail-backup', admin, async (_q, res) => res.json(await M.mailStatus()));
  api.put('/mail-backup', admin, async (req, res) => {
    await M.saveMail(body(req));
    await transact(req.user, null, (c) => L.audit(c, 'إعداد النسخ بالبريد', String(body(req).user ?? '')));
    res.json({ ok: true });
  });
  api.post('/mail-backup/send', admin, async (_q, res) => res.json(await M.mailBackup()));
  api.delete('/mail-backup', admin, async (req, res) => {
    await M.removeMail();
    await transact(req.user, null, (c) => L.audit(c, 'إيقاف النسخ بالبريد', ''));
    res.json({ ok: true });
  });
  api.use((_q, _r, next) => next(new AppError('غير موجود', 404)));

  const dist = fileURLToPath(new URL('../client/dist', import.meta.url));
  if (existsSync(dist)) {
    app.use(express.static(dist));
    app.get('/{*path}', (_q, res) => res.sendFile('index.html', { root: dist }));
  }
  app.use((e, _req, res, _next) => {
    if (e instanceof AppError) return res.status(e.status).json({ error: e.message });
    if (e.code === 11000) return res.status(409).json({ error: e.keyPattern?.ref ? 'هذا المرجع مستعمل لمنتج آخر' : e.keyPattern?.username ? 'اسم المستخدم موجود من قبل' : 'هذه القيمة مسجلة من قبل' });
    if (e.status >= 400 && e.status < 500) return res.status(e.status).json({ error: 'طلب غير صحيح' });
    console.error(e);
    res.status(500).json({ error: 'وقع خطأ في الخادم. لم يتم تسجيل العملية.' });
  });
  return app;
}
