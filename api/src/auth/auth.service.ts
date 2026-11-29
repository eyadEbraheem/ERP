import { Injectable, UnauthorizedException } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';
import type { AuthUser } from '../common/types';
import { verifyPassword } from './password';
import { AuditService } from '../audit/audit.service';

export const ADMIN_ROLE = 'ADMIN';

function ttlHours(): number {
  const n = Number(process.env.SESSION_TTL_HOURS ?? 12);
  return Number.isFinite(n) && n > 0 ? n : 12;
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  get sessionMaxAgeSeconds(): number {
    return Math.round(ttlHours() * 3600);
  }

  async login(username: string, password: string, ip?: string, userAgent?: string) {
    const user = await this.prisma.user.findUnique({ where: { username } });
    const ok = user ? await verifyPassword(password, user.passwordHash) : false;
    if (!user || !ok || !user.active) {
      await this.audit.log(null, { action: 'login_failed', entity: 'User', entityId: user?.id, after: { username }, ip });
      throw new UnauthorizedException({ message: 'اسم المستخدم أو كلمة السر غلط' });
    }
    const token = randomBytes(32).toString('base64url');
    await this.prisma.session.create({
      data: {
        tokenHash: hashToken(token),
        userId: user.id,
        expiresAt: new Date(Date.now() + this.sessionMaxAgeSeconds * 1000),
        ip,
        userAgent: userAgent?.slice(0, 300),
      },
    });
    await this.prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
    await this.audit.log(user.id, { action: 'login', entity: 'User', entityId: user.id, ip });
    return token;
  }

  async logout(token: string | null): Promise<void> {
    if (!token) return;
    await this.prisma.session.deleteMany({ where: { tokenHash: hashToken(token) } });
  }

  /** بيرجّع المستخدم من الـ token، وبيمدّد الجلسة */
  async resolve(token: string): Promise<AuthUser | null> {
    const session = await this.prisma.session.findUnique({
      where: { tokenHash: hashToken(token) },
      include: { user: { include: { role: { include: { permissions: true } } } } },
    });
    if (!session || session.expiresAt < new Date() || !session.user.active) return null;
    // تمديد الجلسة إذا مرّ أكتر من 5 دقايق على آخر استعمال
    if (Date.now() - session.lastSeenAt.getTime() > 5 * 60 * 1000) {
      await this.prisma.session.update({
        where: { id: session.id },
        data: { lastSeenAt: new Date(), expiresAt: new Date(Date.now() + this.sessionMaxAgeSeconds * 1000) },
      });
    }
    const role = session.user.role;
    return {
      id: session.user.id,
      username: session.user.username,
      fullName: session.user.fullName,
      roleCode: role.code,
      isAdmin: role.code === ADMIN_ROLE,
      permissions: new Set(role.permissions.map((p) => p.permissionCode)),
    };
  }
}
