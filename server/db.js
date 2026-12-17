import { MongoClient } from 'mongodb';
import { BRANCH_IDS } from './util.js';

let client, db;
export const col = (name) => db.collection(name);
export const COLLECTIONS = ['settings', 'users', 'products', 'parties', 'accounts', 'docs', 'stockMoves', 'partyMoves', 'cashMoves', 'counters', 'audit', 'proofs', 'files'];

export async function connect(uri, name = 'droguerie') {
  client = new MongoClient(uri, { writeConcern: { w: 'majority' } });
  await client.connect();
  db = client.db(name);
  const idx = (c, ...a) => col(c).createIndex(...a);
  await idx('users', { username: 1 }, { unique: true });
  await idx('sessions', { expiresAt: 1 }, { expireAfterSeconds: 0 });
  await idx('requests', { at: 1 }, { expireAfterSeconds: 7 * 86400 });
  await idx('products', { ref: 1 }, { unique: true, partialFilterExpression: { ref: { $gt: '' } } });
  await idx('parties', { kind: 1, name: 1 });
  await idx('docs', { number: 1 }, { unique: true }); // القاعدة 10
  await idx('docs', { token: 1 }, { unique: true, partialFilterExpression: { token: { $gt: '' } } });
  await idx('docs', { type: 1, at: -1 });
  await idx('docs', { at: -1 });
  await idx('docs', { 'party._id': 1, type: 1 });
  await idx('docs', { 'invoice._id': 1 }, { sparse: true });
  await idx('stockMoves', { productId: 1, _id: -1 });
  await idx('partyMoves', { partyId: 1, _id: 1 });
  await idx('cashMoves', { at: -1 });
  await idx('audit', { at: -1 });
  await splitByBranch();
  for (const _id of BRANCH_IDS.flatMap((b) => [`${b}:cash`, `${b}:bank`])) {
    await col('accounts').updateOne({ _id }, { $setOnInsert: { balance: 0 } }, { upsert: true });
  }
  await col('settings').updateOne({ _id: 'shop' }, { $setOnInsert: { name: 'الدروكري', phone: '', address: '', ice: '', footer: 'شكرًا لثقتكم', maxDiscount: 5 } }, { upsert: true });
}
// بيانات ما قبل الفصل بين المدن تُنسب كلها إلى المدينة الأولى، مرة واحدة.
async function splitByBranch() {
  const first = BRANCH_IDS[0], session = client.startSession(), o = { session };
  try {
    await session.withTransaction(async () => {
      await col('products').updateMany({ stock: { $exists: false } }, [{ $set: { stock: { [first]: { qty: { $ifNull: ['$qty', 0] }, value: { $ifNull: ['$value', 0] } } } } }, { $unset: ['qty', 'value'] }], o);
      for (const c of ['docs', 'stockMoves', 'cashMoves']) await col(c).updateMany({ branch: { $exists: false } }, { $set: { branch: first } }, o);
      await col('parties').updateMany({ kind: 'customer', branch: { $exists: false } }, { $set: { branch: first } }, o);
      for (const a of ['cash', 'bank']) {
        const old = await col('accounts').findOneAndDelete({ _id: a }, o);
        if (old) await col('accounts').updateOne({ _id: `${first}:${a}` }, { $inc: { balance: old.balance } }, { ...o, upsert: true });
      }
    });
  } finally { await session.endSession(); }
}
export const close = () => client?.close();

// كل عملية تُنفَّذ كاملة أو لا تُنفَّذ إطلاقًا. المفتاح يمنع تسجيلها مرتين عند تكرار الضغط أو انقطاع الشبكة.
export async function transact(user, key, fn) {
  const session = client.startSession();
  const reqId = key ? `${user._id}:${key}` : null;
  try {
    return await session.withTransaction(async () => {
      // home: مدينة الشريك. المدير بدون مدينة (مدير عام) يكتب في كل المدن.
      const ctx = { session, user: { _id: user._id, name: user.name }, role: user.role, branch: user.branch, home: user.role === 'admin' ? user.home ?? null : null, at: new Date() };
      if (reqId) await col('requests').insertOne({ _id: reqId, at: ctx.at }, { session });
      const result = await fn(ctx);
      if (reqId) await col('requests').updateOne({ _id: reqId }, { $set: { result } }, { session });
      return result;
    });
  } catch (e) {
    if (reqId && e.code === 11000 && e.keyValue?._id === reqId) return (await col('requests').findOne({ _id: reqId })).result;
    throw e;
  } finally { await session.endSession(); }
}
