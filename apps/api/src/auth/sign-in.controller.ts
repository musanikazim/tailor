import { Body, Controller, HttpCode, Param, Post, Req, Res, UseGuards } from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import type { SignInRequest } from '@tailor/contract';
import { Public } from '../common/decorators.js';
import { OidcService, REFRESH_COOKIE } from './oidc.service.js';
import { SignInService } from './sign-in.service.js';

/**
 * Sign-in steps used by the sign-in page. Requests are also limited per IP
 * address, on top of the per-account lockout, so one person cannot try many
 * accounts or lock staff out quickly.
 */
@Controller('auth')
@Public()
@UseGuards(ThrottlerGuard)
@Throttle({ default: { limit: 20, ttl: 60_000 } })
export class SignInController {
  constructor(
    private readonly signIn: SignInService,
    private readonly oidc: OidcService,
  ) {}

  @Post('interactions/:uid/sign-in')
  @HttpCode(200)
  start(@Param('uid') uid: string, @Body() body: SignInRequest) {
    return this.signIn.signIn(uid, body);
  }

  @Post('interactions/:uid/password')
  @HttpCode(200)
  changePassword(@Param('uid') uid: string, @Body() body: { newPassword: string }) {
    return this.signIn.changePassword(uid, body.newPassword);
  }

  @Post('interactions/:uid/two-step')
  @HttpCode(200)
  twoStep(@Param('uid') uid: string, @Body() body: { code: string }) {
    return this.signIn.twoStep(uid, body.code);
  }

  @Post('sign-out')
  @HttpCode(204)
  async signOut(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<void> {
    await this.signIn.signOut(req.cookies?.[REFRESH_COOKIE] as string | undefined);
    const { maxAge: _maxAge, signed: _signed, overwrite: _overwrite, ...options } = this.oidc.refreshCookieOptions();
    res.clearCookie(REFRESH_COOKIE, options);
  }
}
