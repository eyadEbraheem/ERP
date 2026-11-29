import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { AuthService } from './auth.service';
import { IS_PUBLIC, PERMISSION } from './decorators';
import { readCookie, SESSION_COOKIE } from './cookies';
import type { AuthUser } from '../common/types';

/** كل طلب لازم يكون مسجّل دخول، وصلاحياته بتنفحص هون (مو بالواجهة) */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly auth: AuthService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;

    const req = context.switchToHttp().getRequest<Request & { authUser?: AuthUser }>();
    const token = readCookie(req.headers.cookie, SESSION_COOKIE);
    const user = token ? await this.auth.resolve(token) : null;
    if (!user) throw new UnauthorizedException({ message: 'لازم تسجّل دخول' });
    req.authUser = user;

    const permission = this.reflector.getAllAndOverride<string | undefined>(PERMISSION, targets);
    if (permission && !user.isAdmin && !user.permissions.has(permission)) {
      throw new ForbiddenException({ message: 'ما عندك صلاحية لهالعملية' });
    }
    return true;
  }
}

export function hasPermission(user: AuthUser, permission: string): boolean {
  return user.isAdmin || user.permissions.has(permission);
}
