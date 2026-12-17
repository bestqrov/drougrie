// قلب النظام: كل الأرصدة (مخزون، ديون، صندوق) لا تتغير إلا عبر حركات مسجلة هنا.
import { randomBytes } from 'node:crypto';
import { col } from './db.js';
import { fail, int, str, oid, oneOf, mulDiv, netTotals, yearOf, stockOf, canInvoice, TVA, BRANCHES, BRANCH_IDS, BRANCH_CODE } from './util.js';

export const WHOLE_UNITS = ['حبة', 'صندوق', 'كيس', 'علبة', 'لفة'];
export const UNITS = [...WHOLE_UNITS, 'متر', 'كيلو', 'لتر'];
export const EXPENSES = ['الكراء', 'الكهرباء', 'الماء', 'النقل', 'الأجور', 'الصيانة', 'أخرى'];
const PREFIX = { sale: 'BL', sale_return: 'RV', purchase: 'FA', purchase_return: 'RA', payment_in: 'RC', payment_out: 'PF', expense: 'DP', cash_in: 'DE', cash_out: 'RT', transfer: 'TR', stock_transfer: 'TS', adjust: 'INV', closing: 'CL', cancel: 'AN', invoice: 'FAC', quote: 'DV', order: 'CM' };
const ACCOUNTS = ['cash', 'bank'];
const dh = (c) => (c / 100).toFixed(2);

export async function audit(ctx, action, label, before = null, after = null) {
  await col('audit').insertOne({ at: ctx.at, user: ctx.user, action, label, before, after }, { session: ctx.session });
}

// البائع مقيد دائمًا بمدينته مهما أرسل المتصفح. الشريك يكتب في مدينته فقط، ويقرأ الأخرى.
// المدير العام (بدون مدينة) يختار المدينة.
export function branchOf(ctx, input = {}) {
  const b = ctx.role !== 'admin' ? ctx.branch : ctx.home ? input.branch ?? ctx.home : input.branch ?? ctx.branch;
  if (!BRANCH_IDS.includes(b)) fail('اختر المدينة أولًا');
  own(ctx, b);
  return b;
}
export function own(ctx, branch) {
  if (ctx.home && branch !== ctx.home) fail(`${BRANCHES[branch] ?? 'هذه المدينة'} تابعة للشريك الآخر: يمكنك الاطلاع فقط`, 403);
}
// المدن التي يمكن للمستعمل أن يعمل فيها (للبحث عن وثيقة)
const writable = (ctx) => (ctx.role === 'admin' && !ctx.home ? { $in: BRANCH_IDS } : branchOf(ctx));

async function createDoc(ctx, type, data) {
  // كل وثيقة تُكتب في مدينة: هنا الحارس الأخير لاستقلالية كل شريك
  if (data.branch) own(ctx, data.branch);
  const year = yearOf(ctx.at), code = BRANCH_CODE[data.branch];
  const { seq } = await col('counters').findOneAndUpdate({ _id: code ? `${type}-${data.branch}-${year}` : `${type}-${year}` }, { $inc: { seq: 1 } }, { upsert: true, returnDocument: 'after', session: ctx.session });
  // r: أثر العملية على النتيجة المالية (مستقل عن حركة النقود)
  const { r, ...rest } = data;
  const doc = { type, number: `${PREFIX[type]}-${code ? `${code}-` : ''}${year}-${String(seq).padStart(5, '0')}`, status: 'confirmed', at: ctx.at, user: ctx.user, ...rest, r: { sales: 0, cost: 0, expense: 0, other: 0, ...r } };
  const pay = rest.account === 'bank' && rest.paid > 0 && ctx.pay && !ctx.payUsed ? readPay(ctx.pay) : null;
  if (pay) { ctx.payUsed = true; doc.pay = pay.info; }
  doc._id = (await col('docs').insertOne(doc, { session: ctx.session })).insertedId;
  if (pay?.image) {
    const { insertedId } = await col('proofs').insertOne({ docId: doc._id, branch: doc.branch, at: ctx.at, image: pay.image }, { session: ctx.session });
    doc.pay.proof = insertedId;
    await col('docs').updateOne({ _id: doc._id }, { $set: { 'pay.proof': insertedId } }, { session: ctx.session });
  }
  return doc;
}
// الأداء عبر البنك: شيك أو تحويل، مع رقمه وصورة الوصل اختيارية
export const PAY_METHODS = ['cheque', 'transfer'];
function readPay(input) {
  const method = oneOf(input.method, PAY_METHODS, 'نوع الأداء البنكي');
  const ref = str(input.ref, method === 'cheque' ? 'رقم الشيك' : 'رقم الوصل', { max: 60, required: true });
  const image = input.image ? String(input.image) : '';
  if (image && (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(image) || image.length > 1_500_000)) fail('صورة الوصل غير صالحة أو كبيرة جدًا');
  return { info: { method, ref }, image };
}
const refOf = (doc) => ({ branch: doc.branch, docId: doc._id, number: doc.number, kind: doc.type, at: doc.at, user: doc.user });

async function moveStock(ctx, branch, productId, qty, value) {
  const p = await col('products').findOne({ _id: productId }, { session: ctx.session });
  if (!p) fail('المنتج غير موجود', 404);
  const s = stockOf(p, branch);
  if (qty < 0) {
    const out = -qty;
    if (out > s.qty) fail(`المخزون غير كافٍ في ${BRANCHES[branch]}: ${p.name} (المتوفر ${s.qty / 1000} ${p.baseUnit})`, 409);
    // متوسط التكلفة المرجح؛ خروج آخر كمية يُخرج كل القيمة المتبقية
    value = -(out === s.qty ? s.value : mulDiv(s.value, out, s.qty));
  }
  const after = { qty: s.qty + qty, value: s.value + value };
  await col('products').updateOne({ _id: productId }, { $set: { [`stock.${branch}`]: after } }, { session: ctx.session });
  return { branch, productId, name: p.name, qty, value, qtyAfter: after.qty };
}
const saveStock = (ctx, doc, moves) => moves.length && col('stockMoves').insertMany(moves.map((m) => ({ ...refOf(doc), ...m })), { session: ctx.session });

async function moveCash(ctx, doc, account, amount) {
  if (!amount) return;
  const a = await col('accounts').findOneAndUpdate({ _id: `${doc.branch}:${account}` }, { $inc: { balance: amount } }, { returnDocument: 'after', session: ctx.session });
  if (amount < 0 && a.balance < 0) fail(account === 'cash' ? `رصيد صندوق ${BRANCHES[doc.branch]} غير كافٍ (المتوفر ${dh(a.balance - amount)} درهم)` : `رصيد البنك في ${BRANCHES[doc.branch]} غير كافٍ (المتوفر ${dh(a.balance - amount)} درهم)`, 409);
  await col('cashMoves').insertOne({ account, amount, after: a.balance, note: doc.note || doc.category || doc.party?.name || '', ...refOf(doc) }, { session: ctx.session });
}
// amount موجب = زيادة الدين (على الزبون لنا، أو علينا للمورد)
async function moveParty(ctx, doc, partyId, amount) {
  if (!amount) return;
  const p = await col('parties').findOneAndUpdate({ _id: partyId }, { $inc: { balance: amount } }, { returnDocument: 'after', session: ctx.session });
  await col('partyMoves').insertOne({ partyId, amount, after: p.balance, note: doc.note || '', ...refOf(doc) }, { session: ctx.session });
}
async function getParty(ctx, id, kind, branch) {
  const p = await col('parties').findOne({ _id: oid(id), kind, ...(branch && { branch }) }, { session: ctx.session });
  if (!p) fail(kind === 'customer' ? 'الزبون غير موجود' : 'المورد غير موجود', 404);
  return p;
}
const partyRef = (p) => p && { _id: p._id, name: p.name, phone: p.phone, ice: p.ice };

function checkQty(qty, unit) {
  int(qty, 'الكمية', 1, 1e9);
  if (WHOLE_UNITS.includes(unit) && qty % 1000) fail(`الكمية بوحدة "${unit}" يجب أن تكون عددًا صحيحًا`);
}
// ثمن البيع في مدينة: ثمن المدينة إن وُجد، وإلا الثمن العام
// حد تنبيه المخزون خاص بكل مدينة؛ الحد العام يبقى احتياطيًا
export const cityMin = (p, branch) => p.branchMin?.[branch] ?? p.minStock ?? 0;

export function cityPrices(p, branch) {
  const c = branch && p.branchPrices?.[branch];
  if (!c) return { price: p.price, units: p.units };
  return { price: c.price ?? p.price, units: p.units.map((u) => ({ ...u, price: c.units?.[u.name] ?? u.price })) };
}
async function readLines(ctx, input, priceOf, branch) {
  if (!Array.isArray(input) || !input.length || input.length > 200) fail('أضف منتجًا واحدًا على الأقل');
  const lines = [];
  for (const l of input) {
    const p = await col('products').findOne({ _id: oid(l?.productId) }, { session: ctx.session });
    if (!p) fail('المنتج غير موجود', 404);
    if (!p.active) fail(`المنتج معطل: ${p.name}`, 409);
    const cp = cityPrices(p, branch);
    const u = l.unit === p.baseUnit ? { name: p.baseUnit, factor: 1000, price: cp.price } : cp.units.find((x) => x.name === l.unit);
    if (!u) fail(`وحدة غير معروفة للمنتج ${p.name}`);
    checkQty(l.qty, u.name);
    const price = priceOf(l, u, p);
    const baseQty = mulDiv(l.qty, u.factor, 1000);
    if (baseQty < 1) fail(`الكمية صغيرة جدًا: ${p.name}`);
    lines.push({ productId: p._id, ref: p.ref ?? '', name: p.name, unit: u.name, baseUnit: p.baseUnit, qty: l.qty, baseQty, price, total: mulDiv(l.qty, price, 1000), retQty: 0, retNet: 0, retCost: 0 });
  }
  return lines;
}
function totals(lines, input) {
  const subtotal = lines.reduce((s, l) => s + l.total, 0);
  const discount = int(input.discount ?? 0, 'التخفيض', 0, subtotal);
  netTotals(lines.map((l) => l.total), discount).forEach((n, i) => { lines[i].net = n; });
  const total = subtotal - discount;
  const paid = int(input.paid, 'المبلغ المؤدى');
  if (paid > total) fail('المبلغ المؤدى أكبر من مجموع الفاتورة');
  return { subtotal, discount, total, paid, account: oneOf(input.account ?? 'cash', ACCOUNTS, 'طريقة الأداء'), note: str(input.note, 'الملاحظة', { max: 500 }) };
}

// ---- الدوفي والطلبية: وعد بالبيع، دون أي أثر على المخزون أو الدين أو الصندوق ----
const lineKey = (l) => `${l.productId}:${l.unit}`;
async function openSource(ctx, id, branch, types) {
  const d = await col('docs').findOne({ _id: oid(id), type: { $in: types }, branch }, { session: ctx.session });
  if (!d) fail('العملية غير موجودة', 404);
  if (d.status !== 'confirmed') fail('العملية ملغاة', 409);
  if (d.stage !== 'open') fail(`تم تحويل ${d.number} من قبل`, 409);
  return d;
}
function checkParty(src, party) {
  if (src?.party && !src.party._id.equals(party?._id)) fail(`${src.number} مسجل باسم زبون آخر: ${src.party.name}`, 409);
}
// الدوفي يُغلق بأول تحويل؛ الطلبية تُغلق عندما تُسلَّم كل كمياتها.
async function useSource(ctx, src, doc) {
  const used = [], need = new Map();
  for (const l of doc.lines) need.set(lineKey(l), (need.get(lineKey(l)) ?? 0) + l.qty);
  src.lines.forEach((l, index) => {
    const qty = Math.min(need.get(lineKey(l)) ?? 0, l.qty - l.doneQty);
    if (qty > 0) { l.doneQty += qty; need.set(lineKey(l), need.get(lineKey(l)) - qty); used.push({ index, qty }); }
  });
  if (!used.length) fail(`لا توجد في هذه العملية أي سلعة من ${src.number}`, 409);
  const stage = src.type === 'quote' || src.lines.every((l) => l.doneQty >= l.qty) ? 'done' : 'open';
  await col('docs').updateOne({ _id: src._id }, { $set: { lines: src.lines, stage }, $push: { next: { _id: doc._id, number: doc.number } }, ...(doc.advance && { $inc: { advanceUsed: doc.advance } }) }, { session: ctx.session });
  await col('docs').updateOne({ _id: doc._id }, { $set: { source: { _id: src._id, number: src.number, used } } }, { session: ctx.session });
}
async function releaseSource(ctx, doc) {
  const src = doc.source && await col('docs').findOne({ _id: doc.source._id }, { session: ctx.session });
  if (!src) return;
  for (const { index, qty } of doc.source.used) src.lines[index].doneQty -= qty;
  await col('docs').updateOne({ _id: src._id }, { $set: { lines: src.lines, stage: 'open' }, $pull: { next: { _id: doc._id } }, ...(doc.advance && { $inc: { advanceUsed: -doc.advance } }) }, { session: ctx.session });
}
// التسبيق: مال يدخل الصندوق الآن ويُسجَّل لصالح الزبون، ثم يُخصم من أول بون للطلبية.
const orderNet = (d) => d.total + (d.withTva ? mulDiv(d.total, TVA, 100) : 0);
async function payAdvance(ctx, order, amount, account) {
  if (order.advance + amount > orderNet(order)) fail(`التسبيق أكبر من الباقي في الطلبية (${dh(orderNet(order) - order.advance)} درهم)`);
  const party = await getParty(ctx, String(order.party._id), 'customer', order.branch);
  const doc = await createDoc(ctx, 'payment_in', { branch: order.branch, party: partyRef(party), total: amount, paid: amount, account: oneOf(account ?? 'cash', ACCOUNTS, 'طريقة الأداء'), note: `تسبيق على ${order.number}`, deposit: { _id: order._id, number: order.number }, balanceAfter: party.balance - amount });
  await col('docs').updateOne({ _id: order._id }, { $inc: { advance: amount }, $push: { deposits: { _id: doc._id, number: doc.number, amount } } }, { session: ctx.session });
  await moveCash(ctx, doc, doc.account, amount);
  await moveParty(ctx, doc, party._id, -amount);
  await audit(ctx, 'تسبيق', `${doc.number} — ${order.number} — ${dh(amount)} درهم`);
  return doc;
}
export async function advance(ctx, id, input) {
  const order = await openSource(ctx, id, writable(ctx), ['order']);
  const doc = await payAdvance(ctx, order, int(input.amount, 'المبلغ', 1), input.account);
  return { _id: doc._id, number: doc.number };
}

// البائع ملزم بالثمن المسجل، أو بالثمن الموجود في الدوفي أو الطلبية
const pricing = (admin, src) => (l, u, p) => {
  const agreed = src?.lines.filter((x) => lineKey(x) === `${p._id}:${u.name}`).map((x) => x.price) ?? [];
  const price = l.price === undefined ? agreed[0] ?? u.price : int(l.price, 'الثمن');
  if (!admin && price !== u.price && !agreed.includes(price)) fail('تغير الثمن المسجل أو ليست لديك صلاحية تعديله. حدّث الصفحة.', 403);
  return price;
};
async function checkDiscount(ctx, t, src) {
  if (ctx.role === 'admin' || !t.discount) return;
  const { maxDiscount } = await col('settings').findOne({ _id: 'shop' }, { session: ctx.session });
  const agreed = src && BigInt(t.discount) * BigInt(src.subtotal) <= BigInt(t.subtotal) * BigInt(src.discount);
  if (t.discount * 100 > t.subtotal * maxDiscount && !agreed) fail(`أقصى تخفيض مسموح للبائع هو ${maxDiscount}%`, 403);
}
export async function promise(ctx, input) {
  const type = oneOf(input.type, ['quote', 'order'], 'النوع'), branch = branchOf(ctx, input);
  const src = input.from ? await openSource(ctx, input.from, branch, type === 'order' ? ['quote'] : []) : null;
  const lines = await readLines(ctx, input.lines, pricing(ctx.role === 'admin', src), branch);
  const { subtotal, discount, total, note } = totals(lines, { ...input, paid: 0 });
  await checkDiscount(ctx, { subtotal, discount }, src);
  const party = input.partyId ? await getParty(ctx, input.partyId, 'customer', branch) : null;
  if (type === 'order' && !party) fail('اختر الزبون لتسجيل الطلبية');
  if (party && !party.active) fail('حساب الزبون معطل', 409);
  checkParty(src, party);
  const due = str(input.due, 'التاريخ', { max: 10 });
  if (due && (!/^\d{4}-\d{2}-\d{2}$/.test(due) || isNaN(new Date(due)))) fail('تاريخ غير صحيح');
  lines.forEach((l) => { l.doneQty = 0; });
  const doc = await createDoc(ctx, type, { branch, party: partyRef(party), lines, subtotal, discount, total, paid: 0, note, due, withTva: input.withTva === true, stage: 'open', next: [], advance: 0, advanceUsed: 0, deposits: [], token: randomBytes(16).toString('hex') });
  if (src) await useSource(ctx, src, doc);
  const paid = int(input.advance ?? 0, 'التسبيق');
  if (paid && type !== 'order') fail('التسبيق خاص بالطلبيات');
  if (paid) await payAdvance(ctx, doc, paid, input.account);
  await audit(ctx, type === 'quote' ? 'دوفي' : 'طلبية', `${doc.number} — ${dh(total)} درهم`);
  return { _id: doc._id, number: doc.number };
}
// سبب انتظار الطلبية: يُسجل ويظهر في لائحة الطلبيات، مع تاريخ كل تغيير
export const WAIT_REASONS = [
  'السلعة غير متوفرة في المخزون', 'في انتظار وصول السلعة من المورد', 'في انتظار نقل السلعة من المدينة الأخرى',
  'السلعة قيد التحضير (قص، خلط، تعبئة)', 'في انتظار تأكيد الزبون (لون، مقاس، كمية)', 'في انتظار التسبيق أو الأداء',
  'في انتظار التوصيل', 'الزبون طلب تأجيل التسليم', 'الزبون لم يأت لأخذها', 'لم نتمكن من الاتصال بالزبون', 'أخرى',
];
export async function setWait(ctx, id, input) {
  const o = await openSource(ctx, id, writable(ctx), ['order']);
  const reason = oneOf(input.reason, WAIT_REASONS, 'سبب الانتظار');
  const note = str(input.note, 'الشرح', { max: 300, required: reason === 'أخرى' });
  const wait = { reason, note, user: ctx.user, at: ctx.at };
  await col('docs').updateOne({ _id: o._id }, { $set: { wait }, $push: { waits: { $each: [wait], $slice: -50 } } }, { session: ctx.session });
  await audit(ctx, 'سبب الانتظار', `${o.number} — ${reason}${note ? ` — ${note}` : ''}`);
  return { _id: o._id, number: o.number };
}
async function cancelPromise(ctx, o, reason) {
  if (o.stage === 'done' || o.next.length) fail(`تم تحويل ${o.number} من قبل. ألغِ ${o.next[0]?.number ?? ''} أولًا.`, 409);
  if (o.advance) fail(`لهذه الطلبية تسبيق. يجب أن يلغي المدير الوصل ${o.deposits[0].number} أولًا ليرجع المال إلى الزبون.`, 409);
  await col('docs').updateOne({ _id: o._id }, { $set: { status: 'cancelled', cancelledBy: { reason, user: ctx.user, at: ctx.at } } }, { session: ctx.session });
  await releaseSource(ctx, o);
  await audit(ctx, 'إلغاء', `${o.number} — السبب: ${reason}`);
  return { _id: o._id, number: o.number };
}

export async function sale(ctx, input) {
  const admin = ctx.role === 'admin', branch = branchOf(ctx, input);
  const src = input.from ? await openSource(ctx, input.from, branch, ['quote', 'order']) : null;
  const lines = await readLines(ctx, input.lines, pricing(admin, src), branch);
  const t = totals(lines, input);
  await checkDiscount(ctx, t, src);
  const used = int(input.advance ?? 0, 'التسبيق', 0, (src?.advance ?? 0) - (src?.advanceUsed ?? 0));
  if (used + t.paid > t.total) fail('المبلغ المؤدى أكبر من مجموع الفاتورة');
  const due = t.total - t.paid;
  const party = input.partyId ? await getParty(ctx, input.partyId, 'customer', branch) : null;
  checkParty(src, party);
  if (due && !party) fail('اختر الزبون لتسجيل البيع بالكريدي');
  if (party && !party.active) fail('حساب الزبون معطل', 409);
  if (due && party.creditLimit && party.balance + due > party.creditLimit) fail(`تجاوز سقف الكريدي للزبون (${dh(party.creditLimit)} درهم، دينه الحالي ${dh(party.balance)})`, 409);
  const moves = [];
  for (const l of lines) { const m = await moveStock(ctx, branch, l.productId, -l.baseQty); l.cost = -m.value; moves.push(m); }
  const doc = await createDoc(ctx, 'sale', { branch, party: partyRef(party), lines, ...t, advance: used, balanceAfter: party ? party.balance + due : 0, token: randomBytes(16).toString('hex'), r: { sales: t.total, cost: lines.reduce((s, l) => s + l.cost, 0) } });
  if (src) await useSource(ctx, src, doc);
  await saveStock(ctx, doc, moves);
  await moveCash(ctx, doc, t.account, t.paid);
  if (party) await moveParty(ctx, doc, party._id, due);
  await audit(ctx, 'بيع', `${doc.number} — ${dh(t.total)} درهم`);
  // بيع مع فاتورة مباشرة: الزبون يشتري ويطلب الفاتورة في نفس اللحظة. البون والفاتورة في نفس العملية.
  if (input.invoice === true) {
    if (!admin) fail('الفواتير خاصة بالمدير', 403);
    if (!party) fail('اختر الزبون لإصدار الفاتورة');
    if (used) fail('لا يمكن إصدار الفاتورة مباشرة مع تسبيق. سجل البيع ثم أنشئ الفاتورة.', 409);
    const inv = await invoice(ctx, { partyId: String(party._id), sales: [String(doc._id)], paid: input.tvaPaid ?? 0, account: t.account });
    return { _id: inv._id, number: inv.number, bl: doc.number };
  }
  return { _id: doc._id, number: doc.number };
}

export async function purchase(ctx, input) {
  const branch = branchOf(ctx, input), party = await getParty(ctx, input.partyId, 'supplier');
  const lines = await readLines(ctx, input.lines, (l) => int(l.price, 'ثمن الشراء'));
  // فاتورة الشراء مرتبطة بمدينة واحدة: كل السلعة تدخل إلى مخزونها، والمال يخرج من صندوقها
  if (input.lines.some((l) => l?.branch !== undefined && l.branch !== branch)) fail('فاتورة الشراء خاصة بمدينة واحدة. سجل فاتورة لكل مدينة، أو انقل السلعة بعد ذلك.');
  lines.forEach((l) => { l.branch = branch; });
  const supplierDate = str(input.supplierDate, 'تاريخ الفاتورة', { max: 10 });
  if (supplierDate && (!/^\d{4}-\d{2}-\d{2}$/.test(supplierDate) || isNaN(new Date(supplierDate)))) fail('تاريخ الفاتورة غير صحيح');
  const t = totals(lines, input);
  const moves = [];
  for (const l of lines) { l.cost = l.net; moves.push(await moveStock(ctx, l.branch, l.productId, l.baseQty, l.net)); }
  const doc = await createDoc(ctx, 'purchase', { branch, party: partyRef(party), supplierRef: str(input.supplierRef, 'رقم فاتورة المورد'), supplierDate, lines, ...t });
  await saveStock(ctx, doc, moves);
  await moveCash(ctx, doc, t.account, -t.paid);
  await moveParty(ctx, doc, party._id, t.total - t.paid);
  await audit(ctx, 'شراء', `${doc.number} — ${dh(t.total)} درهم`);
  return { _id: doc._id, number: doc.number };
}

export async function returnDoc(ctx, id, input) {
  const orig = await col('docs').findOne({ _id: oid(id) }, { session: ctx.session });
  if (!orig || !['sale', 'purchase'].includes(orig.type)) fail('الفاتورة غير موجودة', 404);
  own(ctx, orig.branch);
  if (orig.status !== 'confirmed') fail('الفاتورة ملغاة', 409);
  if (orig.invoice) fail(`هذا البون داخل الفاتورة ${orig.invoice.number}. ألغِ الفاتورة أولًا.`, 409);
  if (!Array.isArray(input.lines) || input.lines.length > orig.lines.length || input.lines.some((x) => !x || typeof x !== 'object')) fail('حدد الكميات المرتجعة');
  const isSale = orig.type === 'sale';
  const lines = [], moves = [], seen = new Set();
  for (const { index, qty } of input.lines) {
    int(index, 'السطر', 0, orig.lines.length - 1);
    if (seen.has(index)) fail('سطر مكرر');
    seen.add(index);
    const l = orig.lines[index];
    checkQty(qty, l.unit);
    if (qty > l.qty - l.retQty) fail(`الكمية المرتجعة أكبر من المتبقي: ${l.name}`);
    const last = qty === l.qty - l.retQty;
    const part = (total, done) => (last ? total - done : Math.min(mulDiv(total, qty, l.qty), total - done));
    const net = part(l.net, l.retNet), cost = part(l.cost, l.retCost);
    const baseQty = part(l.baseQty, l.retBase ?? 0);
    if (baseQty < 1) fail('الكمية صغيرة جدًا');
    const m = await moveStock(ctx, l.branch ?? orig.branch, l.productId, isSale ? baseQty : -baseQty, cost);
    moves.push(m);
    lines.push({ ...(l.branch && { branch: l.branch }), productId: l.productId, ref: l.ref ?? '', name: l.name, unit: l.unit, baseUnit: l.baseUnit, qty, baseQty, price: l.price, total: net, net, cost: Math.abs(m.value) });
    Object.assign(l, { retQty: l.retQty + qty, retNet: l.retNet + net, retCost: l.retCost + cost, retBase: (l.retBase ?? 0) + baseQty });
  }
  if (!lines.length) fail('حدد الكميات المرتجعة');
  const total = lines.reduce((s, l) => s + l.net, 0), cost = lines.reduce((s, l) => s + l.cost, 0);
  const paid = int(input.paid, 'المبلغ المسترجع', 0, total);
  if (!orig.party && paid !== total) fail('بيع بدون زبون: يجب إرجاع المبلغ كاملًا');
  const doc = await createDoc(ctx, `${orig.type}_return`, {
    branch: orig.branch, party: orig.party, ref: { _id: orig._id, number: orig.number }, lines, subtotal: total, discount: 0, total, paid,
    account: oneOf(input.account ?? 'cash', ACCOUNTS, 'طريقة الأداء'), note: str(input.note, 'السبب', { max: 500 }),
    r: isSale ? { sales: -total, cost: -cost } : { other: total - cost },
  });
  await col('docs').updateOne({ _id: orig._id }, { $set: { lines: orig.lines, hasReturn: true } }, { session: ctx.session });
  await saveStock(ctx, doc, moves);
  await moveCash(ctx, doc, doc.account, isSale ? -paid : paid);
  if (orig.party) await moveParty(ctx, doc, orig.party._id, -(total - paid));
  await audit(ctx, 'مرتجع', `${doc.number} عن ${orig.number} — ${dh(total)} درهم`);
  return { _id: doc._id, number: doc.number };
}

// القاعدة 3: لا حذف، بل عملية عكسية موثقة بتاريخ اليوم وبالسبب.
export async function cancelDoc(ctx, id, input) {
  const reason = str(input.reason, 'سبب الإلغاء', { required: true, max: 500 });
  const o = await col('docs').findOne({ _id: oid(id) }, { session: ctx.session });
  if (!o) fail('العملية غير موجودة', 404);
  const promised = ['quote', 'order'].includes(o.type);
  own(ctx, o.branch);
  if (ctx.role !== 'admin' && (!promised || o.branch !== ctx.branch)) fail('هذه العملية خاصة بالمدير', 403);
  if (!promised && !['sale', 'purchase', 'payment_in', 'payment_out', 'expense', 'invoice', 'stock_transfer'].includes(o.type)) fail('هذا النوع من العمليات لا يمكن إلغاؤه');
  if (o.status !== 'confirmed') fail('العملية ملغاة من قبل', 409);
  if (promised) return cancelPromise(ctx, o, reason);
  if (o.type === 'stock_transfer') return cancelTransfer(ctx, o, reason);
  if (o.invoice) fail(`هذا البون داخل الفاتورة ${o.invoice.number}. ألغِ الفاتورة أولًا.`, 409);
  if (o.hasReturn) fail('لا يمكن إلغاء فاتورة لها مرتجعات', 409);
  if (o.deposit) {
    const order = await col('docs').findOne({ _id: o.deposit._id }, { session: ctx.session });
    if (order.advance - o.paid < order.advanceUsed) fail(`استُعمل هذا التسبيق في بون. ألغِ ${order.next.at(-1).number} أولًا.`, 409);
    await col('docs').updateOne({ _id: order._id }, { $inc: { advance: -o.paid }, $pull: { deposits: { _id: o._id } } }, { session: ctx.session });
  }
  const moves = [];
  let other = 0;
  if (o.type === 'invoice') await col('docs').updateMany({ 'invoice._id': o._id }, { $unset: { invoice: '' } }, { session: ctx.session });
  if (o.type === 'sale') for (const l of o.lines) moves.push(await moveStock(ctx, o.branch, l.productId, l.baseQty, l.cost));
  if (o.type === 'purchase') for (const l of o.lines) { const m = await moveStock(ctx, l.branch ?? o.branch, l.productId, -l.baseQty); other += l.net + m.value; moves.push(m); }
  const doc = await createDoc(ctx, 'cancel', { branch: o.branch, party: o.party, ref: { _id: o._id, number: o.number }, origType: o.type, total: o.total, paid: o.paid, account: o.account, note: reason, ...(o.tva && { tva: -o.tva }), r: { sales: -o.r.sales || 0, cost: -o.r.cost || 0, expense: -o.r.expense || 0, other } });
  await col('docs').updateOne({ _id: o._id }, { $set: { status: 'cancelled', cancelledBy: { _id: doc._id, number: doc.number, reason, user: ctx.user, at: ctx.at } } }, { session: ctx.session });
  await releaseSource(ctx, o);
  await saveStock(ctx, doc, moves);
  const cashIn = ['sale', 'payment_in', 'invoice'].includes(o.type);
  await moveCash(ctx, doc, o.account, cashIn ? -o.paid : o.paid);
  if (o.party) await moveParty(ctx, doc, o.party._id, o.type.startsWith('payment') ? o.paid : -((o.tva ?? o.total) - o.paid));
  await audit(ctx, 'إلغاء', `${o.number} بواسطة ${doc.number} — السبب: ${reason}`);
  return { _id: doc._id, number: doc.number };
}

// ما بقي من البون بعد المرتجعات، بثمنه بدون ضريبة
export function invoiceLines(d) {
  return d.lines.filter((l) => l.qty > l.retQty).map((l) => {
    const qty = l.qty - l.retQty, net = l.net - l.retNet;
    return { bl: d.number, ref: l.ref ?? '', name: l.name, unit: l.unit, qty, price: l.price, total: l.net === l.total ? net : Math.max(net, mulDiv(qty, l.price, 1000)), net };
  });
}
// الفاتورة تجمع بونات زبون واحد من سنة واحدة وتزيد الضريبة. السلعة والبيع مسجلان من قبل في البونات، فالضريبة وحدها تُضاف هنا.
export async function invoice(ctx, input) {
  const party = await getParty(ctx, input.partyId, 'customer', ctx.home ?? ctx.branch);
  const ids = Array.isArray(input.sales) ? [...new Set(input.sales.map(String))] : [];
  if (!ids.length || ids.length > 100) fail('اختر بونًا واحدًا على الأقل (100 كحد أقصى)');
  const sales = await col('docs').find({ _id: { $in: ids.map((i) => oid(i)) }, type: 'sale' }, { session: ctx.session }).sort({ at: 1, _id: 1 }).toArray();
  if (sales.length !== ids.length) fail('البون غير موجود', 404);
  const year = yearOf(sales[0].at);
  for (const d of sales) {
    if (d.status !== 'confirmed') fail(`البون ملغى: ${d.number}`, 409);
    if (d.invoice) fail(`البون ${d.number} داخل الفاتورة ${d.invoice.number}`, 409);
    if (d.party ? !d.party._id.equals(party._id) : d.branch !== party.branch) fail(`البون ${d.number} ليس لهذا الزبون`, 409);
    if (yearOf(d.at) !== year) fail('لا يمكن جمع بونات سنتين مختلفتين في فاتورة واحدة', 409);
    if (!canInvoice(d.at, ctx.at)) fail(`انتهى أجل فوترة بونات ${year} (31 يناير ${+year + 1})`, 409);
  }
  const lines = sales.flatMap(invoiceLines), sum = (k) => lines.reduce((s, l) => s + l[k], 0);
  const subtotal = sum('total'), ht = sum('net'), tva = mulDiv(ht, TVA, 100);
  if (!ht) fail('لا يوجد مبلغ للفوترة في هذه البونات', 409);
  const paid = int(input.paid ?? 0, 'المبلغ المؤدى', 0, tva);
  const doc = await createDoc(ctx, 'invoice', {
    branch: party.branch, party: { ...partyRef(party), address: party.address }, year, sales: sales.map((d) => ({ _id: d._id, number: d.number, at: d.at })),
    lines, subtotal, discount: subtotal - ht, ht, rate: TVA, tva, total: ht + tva, paid, account: oneOf(input.account ?? 'cash', ACCOUNTS, 'طريقة الأداء'), token: randomBytes(16).toString('hex'),
  });
  await col('docs').updateMany({ _id: { $in: sales.map((d) => d._id) } }, { $set: { invoice: { _id: doc._id, number: doc.number } } }, { session: ctx.session });
  await moveCash(ctx, doc, doc.account, paid);
  await moveParty(ctx, doc, party._id, tva - paid);
  await audit(ctx, 'فاتورة', `${doc.number} — ${party.name} — ${dh(doc.total)} درهم، ${sales.length} بون`);
  return { _id: doc._id, number: doc.number };
}

export async function payment(ctx, input) {
  const kind = oneOf(input.kind, ['customer', 'supplier'], 'النوع');
  if (kind === 'supplier' && ctx.role !== 'admin') fail('ليست لديك صلاحية', 403);
  // دين الزبون يُحصَّل في صندوق مدينته؛ دين المورد مشترك ويُؤدى من صندوق المدينة المختارة
  const party = await getParty(ctx, input.partyId, kind, kind === 'customer' && (ctx.role !== 'admin' || ctx.home) ? branchOf(ctx) : null);
  const branch = kind === 'customer' ? party.branch : branchOf(ctx, input);
  const amount = int(input.amount, 'المبلغ', 1);
  if (amount > party.balance) fail(`المبلغ أكبر من الدين المتبقي (${dh(Math.max(0, party.balance))} درهم)`);
  const account = oneOf(input.account ?? 'cash', ACCOUNTS, 'طريقة الأداء');
  const doc = await createDoc(ctx, kind === 'customer' ? 'payment_in' : 'payment_out', { branch, party: partyRef(party), total: amount, paid: amount, account, note: str(input.note, 'الملاحظة', { max: 500 }), balanceAfter: party.balance - amount });
  await moveCash(ctx, doc, account, kind === 'customer' ? amount : -amount);
  await moveParty(ctx, doc, party._id, -amount);
  await audit(ctx, kind === 'customer' ? 'تحصيل من زبون' : 'أداء لمورد', `${doc.number} — ${party.name} — ${dh(amount)} درهم`);
  return { _id: doc._id, number: doc.number };
}

export async function expense(ctx, input) {
  const amount = int(input.amount, 'المبلغ', 1), category = oneOf(input.category, EXPENSES, 'التصنيف');
  // «أخرى» لا تقول شيئًا: الشرح إجباري حتى يُفهم المصروف لاحقًا
  const note = str(input.note, 'شرح المصروف', { max: 500, required: category === 'أخرى' });
  const doc = await createDoc(ctx, 'expense', { branch: branchOf(ctx, input), category, total: amount, paid: amount, account: oneOf(input.account ?? 'cash', ACCOUNTS, 'طريقة الأداء'), note, r: { expense: amount } });
  await moveCash(ctx, doc, doc.account, -amount);
  await audit(ctx, 'مصروف', `${doc.number} — ${doc.category} — ${dh(amount)} درهم`);
  return { _id: doc._id, number: doc.number };
}

export async function cashMove(ctx, input) {
  const type = oneOf(input.type, ['cash_in', 'cash_out', 'transfer'], 'النوع');
  const amount = int(input.amount, 'المبلغ', 1), account = oneOf(input.account, ACCOUNTS, 'الحساب');
  const doc = await createDoc(ctx, type, { branch: branchOf(ctx, input), total: amount, paid: amount, account, note: str(input.note, 'الملاحظة', { max: 500 }) });
  await moveCash(ctx, doc, account, type === 'cash_in' ? amount : -amount);
  if (type === 'transfer') await moveCash(ctx, doc, account === 'cash' ? 'bank' : 'cash', amount);
  await audit(ctx, { cash_in: 'إيداع', cash_out: 'سحب', transfer: 'تحويل' }[type], `${doc.number} — ${dh(amount)} درهم`);
  return { _id: doc._id, number: doc.number };
}

export async function closeCash(ctx, input) {
  const branch = branchOf(ctx, input), counted = int(input.counted, 'المبلغ المعدود');
  const { balance } = await col('accounts').findOne({ _id: `${branch}:cash` }, { session: ctx.session });
  const diff = counted - balance;
  const doc = await createDoc(ctx, 'closing', { branch, expected: balance, counted, diff, total: counted, paid: 0, account: 'cash', note: str(input.note, 'الملاحظة', { max: 500 }), r: { other: diff } });
  await moveCash(ctx, doc, 'cash', diff);
  await audit(ctx, 'إغلاق الصندوق', `${doc.number} — النظري ${dh(balance)}، الفعلي ${dh(counted)}، الفرق ${dh(diff)}`);
  return { _id: doc._id, number: doc.number };
}

// جرد أو رصيد افتتاحي. cost = تكلفة الوحدة الأساسية، تُستعمل فقط إذا لم يكن للمنتج متوسط تكلفة.
export async function countStock(ctx, productId, input, opening = false) {
  const p = await col('products').findOne({ _id: productId }, { session: ctx.session });
  if (!p) fail('المنتج غير موجود', 404);
  const branch = branchOf(ctx, input), s = stockOf(p, branch), qty = int(input.qty, 'الكمية', 0, 1e9);
  if (qty) checkQty(qty, p.baseUnit);
  const diff = qty - s.qty;
  if (!diff) return { _id: null };
  let value = 0;
  if (diff > 0) value = s.qty ? mulDiv(s.value, diff, s.qty) : mulDiv(int(input.cost, 'تكلفة الوحدة'), diff, 1000);
  const m = await moveStock(ctx, branch, productId, diff, value);
  const doc = await createDoc(ctx, 'adjust', { branch, opening, total: Math.abs(m.value), paid: 0, note: opening ? 'مخزون افتتاحي' : str(input.note, 'الملاحظة', { max: 500 }) || 'جرد', r: { other: opening ? 0 : m.value } });
  await saveStock(ctx, doc, [m]);
  await audit(ctx, opening ? 'مخزون افتتاحي' : 'جرد', `${p.name} (${BRANCHES[branch]}): من ${s.qty / 1000} إلى ${qty / 1000} ${p.baseUnit}`);
  return { _id: doc._id, number: doc.number };
}

// نقل سلعة بين مدينتين، على مرحلتين للتتبع:
// 1) الإرسال: تخرج السلعة من المدينة المرسلة وتبقى «في الطريق»، مع كل معلومات النقل.
// 2) الاستلام: المدينة المستقبلة تؤكد ما وصل فعلًا. ما نقص أو تكسر يُسجل خسارة بسببه.
// التكلفة تنتقل كما هي، فلا ربح ولا خسارة إلا في الناقص.
export const VEHICLES = { car: 'سيارة', van: 'شاحنة صغيرة', truck: 'شاحنة كبيرة', company: 'شركة نقل', other: 'أخرى' };
const DAY = /^\d{4}-\d{2}-\d{2}$/, WHEN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
function readTransport(t = {}) {
  if (!t || typeof t !== 'object') fail('أدخل معلومات النقل');
  const mode = oneOf(t.mode, Object.keys(VEHICLES), 'وسيلة النقل'), company = mode === 'company';
  const date = str(t.date, 'تاريخ الإرسال', { max: 10, required: true }), eta = str(t.eta, 'وقت الوصول المتوقع', { max: 16 });
  if (!DAY.test(date) || isNaN(new Date(date))) fail('تاريخ الإرسال غير صحيح');
  if (eta && (!WHEN.test(eta) || isNaN(new Date(eta)) || eta.slice(0, 10) < date)) fail('وقت الوصول المتوقع غير صحيح');
  const phone = (v, label, required) => { const x = str(v, label, { max: 30, required }); if (x && !/^[+\d][\d\s.-]{5,}$/.test(x)) fail(`${label}: رقم غير صحيح`); return x; };
  return {
    mode, date, eta,
    driver: str(t.driver, 'اسم السائق', { max: 80, required: !company }),
    phone: phone(t.phone, company ? 'هاتف شركة النقل' : 'هاتف السائق', true),
    plate: str(t.plate, 'رقم تسجيل العربة', { max: 20, required: ['van', 'truck'].includes(mode) }).toUpperCase(),
    company: str(t.company, 'اسم شركة النقل', { max: 80, required: company }),
    receipt: str(t.receipt, 'رقم وصل الإرسال', { max: 40, required: company }),
    packages: int(t.packages ?? 0, 'عدد الطرود', 0, 1e5),
  };
}
export async function transferStock(ctx, input) {
  const from = oneOf(input.from, BRANCH_IDS, 'المدينة المرسلة'), to = oneOf(input.to, BRANCH_IDS, 'المدينة المستقبلة');
  if (from === to) fail('اختر مدينتين مختلفتين');
  const transport = readTransport(input.transport), cost = int(input.cost ?? 0, 'ثمن النقل');
  const lines = await readLines(ctx, input.lines, () => 0), moves = [];
  for (const l of lines) {
    const out = await moveStock(ctx, from, l.productId, -l.baseQty), c = -out.value;
    moves.push(out);
    Object.assign(l, { cost: c, net: c, total: c, price: mulDiv(c, 1000, l.qty) });
  }
  const doc = await createDoc(ctx, 'stock_transfer', { branch: from, toBranch: to, lines, total: lines.reduce((s, l) => s + l.cost, 0), paid: 0, note: str(input.note, 'الملاحظة', { max: 500 }), transport, stage: 'transit' });
  await saveStock(ctx, doc, moves);
  // ثمن النقل مصروف حقيقي على المدينة المرسلة، مرتبط بالإرسالية
  if (cost) {
    const e = await expense(ctx, { branch: from, category: 'النقل', amount: cost, account: input.costAccount, note: `نقل ${doc.number} إلى ${BRANCHES[to]}` });
    await col('docs').updateOne({ _id: doc._id }, { $set: { shipping: { _id: e._id, number: e.number, amount: cost } } }, { session: ctx.session });
  }
  await audit(ctx, 'إرسال سلعة', `${doc.number} — من ${BRANCHES[from]} إلى ${BRANCHES[to]} — ${VEHICLES[transport.mode]}`);
  return { _id: doc._id, number: doc.number };
}
async function openTransfer(ctx, id) {
  const d = await col('docs').findOne({ _id: oid(id), type: 'stock_transfer' }, { session: ctx.session });
  if (!d) fail('الإرسالية غير موجودة', 404);
  if (d.status !== 'confirmed') fail('الإرسالية ملغاة', 409);
  if (d.stage !== 'transit') fail('تم استلام هذه الإرسالية من قبل', 409);
  return d;
}
// الاستلام: المدير أو بائع المدينة المستقبلة
export async function receiveTransfer(ctx, id, input) {
  const d = await openTransfer(ctx, id);
  if ((ctx.role !== 'admin' || ctx.home) && (ctx.home ?? ctx.branch) !== d.toBranch) fail('الاستلام خاص بالمدينة المستقبلة', 403);
  const got = Array.isArray(input.lines) ? input.lines : [];
  if (got.length !== d.lines.length) fail('أدخل الكمية المستلمة لكل منتج');
  const moves = [], short = [];
  let lost = 0;
  for (const [i, l] of d.lines.entries()) {
    const qty = int(got[i]?.qty, `الكمية المستلمة: ${l.name}`, 0, l.qty);
    if (qty) checkQty(qty, l.unit);
    const base = qty === l.qty ? l.baseQty : mulDiv(l.baseQty, qty, l.qty), value = qty === l.qty ? l.cost : mulDiv(l.cost, qty, l.qty);
    if (base) moves.push(await moveStock(ctx, d.toBranch, l.productId, base, value));
    if (base < l.baseQty) {
      // الناقص خرج من المرسلة ولم يدخل للمستقبلة: نسجله خسارة باسمه حتى يبقى الجرد صحيحًا
      const miss = l.baseQty - base;
      moves.push({ branch: d.branch, productId: l.productId, name: l.name, qty: miss, value: 0 }, { branch: d.branch, productId: l.productId, name: l.name, qty: -miss, value: 0, kind: 'transfer_loss' });
      lost += l.cost - value;
      short.push(`${l.name}: ${(l.qty - qty) / 1000} ${l.unit}`);
    }
    Object.assign(l, { gotQty: qty });
  }
  const note = str(input.note, 'سبب النقص', { max: 500, required: short.length > 0 });
  const received = { at: ctx.at, user: ctx.user, note, short, lost, condition: oneOf(input.condition ?? 'good', ['good', 'damaged', 'missing'], 'حالة السلعة') };
  await col('docs').updateOne({ _id: d._id }, { $set: { stage: 'received', lines: d.lines, received, 'r.other': -lost } }, { session: ctx.session });
  if (moves.length) await col('stockMoves').insertMany(moves.map((m) => ({ ...refOf(d), at: ctx.at, user: ctx.user, ...m })), { session: ctx.session });
  await audit(ctx, 'استلام سلعة', `${d.number} في ${BRANCHES[d.toBranch]}${short.length ? ` — ناقص: ${short.join('، ')} — ${note}` : ' — كاملة'}`);
  return { _id: d._id, number: d.number };
}
// إلغاء إرسالية في الطريق: ترجع السلعة إلى المدينة المرسلة بنفس التكلفة
async function cancelTransfer(ctx, d, reason) {
  if (d.stage !== 'transit') fail('لا يمكن إلغاء إرسالية تم استلامها', 409);
  const moves = [];
  for (const l of d.lines) moves.push(await moveStock(ctx, d.branch, l.productId, l.baseQty, l.cost));
  const doc = await createDoc(ctx, 'cancel', { branch: d.branch, ref: { _id: d._id, number: d.number }, origType: d.type, total: d.total, paid: 0, note: reason });
  await col('docs').updateOne({ _id: d._id }, { $set: { status: 'cancelled', cancelledBy: { _id: doc._id, number: doc.number, reason, user: ctx.user, at: ctx.at } } }, { session: ctx.session });
  await saveStock(ctx, doc, moves);
  await audit(ctx, 'إلغاء', `${d.number} بواسطة ${doc.number} — السبب: ${reason}`);
  return { _id: doc._id, number: doc.number };
}

export async function openingDebt(ctx, party, amount) {
  if (amount) await moveParty(ctx, { _id: null, number: '', type: 'opening', at: ctx.at, user: ctx.user, note: 'رصيد افتتاحي' }, party._id, amount);
}
