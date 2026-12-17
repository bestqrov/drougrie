// النسخة الاحتياطية في حاسوب المدير.
// على Chrome وEdge في الحاسوب: يختار المدير مجلدًا مرة واحدة، فتُحفظ فيه النسخ مباشرة.
// على باقي المتصفحات: تحميل عادي إلى مجلد التنزيلات.
export const canPickFolder = typeof window !== 'undefined' && 'showDirectoryPicker' in window;
const DAY = 864e5;
export const isStale = (last, days = 1) => !last || Date.now() - new Date(last) > days * DAY;

// IndexedDB: المكان الوحيد الذي يحفظ فيه المتصفح إذن الوصول إلى المجلد
const store = (mode, fn) => new Promise((ok, no) => {
  const open = indexedDB.open('droguerie', 1);
  open.onupgradeneeded = () => open.result.createObjectStore('kv');
  open.onerror = () => no(open.error);
  open.onsuccess = () => { const tx = open.result.transaction('kv', mode), r = fn(tx.objectStore('kv')); tx.oncomplete = () => ok(r?.result); tx.onerror = () => no(tx.error); };
});
export const getFolder = () => store('readonly', (s) => s.get('backupDir')).catch(() => null);
export const forgetFolder = () => store('readwrite', (s) => s.delete('backupDir')).catch(() => {});
export async function pickFolder() {
  const dir = await window.showDirectoryPicker({ id: 'droguerie-backup', mode: 'readwrite', startIn: 'documents' });
  await store('readwrite', (s) => s.put(dir, 'backupDir'));
  return dir;
}
// ask=true فقط بعد ضغطة من المستخدم: المتصفح لا يسمح بطلب الإذن بدونها
export async function folderReady(dir, ask) {
  if (!dir) return false;
  const o = { mode: 'readwrite' };
  if ((await dir.queryPermission(o)) === 'granted') return true;
  return ask ? (await dir.requestPermission(o)) === 'granted' : false;
}

async function fetchBackup() {
  const r = await fetch('/api/backup');
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? 'وقع خطأ غير متوقع');
  const name = /filename="?([^";]+)/.exec(r.headers.get('content-disposition') ?? '')?.[1] ?? 'droguerie.json';
  return { name, blob: await r.blob() };
}
// يرجع 'folder' إذا حُفظت في المجلد المختار، أو 'download' إذا نُزّلت
export async function saveBackup({ ask = true } = {}) {
  const dir = canPickFolder ? await getFolder() : null;
  if (dir && await folderReady(dir, ask)) {
    const { name, blob } = await fetchBackup();
    const w = await (await dir.getFileHandle(name, { create: true })).createWritable();
    await w.write(blob); await w.close();
    return 'folder';
  }
  if (!ask) return null;
  const { name, blob } = await fetchBackup(), a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1e4);
  return 'download';
}
