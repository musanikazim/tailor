import { Injectable } from '@nestjs/common';
import type { AuditEntry } from '@tailor/contract';
import type { Prisma } from '@tailor/database';
import { DatabaseService } from '../database/database.service.js';
import { pageArgs, toPage, type Page, type PageQuery } from '../common/pagination.js';

export interface AuditInput {
  /** The user who made the change. Null for the Platform Admin or the system. */
  userId: string | null;
  /** What happened, such as "user.created" or "role.updated". */
  action: string;
  /** The kind of record changed, such as "user". */
  record: string;
  recordId?: string | null;
  oldValue?: unknown;
  newValue?: unknown;
  reason?: string | null;
  requestId?: string | null;
}

/**
 * Writes the shop's audit log (SEC-3). Entries can only be added: the
 * application's database role has no right to change or delete them.
 * Never put passwords, tokens or secrets in oldValue or newValue.
 */
@Injectable()
export class AuditService {
  constructor(private readonly db: DatabaseService) {}

  async record(entry: AuditInput): Promise<void> {
    await this.db.tx.auditLog.create({
      data: {
        shopId: this.db.shopId,
        userId: entry.userId,
        action: entry.action,
        record: entry.record,
        recordId: entry.recordId ?? null,
        oldValue: toJson(entry.oldValue),
        newValue: toJson(entry.newValue),
        reason: entry.reason ?? null,
        requestId: entry.requestId ?? null,
      },
    });
  }

  async list(query: PageQuery): Promise<Page<AuditEntry>> {
    const page = pageArgs(query, 'desc');
    const rows = await this.db.tx.auditLog.findMany(page);

    // Show names next to user IDs.
    const userIds = [...new Set(rows.map((r) => r.userId).filter((id): id is string => !!id))];
    const users = await this.db.tx.user.findMany({
      where: { id: { in: userIds } },
      select: { id: true, displayName: true },
    });
    const names = new Map(users.map((u) => [u.id, u.displayName]));

    return toPage(rows, query, (row) => ({
      id: row.id,
      at: row.at.toISOString(),
      userId: row.userId,
      userName: row.userId ? (names.get(row.userId) ?? null) : null,
      action: row.action,
      record: row.record,
      recordId: row.recordId,
      oldValue: row.oldValue ?? null,
      newValue: row.newValue ?? null,
      reason: row.reason,
    }));
  }
}

function toJson(value: unknown): Prisma.InputJsonValue | undefined {
  return value === undefined || value === null
    ? undefined
    : (JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue);
}
