import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import type { RoleCreate, RoleUpdate } from '@tailor/contract';
import { PERMISSIONS, isOperationalPermission } from '@tailor/rules';
import { CurrentUser, Idempotent, RequestId, RequirePermissions } from '../common/decorators.js';
import type { PageQuery } from '../common/pagination.js';
import type { ShopPrincipal } from '../common/principal.js';
import { RolesService } from './roles.service.js';

@Controller()
export class RolesController {
  constructor(private readonly roles: RolesService) {}

  /** The permission catalogue, for ticking boxes on the role screen. */
  @Get('permissions')
  @RequirePermissions('roles.manage', 'users.manage')
  permissions() {
    return {
      items: PERMISSIONS.map((p) => ({
        key: p.key,
        group: p.group,
        sensitive: p.sensitive,
        operational: isOperationalPermission(p.key),
      })),
    };
  }

  // Users managers may read roles, to give them to users.
  @Get('roles')
  @RequirePermissions('roles.manage', 'users.manage')
  list(@Query() query: PageQuery) {
    return this.roles.list(query);
  }

  @Post('roles')
  @RequirePermissions('roles.manage')
  @Idempotent()
  create(
    @Body() body: RoleCreate,
    @CurrentUser() principal: ShopPrincipal,
    @RequestId() requestId: string,
  ) {
    return this.roles.create(body, { principal, requestId });
  }

  @Get('roles/:id')
  @RequirePermissions('roles.manage')
  get(@Param('id') id: string) {
    return this.roles.get(id);
  }

  @Patch('roles/:id')
  @RequirePermissions('roles.manage')
  update(
    @Param('id') id: string,
    @Body() body: RoleUpdate,
    @CurrentUser() principal: ShopPrincipal,
    @RequestId() requestId: string,
  ) {
    return this.roles.update(id, body, { principal, requestId });
  }

  @Delete('roles/:id')
  @RequirePermissions('roles.manage')
  @HttpCode(204)
  async remove(
    @Param('id') id: string,
    @CurrentUser() principal: ShopPrincipal,
    @RequestId() requestId: string,
  ) {
    await this.roles.remove(id, { principal, requestId });
  }
}
