import '../server/env.js';
// npm run dev: قاعدة بيانات محلية دائمة + الخادم + الواجهة
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import { connect, close } from '../server/db.js';
import { createApp } from '../server/app.js';

let mongo, uri = process.env.MONGODB_URI;
if (!uri) { const { startMongo } = await import('./mongo.js'); mongo = await startMongo({ persist: true }); uri = mongo.getUri(); }
await connect(uri, process.env.MONGODB_DB);
createApp().listen(3001, '127.0.0.1');
const vite = await createServer({ root: fileURLToPath(new URL('../client', import.meta.url)) });
await vite.listen();
vite.printUrls();
// Vite تنهي العملية فورًا عند SIGTERM؛ نزيل مستمعها حتى تُغلق MongoDB بشكل سليم أولًا
let stopping = false;
for (const s of ['SIGINT', 'SIGTERM']) {
  process.removeAllListeners(s);
  process.on(s, async () => {
    if (stopping) return;
    stopping = true;
    await vite.close();
    await close();
    await mongo?.stop({ doCleanup: false });
    process.exit(0);
  });
}
