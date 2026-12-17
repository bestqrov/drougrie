import { ObjectId } from 'mongodb';

export class AppError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}
export const fail = (message, status) => { throw new AppError(message, status); };

// الأموال بالسنتيم والكميات بالجزء من الألف: أعداد صحيحة دائمًا لتفادي أخطاء الفاصلة.
const MAX = 1e12;
export function int(v, label, min = 0, max = MAX) {
  if (!Number.isSafeInteger(v) || v < min || v > max) fail(`قيمة غير صحيحة: ${label}`);
  return v;
}
export function str(v, label, { max = 200, required = false } = {}) {
  if (v === undefined || v === null) v = '';
  if (typeof v !== 'string') fail(`قيمة غير صحيحة: ${label}`);
  v = v.trim();
  if (required && !v) fail(`المرجو إدخال ${label}`);
  if (v.length > max) fail(`${label}: النص طويل جدًا`);
  return v;
}
export function oneOf(v, list, label) {
  if (!list.includes(v)) fail(`قيمة غير صحيحة: ${label}`);
  return v;
}
export function oid(v, label = 'المعرف') {
  if (typeof v !== 'string' || !/^[0-9a-f]{24}$/i.test(v)) fail(`قيمة غير صحيحة: ${label}`);
  return new ObjectId(v);
}
// a*b/c مع تقريب لأقرب عدد صحيح (قيم غير سالبة) دون فقدان الدقة.
export function mulDiv(a, b, c) {
  const C = BigInt(c);
  return Number((BigInt(a) * BigInt(b) * 2n + C) / (2n * C));
}
// توزيع التخفيض على الأسطر بحيث يساوي المجموع التخفيض بالضبط.
export function netTotals(totals, discount) {
  const sum = totals.reduce((a, b) => a + b, 0);
  let left = discount, leftSum = sum;
  return totals.map((t) => {
    const d = leftSum ? mulDiv(left, t, leftSum) : 0;
    left -= d; leftSum -= t;
    return t - d;
  });
}
// المدن: لكل مدينة مخزونها وصندوقها وزبائنها. المنتجات والأثمنة والموردون مشتركون.
export const BRANCHES = { marrakech: 'مراكش', agadir: 'أكادير' };
export const BRANCH_IDS = Object.keys(BRANCHES);
// رمز المدينة في أرقام الوثائق: كل مدينة لها ترقيمها
export const BRANCH_CODE = { marrakech: 'MRK', agadir: 'AGA' };
export const stockOf = (p, branch) => p.stock?.[branch] ?? { qty: 0, value: 0 };
export const TZ = 'Africa/Casablanca';
export const yearOf = (d) => new Intl.DateTimeFormat('en', { timeZone: TZ, year: 'numeric' }).format(d);
const monthOf = (d) => new Intl.DateTimeFormat('en', { timeZone: TZ, month: 'numeric' }).format(d);
// بون السنة يُفوتر في سنته، أو إلى نهاية يناير من السنة الموالية. بعدها لا.
export const canInvoice = (blAt, now) => yearOf(blAt) === yearOf(now) || (+yearOf(blAt) === yearOf(now) - 1 && monthOf(now) === '1');
export const TVA = 20;
