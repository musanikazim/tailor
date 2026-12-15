import { Module } from '@nestjs/common';
import { SettingsModule } from '../settings/settings.module.js';
import { NumberingController, OrdersController, PaymentsController } from './orders.controller.js';
import { NumberingService } from './numbering.service.js';
import { OrdersService } from './orders.service.js';
import { OutboxService } from './outbox.service.js';
import { PaymentsService } from './payments.service.js';
import { ReceiptsService } from './receipts.service.js';

/** Orders, receipt numbers, payments and receipts (build step 3). */
@Module({
  imports: [SettingsModule],
  controllers: [OrdersController, PaymentsController, NumberingController],
  providers: [OrdersService, NumberingService, PaymentsService, ReceiptsService, OutboxService],
})
export class OrdersModule {}
