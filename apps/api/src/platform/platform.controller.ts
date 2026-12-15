import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import type { PlatformShopCreate } from '@tailor/contract';
import { CurrentPlatformAdmin, PlatformOnly } from '../common/decorators.js';
import type { PageQuery } from '../common/pagination.js';
import type { PlatformPrincipal } from '../common/principal.js';
import { PlatformService } from './platform.service.js';

@Controller('platform/shops')
@PlatformOnly()
export class PlatformController {
  constructor(private readonly platform: PlatformService) {}

  @Get()
  list(@Query() query: PageQuery) {
    return this.platform.list(query);
  }

  @Post()
  create(@Body() body: PlatformShopCreate, @CurrentPlatformAdmin() admin: PlatformPrincipal) {
    return this.platform.create(body, admin);
  }

  @Get(':id')
  get(@Param('id') id: string) {
    return this.platform.get(id);
  }

  @Post(':id/activate')
  @HttpCode(200)
  activate(
    @Param('id') id: string,
    @Body() body: { reason: string },
    @CurrentPlatformAdmin() admin: PlatformPrincipal,
  ) {
    return this.platform.setStatus(id, 'active', body.reason, admin);
  }

  @Post(':id/block')
  @HttpCode(200)
  block(
    @Param('id') id: string,
    @Body() body: { reason: string },
    @CurrentPlatformAdmin() admin: PlatformPrincipal,
  ) {
    return this.platform.setStatus(id, 'blocked', body.reason, admin);
  }

  @Post(':id/super-admin-password-reset')
  @HttpCode(200)
  resetSuperAdminPassword(
    @Param('id') id: string,
    @Body() body: { username: string; reason: string },
    @CurrentPlatformAdmin() admin: PlatformPrincipal,
  ) {
    return this.platform.resetSuperAdminPassword(id, body.username, body.reason, admin);
  }
}
