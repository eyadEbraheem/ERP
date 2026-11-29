import { defineConfig, env } from 'prisma/config';

// تحميل api/.env إذا موجود (Node 24 فيه loadEnvFile بدون مكتبات)
try {
  process.loadEnvFile('.env');
} catch {
  // ما في .env: المتغيرات لازم تكون معرّفة بالبيئة
}

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  datasource: {
    url: env('DATABASE_URL'),
  },
});
