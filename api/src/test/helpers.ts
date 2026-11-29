import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { INestApplicationContext } from '@nestjs/common';
import { execSync } from 'node:child_process';
import { loadEnv } from '../env';
import { AppModule } from '../app.module';
import { PrismaService } from '../prisma/prisma.service';
import { seed } from '../seed/seed';

/**
 * الاختبارات بتشتغل على قاعدة بيانات منفصلة (TEST_DATABASE_URL)، وبتنمسح قبل كل ملف.
 * ما بتلمس قاعدة البيانات الحقيقية أبداً.
 */
let originalUrl: string | undefined;

export async function bootTestApp(): Promise<INestApplicationContext> {
  loadEnv();
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error('TEST_DATABASE_URL غير معرّف بملف api/.env');
  // الرابط الأصلي قبل ما نبدّله (بيتشغّل bootTestApp أكتر من مرة بنفس الملف)
  originalUrl ??= process.env.DATABASE_URL;
  if (url === originalUrl) throw new Error('TEST_DATABASE_URL لازم يكون غير DATABASE_URL');
  process.env.DATABASE_URL = url;
  execSync('npx prisma migrate deploy', { stdio: 'ignore', env: { ...process.env, DATABASE_URL: url } });

  const app = await NestFactory.createApplicationContext(AppModule, { logger: false });
  const prisma = app.get(PrismaService);
  const tables = await prisma.$queryRaw<{ tablename: string }[]>`
    SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  await prisma.$executeRawUnsafe(`TRUNCATE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);
  process.env.ADMIN_USERNAME = 'admin';
  process.env.ADMIN_PASSWORD = 'Test12345';
  await seed(prisma, () => {});
  return app;
}

export function day(n: number, hour = 10): Date {
  return new Date(2026, 0, n, hour, 0, 0);
}
