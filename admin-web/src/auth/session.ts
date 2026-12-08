import type { UserSummary } from '@swasthyaiq/shared';
import { CognitoError, type CognitoTokens } from './cognito';

/**
 * The admin's session in this browser tab (DIG-74).
 * - Only the admin role gets in: a doctor (or the review account) who signs in here is refused
 *   and their new refresh token is revoked at once.
 * - The access token stays in memory. The refresh token is kept in sessionStorage, so a reload
 *   keeps the admin signed in but closing the tab ends the session (the admin-web client's
 *   refresh token lasts 1 day).
 */

export interface TokenSource {
  signIn(username: string, password: string): Promise<CognitoTokens>;
  renew(refreshToken: string): Promise<CognitoTokens>;
  revoke(refreshToken: string): Promise<void>;
}

/** Fetches /me with the given access token; throws ApiError on a non-2xx answer. */
export type LoadMe = (accessToken: string) => Promise<UserSummary>;

export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export const REFRESH_KEY = 'swasthyaiq.admin.refresh';
/** Renew this many seconds before the access token runs out. */
const RENEW_MARGIN_S = 60;

export class NotAdminError extends Error {
  constructor() {
    super('This dashboard is for the clinic admin only. Doctors use the Android app.');
  }
}

/** True only for the admin role: doctors (and the review account, a doctor) are refused. */
export function canUseDashboard(user: Pick<UserSummary, 'role'>): boolean {
  return user.role === 'admin';
}

export class Session {
  private access: { token: string; expiresAt: number } | null = null;
  private renewing: Promise<string> | null = null;
  user: UserSummary | null = null;

  constructor(
    private readonly tokens: TokenSource,
    private readonly loadMe: LoadMe,
    private readonly store: KeyValueStore,
    private readonly now: () => number = () => Date.now() / 1000,
  ) {}

  /** Signs in and checks the role. Throws NotAdminError for any user that is not the admin. */
  async signIn(username: string, password: string): Promise<UserSummary> {
    const t = await this.tokens.signIn(username.trim().toLowerCase(), password);
    const me = await this.loadMe(t.accessToken);
    if (!canUseDashboard(me)) {
      await this.tokens.revoke(t.refreshToken!).catch(() => undefined);
      throw new NotAdminError();
    }
    this.keep(t);
    this.user = me;
    return me;
  }

  /** After a reload: renews from the stored refresh token. Null if there is no usable session. */
  async resume(): Promise<UserSummary | null> {
    if (!this.store.getItem(REFRESH_KEY)) return null;
    try {
      const token = await this.accessToken();
      const me = await this.loadMe(token);
      if (!canUseDashboard(me)) {
        await this.signOut();
        return null;
      }
      this.user = me;
      return me;
    } catch {
      this.forget();
      return null;
    }
  }

  /** A valid access token, renewed when it is about to run out. Throws CognitoError when the session ended. */
  async accessToken(): Promise<string> {
    if (this.access && this.access.expiresAt - RENEW_MARGIN_S > this.now()) return this.access.token;
    this.renewing ??= this.renew().finally(() => {
      this.renewing = null;
    });
    return this.renewing;
  }

  async signOut(): Promise<void> {
    const refresh = this.store.getItem(REFRESH_KEY);
    this.forget();
    if (refresh) await this.tokens.revoke(refresh).catch(() => undefined);
  }

  /** Drops the session in this tab without calling Cognito (e.g. after the API says 401). */
  forget(): void {
    this.access = null;
    this.user = null;
    this.store.removeItem(REFRESH_KEY);
  }

  private async renew(): Promise<string> {
    const refresh = this.store.getItem(REFRESH_KEY);
    if (!refresh) throw new CognitoError('session_ended', 'Please sign in again');
    const t = await this.tokens.renew(refresh);
    this.keep(t);
    return t.accessToken;
  }

  private keep(t: CognitoTokens): void {
    this.access = { token: t.accessToken, expiresAt: t.accessExpiresAt };
    if (t.refreshToken) this.store.setItem(REFRESH_KEY, t.refreshToken);
  }
}
