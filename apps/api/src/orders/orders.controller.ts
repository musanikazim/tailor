import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
  StreamableFile,
} from '@nestjs/common';
import type { Request } from 'express';
import type {
  NumberSeriesSave,
  OrderDraft,
  OrderUpdate,
  PaymentCreate,
  ReceiptKind,
  RefundCreate,
} from '@tailor/contract';
import type { Language } from '@tailor/rules';
import { CurrentUser, Idempotent, RequestId, RequirePermissions } from '../common/decorators.js';
import type { ShopPrincipal } from '../common/principal.js';
import { NumberingService } from './numbering.service.js';
import { OrdersService, type OrderQuery } from './orders.service.js';
import { PaymentsService } from './payments.service.js';
import { ReceiptsService } from './receipts.service.js';

@Controller('orders')
export class OrdersController {
  constructor(
    private readonly orders: OrdersService,
    private readonly payments: PaymentsService,
    private readonly receipts: ReceiptsService,
  ) {}

  @Get()
  @RequirePermissions('orders.view')
  list(@Query() query: OrderQuery, @CurrentUser() principal: ShopPrincipal) {
    return this.orders.list(principal, query);
  }

  @Post()
  @RequirePermissions('orders.create')
  @Idempotent()
  create(
    @Body() body: OrderDraft,
    @CurrentUser() principal: ShopPrincipal,
    @RequestId() requestId: string,
  ) {
    return this.orders.createDraft(body, { principal, requestId });
  }

  @Get(':id')
  @RequirePermissions('orders.view')
  get(@Param('id') id: string, @CurrentUser() principal: ShopPrincipal) {
    return this.orders.get(principal, id);
  }

  @Patch(':id')
  @RequirePermissions('orders.create')
  update(
    @Param('id') id: string,
    @Body() body: OrderUpdate,
    @CurrentUser() principal: ShopPrincipal,
    @RequestId() requestId: string,
  ) {
    return this.orders.updateDraft(id, body, { principal, requestId });
  }

  @Post(':id/submit')
  @RequirePermissions('orders.submit')
  @Idempotent()
  @HttpCode(200)
  submit(
    @Param('id') id: string,
    @Body() body: { version: number },
    @CurrentUser() principal: ShopPrincipal,
    @RequestId() requestId: string,
  ) {
    return this.orders.submit(id, body.version, { principal, requestId });
  }

  @Post(':id/delete')
  @RequirePermissions('orders.delete', 'orders.create')
  @HttpCode(204)
  async delete(
    @Param('id') id: string,
    @Body() body: { reason: string },
    @CurrentUser() principal: ShopPrincipal,
    @RequestId() requestId: string,
  ) {
    await this.orders.delete(id, body.reason.trim(), { principal, requestId });
  }

  @Get(':id/payments')
  @RequirePermissions('payments.view')
  listPayments(@Param('id') id: string, @CurrentUser() principal: ShopPrincipal) {
    return this.payments.list(principal, id);
  }

  @Post(':id/payments')
  @RequirePermissions('payments.record')
  @Idempotent()
  recordPayment(
    @Param('id') id: string,
    @Body() body: PaymentCreate,
    @CurrentUser() principal: ShopPrincipal,
    @RequestId() requestId: string,
  ) {
    return this.payments.record(id, body, { principal, requestId });
  }

  @Post(':id/refunds')
  @RequirePermissions('payments.refund')
  @Idempotent()
  refund(
    @Param('id') id: string,
    @Body() body: RefundCreate,
    @CurrentUser() principal: ShopPrincipal,
    @RequestId() requestId: string,
  ) {
    return this.payments.refund(id, body, { principal, requestId });
  }

  @Get(':id/receipts/customer')
  @RequirePermissions('payments.view')
  customerReceipt(
    @Param('id') id: string,
    @Query('lang') lang: Language | undefined,
    @Req() req: Request,
    @CurrentUser() principal: ShopPrincipal,
  ) {
    return wantsPdf(req)
      ? this.receipts.pdf(principal, id, 'customer', lang).then(pdfFile)
      : this.receipts.customer(principal, id, lang);
  }

  @Get(':id/receipts/tailor')
  @RequirePermissions('orders.view', 'work.view_all')
  tailorReceipt(
    @Param('id') id: string,
    @Query('lang') lang: Language | undefined,
    @Req() req: Request,
    @CurrentUser() principal: ShopPrincipal,
  ) {
    return wantsPdf(req)
      ? this.receipts.pdf(principal, id, 'tailor', lang).then(pdfFile)
      : this.receipts.tailor(principal, id, lang);
  }

  @Post(':id/receipts/:kind/prints')
  @RequirePermissions('orders.view', 'work.view_all')
  @HttpCode(200)
  recordPrint(
    @Param('id') id: string,
    @Param('kind') kind: ReceiptKind,
    @CurrentUser() principal: ShopPrincipal,
  ) {
    return this.receipts.recordPrint(principal, id, kind);
  }
}

@Controller('payments')
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @Post(':id/reverse')
  @RequirePermissions('payments.reverse')
  @Idempotent()
  reverse(
    @Param('id') id: string,
    @Body() body: { reason: string },
    @CurrentUser() principal: ShopPrincipal,
    @RequestId() requestId: string,
  ) {
    return this.payments.reverse(id, body.reason, { principal, requestId });
  }
}

/** Receipt number format, kept under the branch it belongs to. */
@Controller('branches')
export class NumberingController {
  constructor(private readonly numbering: NumberingService) {}

  @Get(':id/numbering')
  @RequirePermissions('branches.manage', 'orders.submit')
  get(@Param('id') id: string, @CurrentUser() principal: ShopPrincipal) {
    return this.numbering.get(principal, id);
  }

  @Put(':id/numbering')
  @RequirePermissions('branches.manage')
  save(
    @Param('id') id: string,
    @Body() body: NumberSeriesSave,
    @CurrentUser() principal: ShopPrincipal,
    @RequestId() requestId: string,
  ) {
    return this.numbering.save(id, body, { principal, requestId });
  }
}

/** A PDF is sent when the caller asks for one in the Accept header; JSON is the default. */
function wantsPdf(req: Request): boolean {
  return (req.header('accept') ?? '').includes('application/pdf');
}

function pdfFile(bytes: Buffer): StreamableFile {
  return new StreamableFile(bytes, {
    type: 'application/pdf',
    disposition: 'inline; filename="receipt.pdf"',
  });
}
