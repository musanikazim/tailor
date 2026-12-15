import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import type { Language } from '@tailor/contract';
import { AnyAccount } from '../common/decorators.js';
import type { PageQuery } from '../common/pagination.js';
import { MeService } from './me.service.js';

/**
 * The signed-in user's own account. Open to shop users and the Platform Admin,
 * so no permission is listed.
 */
@Controller('me')
@AnyAccount()
export class MeController {
  constructor(private readonly me: MeService) {}

  @Get()
  get(@Req() req: Request) {
    return this.me.get(req.principal!);
  }

  @Patch()
  update(@Req() req: Request, @Body() body: { language: Language | null }) {
    return this.me.setLanguage(req.principal!, body.language);
  }

  @Post('password')
  @HttpCode(204)
  async changePassword(
    @Req() req: Request,
    @Body() body: { currentPassword: string; newPassword: string },
  ) {
    await this.me.changePassword(req.principal!, body.currentPassword, body.newPassword);
  }

  @Get('notifications')
  notifications(@Req() req: Request, @Query() query: PageQuery) {
    return this.me.notifications(req.principal!, query);
  }

  @Post('notifications/:id/read')
  @HttpCode(204)
  async markRead(@Req() req: Request, @Param('id') id: string) {
    await this.me.markRead(req.principal!, id);
  }
}
