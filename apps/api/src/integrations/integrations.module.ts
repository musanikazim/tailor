import { Module } from '@nestjs/common';
import { ApiClientsService } from './api-clients.service.js';
import { ApiClientsController, WebhooksController } from './integrations.controller.js';
import { WebhooksService } from './webhooks.service.js';

/** API clients and webhooks (step 6). Webhooks are sent by the worker. */
@Module({
  controllers: [ApiClientsController, WebhooksController],
  providers: [ApiClientsService, WebhooksService],
})
export class IntegrationsModule {}
