import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import type { FieldCreate, FieldUpdate, FormCreate, FormUpdate } from '@tailor/contract';
import { CurrentUser, Idempotent, RequestId, RequirePermissions } from '../common/decorators.js';
import type { PageQuery } from '../common/pagination.js';
import type { ShopPrincipal } from '../common/principal.js';
import { FieldsService } from './fields.service.js';
import { FormsService } from './forms.service.js';

@Controller()
export class FormsController {
  constructor(
    private readonly fields: FieldsService,
    private readonly forms: FormsService,
  ) {}

  @Get('fields')
  @RequirePermissions('forms.view')
  listFields(@Query() query: PageQuery) {
    return this.fields.list(query);
  }

  @Post('fields')
  @RequirePermissions('forms.manage')
  @Idempotent()
  createField(
    @Body() body: FieldCreate,
    @CurrentUser() principal: ShopPrincipal,
    @RequestId() requestId: string,
  ) {
    return this.fields.create(body, { principal, requestId });
  }

  @Patch('fields/:id')
  @RequirePermissions('forms.manage')
  updateField(
    @Param('id') id: string,
    @Body() body: FieldUpdate,
    @CurrentUser() principal: ShopPrincipal,
    @RequestId() requestId: string,
  ) {
    return this.fields.update(id, body, { principal, requestId });
  }

  @Get('forms')
  @RequirePermissions('forms.view')
  listForms(
    @Query() query: PageQuery & { usable?: boolean },
    @CurrentUser() principal: ShopPrincipal,
  ) {
    return this.forms.list(query, principal);
  }

  @Post('forms')
  @RequirePermissions('forms.manage')
  @Idempotent()
  createForm(
    @Body() body: FormCreate,
    @CurrentUser() principal: ShopPrincipal,
    @RequestId() requestId: string,
  ) {
    return this.forms.create(body, { principal, requestId });
  }

  @Patch('forms/:id/charge')
  @RequirePermissions('forms.manage', 'orders.edit.charges')
  setCharge(
    @Param('id') id: string,
    @Body() body: { version: number; defaultCharge: string | null },
    @CurrentUser() principal: ShopPrincipal,
    @RequestId() requestId: string,
  ) {
    return this.forms.setCharge(id, body, { principal, requestId });
  }

  @Get('forms/:id')
  @RequirePermissions('forms.view')
  getForm(@Param('id') id: string) {
    return this.forms.get(id);
  }

  @Patch('forms/:id')
  @RequirePermissions('forms.manage')
  updateForm(
    @Param('id') id: string,
    @Body() body: FormUpdate,
    @CurrentUser() principal: ShopPrincipal,
    @RequestId() requestId: string,
  ) {
    return this.forms.update(id, body, { principal, requestId });
  }

  @Post('forms/:id/versions')
  @RequirePermissions('forms.manage')
  @Idempotent()
  publish(
    @Param('id') id: string,
    @Body() body: { version: number },
    @CurrentUser() principal: ShopPrincipal,
    @RequestId() requestId: string,
  ) {
    return this.forms.publish(id, body.version, { principal, requestId });
  }

  // Labels of a published form carry no customer data. Staff who read orders
  // or work need them to show measurements.
  @Get('form-versions/:id')
  @RequirePermissions('forms.view', 'orders.view', 'work.view_assigned', 'work.view_all')
  getVersion(@Param('id') id: string) {
    return this.forms.getVersion(id);
  }
}
