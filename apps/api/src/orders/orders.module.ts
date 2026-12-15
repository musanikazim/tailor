import { Module } from '@nestjs/common';
import { SettingsModule } from '../settings/settings.module.js';
import {
  NumberingController,
  OrdersController,
  PaymentsController,
  WorkController,
  WorkLookupController,
} from './orders.controller.js';
import { NumberingService } from './numbering.service.js';
import { OrdersService } from './orders.service.js';
import { OutboxService } from './outbox.service.js';
import { PaymentsService } from './payments.service.js';
import { ReceiptsService } from './receipts.service.js';
import { WorkContextService } from './work-context.service.js';
import { WorkService } from './work.service.js';

/** Orders, receipt numbers, payments, receipts (step 3), work, alterations and delivery (step 4). */
@Module({
  imports: [SettingsModule],
  controllers: [
    OrdersController,
    PaymentsController,
    NumberingController,
    WorkController,
    WorkLookupController,
  ],
  providers: [
    OrdersService,
    NumberingService,
    PaymentsService,
    ReceiptsService,
    OutboxService,
    WorkContextService,
    WorkService,
  ],
})
export class OrdersModule {}
