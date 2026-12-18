import { Controller, Get, Query } from '@nestjs/common';
import { CurrentUser, RequirePermissions } from '../common/decorators.js';
import type { ShopPrincipal } from '../common/principal.js';
import type { PageQuery } from '../common/pagination.js';
import { AuditService } from './audit.service.js';

@Controller('audit')
export class AuditController {
  constructor(private readonly audit: AuditService) {}

  @Get()
  @RequirePermissions('audit.view')
  async list(@Query() query: PageQuery, @CurrentUser() principal: ShopPrincipal) {
    const page = await this.audit.list(query, principal.allBranches ? null : principal.branchIds);
    if (!principal.permissions.has('payments.view')) {
      for (const entry of page.items) {
        if (['order', 'payment', 'piece'].includes(entry.record)) {
          entry.oldValue = null;
          entry.newValue = null;
        }
      }
    }
    return page;
  }
}
