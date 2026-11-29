import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import type { Request } from 'express';
import type { RequestContext } from '../common/types';

export const IS_PUBLIC = 'isPublic';
export const PERMISSION = 'permission';

/** مسار ما بيحتاج تسجيل دخول */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/** صلاحية مطلوبة، مثال: @Can('purchases.create') */
export const Can = (permission: string) => SetMetadata(PERMISSION, permission);

/** المستخدم الحالي + IP */
export const Ctx = createParamDecorator((_: unknown, ctx: ExecutionContext): RequestContext => {
  const req = ctx.switchToHttp().getRequest<Request & { authUser?: RequestContext['user'] }>();
  return { user: req.authUser!, ip: req.ip };
});
