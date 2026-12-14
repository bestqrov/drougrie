import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// متغيرات الاستضافة لها الأولوية على ملف .env
const file = fileURLToPath(new URL('../.env', import.meta.url));
if (existsSync(file)) process.loadEnvFile(file);
