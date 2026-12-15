import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { Principal } from './principal.js';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      /** One ID from the screen to the logs and the audit entry. */
      requestId?: string;
      /** Set by AuthGuard for signed-in callers. */
      principal?: Principal;
    }
  }
}

/**
 * Gives every request an ID. A caller may send its own in X-Request-Id, which
 * lets the web app tie a screen action to the server logs.
 */
export function requestIdMiddleware(req: Request, res: Response, next: NextFunction): void {
  const incoming = req.header('x-request-id');
  req.requestId =
    incoming && /^[A-Za-z0-9_-]{8,64}$/.test(incoming) ? incoming : `req_${randomUUID()}`;
  res.setHeader('X-Request-Id', req.requestId);
  next();
}
