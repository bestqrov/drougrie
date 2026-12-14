// npm run catalogue: يضيف منتجات scripts/catalogue.json بكمية صفر. ما كان مرجعه موجودًا لا يُلمس، فيمكن إعادة التشغيل بأمان.
// بدون MONGODB_URI يستعمل القاعدة المحلية، ويجب أن يكون npm run dev مشغلًا.
import '../server/env.js';
import { readFileSync } from 'node:fs';
import { connect, close, col, transact } from '../server/db.js';
import { audit } from '../server/ledger.js';

const CATEGORY = { A: 'الألومنيوم والزجاج', S: 'اللصاق والسيليكون', L: 'الأقفال والمقابض', X: 'إكسسوارات الألومنيوم و PVC' };
const rows = JSON.parse(readFileSync(new URL('./catalogue.json', import.meta.url)));
export async function importCatalogue() {
  return transact({ _id: 'system', name: 'استيراد', role: 'admin' }, null, async (ctx) => {
    const o = { session: ctx.session }, have = new Set((await col('products').find({}, o).toArray()).map((p) => p.ref));
    const fresh = rows.filter(([ref]) => !have.has(ref)).map(([ref, name, price, c]) => ({ name, ref, category: CATEGORY[c], baseUnit: 'حبة', units: [], price: Math.round(price * 100), minStock: 0, active: true, stock: {} }));
    if (fresh.length) { await col('products').insertMany(fresh, o); await audit(ctx, 'استيراد منتجات', `${fresh.length} منتجًا`); }
    return { added: fresh.length, skipped: rows.length - fresh.length };
  });
}
if (process.argv[1]?.endsWith('import-catalogue.js')) {
  const { MONGODB_URI, MONGODB_DB } = process.env;
  await connect(MONGODB_URI || 'mongodb://127.0.0.1:27117/?directConnection=true', MONGODB_DB);
  console.log(MONGODB_URI ? 'remote' : 'local', await importCatalogue());
  await close();
}
