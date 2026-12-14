import './env.js';
import { connect } from './db.js';
import { createApp } from './app.js';

const { MONGODB_URI, MONGODB_DB, PORT = 3000 } = process.env;
if (!MONGODB_URI) { console.error('MONGODB_URI غير محدد. انظر .env.example'); process.exit(1); }
await connect(MONGODB_URI, MONGODB_DB);
createApp().listen(PORT, () => console.log(`http://localhost:${PORT}`));
