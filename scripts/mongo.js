// MongoDB محلية للتطوير والاختبار (تُحمَّل مرة واحدة داخل المشروع).
import { MongoMemoryReplSet } from 'mongodb-memory-server-core';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../.data/', import.meta.url));
export async function startMongo({ persist = false } = {}) {
  mkdirSync(`${root}bin`, { recursive: true });
  let instance = {};
  if (persist) { mkdirSync(`${root}db`, { recursive: true }); instance = { dbPath: `${root}db`, port: 27117, storageEngine: 'wiredTiger' }; }
  return MongoMemoryReplSet.create({ binary: { version: '7.0.14', downloadDir: `${root}bin` }, instanceOpts: [instance], replSet: { count: 1, storageEngine: 'wiredTiger' } });
}
