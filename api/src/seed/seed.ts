import 'reflect-metadata';
import { loadEnv } from '../env';
loadEnv();

import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client';
import { PERMISSIONS } from '../common/permissions';
import { hashPassword, validatePasswordStrength } from '../auth/password';
import { ADMIN_ROLE } from '../auth/auth.service';

/**
 * البيانات الأساسية: npm run db:seed
 * - الصلاحيات ودور المدير ودور موظف افتراضي
 * - حساب المدير من api/.env (ADMIN_USERNAME / ADMIN_PASSWORD)
 * - الآلات الثلاث والإعدادات
 * بيتشغّل أكتر من مرة بدون تكرار، وما بيغيّر كلمة سر مدير موجود.
 */
export async function seed(prisma: PrismaClient, log = console.log): Promise<void> {
  for (const p of PERMISSIONS) {
    await prisma.permission.upsert({ where: { code: p.code }, update: { module: p.module, action: p.action, description: p.description }, create: p });
  }

  const admin = await prisma.role.upsert({
    where: { code: ADMIN_ROLE },
    update: { name: 'مدير', isSystem: true },
    create: { code: ADMIN_ROLE, name: 'مدير', isSystem: true },
  });

  const employee = await prisma.role.findUnique({ where: { code: 'EMPLOYEE' } });
  if (!employee) {
    const viewOnly = PERMISSIONS.filter((p) => p.action === 'view' && !['audit', 'settings'].includes(p.module)).map((p) => p.code);
    await prisma.role.create({
      data: {
        code: 'EMPLOYEE',
        name: 'موظف',
        permissions: { create: [...viewOnly, 'purchases.create', 'sales.create', 'processing.create'].map((permissionCode) => ({ permissionCode })) },
      },
    });
  }

  const username = process.env.ADMIN_USERNAME?.trim();
  const password = process.env.ADMIN_PASSWORD ?? '';
  if (!username) throw new Error('ADMIN_USERNAME غير معرّف بملف api/.env');
  const existing = await prisma.user.findUnique({ where: { username } });
  if (existing) {
    log(`حساب المدير «${username}» موجود من قبل. ما تغيّر شي.`);
  } else {
    const weak = validatePasswordStrength(password);
    if (weak || password.startsWith('CHANGE_ME')) throw new Error(`ADMIN_PASSWORD بملف api/.env: ${weak ?? 'غيّر كلمة السر الافتراضية'}`);
    await prisma.user.create({
      data: {
        username,
        fullName: process.env.ADMIN_FULLNAME?.trim() || 'مدير النظام',
        passwordHash: await hashPassword(password),
        roleId: admin.id,
      },
    });
    log(`انعمل حساب المدير «${username}».`);
  }

  const machines: { name: string; type: 'SCREENER' | 'GRINDER' | 'MIXER' }[] = [
    { name: 'الغربال الكهربائي', type: 'SCREENER' },
    { name: 'الجاروشة', type: 'GRINDER' },
    { name: 'الخلاط', type: 'MIXER' },
  ];
  for (const m of machines) {
    await prisma.machine.upsert({ where: { name: m.name }, update: {}, create: m });
  }

  const settings: Record<string, unknown> = {
    allowCredit: false, // الدفع الجزئي والآجل (D5): مطفي
    assistantDailyLimit: 50,
    factoryName: 'معمل الأعلاف',
  };
  for (const [key, value] of Object.entries(settings)) {
    await prisma.setting.upsert({ where: { key }, update: {}, create: { key, value: value as never } });
  }
  log('البيانات الأساسية جاهزة.');
}

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL غير معرّف بملف api/.env');
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
  try {
    await seed(prisma);
  } finally {
    await prisma.$disconnect();
  }
}

if (require.main === module) {
  main().catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
