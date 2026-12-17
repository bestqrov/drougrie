import { randomBytes, scrypt, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { col } from './db.js';
import { AppError, fail } from './util.js';

const kdf = promisify(scrypt);
export async function hashPassword(pw) {
  if (typeof pw !== 'string' || pw.length < 8 || pw.length > 200) fail('كلمة السر يجب أن تكون 8 أحرف على الأقل');
  const salt = randomBytes(16);
  return `${salt.toString('hex')}:${(await kdf(pw, salt, 64)).toString('hex')}`;
}
export const sameSecret = (a, b) => typeof a === 'string' && timingSafeEqual(Buffer.from(sha(a), 'hex'), Buffer.from(sha(b), 'hex'));
export async function checkPassword(pw, stored) {
  const [salt, hash] = (stored ?? `${'00'.repeat(16)}:${'00'.repeat(64)}`).split(':').map((h) => Buffer.from(h, 'hex'));
  const ok = timingSafeEqual(await kdf(String(pw ?? '').slice(0, 200), salt, 64), hash);
  return ok && !!stored;
}

const DAYS = 14;
const sha = (t) => createHash('sha256').update(t).digest('hex');
const cookie = () => ({ httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/', maxAge: DAYS * 864e5 });
const readToken = (req) => /(?:^|;\s*)sid=([0-9a-f]{64})/.exec(req.headers.cookie ?? '')?.[1];

export async function startSession(res, userId) {
  const token = randomBytes(32).toString('hex');
  await col('sessions').insertOne({ _id: sha(token), userId, expiresAt: new Date(Date.now() + DAYS * 864e5) });
  res.cookie('sid', token, cookie());
}
export async function endSession(req, res) {
  const t = readToken(req);
  if (t) await col('sessions').deleteOne({ _id: sha(t) });
  res.clearCookie('sid', { ...cookie(), maxAge: undefined });
}
export async function loadUser(req, _res, next) {
  const t = readToken(req);
  if (t) {
    const s = await col('sessions').findOne({ _id: sha(t), expiresAt: { $gt: new Date() } });
    if (s) req.user = await col('users').findOne({ _id: s.userId, active: true }, { projection: { pass: 0 } });
  }
  next();
}
export const needUser = (req, _res, next) => next(req.user ? undefined : new AppError('المرجو تسجيل الدخول', 401));
export const needAdmin = (req, _res, next) => next(req.user?.role === 'admin' ? undefined : new AppError('هذه العملية خاصة بالمدير', 403));

// حد لمحاولات الدخول الخاطئة: 10 كل 15 دقيقة لكل عنوان، و10 لكل اسم مستخدم (ضد التخمين من عناوين كثيرة)
const tries = new Map();
export function limitLogin(req, username = '') {
  const now = Date.now(), keys = [`ip:${req.ip}`, ...(username ? [`u:${username}`] : [])];
  // نحذف المنتهية فقط، حتى لا يمحو المهاجم عداده بملء الجدول
  if (tries.size > 5000) for (const [k, x] of tries) if (x.until <= now) tries.delete(k);
  const live = (k) => { const t = tries.get(k); return t && t.until > now ? t : null; };
  if (keys.some((k) => live(k)?.n >= 10)) fail('محاولات كثيرة. انتظر 15 دقيقة.', 429);
  return {
    bad: () => keys.forEach((k) => tries.set(k, { n: (live(k)?.n ?? 0) + 1, until: now + 9e5 })),
    good: () => keys.forEach((k) => tries.delete(k)),
  };
}
