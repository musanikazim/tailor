import { Module } from '@nestjs/common';
import { AccessModule } from '../access/access.module.js';
import { PlatformController } from './platform.controller.js';
import { PlatformService } from './platform.service.js';

/** Shops and their status, for the Platform Admin only (ACC-12). */
@Module({
  imports: [AccessModule],
  controllers: [PlatformController],
  providers: [PlatformService],
})
export class PlatformModule {}
