import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import type { Request } from 'express';
import type { PermissionKey } from '@tailor/rules';
import type { PlatformPrincipal, ShopPrincipal } from './principal.js';

export const PUBLIC_KEY = 'tailor:public';
export const PERMISSIONS_KEY = 'tailor:permissions';
export const PLATFORM_KEY = 'tailor:platform';
export const IDEMPOTENT_KEY = 'tailor:idempotent';
export const ANY_ACCOUNT_KEY = 'tailor:any-account';
export const STAFF_ONLY_KEY = 'tailor:staff-only';

/** The route needs no sign-in. */
export const Public = () => SetMetadata(PUBLIC_KEY, true);

/**
 * The route is for shop users holding at least one of these permissions.
 * With no arguments, any signed-in shop user may call it. The same list must
 * appear under x-permissions in openapi.yaml; a test checks that they match.
 */
export const RequirePermissions = (...permissions: PermissionKey[]) =>
  SetMetadata(PERMISSIONS_KEY, permissions);

/** The route is open to any signed-in account: shop users and the Platform Admin. */
export const AnyAccount = () => SetMetadata(ANY_ACCOUNT_KEY, true);

/** Signed-in users only: outside systems (API clients) are refused, whatever their scopes. */
export const StaffOnly = () => SetMetadata(STAFF_ONLY_KEY, true);

/** The route is for the Platform Admin only. */
export const PlatformOnly = () => SetMetadata(PLATFORM_KEY, true);

/** The route needs an Idempotency-Key header, and a repeated request gets the first answer. */
export const Idempotent = () => SetMetadata(IDEMPOTENT_KEY, true);

/** The signed-in shop user. Only use on routes guarded for shop users. */
export const CurrentUser = createParamDecorator((_data: unknown, ctx: ExecutionContext) => {
  const principal = ctx.switchToHttp().getRequest<Request>().principal;
  if (principal?.kind !== 'shop') throw new Error('Route is not guarded for shop users');
  return principal as ShopPrincipal;
});

/** The signed-in Platform Admin. Only use on routes marked @PlatformOnly(). */
export const CurrentPlatformAdmin = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext) => {
    const principal = ctx.switchToHttp().getRequest<Request>().principal;
    if (principal?.kind !== 'platform') throw new Error('Route is not marked @PlatformOnly()');
    return principal as PlatformPrincipal;
  },
);

/** The request ID, for audit entries. */
export const RequestId = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext) => ctx.switchToHttp().getRequest<Request>().requestId,
);
