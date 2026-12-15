import { Body, Controller, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import type { Language, MessageChannel } from '@tailor/rules';
import { CurrentUser, RequestId, RequirePermissions } from '../common/decorators.js';
import type { PageQuery } from '../common/pagination.js';
import type { ShopPrincipal } from '../common/principal.js';
import { MessagesService, type MessageSettingsSave } from './messages.service.js';

@Controller()
export class MessagesController {
  constructor(private readonly messages: MessagesService) {}

  @Get('settings/messages')
  @RequirePermissions('messages.manage')
  settings() {
    return this.messages.settings();
  }

  @Put('settings/messages')
  @RequirePermissions('messages.manage')
  save(
    @Body() body: MessageSettingsSave,
    @CurrentUser() principal: ShopPrincipal,
    @RequestId() requestId: string,
  ) {
    return this.messages.save(body, { principal, requestId });
  }

  @Post('messages/test')
  @RequirePermissions('messages.manage')
  test(
    @Body() body: { channel: MessageChannel; language: Language; recipient: string; body: string },
    @CurrentUser() principal: ShopPrincipal,
    @RequestId() requestId: string,
  ) {
    return this.messages.test(body, { principal, requestId });
  }

  @Get('messages')
  @RequirePermissions('messages.manage', 'orders.view')
  list(
    @Query()
    query: PageQuery & { orderId?: string; status?: 'queued' | 'sent' | 'delivered' | 'failed' },
    @CurrentUser() principal: ShopPrincipal,
  ) {
    return this.messages.list(principal, query);
  }

  @Post('messages/:id/resend')
  @RequirePermissions('messages.manage', 'orders.create')
  @HttpCode(200)
  resend(
    @Param('id') id: string,
    @CurrentUser() principal: ShopPrincipal,
    @RequestId() requestId: string,
  ) {
    return this.messages.resend(principal, id, { principal, requestId });
  }
}
