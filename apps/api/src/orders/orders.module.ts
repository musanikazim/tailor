import { WagesController, WagesService } from './wages.js';
import { Module } from '@nestjs/common';
import { SettingsModule } from '../settings/settings.module.js';
import {
  CustomerHistoryController,
  NumberingController,
  OrdersController,
  PaymentsController,
  WorkController,
  WorkLookupController,
} from './orders.controller.js';
import { NumberingService } from './numbering.service.js';
import { OrdersService } from './orders.service.js';
import { PaymentsService } from './payments.service.js';
import { ReceiptsService } from './receipts.service.js';
import { WorkContextService } from './work-context.service.js';
import { WorkService } from './work.service.js';
import { CopyService } from './copy.service.js';
import { HistoryService } from './history.service.js';

/** Orders, receipt numbers, payments, receipts (step 3), work, alterations and delivery (step 4). */
@Module({
  imports: [SettingsModule],
  controllers: [
    WagesController,
    OrdersController,
    PaymentsController,
    NumberingController,
    WorkController,
    WorkLookupController,
    CustomerHistoryController,
  ],
  providers: [
    WagesService,
    OrdersService,
    CopyService,
    HistoryService,
    NumberingService,
    PaymentsService,
    ReceiptsService,
    WorkContextService,
    WorkService,
  ],
})
export class OrdersModule {}
