import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import express, { type NextFunction, type Request, type Response } from 'express';
import { AppModule } from './app.module.js';
import { OidcService } from './auth/oidc.service.js';
import { sendProblem } from './common/problem.filter.js';
import { requestIdMiddleware } from './common/request-context.js';
import { loadEnvFiles, readConfig, type AppConfig } from './config.js';
import { contractValidator, loadContract } from './contract.js';

/**
 * Builds the API application. Also used by the tests, so they run exactly
 * what production runs.
 */
export async function createApp(
  config: AppConfig,
  options: { checkResponses?: boolean; quiet?: boolean } = {},
) {
  const app = await NestFactory.create<NestExpressApplication>(AppModule.forRoot(config), {
    bodyParser: false,
    // Tests ask for quiet logs: only warnings and errors.
    logger: options.quiet
      ? ['warn', 'error']
      : config.production
        ? ['log', 'warn', 'error']
        : ['log', 'warn', 'error', 'debug'],
  });
  // Behind Nginx (and in production a load balancer as well): trust that many
  // X-Forwarded-For hops for rate limits and X-Forwarded-Proto for cookies.
  app.set('trust proxy', config.trustProxyHops);
  app.disable('x-powered-by');

  const contract = loadContract(config.publicUrl);
  const oidc = app.get(OidcService);

  app.use(requestIdMiddleware);
  app.use(cookieParser());

  // Sign-in provider at /oidc. The token endpoint needs the refresh cookie
  // added to the form body before the provider reads it.
  app.use('/oidc/token', express.urlencoded({ extended: false }), oidc.refreshFromCookie);
  app.use('/oidc', oidc.provider.callback());

  // Public API at /api/v1, checked against the contract.
  app.use('/api/v1', express.json({ limit: '1mb' }));
  app.use(contractValidator(contract, options.checkResponses ?? !config.production));
  app.setGlobalPrefix('api/v1', { exclude: ['health/live', 'health/ready'] });

  // Swagger UI from the same contract, with sign-in through PKCE.
  SwaggerModule.setup('api/docs', app, contract as never, {
    swaggerOptions: {
      persistAuthorization: false,
      initOAuth: {
        clientId: 'api-docs',
        usePkceWithAuthorizationCodeGrant: true,
        scopes: ['openid'],
      },
      oauth2RedirectUrl: `${config.publicUrl}/api/docs/oauth2-redirect.html`,
    },
    customSiteTitle: 'Tailor Shop API',
    customCss: SWAGGER_THEME,
  });

  await app.init();

  // Errors raised outside Nest (contract check, body parser) get the same answer shape.
  const logger = new Logger('Errors');
  app.use((error: unknown, req: Request, res: Response, _next: NextFunction) =>
    sendProblem(error, req, res, logger),
  );

  return app;
}

/** Keeps Swagger UI inside the product palette: no black, blue or green. */
const SWAGGER_THEME = `
  .swagger-ui .topbar { background: #7A1F3D; }
  .swagger-ui, .swagger-ui .info .title, .swagger-ui .opblock-tag { color: #3B2A26; }
  .swagger-ui .btn.authorize, .swagger-ui .btn.execute { background: #7A1F3D; border-color: #7A1F3D; color: #FFFFFF; }
  .swagger-ui .btn.authorize svg { fill: #FFFFFF; }
  .swagger-ui .opblock.opblock-get, .swagger-ui .opblock.opblock-post,
  .swagger-ui .opblock.opblock-patch, .swagger-ui .opblock.opblock-delete { background: #FBF6EF; border-color: #C99A3B; }
  .swagger-ui .opblock .opblock-summary-method { background: #7A1F3D; }
  .swagger-ui .opblock.opblock-delete .opblock-summary-method { background: #B3261E; }
  .swagger-ui a, .swagger-ui .info a { color: #7A1F3D; }
  .swagger-ui .response-col_status { color: #3B2A26; }
  body { background: #FBF6EF; }
`;

async function main(): Promise<void> {
  loadEnvFiles();
  const config = readConfig();
  const app = await createApp(config);
  app.enableShutdownHooks();
  if (process.env.INTERNAL_BIND) await app.listen(config.port, process.env.INTERNAL_BIND);
  else await app.listen(config.port);
  new Logger('Api').log(`Listening on port ${config.port}`);
}

// Start only when run directly, not when imported by the tests.
if (import.meta.main) {
  await main();
}
