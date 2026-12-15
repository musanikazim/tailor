import { Module } from '@nestjs/common';
import { BranchesService } from './branches.service.js';
import { FilesService } from './files.service.js';
import { SettingsController } from './settings.controller.js';
import { ShopSettingsService } from './shop-settings.service.js';
import { StorageService } from './storage.service.js';

/** Shop and branch settings (SHP-1 to SHP-6) and their files. */
@Module({
  controllers: [SettingsController],
  providers: [ShopSettingsService, BranchesService, FilesService, StorageService],
  exports: [StorageService],
})
export class SettingsModule {}
