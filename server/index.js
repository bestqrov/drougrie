import './env.js';
import { close, connect } from './db.js';
import { createApp } from './app.js';
import { scheduleMail } from './mail.js';

const { MONGODB_URI, MONGODB_DB, PORT = 3000 } = process.env;
if (!MONGODB_URI) { console.error('MONGODB_URI غير محدد. انظر .env.example'); process.exit(1); }
await connect(MONGODB_URI, MONGODB_DB);
scheduleMail();
const server = createApp().listen(PORT, () => console.log(`http://localhost:${PORT}`));
// عند إعادة النشر: نُنهي الطلبات الجارية ثم نغلق القاعدة، حتى لا تنقطع عملية في وسطها.
for (const s of ['SIGINT', 'SIGTERM']) process.once(s, () => server.close(async () => { await close(); process.exit(0); }));
