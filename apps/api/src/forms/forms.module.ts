import { Module } from '@nestjs/common';
import { FieldsService } from './fields.service.js';
import { FormsController } from './forms.controller.js';
import { FormsService } from './forms.service.js';

/** Field library and garment forms (FRM-1 to FRM-11). */
@Module({
  controllers: [FormsController],
  providers: [FieldsService, FormsService],
  exports: [FormsService],
})
export class FormsModule {}
