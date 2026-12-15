import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import { CurrentUser, RequestId, RequirePermissions, StaffOnly } from '../common/decorators.js';
import type { PageQuery } from '../common/pagination.js';
import type { ShopPrincipal } from '../common/principal.js';
import {
  ApiClientsService,
  type ApiClientInput,
  type ApiClientUpdate,
} from './api-clients.service.js';
import { WebhooksService } from './webhooks.service.js';

/** API clients: staff only, so an outside system can never give itself more access. */
@Controller('api-clients')
@StaffOnly()
@RequirePermissions('integrations.manage')
export class ApiClientsController {
  constructor(private readonly clients: ApiClientsService) {}

  @Get()
  list(@Query() query: PageQuery) {
    return this.clients.list(query);
  }

  // No Idempotency-Key replay here: a stored answer would keep the secret.
  @Post()
  create(
    @Body() body: ApiClientInput,
    @CurrentUser() principal: ShopPrincipal,
    @RequestId() requestId: string,
  ) {
    return this.clients.create(body, { principal, requestId });
  }

  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body() body: ApiClientUpdate,
    @CurrentUser() principal: ShopPrincipal,
    @RequestId() requestId: string,
  ) {
    return this.clients.update(id, body, { principal, requestId });
  }

  @Post(':id/rotate')
  @HttpCode(200)
  rotate(
    @Param('id') id: string,
    @CurrentUser() principal: ShopPrincipal,
    @RequestId() requestId: string,
  ) {
    return this.clients.rotate(id, { principal, requestId });
  }

  @Post(':id/revoke')
  @HttpCode(200)
  revoke(
    @Param('id') id: string,
    @Body() body: { reason: string },
    @CurrentUser() principal: ShopPrincipal,
    @RequestId() requestId: string,
  ) {
    return this.clients.revoke(id, body.reason, { principal, requestId });
  }
}

/** Webhooks: staff with integrations.manage, or outside systems with webhooks:manage. */
@Controller()
@RequirePermissions('integrations.manage')
export class WebhooksController {
  constructor(private readonly webhooks: WebhooksService) {}

  @Get('webhook-subscriptions')
  list(@Query() query: PageQuery) {
    return this.webhooks.list(query);
  }

  // No Idempotency-Key replay here: a stored answer would keep the secret.
  @Post('webhook-subscriptions')
  create(
    @Body() body: { url: string; events: string[] },
    @CurrentUser() principal: ShopPrincipal,
    @RequestId() requestId: string,
  ) {
    return this.webhooks.create(body, { principal, requestId });
  }

  @Patch('webhook-subscriptions/:id')
  update(
    @Param('id') id: string,
    @Body() body: { version: number; url?: string; events?: string[]; enabled?: boolean },
    @CurrentUser() principal: ShopPrincipal,
    @RequestId() requestId: string,
  ) {
    return this.webhooks.update(id, body, { principal, requestId });
  }

  @Get('webhook-deliveries')
  deliveries(
    @Query()
    query: PageQuery & { subscriptionId?: string; status?: 'pending' | 'succeeded' | 'failed' },
  ) {
    return this.webhooks.deliveries(query);
  }

  @Post('webhook-deliveries/:id/replay')
  @HttpCode(200)
  replay(
    @Param('id') id: string,
    @CurrentUser() principal: ShopPrincipal,
    @RequestId() requestId: string,
  ) {
    return this.webhooks.replay(id, { principal, requestId });
  }
}
