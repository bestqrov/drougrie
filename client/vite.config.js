import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

// إضافة React تضع ملفات i18n مع المكتبات المخزنة، فيبقى القاموس قديمًا بعد تعديله. نخرجها من هناك.
const freshDictionary = {
  name: 'fresh-dictionary', enforce: 'post',
  configResolved(c) { for (const o of [c.optimizeDeps, ...Object.values(c.environments ?? {}).map((e) => e.optimizeDeps)]) if (o?.include) o.include = o.include.filter((x) => !x.startsWith('@i18n')); },
};
// كل JSX يمر من src/i18n حتى تُترجم نصوصه عند العرض
export default defineConfig({
  plugins: [react({ jsxImportSource: '@i18n' }), freshDictionary],
  optimizeDeps: { include: ['react/jsx-runtime', 'react/jsx-dev-runtime'], exclude: ['@i18n/jsx-runtime', '@i18n/jsx-dev-runtime'] },
  resolve: { alias: { '@i18n': fileURLToPath(new URL('./src/i18n', import.meta.url)) } },
  server: { host: '127.0.0.1', port: 5173, proxy: { '/api': 'http://127.0.0.1:3001' } },
});
