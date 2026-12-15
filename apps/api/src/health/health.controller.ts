import { Controller, Get } from '@nestjs/common';
import { OidcService } from '../auth/oidc.service.js';
import { Public } from '../common/decorators.js';
import { DatabaseService } from '../database/database.service.js';

/** Container health checks, outside /api/v1 (TSD "Backup and monitoring"). */
@Controller('health')
@Public()
export class HealthController {
  constructor(
    private readonly db: DatabaseService,
    private readonly oidc: OidcService,
  ) {}

  /** The process is running. */
  @Get('live')
  live() {
    return { status: 'ok' };
  }

  /** The process can reach the database and Redis, so it can take traffic. */
  @Get('ready')
  async ready() {
    await Promise.all([this.db.ping(), this.oidc.ping()]);
    return { status: 'ok' };
  }
}
