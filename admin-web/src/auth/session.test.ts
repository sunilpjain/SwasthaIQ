import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { UserSummary } from '@swasthyaiq/shared';
import { resolveSettings } from '../config';
import { CognitoError, type CognitoTokens } from './cognito';
import { canUseDashboard, NotAdminError, REFRESH_KEY, Session, type KeyValueStore } from './session';

const user = (username: string, role: UserSummary['role']): UserSummary => ({
  id: `id-${username}`,
  username,
  displayName: username,
  role,
  specialty: role === 'doctor' ? 'gastro' : null,
  qualifications: null,
});
const USERS: Record<string, UserSummary> = {
  admin: user('admin', 'admin'),
  saiyam: user('saiyam', 'doctor'),
  playreview: user('playreview', 'doctor'),
};

function memoryStore(): KeyValueStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
  };
}

function setup(nowS = 1_000) {
  let clock = nowS;
  let n = 0;
  const revoked: string[] = [];
  const renewed: string[] = [];
  const issue = (username: string): CognitoTokens => ({
    accessToken: `access:${username}:${++n}`,
    accessExpiresAt: clock + 3600,
    refreshToken: `refresh:${username}:${n}`,
  });
  const tokens = {
    signIn: async (username: string, password: string) => {
      if (password !== 'right' || !USERS[username])
        throw new CognitoError('wrong_credentials', 'Wrong user ID or password');
      return issue(username);
    },
    renew: async (refresh: string) => {
      if (revoked.includes(refresh)) throw new CognitoError('session_ended', 'Please sign in again');
      renewed.push(refresh);
      return issue(refresh.split(':')[1]!);
    },
    revoke: async (refresh: string) => void revoked.push(refresh),
  };
  const loadMe = async (access: string) => USERS[access.split(':')[1]!]!;
  const store = memoryStore();
  const session = new Session(tokens, loadMe, store, () => clock);
  return { session, store, revoked, renewed, tick: (s: number) => (clock += s) };
}

describe('admin sign-in (DIG-74)', () => {
  it('lets only the admin role in', () => {
    assert.equal(canUseDashboard({ role: 'admin' }), true);
    assert.equal(canUseDashboard({ role: 'doctor' }), false);
  });

  it('signs the admin in, case-insensitively, and keeps the refresh token for this tab', async () => {
    const t = setup();
    const me = await t.session.signIn('  Admin ', 'right');
    assert.equal(me.role, 'admin');
    assert.equal(t.store.data.get(REFRESH_KEY), 'refresh:admin:1');
    assert.equal(await t.session.accessToken(), 'access:admin:1');
  });

  it('refuses doctors and the review account, and revokes the token they just got', async () => {
    for (const name of ['saiyam', 'playreview']) {
      const t = setup();
      await assert.rejects(t.session.signIn(name, 'right'), NotAdminError);
      assert.equal(t.store.data.size, 0);
      assert.equal(t.session.user, null);
      assert.deepEqual(t.revoked, [`refresh:${name}:1`]);
    }
  });

  it('passes on a wrong password as is', async () => {
    const t = setup();
    await assert.rejects(
      t.session.signIn('admin', 'wrong'),
      (e: CognitoError) => e.code === 'wrong_credentials',
    );
  });

  it('renews once, shortly before the access token runs out', async () => {
    const t = setup();
    await t.session.signIn('admin', 'right');
    t.tick(3600 - 30);
    const [a, b] = await Promise.all([t.session.accessToken(), t.session.accessToken()]);
    assert.equal(a, b);
    assert.deepEqual(t.renewed, ['refresh:admin:1']);
    assert.equal(t.store.data.get(REFRESH_KEY), 'refresh:admin:2');
  });

  it('resumes after a reload, and drops a session that was revoked', async () => {
    const t = setup();
    await t.session.signIn('admin', 'right');
    const reloaded = new Session(
      {
        signIn: async () => assert.fail(),
        renew: async (r) => ({ accessToken: `access:admin:9`, accessExpiresAt: 9e9, refreshToken: `${r}x` }),
        revoke: async () => undefined,
      },
      async () => USERS.admin!,
      t.store,
    );
    assert.equal((await reloaded.resume())?.username, 'admin');

    await t.session.signOut();
    assert.equal(t.store.data.size, 0);
    assert.equal(await t.session.resume(), null);
  });

  it('signs out on reload if the stored session belongs to a doctor', async () => {
    const t = setup();
    t.store.setItem(REFRESH_KEY, 'refresh:saiyam:7');
    assert.equal(await t.session.resume(), null);
    assert.equal(t.store.data.size, 0);
    assert.deepEqual(t.revoked, ['refresh:saiyam:1']); // the renewed one, not the stale one
  });
});

describe('admin settings', () => {
  it('picks the backend from the address', () => {
    assert.equal(resolveSettings('dev.swasthyaiq.in').apiBaseUrl, 'https://dev-api.swasthyaiq.in');
    assert.equal(resolveSettings('swasthyaiq.in').env, 'demo');
    assert.equal(resolveSettings('localhost', 'http://localhost:3000/').apiBaseUrl, 'http://localhost:3000');
    assert.ok(resolveSettings('localhost').cognito.clientId);
  });
});
