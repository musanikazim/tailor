import { Body, Controller, Get, Param, Patch, Post, Query, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import type { BranchCreate, BranchUpdate, ShopSettingsUpdate } from '@tailor/contract';
import {
  CurrentUser,
  Idempotent,
  Public,
  RequestId,
  RequirePermissions,
} from '../common/decorators.js';
import type { PageQuery } from '../common/pagination.js';
import type { ShopPrincipal } from '../common/principal.js';
import { BranchesService } from './branches.service.js';
import { FilesService } from './files.service.js';
import { ShopSettingsService } from './shop-settings.service.js';

@Controller()
export class SettingsController {
  constructor(
    private readonly shopSettings: ShopSettingsService,
    private readonly branches: BranchesService,
    private readonly files: FilesService,
  ) {}

  // ------------------------------------------------------------ Shop

  @Get('settings/shop')
  @RequirePermissions()
  getShop() {
    return this.shopSettings.get();
  }

  @Patch('settings/shop')
  @RequirePermissions('settings.manage')
  updateShop(
    @Body() body: ShopSettingsUpdate,
    @CurrentUser() principal: ShopPrincipal,
    @RequestId() requestId: string,
  ) {
    return this.shopSettings.update(body, { principal, requestId });
  }

  // ------------------------------------------------------------ Branches

  @Get('branches')
  @RequirePermissions()
  listBranches(@CurrentUser() principal: ShopPrincipal, @Query() query: PageQuery) {
    return this.branches.list(principal, query);
  }

  @Post('branches')
  @RequirePermissions('branches.manage')
  @Idempotent()
  createBranch(
    @Body() body: BranchCreate,
    @CurrentUser() principal: ShopPrincipal,
    @RequestId() requestId: string,
  ) {
    return this.branches.create(body, { principal, requestId });
  }

  @Get('branches/:id')
  @RequirePermissions()
  getBranch(@Param('id') id: string, @CurrentUser() principal: ShopPrincipal) {
    return this.branches.get(principal, id);
  }

  @Patch('branches/:id')
  @RequirePermissions('branches.manage')
  updateBranch(
    @Param('id') id: string,
    @Body() body: BranchUpdate,
    @CurrentUser() principal: ShopPrincipal,
    @RequestId() requestId: string,
  ) {
    return this.branches.update(id, body, { principal, requestId });
  }

  // ------------------------------------------------------------ Files

  @Post('files')
  @RequirePermissions('settings.manage', 'orders.create', 'orders.edit.details')
  @Idempotent()
  upload(
    @Req() req: Request,
    @Body() body: { purpose: 'logo' | 'fabric' },
    @CurrentUser() principal: ShopPrincipal,
    @RequestId() requestId: string,
  ) {
    // The contract check has already read the upload into memory, at most 10 MB.
    const file = (req.files as Express.Multer.File[] | undefined)?.find(
      (f) => f.fieldname === 'file',
    );
    return this.files.upload(file, body.purpose, { principal, requestId });
  }

  @Get('files/:id/link')
  @RequirePermissions()
  link(@Param('id') id: string) {
    return this.files.link(id);
  }

  /** Opened by the signed link from /files/{id}/link. Not part of the documented contract. */
  @Get('files/:id/content')
  @Public()
  async content(
    @Param('id') id: string,
    @Query() query: { shop?: string; expires?: string; signature?: string },
    @Res() res: Response,
  ) {
    const { stream, contentType } = await this.files.open(
      id,
      query.shop ?? '',
      Number(query.expires),
      query.signature ?? '',
    );
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    stream.pipe(res);
  }
}
