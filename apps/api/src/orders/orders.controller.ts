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
  AlterationCreate,
  DeliveryCreate,
  NumberSeriesSave,
  OrderCancel,
  OrderCopy,
  OrderDraft,
  OrderRevise,
  OrderUpdate,
  PieceAssign,
  PieceCancel,
  PieceMove,
  StageSave,
  PaymentCreate,
  ReceiptKind,
  RefundCreate,
} from '@tailor/contract';
import type { Language } from '@tailor/rules';
import {
  StaffOnly,
  CurrentUser,
  Idempotent,
  RequestId,
  RequirePermissions,
} from '../common/decorators.js';
import { AppError } from '../common/errors.js';
import type { ShopPrincipal } from '../common/principal.js';
import type { PageQuery } from '../common/pagination.js';
import { CopyService } from './copy.service.js';
import { HistoryService } from './history.service.js';
import { NumberingService } from './numbering.service.js';
import { OrdersService, type OrderQuery } from './orders.service.js';
import { PaymentsService } from './payments.service.js';
import { ReceiptsService } from './receipts.service.js';
import { WorkService, type WorkQuery } from './work.service.js';

@Controller('orders')
export class OrdersController {
  constructor(
    private readonly orders: OrdersService,
    private readonly payments: PaymentsService,
    private readonly receipts: ReceiptsService,
    private readonly work: WorkService,
    private readonly copies: CopyService,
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

  /** A body with a reason edits a submitted order (ORD-7); otherwise it changes a draft. */
  @Patch(':id')
  @RequirePermissions(
    'orders.create',
    'orders.edit.details',
    'orders.edit.measurements',
    'orders.edit.charges',
  )
  update(
    @Param('id') id: string,
    @Body() body: OrderUpdate | OrderRevise,
    @CurrentUser() principal: ShopPrincipal,
    @RequestId() requestId: string,
  ) {
    if ('reason' in body) return this.orders.revise(id, body, { principal, requestId });
    if (!principal.permissions.has('orders.create')) throw new AppError('PERMISSION_DENIED');
    return this.orders.updateDraft(id, body, { principal, requestId });
  }

  @Get(':id/revisions')
  @RequirePermissions('orders.view')
  revisions(@Param('id') id: string, @CurrentUser() principal: ShopPrincipal) {
    return this.orders.revisions(principal, id);
  }

  @Get(':id/events')
  @RequirePermissions('orders.view')
  events(@Param('id') id: string, @CurrentUser() principal: ShopPrincipal) {
    return this.work.events(principal, id);
  }

  @Post(':id/cancel')
  @RequirePermissions('orders.cancel')
  @HttpCode(200)
  cancel(
    @Param('id') id: string,
    @Body() body: OrderCancel,
    @CurrentUser() principal: ShopPrincipal,
    @RequestId() requestId: string,
  ) {
    return this.work.cancelOrder(id, body, { principal, requestId });
  }

  @Get(':id/handover')
  @RequirePermissions('payments.view')
  handover(@Param('id') id: string, @CurrentUser() principal: ShopPrincipal) {
    return this.work.handover(principal, id);
  }

  @Post(':id/deliveries')
  @RequirePermissions('work.update_status')
  @HttpCode(200)
  deliver(
    @Param('id') id: string,
    @Body() body: DeliveryCreate,
    @CurrentUser() principal: ShopPrincipal,
    @RequestId() requestId: string,
  ) {
    return this.work.deliver(id, body, { principal, requestId });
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

  @Post(':id/copy')
  @RequirePermissions('orders.create')
  @Idempotent()
  copy(
    @Param('id') id: string,
    @Body() body: OrderCopy,
    @CurrentUser() principal: ShopPrincipal,
    @RequestId() requestId: string,
  ) {
    return this.copies.copy(id, body, { principal, requestId });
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
    if (!principal.permissions.has('payments.view')) throw new AppError('PERMISSION_DENIED');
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
    if (!principal.permissions.has('payments.view')) throw new AppError('PERMISSION_DENIED');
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
    if (wantsPdf(req)) {
      // The slip's PDF is all measurements; outside systems need measurements:read.
      if (principal.client && !principal.client.scopes.includes('measurements:read')) {
        throw new AppError('PERMISSION_DENIED');
      }
      return this.receipts.pdf(principal, id, 'tailor', lang).then(pdfFile);
    }
    return this.receipts.tailor(principal, id, lang);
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
    if (!principal.permissions.has('payments.view')) throw new AppError('PERMISSION_DENIED');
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

/** The work list and everything that moves a piece (build step 4). */
@Controller('work-items')
export class WorkController {
  constructor(
    private readonly work: WorkService,
    private readonly receipts: ReceiptsService,
  ) {}

  @Get(':id/slip')
  @StaffOnly()
  @RequirePermissions('work.view_assigned')
  slip(
    @Param('id') id: string,
    @Query('lang') lang: Language | undefined,
    @CurrentUser() principal: ShopPrincipal,
  ) {
    return this.receipts.assigned(principal, id, lang);
  }

  @Get()
  @RequirePermissions('work.view_assigned', 'work.view_all')
  list(@Query() query: WorkQuery, @CurrentUser() principal: ShopPrincipal) {
    return this.work.list(principal, query);
  }

  @Get('overview')
  @RequirePermissions('work.view_assigned')
  overview(
    @Query() query: Parameters<WorkService['overview']>[1],
    @CurrentUser() principal: ShopPrincipal,
  ) {
    return this.work.overview(principal, query);
  }

  @Get(':id')
  @RequirePermissions('work.view_assigned', 'work.view_all', 'orders.view')
  get(@Param('id') id: string, @CurrentUser() principal: ShopPrincipal) {
    return this.work.get(principal, id);
  }

  @Post(':id/transitions')
  @RequirePermissions('work.update_status', 'work.assign', 'work.undo')
  @HttpCode(200)
  move(
    @Param('id') id: string,
    @Body() body: PieceMove,
    @CurrentUser() principal: ShopPrincipal,
    @RequestId() requestId: string,
  ) {
    return this.work.move(id, body, { principal, requestId });
  }

  @Post(':id/assign')
  @RequirePermissions('work.assign', 'work.update_status')
  @HttpCode(200)
  assign(
    @Param('id') id: string,
    @Body() body: PieceAssign,
    @CurrentUser() principal: ShopPrincipal,
    @RequestId() requestId: string,
  ) {
    return this.work.assign(id, body, { principal, requestId });
  }

  @Put(':id/fabric')
  @RequirePermissions('orders.create', 'orders.edit.details')
  setFabric(
    @Param('id') id: string,
    @Body() body: { version: number; fileId: string | null; note: string | null },
    @CurrentUser() principal: ShopPrincipal,
    @RequestId() requestId: string,
  ) {
    return this.work.setFabric(id, body, { principal, requestId });
  }

  @Post(':id/alterations')
  @RequirePermissions('work.alter')
  @HttpCode(200)
  alter(
    @Param('id') id: string,
    @Body() body: AlterationCreate,
    @CurrentUser() principal: ShopPrincipal,
    @RequestId() requestId: string,
  ) {
    return this.work.alter(id, body, { principal, requestId });
  }

  @Post(':id/cancel')
  @RequirePermissions('orders.cancel')
  @HttpCode(200)
  cancel(
    @Param('id') id: string,
    @Body() body: PieceCancel,
    @CurrentUser() principal: ShopPrincipal,
    @RequestId() requestId: string,
  ) {
    return this.work.cancelPiece(id, body, { principal, requestId });
  }
}

/** Small lookups for the work screens. */
@Controller()
export class WorkLookupController {
  constructor(private readonly work: WorkService) {}

  @Get('stitchers')
  @RequirePermissions('work.update_status')
  stitchers(
    @CurrentUser() principal: ShopPrincipal,
    @Query('q') q: string | undefined,
    @Query('branchId') branchId: string | undefined,
  ) {
    return this.work.stitchers(principal, q, branchId);
  }

  @Get('assignees')
  @RequirePermissions('work.assign', 'settings.manage')
  assignees(@Query('branchId') branchId: string | undefined) {
    return this.work.assignees(branchId);
  }

  @Get('workflow-stages')
  @RequirePermissions('settings.manage', 'work.view_assigned', 'work.view_all', 'orders.view')
  stages() {
    return this.work.listStages();
  }

  @Put('workflow-stages')
  @RequirePermissions('settings.manage')
  saveStages(
    @Body() body: StageSave,
    @CurrentUser() principal: ShopPrincipal,
    @RequestId() requestId: string,
  ) {
    return this.work.saveStages(body, { principal, requestId });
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

/** A customer's orders, measurements and alterations across branches (CUS-6, CUS-7). */
@Controller('customers')
export class CustomerHistoryController {
  constructor(private readonly history: HistoryService) {}

  @Get(':id/history')
  @RequirePermissions('customers.view')
  get(@Param('id') id: string, @Query() query: PageQuery, @CurrentUser() principal: ShopPrincipal) {
    return this.history.history(principal, id, query);
  }
}
