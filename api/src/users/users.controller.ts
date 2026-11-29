import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { Can, Ctx } from '../auth/decorators';
import type { RequestContext } from '../common/types';
import { bool, body, optStr, str, uuid } from '../common/validate';
import { conflict, invalid, notFound } from '../common/errors';
import { hashPassword, validatePasswordStrength } from '../auth/password';
import { PERMISSION_CODES, PERMISSIONS } from '../common/permissions';
import { ADMIN_ROLE } from '../auth/auth.service';

const userSelect = {
  id: true,
  username: true,
  fullName: true,
  active: true,
  lastLoginAt: true,
  createdAt: true,
  role: { select: { id: true, code: true, name: true } },
} as const;

@Controller('users')
export class UsersController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  @Can('users.manage')
  list() {
    return this.prisma.user.findMany({ select: userSelect, orderBy: { createdAt: 'asc' } });
  }

  @Post()
  @Can('users.manage')
  async create(@Ctx() ctx: RequestContext, @Body() input: unknown) {
    const o = body(input);
    const username = str(o, 'username', 'اسم المستخدم', { max: 50 });
    if (!/^[A-Za-z0-9_.-]{3,50}$/.test(username)) invalid('اسم المستخدم بالأحرف الإنجليزية والأرقام فقط (3 أحرف على الأقل)', 'username');
    const password = str(o, 'password', 'كلمة السر', { max: 200 });
    const weak = validatePasswordStrength(password);
    if (weak) invalid(weak, 'password');
    const roleId = uuid(o, 'roleId', 'الدور');
    if (!(await this.prisma.role.findUnique({ where: { id: roleId } }))) invalid('الدور غير موجود', 'roleId');
    if (await this.prisma.user.findUnique({ where: { username } })) conflict('اسم المستخدم مستعمل');
    const user = await this.prisma.user.create({
      data: { username, fullName: str(o, 'fullName', 'الاسم الكامل', { max: 100 }), passwordHash: await hashPassword(password), roleId },
      select: userSelect,
    });
    await this.audit.log(ctx.user.id, { action: 'create', entity: 'User', entityId: user.id, after: { username, roleId }, ip: ctx.ip });
    return user;
  }

  @Patch(':id')
  @Can('users.manage')
  async update(@Ctx() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string, @Body() input: unknown) {
    const o = body(input);
    const before = await this.prisma.user.findUnique({ where: { id }, include: { role: true } });
    if (!before) notFound('المستخدم');
    const roleId = uuid(o, 'roleId', 'الدور');
    const role = await this.prisma.role.findUnique({ where: { id: roleId } });
    if (!role) invalid('الدور غير موجود', 'roleId');
    const active = bool(o, 'active', true);
    // ما منسمح يضيع آخر مدير فعّال
    if (before.role.code === ADMIN_ROLE && (role.code !== ADMIN_ROLE || !active)) {
      const admins = await this.prisma.user.count({ where: { active: true, role: { code: ADMIN_ROLE }, id: { not: id } } });
      if (admins === 0) invalid('لازم يضل في مدير فعّال واحد على الأقل');
    }
    const password = optStr(o, 'password', 'كلمة السر', { max: 200 });
    if (password) {
      const weak = validatePasswordStrength(password);
      if (weak) invalid(weak, 'password');
    }
    const user = await this.prisma.user.update({
      where: { id },
      data: {
        fullName: str(o, 'fullName', 'الاسم الكامل', { max: 100 }),
        roleId,
        active,
        ...(password ? { passwordHash: await hashPassword(password) } : {}),
      },
      select: userSelect,
    });
    if (!active || password) await this.prisma.session.deleteMany({ where: { userId: id } });
    await this.audit.log(ctx.user.id, {
      action: 'update',
      entity: 'User',
      entityId: id,
      before: { fullName: before.fullName, roleId: before.roleId, active: before.active },
      after: { fullName: user.fullName, roleId, active, passwordChanged: !!password },
      ip: ctx.ip,
    });
    return user;
  }
}

@Controller('roles')
export class RolesController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  @Get('permissions')
  @Can('users.manage')
  permissions() {
    return PERMISSIONS;
  }

  @Get()
  @Can('users.manage')
  async list() {
    const roles = await this.prisma.role.findMany({
      orderBy: { createdAt: 'asc' },
      include: { permissions: true, _count: { select: { users: true } } },
    });
    return roles.map((r) => ({ ...r, permissions: r.permissions.map((p) => p.permissionCode) }));
  }

  private parse(input: unknown) {
    const o = body(input);
    const name = str(o, 'name', 'اسم الدور', { max: 100 });
    const perms = Array.isArray(o.permissions) ? o.permissions : [];
    const codes = perms.filter((p): p is string => typeof p === 'string' && PERMISSION_CODES.has(p));
    return { name, codes: [...new Set(codes)] };
  }

  @Post()
  @Can('users.manage')
  async create(@Ctx() ctx: RequestContext, @Body() input: unknown) {
    const { name, codes } = this.parse(input);
    const code = `ROLE_${Date.now().toString(36).toUpperCase()}`;
    const role = await this.prisma.role.create({
      data: { code, name, permissions: { create: codes.map((permissionCode) => ({ permissionCode })) } },
    });
    await this.audit.log(ctx.user.id, { action: 'create', entity: 'Role', entityId: role.id, after: { name, codes }, ip: ctx.ip });
    return role;
  }

  @Patch(':id')
  @Can('users.manage')
  async update(@Ctx() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string, @Body() input: unknown) {
    const role = await this.prisma.role.findUnique({ where: { id }, include: { permissions: true } });
    if (!role) notFound('الدور');
    if (role.isSystem) invalid('دور المدير ما بيتعدّل، عنده كل الصلاحيات');
    const { name, codes } = this.parse(input);
    await this.prisma.$transaction([
      this.prisma.rolePermission.deleteMany({ where: { roleId: id } }),
      this.prisma.role.update({ where: { id }, data: { name, permissions: { create: codes.map((permissionCode) => ({ permissionCode })) } } }),
    ]);
    await this.audit.log(ctx.user.id, {
      action: 'update',
      entity: 'Role',
      entityId: id,
      before: { name: role.name, codes: role.permissions.map((p) => p.permissionCode) },
      after: { name, codes },
      ip: ctx.ip,
    });
    return { ok: true };
  }
}
