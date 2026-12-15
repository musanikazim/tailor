import { createHash } from 'node:crypto';
import { Controller, Get, Param, Query, Req, StreamableFile } from '@nestjs/common';
import type { Request } from 'express';
import { isLanguage, type Language } from '@tailor/rules';
import { CurrentUser, RequirePermissions } from '../common/decorators.js';
import { AppError } from '../common/errors.js';
import type { ShopPrincipal } from '../common/principal.js';
import { DatabaseService } from '../database/database.service.js';
import { JobsService } from '../jobs/jobs.service.js';
import { StorageService } from '../settings/storage.service.js';
import { reportHtml, reportXlsx } from './report-file.js';
import {
  REPORT_NAMES,
  ReportsService,
  type ReportFilters,
  type ReportName,
} from './reports.service.js';

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const PDF_WAIT_MS = 15_000;

@Controller()
export class ReportsController {
  constructor(
    private readonly reports: ReportsService,
    private readonly db: DatabaseService,
    private readonly jobs: JobsService,
    private readonly storage: StorageService,
  ) {}

  @Get('dashboard')
  @RequirePermissions('dashboard.view')
  dashboard(@Query() query: ReportFilters, @CurrentUser() principal: ShopPrincipal) {
    return this.reports.dashboard(principal, query);
  }

  /**
   * JSON by default. Excel or PDF when asked for in the Accept header; files
   * need reports.export as well.
   */
  @Get('reports/:name')
  @RequirePermissions('reports.view')
  async report(
    @Param('name') name: string,
    @Query() query: ReportFilters & { lang?: string },
    @Req() req: Request,
    @CurrentUser() principal: ShopPrincipal,
  ) {
    if (!(REPORT_NAMES as readonly string[]).includes(name)) throw new AppError('NOT_FOUND');
    const { lang, ...filters } = query;
    const report = await this.reports.report(principal, name as ReportName, filters);
    const accept = req.header('accept') ?? '';
    const wantsXlsx = accept.includes(XLSX);
    const wantsPdf = accept.includes('application/pdf');
    if (!wantsXlsx && !wantsPdf) return report;

    if (!principal.permissions.has('reports.export')) throw new AppError('PERMISSION_DENIED');
    const shop = await this.db.tx.shop.findUniqueOrThrow({ where: { id: this.db.shopId } });
    const language: Language = isLanguage(lang) ? lang : shop.defaultLanguage;
    const fileName = `${report.name}-${report.from}-${report.to}`;
    if (wantsXlsx) {
      return new StreamableFile(reportXlsx(report, language), {
        type: XLSX,
        disposition: `attachment; filename="${fileName}.xlsx"`,
      });
    }
    // The worker prints the page with the same Chromium as the receipts.
    const html = reportHtml(report, language, shop.name);
    const key = `shops/${shop.id}/reports/${createHash('sha256').update(html).digest('hex')}.pdf`;
    if (!(await this.storage.exists(key))) {
      const ready = await this.jobs.renderPdf({ storageKey: key, html }, PDF_WAIT_MS);
      if (!ready) throw new AppError('RECEIPT_NOT_READY');
    }
    return new StreamableFile(await this.storage.read(key), {
      type: 'application/pdf',
      disposition: `inline; filename="${fileName}.pdf"`,
    });
  }
}
