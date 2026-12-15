import { Module } from '@nestjs/common';
import { MessagesController } from './messages.controller.js';
import { MessagesService } from './messages.service.js';

/** Customer message settings and history (step 5). Sending is done by the worker. */
@Module({ controllers: [MessagesController], providers: [MessagesService] })
export class MessagesModule {}
