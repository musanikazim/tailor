import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import type { UserCreate, UserUpdate } from '@tailor/contract';
import { CurrentUser, Idempotent, RequestId, RequirePermissions } from '../common/decorators.js';
import type { PageQuery } from '../common/pagination.js';
import type { ShopPrincipal } from '../common/principal.js';
import { UsersService } from './users.service.js';

@Controller('users')
@RequirePermissions('users.manage')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get()
  list(@Query() query: PageQuery) {
    return this.users.list(query);
  }

  @Post()
  @Idempotent()
  create(
    @Body() body: UserCreate,
    @CurrentUser() principal: ShopPrincipal,
    @RequestId() requestId: string,
  ) {
    return this.users.create(body, { principal, requestId });
  }

  @Get(':id')
  get(@Param('id') id: string) {
    return this.users.get(id);
  }

  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body() body: UserUpdate,
    @CurrentUser() principal: ShopPrincipal,
    @RequestId() requestId: string,
  ) {
    return this.users.update(id, body, { principal, requestId });
  }

  @Post(':id/password-reset')
  @HttpCode(200)
  resetPassword(
    @Param('id') id: string,
    @CurrentUser() principal: ShopPrincipal,
    @RequestId() requestId: string,
  ) {
    return this.users.resetPassword(id, { principal, requestId });
  }

  @Post(':id/unlock')
  @HttpCode(200)
  unlock(
    @Param('id') id: string,
    @CurrentUser() principal: ShopPrincipal,
    @RequestId() requestId: string,
  ) {
    return this.users.unlock(id, { principal, requestId });
  }

  @Post(':id/two-step-reset')
  @HttpCode(200)
  resetTwoStep(
    @Param('id') id: string,
    @CurrentUser() principal: ShopPrincipal,
    @RequestId() requestId: string,
  ) {
    return this.users.resetTwoStep(id, { principal, requestId });
  }
}
