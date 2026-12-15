import { Global, Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { AccessModule } from './access/access.module.js';
import { AuditModule } from './audit/audit.module.js';
import { CustomersModule } from './customers/customers.module.js';
import { FormsModule } from './forms/forms.module.js';
import { JobsModule } from './jobs/jobs.module.js';
import { IntegrationsModule } from './integrations/integrations.module.js';
import { MessagesModule } from './messages/messages.module.js';
import { OrdersModule } from './orders/orders.module.js';
import { ReportsModule } from './reports/reports.module.js';
import { AuthGuard } from './auth/auth.guard.js';
import { AuthModule } from './auth/auth.module.js';
import { CryptoService } from './common/crypto.service.js';
import { MeasurementsInterceptor } from './common/measurements.interceptor.js';
import { OutboxService } from './orders/outbox.service.js';
import { IdempotencyInterceptor } from './common/idempotency.interceptor.js';
import { ProblemFilter } from './common/problem.filter.js';
import { ShopTransactionInterceptor } from './common/shop-transaction.interceptor.js';
import { APP_CONFIG, type AppConfig } from './config.js';
import { DatabaseModule } from './database/database.module.js';
import { HealthController } from './health/health.controller.js';
import { PlatformModule } from './platform/platform.module.js';
import { SettingsModule } from './settings/settings.module.js';

/** Settings and services every module may use. */
@Global()
@Module({})
class CoreModule {
  static forRoot(config: AppConfig) {
    return {
      module: CoreModule,
      providers: [{ provide: APP_CONFIG, useValue: config }, CryptoService, OutboxService],
      exports: [APP_CONFIG, CryptoService, OutboxService],
    };
  }
}

/**
 * The API application. Modules follow the TSD module table; step 1 has
 * Platform, Access (with sign-in), Settings and Audit.
 *
 * Order of work for each request:
 *   AuthGuard -> ShopTransactionInterceptor -> IdempotencyInterceptor -> controller
 */
@Module({})
export class AppModule {
  static forRoot(config: AppConfig) {
    return {
      module: AppModule,
      imports: [
        CoreModule.forRoot(config),
        // Per-IP limits, applied on the sign-in routes.
        ThrottlerModule.forRoot([{ name: 'default', ttl: 60_000, limit: config.signInRateLimit }]),
        DatabaseModule,
        AuditModule,
        AuthModule,
        AccessModule,
        SettingsModule,
        CustomersModule,
        FormsModule,
        JobsModule,
        OrdersModule,
        MessagesModule,
        ReportsModule,
        IntegrationsModule,
        PlatformModule,
      ],
      controllers: [HealthController],
      providers: [
        { provide: APP_GUARD, useClass: AuthGuard },
        { provide: APP_INTERCEPTOR, useClass: MeasurementsInterceptor },
        { provide: APP_INTERCEPTOR, useClass: ShopTransactionInterceptor },
        { provide: APP_INTERCEPTOR, useClass: IdempotencyInterceptor },
        { provide: APP_FILTER, useClass: ProblemFilter },
      ],
    };
  }
}
