// إرسال النسخة الاحتياطية بالبريد كل يوم، من حساب Gmail للمدير (App password).
// عميل SMTP صغير بدون مكتبات: TLS على المنفذ 465.
import tls from 'node:tls';
import net from 'node:net';
import { randomBytes } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { col, COLLECTIONS } from './db.js';
import { AppError, fail, str } from './util.js';

const KEY = { _id: 'mail' }; // في مجموعة secrets، خارج النسخة الاحتياطية
const secrets = () => col('secrets');
const MAX = 20e6; // Gmail يقبل 25MB كحد أقصى للمرفقات

export async function backupData() {
  const out = { exportedAt: new Date() };
  for (const c of COLLECTIONS) out[c] = await col(c).find({}, c === 'users' ? { projection: { pass: 0 } } : {}).toArray();
  return out;
}
export const backupName = (d = new Date()) => `droguerie-${d.toISOString().slice(0, 16).replace(':', 'h')}.json`;

// ---- SMTP ----
function smtp({ host, port, secure }) {
  const sock = secure ? tls.connect({ host, port, servername: host }) : net.connect({ host, port });
  sock.setTimeout(60000, () => sock.destroy(new Error('SMTP timeout')));
  let buf = '', waiting = null, failed = null;
  const take = () => {
    // الرد الكامل: آخر سطر فيه مسافة بعد الرمز (250 ok) وليس شرطة (250-...)
    const m = /(?:^|\r\n)(\d{3}) [^\r\n]*\r\n/.exec(buf);
    if (!m || !waiting) return;
    const text = buf.slice(0, m.index + m[0].length); buf = buf.slice(m.index + m[0].length);
    const w = waiting; waiting = null; w.ok({ code: +m[1], text });
  };
  sock.on('data', (d) => { buf += d; take(); });
  sock.on('error', (e) => { failed = e; waiting?.no(e); });
  sock.on('close', () => { if (waiting) waiting.no(failed ?? new Error('SMTP closed')); });
  const read = () => new Promise((ok, no) => { if (failed) return no(failed); waiting = { ok, no }; take(); });
  const cmd = async (line, expect, safe = line) => {
    if (line !== null) sock.write(`${line}\r\n`);
    const r = await read();
    if (r.code !== expect) throw new Error(`SMTP ${safe.split(' ')[0] || 'connect'}: ${r.text.trim().slice(0, 200)}`);
    return r;
  };
  return { cmd, end: () => sock.end() };
}
const b64 = (s) => Buffer.from(s).toString('base64');
const wrap = (s) => s.replace(/.{1,76}/g, '$&\r\n');
export async function sendMail({ user, pass, to, subject, text, file }) {
  const host = process.env.SMTP_HOST || 'smtp.gmail.com', port = +(process.env.SMTP_PORT || 465), secure = process.env.SMTP_INSECURE !== '1';
  const c = smtp({ host, port, secure }), b = `b${randomBytes(12).toString('hex')}`;
  try {
    await c.cmd(null, 220);
    await c.cmd('EHLO droguerie', 250);
    await c.cmd(`AUTH PLAIN ${b64(`\0${user}\0${pass}`)}`, 235, 'AUTH');
    await c.cmd(`MAIL FROM:<${user}>`, 250);
    for (const t of to) await c.cmd(`RCPT TO:<${t}>`, 250);
    await c.cmd('DATA', 354);
    const head = [`From: Droguerie <${user}>`, `To: ${to.join(', ')}`, `Subject: =?UTF-8?B?${b64(subject)}?=`, `Date: ${new Date().toUTCString()}`, `Message-ID: <${randomBytes(12).toString('hex')}@droguerie>`, 'MIME-Version: 1.0'];
    const body = file
      ? [`Content-Type: multipart/mixed; boundary="${b}"`, '', `--${b}`, 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', wrap(b64(text)), `--${b}`, `Content-Type: application/gzip; name="${file.name}"`, `Content-Disposition: attachment; filename="${file.name}"`, 'Content-Transfer-Encoding: base64', '', wrap(file.data.toString('base64')), `--${b}--`]
      : ['Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', wrap(b64(text))];
    // base64 لا يبدأ أبدًا بنقطة، فلا حاجة لمعالجة السطر "."
    await c.cmd(`${[...head, ...body].join('\r\n')}\r\n.`, 250, 'DATA');
    await c.cmd('QUIT', 221).catch(() => {});
  } finally { c.end(); }
}

// ---- الإعدادات ----
const EMAIL = /^[^\s@<>,;]+@[^\s@<>,;]+\.[a-z]{2,}$/i;
export async function mailStatus() {
  const m = await secrets().findOne(KEY);
  return { configured: !!m?.pass, user: m?.user ?? '', to: m?.to ?? [], auto: m?.auto !== false, last: m?.last ?? null, error: m?.error ?? null };
}
export async function saveMail(b) {
  const old = await secrets().findOne(KEY);
  const user = str(b.user, 'بريد Gmail', { required: true, max: 120 }).toLowerCase();
  if (!EMAIL.test(user)) fail('بريد Gmail غير صحيح');
  const to = [...new Set(String(b.to ?? '').split(/[\s,;]+/).filter(Boolean).map((t) => t.toLowerCase()))];
  if (to.length > 5 || to.some((t) => !EMAIL.test(t))) fail('عناوين الاستقبال غير صحيحة (5 كحد أقصى)');
  const pass = String(b.pass ?? '').replace(/\s/g, '');
  if (pass && !/^[a-z]{16}$/i.test(pass)) fail('كلمة سر التطبيق تتكون من 16 حرفًا (App password)');
  if (!pass && !old?.pass) fail('أدخل كلمة سر التطبيق (App password)');
  await secrets().updateOne(KEY, { $set: { user, to: to.length ? to : [user], auto: b.auto !== false, ...(pass && { pass }), error: null } }, { upsert: true });
}
export const removeMail = () => secrets().deleteOne(KEY);

export async function mailBackup() {
  const m = await secrets().findOne(KEY);
  if (!m?.pass) fail('أدخل إعدادات البريد أولًا', 409);
  const at = new Date(), name = `${backupName(at)}.gz`;
  try {
    const data = gzipSync(JSON.stringify(await backupData()));
    const big = data.length > MAX, day = at.toLocaleDateString('fr-MA', { timeZone: 'Africa/Casablanca' });
    await sendMail({
      user: m.user, pass: m.pass, to: m.to, subject: `Droguerie — sauvegarde du ${day}`, file: big ? null : { name, data },
      text: big ? `La sauvegarde du ${day} dépasse la taille autorisée par e-mail (${(data.length / 1e6).toFixed(1)} MB). Téléchargez-la depuis Paramètres > Sauvegarde.` : `Sauvegarde complète de la droguerie du ${day}.\nGardez ce fichier : il permet de restaurer toutes les données.`,
    });
    const last = { at, name, size: data.length, attached: !big };
    await secrets().updateOne(KEY, { $set: { last, error: null } });
    return last;
  } catch (e) {
    if (e instanceof AppError) throw e;
    await secrets().updateOne(KEY, { $set: { error: { at, message: String(e.message).slice(0, 300) } } });
    console.error('backup mail:', e.message);
    throw new AppError(/535|534|AUTH/.test(e.message) ? 'رفض Gmail الدخول: تحقق من البريد وكلمة سر التطبيق (App password).' : 'فشل إرسال البريد. أعد المحاولة لاحقًا.', 502);
  }
}

// كل ساعة: إذا مر يوم على آخر إرسال. بعد خطأ ننتظر 6 ساعات قبل إعادة المحاولة.
export function scheduleMail() {
  const tick = async () => {
    const m = await secrets().findOne(KEY).catch(() => null);
    if (!m?.pass || m.auto === false) return;
    const since = (x) => (x ? Date.now() - new Date(x.at) : Infinity);
    if (since(m.last) < 23 * 36e5 || since(m.error) < 6 * 36e5) return;
    await mailBackup().catch(() => {});
  };
  setTimeout(tick, 2 * 6e4).unref();
  return setInterval(tick, 36e5).unref();
}
