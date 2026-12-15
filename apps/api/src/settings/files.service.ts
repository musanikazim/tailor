import { Injectable } from '@nestjs/common';
import type { Readable } from 'node:stream';
import type { FileInfo } from '@tailor/contract';
import { AuditService } from '../audit/audit.service.js';
import { CryptoService } from '../common/crypto.service.js';
import { AppError } from '../common/errors.js';
import type { ShopPrincipal } from '../common/principal.js';
import { DatabaseService } from '../database/database.service.js';
import { stripImageMetadata } from './image-metadata.js';
import { StorageService } from './storage.service.js';

/** File links stop working after 5 minutes (TSD "Data protection"). */
const LINK_SECONDS = 5 * 60;

type ImageType = FileInfo['contentType'];

/**
 * Uploaded files: the shop logo (SHP-1) and fabric photos (ORD-3). Fabric
 * photos have their hidden picture data, such as GPS location, removed
 * before they are stored.
 */
@Injectable()
export class FilesService {
  constructor(
    private readonly db: DatabaseService,
    private readonly storage: StorageService,
    private readonly crypto: CryptoService,
    private readonly audit: AuditService,
  ) {}

  async upload(
    file: { buffer: Buffer; size: number } | undefined,
    purpose: 'logo' | 'fabric',
    actor: { principal: ShopPrincipal; requestId?: string },
  ): Promise<FileInfo> {
    // The route lets in any of the three permissions; each purpose needs its own.
    const may = actor.principal.permissions;
    const allowed =
      purpose === 'logo'
        ? may.has('settings.manage')
        : may.has('orders.create') || may.has('orders.edit.details');
    if (!allowed) throw new AppError('PERMISSION_DENIED');
    if (!file) throw AppError.validation([{ field: 'file', message: 'REQUIRED' }]);
    // Trust the bytes, not the name or the declared type.
    const contentType = detectImageType(file.buffer);
    if (!contentType) throw new AppError('FILE_TYPE_NOT_ALLOWED');
    let bytes = file.buffer;
    if (purpose === 'fabric') {
      try {
        bytes = stripImageMetadata(file.buffer, contentType);
      } catch {
        throw new AppError('FILE_TYPE_NOT_ALLOWED');
      }
    }

    const record = await this.db.tx.file.create({
      data: {
        shopId: this.db.shopId,
        purpose,
        storageKey: '',
        contentType,
        size: bytes.length,
        createdById: actor.principal.userId,
      },
    });
    const storageKey = `shops/${this.db.shopId}/${purpose}/${record.id}`;
    await this.storage.put(storageKey, bytes, contentType);
    await this.db.tx.file.update({ where: { id: record.id }, data: { storageKey } });

    await this.audit.record({
      userId: actor.principal.userId,
      action: 'file.uploaded',
      record: 'file',
      recordId: record.id,
      newValue: { purpose, contentType, size: bytes.length },
      requestId: actor.requestId,
    });
    return {
      id: record.id,
      purpose,
      contentType,
      size: bytes.length,
      createdAt: record.createdAt.toISOString(),
    };
  }

  /** A signed link that works for 5 minutes, without a sign-in header, so images can load it. */
  async link(id: string): Promise<{ url: string; expiresAt: string }> {
    const file = await this.db.tx.file.findUnique({ where: { id } });
    if (!file) throw new AppError('NOT_FOUND');

    const expires = Math.floor(Date.now() / 1000) + LINK_SECONDS;
    const signature = this.crypto.sign(`${this.db.shopId}/${id}/${expires}`);
    const query = new URLSearchParams({
      shop: this.db.shopId,
      expires: String(expires),
      signature,
    });
    return {
      url: `/api/v1/files/${id}/content?${query.toString()}`,
      expiresAt: new Date(expires * 1000).toISOString(),
    };
  }

  /** Opens a file from a signed link. Expired or altered links are "not found". */
  async open(
    id: string,
    shopId: string,
    expires: number,
    signature: string,
  ): Promise<{ stream: Readable; contentType: string }> {
    const valid =
      expires > Date.now() / 1000 &&
      this.crypto.verifySignature(`${shopId}/${id}/${expires}`, signature);
    if (!valid) throw new AppError('NOT_FOUND');

    const file = await this.db.inShop(shopId, (tx) => tx.file.findUnique({ where: { id } }));
    if (!file) throw new AppError('NOT_FOUND');
    return { stream: await this.storage.get(file.storageKey), contentType: file.contentType };
  }
}

/** Recognises JPEG, PNG and WebP by their first bytes. */
export function detectImageType(bytes: Buffer): ImageType | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff)
    return 'image/jpeg';
  if (
    bytes.length >= 8 &&
    bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  ) {
    return 'image/png';
  }
  if (
    bytes.length >= 12 &&
    bytes.toString('ascii', 0, 4) === 'RIFF' &&
    bytes.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}
