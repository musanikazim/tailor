import { Inject, Injectable, OnModuleDestroy } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { Redis } from 'ioredis';
import Provider, { type Configuration, type KoaContextWithOIDC } from 'oidc-provider';
import { APP_CONFIG, type AppConfig } from '../config.js';
import { redisAdapterFactory } from './redis-adapter.js';

/** Name of the HttpOnly cookie that holds the refresh token. */
export const REFRESH_COOKIE = 'tailor_rt';

const MINUTE = 60;
const HOUR = 60 * MINUTE;

/**
 * Staff sign-in with OAuth 2.0 authorization code and PKCE, built on the
 * OpenID-certified oidc-provider library and mounted at /oidc inside the API.
 *
 * Flow for the web app:
 * 1. The web app sends the browser to /oidc/auth with a PKCE challenge.
 * 2. The provider sends it on to the sign-in page, /sign-in?interaction=<uid>.
 * 3. The page posts shop code, username and password to /api/v1/auth/interactions/<uid>/...
 *    (SignInService), then opens the returned address to finish.
 * 4. The browser comes back to the web app with a code, which the app exchanges
 *    at /oidc/token for a 15-minute access token.
 *
 * The refresh token never reaches JavaScript: it is moved into an HttpOnly
 * cookie and changes on every use (TSD "Sign-in").
 *
 * Access tokens are opaque. The API looks them up in Redis on each request,
 * so a sign-out takes effect at once.
 */
@Injectable()
export class OidcService implements OnModuleDestroy {
  readonly provider: Provider;
  private readonly redis: Redis;
  private readonly secureCookies: boolean;

  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {
    this.redis = new Redis(config.redisUrl, { lazyConnect: false, maxRetriesPerRequest: 3 });
    this.secureCookies = config.publicUrl.startsWith('https://');
    this.provider = new Provider(`${config.publicUrl}/oidc`, this.configuration());
    // The API runs behind Nginx, which sets X-Forwarded-* headers.
    this.provider.proxy = true;
    this.provider.use(this.moveRefreshTokenToCookie());
  }

  private configuration(): Configuration {
    const { publicUrl } = this.config;
    const firstPartyClient = {
      token_endpoint_auth_method: 'none' as const,
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code' as const],
    };

    return {
      adapter: redisAdapterFactory(this.redis),
      clients: [
        // The web app. Public client, so PKCE is required.
        { ...firstPartyClient, client_id: 'web', redirect_uris: [`${publicUrl}/auth/callback`] },
        // The "Authorize" button in Swagger UI.
        {
          ...firstPartyClient,
          client_id: 'api-docs',
          redirect_uris: [`${publicUrl}/api/docs/oauth2-redirect.html`],
        },
      ],
      pkce: { required: () => true },
      jwks: this.config.oidc.jwks as Configuration['jwks'],
      cookies: {
        keys: this.config.oidc.cookieKeys,
        long: { signed: true, secure: this.secureCookies, sameSite: 'lax' },
        short: { signed: true, secure: this.secureCookies, sameSite: 'lax' },
      },
      // The token carries only the account ID, which holds the shop and user
      // IDs. Permissions are read from the database on every request.
      findAccount: (_ctx, id) => ({ accountId: id, claims: () => ({ sub: id }) }),
      claims: { openid: ['sub'] },
      scopes: ['openid', 'offline_access'],
      interactions: {
        url: (_ctx, interaction) => `/sign-in?interaction=${interaction.uid}`,
      },
      // The web app is our own, so there is no consent screen. Every sign-in
      // gets a fresh grant that the API can revoke.
      loadExistingGrant: async (ctx) => {
        const grantId = ctx.oidc.result?.consent?.grantId;
        if (grantId) return ctx.oidc.provider.Grant.find(grantId);
        const grant = new ctx.oidc.provider.Grant({
          clientId: ctx.oidc.client!.clientId,
          accountId: ctx.oidc.session!.accountId!,
        });
        grant.addOIDCScope('openid offline_access');
        await grant.save();
        return grant;
      },
      issueRefreshToken: async (_ctx, client) => client.grantTypeAllowed('refresh_token'),
      expiresWithSession: async () => false,
      rotateRefreshToken: true,
      ttl: {
        AccessToken: 15 * MINUTE,
        AuthorizationCode: 1 * MINUTE,
        IdToken: 15 * MINUTE,
        Interaction: 10 * MINUTE,
        // A new refresh token is issued on each use, each valid for 12 hours,
        // so the session ends after 12 hours without use.
        RefreshToken: 12 * HOUR,
        // The provider's own browser session is short; the web app always
        // asks for a fresh sign-in (prompt=login), which suits shared counters.
        Session: 10 * MINUTE,
        // Upper limit for one sign-in, even with constant use.
        Grant: 7 * 24 * HOUR,
      },
      features: {
        devInteractions: { enabled: false },
        revocation: { enabled: true },
      },
      renderError: (ctx, out) => {
        ctx.type = 'application/json';
        ctx.body = out;
      },
    };
  }

  /**
   * After the token endpoint answers, take the refresh token out of the JSON
   * body and put it into an HttpOnly cookie instead.
   */
  private moveRefreshTokenToCookie() {
    return async (ctx: KoaContextWithOIDC, next: () => Promise<void>) => {
      await next();
      const body = ctx.body as { refresh_token?: string } | undefined;
      if (ctx.path === '/token' && ctx.status === 200 && body?.refresh_token) {
        ctx.cookies.set(REFRESH_COOKIE, body.refresh_token, this.refreshCookieOptions());
        delete body.refresh_token;
      }
    };
  }

  refreshCookieOptions() {
    return {
      httpOnly: true,
      secure: this.secureCookies,
      sameSite: 'strict' as const,
      path: '/',
      maxAge: 12 * HOUR * 1000,
      signed: false,
      overwrite: true,
    };
  }

  /**
   * Express middleware for POST /oidc/token: a refresh request from the web app
   * carries no refresh token in the body, so take it from the cookie.
   */
  readonly refreshFromCookie = (req: Request, _res: Response, next: NextFunction): void => {
    const body = req.body as Record<string, string> | undefined;
    if (body?.grant_type === 'refresh_token' && !body.refresh_token) {
      const cookie = req.cookies?.[REFRESH_COOKIE] as string | undefined;
      if (cookie) body.refresh_token = cookie;
    }
    next();
  };

  /** Looks up an access token. Returns null when missing, expired or revoked. */
  async findAccessToken(value: string) {
    const token = await this.provider.AccessToken.find(value);
    if (!token?.accountId || !token.grantId) return null;
    const grant = await this.provider.Grant.find(token.grantId);
    if (!grant) return null;
    return { accountId: token.accountId, grantId: token.grantId, signedInAt: grant.iat ?? 0 };
  }

  /** Ends the sign-in behind a refresh token: the grant and all its tokens. */
  async revokeByRefreshToken(value: string): Promise<void> {
    const token = await this.provider.RefreshToken.find(value);
    if (token?.grantId) {
      const grant = await this.provider.Grant.find(token.grantId);
      await grant?.destroy();
      await this.provider.RefreshToken.adapter.revokeByGrantId(token.grantId);
    }
  }

  /** Readiness check for Redis. */
  async ping(): Promise<void> {
    await this.redis.ping();
  }

  /** Shared Redis connection, also used for sign-in progress. */
  get store(): Redis {
    return this.redis;
  }

  async onModuleDestroy(): Promise<void> {
    this.redis.disconnect();
  }
}
