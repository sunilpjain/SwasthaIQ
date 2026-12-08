import type { AdminSettings } from '../config';

/**
 * The three Cognito calls the dashboard needs, over Cognito's public JSON API (the admin-web
 * client has no secret). Never logs passwords or tokens.
 */
export interface CognitoTokens {
  accessToken: string;
  /** Seconds since epoch, from the token's `exp`. */
  accessExpiresAt: number;
  /** On sign-in, and on every renewal (rotation is on, so each renewal returns a new one). */
  refreshToken?: string;
}

export type CognitoErrorCode =
  | 'wrong_credentials'
  | 'session_ended'
  | 'password_change_required'
  | 'too_many_attempts'
  | 'not_configured'
  | 'network'
  | 'unknown';

export class CognitoError extends Error {
  constructor(
    public readonly code: CognitoErrorCode,
    message: string,
  ) {
    super(message);
  }
}

/** Reads `exp` from a JWT without checking it (the API checks every token). */
export function jwtExpiry(jwt: string): number {
  const part = jwt.split('.')[1];
  if (!part) throw new CognitoError('unknown', 'Malformed token');
  const b64 = part
    .replace(/-/g, '+')
    .replace(/_/g, '/')
    .padEnd(Math.ceil(part.length / 4) * 4, '=');
  const exp = (JSON.parse(atob(b64)) as { exp?: unknown }).exp;
  if (typeof exp !== 'number') throw new CognitoError('unknown', 'Token has no expiry');
  return exp;
}

interface AuthResult {
  AccessToken?: string;
  RefreshToken?: string;
}

type Fetch = typeof fetch;

export class CognitoClient {
  constructor(
    private readonly settings: AdminSettings['cognito'],
    private readonly fetchImpl: Fetch = (...a) => fetch(...a),
    private readonly timeoutMs = 15_000,
  ) {}

  async signIn(username: string, password: string): Promise<CognitoTokens> {
    const res = await this.call<{ AuthenticationResult?: AuthResult; ChallengeName?: string }>(
      'InitiateAuth',
      {
        AuthFlow: 'USER_PASSWORD_AUTH',
        ClientId: this.settings.clientId,
        AuthParameters: { USERNAME: username, PASSWORD: password },
      },
      'wrong_credentials',
    );
    if (!res.AuthenticationResult) {
      throw new CognitoError(
        res.ChallengeName === 'NEW_PASSWORD_REQUIRED' ? 'password_change_required' : 'unknown',
        'The password for this user must be set first (infra/README.md, "Set the passwords")',
      );
    }
    return this.tokens(res.AuthenticationResult, true);
  }

  async renew(refreshToken: string): Promise<CognitoTokens> {
    const res = await this.call<{ AuthenticationResult?: AuthResult }>(
      'GetTokensFromRefreshToken',
      { ClientId: this.settings.clientId, RefreshToken: refreshToken },
      'session_ended',
    );
    if (!res.AuthenticationResult) throw new CognitoError('session_ended', 'Please sign in again');
    return this.tokens(res.AuthenticationResult, false);
  }

  async revoke(refreshToken: string): Promise<void> {
    await this.call(
      'RevokeToken',
      { ClientId: this.settings.clientId, Token: refreshToken },
      'session_ended',
    );
  }

  private tokens(r: AuthResult, needRefresh: boolean): CognitoTokens {
    if (!r.AccessToken || (needRefresh && !r.RefreshToken)) {
      throw new CognitoError('unknown', 'Sign-in returned no tokens');
    }
    return {
      accessToken: r.AccessToken,
      accessExpiresAt: jwtExpiry(r.AccessToken),
      ...(r.RefreshToken ? { refreshToken: r.RefreshToken } : {}),
    };
  }

  private async call<T>(target: string, body: object, notAuthorized: CognitoErrorCode): Promise<T> {
    if (!this.settings.clientId) {
      throw new CognitoError('not_configured', 'Sign-in is not set up for this environment yet');
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    let res: Response;
    try {
      res = await this.fetchImpl(`https://cognito-idp.${this.settings.region}.amazonaws.com/`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-amz-json-1.1',
          'X-Amz-Target': `AWSCognitoIdentityProviderService.${target}`,
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
    } catch {
      throw new CognitoError('network', 'No connection. Check the internet and try again');
    } finally {
      clearTimeout(timer);
    }
    const json = (await res.json().catch(() => ({}))) as T & { __type?: string };
    if (res.ok) return json;
    const type = (json.__type ?? '').split('#').pop() ?? '';
    switch (type) {
      case 'NotAuthorizedException':
      case 'UserNotFoundException':
        throw new CognitoError(
          notAuthorized,
          notAuthorized === 'wrong_credentials' ? 'Wrong user ID or password' : 'Please sign in again',
        );
      case 'PasswordResetRequiredException':
        throw new CognitoError('password_change_required', 'This password must be reset first');
      case 'TooManyRequestsException':
      case 'LimitExceededException':
        throw new CognitoError('too_many_attempts', 'Too many attempts. Wait a minute and try again');
      default:
        throw new CognitoError('unknown', 'Sign-in failed. Try again');
    }
  }
}
