/**
 * The browser side of staff sign-in (TSD "Sign-in").
 *
 * - The access token is kept in memory only, never in storage.
 * - The refresh token is an HttpOnly cookie the page cannot read. The server
 *   sends a new one on every refresh.
 * - Sign-in uses OAuth 2.0 authorization code with PKCE against /oidc.
 */

const CLIENT_ID = 'web';
const PENDING_KEY = 'tailor.signin';

let accessToken: string | null = null;
let expiresAt = 0;
let refreshing: Promise<boolean> | null = null;

const redirectUri = () => `${window.location.origin}/auth/callback`;

function randomText(bytes = 32): string {
  return base64Url(crypto.getRandomValues(new Uint8Array(bytes)));
}

function base64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

async function challengeFor(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return base64Url(new Uint8Array(digest));
}

/**
 * Starts a sign-in. The server shows our own sign-in page for the steps.
 * prompt=login asks for the password every time, which matters on shared counters.
 */
export async function startSignIn(returnTo = '/'): Promise<void> {
  const verifier = randomText();
  const state = randomText(16);
  sessionStorage.setItem(PENDING_KEY, JSON.stringify({ verifier, state, returnTo }));

  const query = new URLSearchParams({
    client_id: CLIENT_ID,
    redirect_uri: redirectUri(),
    response_type: 'code',
    scope: 'openid',
    code_challenge: await challengeFor(verifier),
    code_challenge_method: 'S256',
    prompt: 'login',
    state,
  });
  window.location.assign(`/oidc/auth?${query.toString()}`);
}

/** Handles /auth/callback: swaps the code for tokens. Returns where to go next. */
export async function completeSignIn(params: URLSearchParams): Promise<string> {
  const pending = JSON.parse(sessionStorage.getItem(PENDING_KEY) ?? 'null') as {
    verifier: string;
    state: string;
    returnTo: string;
  } | null;
  sessionStorage.removeItem(PENDING_KEY);

  const code = params.get('code');
  if (!pending || !code || params.get('state') !== pending.state) {
    throw new Error('Sign-in could not be completed');
  }

  const ok = await requestToken({
    grant_type: 'authorization_code',
    code,
    redirect_uri: redirectUri(),
    code_verifier: pending.verifier,
  });
  if (!ok) throw new Error('Sign-in could not be completed');
  return pending.returnTo;
}

async function requestToken(fields: Record<string, string>): Promise<boolean> {
  const response = await fetch('/oidc/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: CLIENT_ID, ...fields }),
    credentials: 'same-origin',
  });
  if (!response.ok) {
    accessToken = null;
    return false;
  }
  const body = (await response.json()) as { access_token: string; expires_in: number };
  accessToken = body.access_token;
  expiresAt = Date.now() + body.expires_in * 1000;
  return true;
}

/**
 * Gets a new access token using the refresh cookie. Only one refresh runs at a
 * time: the refresh token changes on every use, so two at once would fail.
 */
export function refresh(): Promise<boolean> {
  refreshing ??= requestToken({ grant_type: 'refresh_token' }).finally(() => {
    refreshing = null;
  });
  return refreshing;
}

/** A valid access token, refreshed shortly before it runs out. Null when signed out. */
export async function getAccessToken(): Promise<string | null> {
  if (accessToken && Date.now() < expiresAt - 30_000) return accessToken;
  return (await refresh()) ? accessToken : null;
}

export async function signOut(): Promise<void> {
  accessToken = null;
  await fetch('/api/v1/auth/sign-out', { method: 'POST', credentials: 'same-origin' }).catch(
    () => undefined,
  );
}

/** Forgets the token after the server refused it, for example when a user is blocked. */
export function forgetToken(): void {
  accessToken = null;
}
