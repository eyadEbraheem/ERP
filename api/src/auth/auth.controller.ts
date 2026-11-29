import { Body, Controller, Get, HttpCode, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { AuthService } from './auth.service';
import { Ctx, Public } from './decorators';
import { body, str } from '../common/validate';
import { clearSessionCookie, readCookie, SESSION_COOKIE, sessionCookie } from './cookies';
import type { RequestContext } from '../common/types';

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Post('login')
  @HttpCode(200)
  async login(@Body() input: unknown, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const o = body(input);
    const token = await this.auth.login(
      str(o, 'username', 'اسم المستخدم', { max: 50 }),
      str(o, 'password', 'كلمة السر', { max: 200 }),
      req.ip,
      req.headers['user-agent'],
    );
    res.setHeader('Set-Cookie', sessionCookie(token, this.auth.sessionMaxAgeSeconds));
    return { ok: true };
  }

  @Public()
  @Post('logout')
  @HttpCode(200)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    await this.auth.logout(readCookie(req.headers.cookie, SESSION_COOKIE));
    res.setHeader('Set-Cookie', clearSessionCookie());
    return { ok: true };
  }

  @Get('me')
  me(@Ctx() ctx: RequestContext) {
    const u = ctx.user;
    return {
      id: u.id,
      username: u.username,
      fullName: u.fullName,
      roleCode: u.roleCode,
      isAdmin: u.isAdmin,
      permissions: [...u.permissions],
    };
  }
}
