import { Controller, Get, Query } from '@nestjs/common';
import { RequirePermissions } from '../common/decorators.js';
import type { PageQuery } from '../common/pagination.js';
import { AuditService } from './audit.service.js';

@Controller('audit')
export class AuditController {
  constructor(private readonly audit: AuditService) {}

  @Get()
  @RequirePermissions('audit.view')
  list(@Query() query: PageQuery) {
    return this.audit.list(query);
  }
}
