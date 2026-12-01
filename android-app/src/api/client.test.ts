import { ApiClient, ApiError } from './client';
import { resolveEnv } from '../config/env';

function fakeFetch(status: number, body: unknown) {
  const calls: { url: string; init: RequestInit }[] = [];
  const impl = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return { ok: status >= 200 && status < 300, status, json: async () => body } as Response;
  }) as unknown as typeof fetch;
  return { impl, calls };
}

describe('ApiClient', () => {
  it('sends the bearer token and returns typed data', async () => {
    const f = fakeFetch(200, [{ patient: { token: 'G1' } }]);
    const api = new ApiClient('https://api.test', async () => 'tok', f.impl);
    const q = await api.queue();
    expect(q[0]?.patient.token).toBe('G1');
    expect(f.calls[0]?.url).toBe('https://api.test/queue');
    expect((f.calls[0]?.init.headers as Record<string, string>).Authorization).toBe('Bearer tok');
  });

  it('calls /health without a token', async () => {
    const f = fakeFetch(200, { status: 'ok', db: 'up' });
    const api = new ApiClient('https://api.test', async () => null, f.impl);
    await expect(api.health()).resolves.toMatchObject({ status: 'ok' });
    expect((f.calls[0]?.init.headers as Record<string, string>).Authorization).toBeUndefined();
  });

  it('maps API errors to ApiError with the server code', async () => {
    const f = fakeFetch(401, { code: 'session_revoked', message: 'Signed out by admin' });
    const api = new ApiClient('https://api.test', async () => 'tok', f.impl);
    const err = await api.me().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).code).toBe('session_revoked');
    expect((err as ApiError).needsLogin).toBe(true);
  });

  it('refuses authenticated calls when not signed in, and reports network failure', async () => {
    const api = new ApiClient('https://api.test', async () => null, fakeFetch(200, {}).impl);
    await expect(api.queue()).rejects.toMatchObject({ code: 'not_signed_in' });
    const offline = new ApiClient('https://api.test', async () => 't', (async () => {
      throw new Error('down');
    }) as unknown as typeof fetch);
    await expect(offline.queue()).rejects.toMatchObject({ code: 'network', status: 0 });
  });

  it('URL-encodes ids and search terms', async () => {
    const f = fakeFetch(200, []);
    const api = new ApiClient('https://api.test', async () => 't', f.impl);
    await api.searchPatients('Kanta ben');
    await api.openConsult('a/b');
    expect(f.calls.map((c) => c.url)).toEqual([
      'https://api.test/patients?q=Kanta%20ben',
      'https://api.test/queue/a%2Fb/open',
    ]);
  });
});

describe('resolveEnv', () => {
  it('defaults to dev, switches to demo, and accepts a local override', () => {
    expect(resolveEnv({}).apiBaseUrl).toBe('https://dev-api.swasthyaiq.in');
    expect(resolveEnv({ EXPO_PUBLIC_APP_ENV: 'demo' })).toMatchObject({
      appEnv: 'demo',
      apiBaseUrl: 'https://api.swasthyaiq.in',
      wsUrl: 'wss://api.swasthyaiq.in/ws',
    });
    expect(resolveEnv({ EXPO_PUBLIC_API_URL: 'http://10.0.2.2:3000/' })).toMatchObject({
      apiBaseUrl: 'http://10.0.2.2:3000',
      wsUrl: 'ws://10.0.2.2:3000/ws',
    });
  });
});

describe('ApiClient session end (DIG-43)', () => {
  it('tells the session when the Admin signed the doctor out remotely', async () => {
    const ended: string[] = [];
    const f = fakeFetch(401, { code: 'session_revoked', message: 'Signed out' });
    const api = new ApiClient(
      'https://api.test',
      async () => 'tok',
      f.impl,
      15_000,
      (c) => {
        ended.push(c);
      },
    );
    await expect(api.queue()).rejects.toMatchObject({ code: 'session_revoked' });
    expect(ended).toEqual(['session_revoked']);
  });

  it('does not end the session for other errors', async () => {
    const ended: string[] = [];
    const api = new ApiClient(
      'https://api.test',
      async () => 'tok',
      fakeFetch(403, { code: 'wrong_role' }).impl,
      15_000,
      (c) => {
        ended.push(c);
      },
    );
    await expect(api.queue()).rejects.toMatchObject({ code: 'wrong_role' });
    expect(ended).toEqual([]);
  });
});

describe('ApiClient queue actions (DIG-47)', () => {
  it('resets the queue', async () => {
    const f = fakeFetch(200, { reset: 12 });
    const api = new ApiClient('https://api.test', async () => 'tok', f.impl);
    await expect(api.resetQueue()).resolves.toEqual({ reset: 12 });
    expect(f.calls[0]?.init.method).toBe('POST');
    expect(f.calls[0]?.url).toBe('https://api.test/queue/reset');
  });

  it('opens a consult with a plain POST, and reports the other doctor’s patient as not_your_patient (DIG-96)', async () => {
    const ended: string[] = [];
    const f = fakeFetch(403, {
      code: 'not_your_patient',
      message: 'This patient is booked with another doctor',
    });
    const api = new ApiClient(
      'https://api.test',
      async () => 'tok',
      f.impl,
      15_000,
      (c) => {
        ended.push(c);
      },
    );
    const err = (await api.openConsult('p1').catch((x: unknown) => x)) as ApiError;
    expect(f.calls[0]?.url).toBe('https://api.test/queue/p1/open');
    expect(f.calls[0]?.init.method).toBe('POST');
    expect(err.code).toBe('not_your_patient');
    expect(ended).toEqual([]); // a refusal, not a sign-out
  });
});

describe('ApiClient conditions (DIG-48)', () => {
  it('adds a condition with a JSON body', async () => {
    const f = fakeFetch(201, { id: 'c1', name: 'Asthma' });
    const api = new ApiClient('https://api.test', async () => 'tok', f.impl);
    await api.addCondition('p1', { name: 'Asthma', status: 'active' });
    expect(f.calls[0]?.url).toBe('https://api.test/patients/p1/conditions');
    expect(f.calls[0]?.init.method).toBe('POST');
    expect(JSON.parse(f.calls[0]?.init.body as string)).toEqual({ name: 'Asthma', status: 'active' });
    expect((f.calls[0]?.init.headers as Record<string, string>)['Content-Type']).toBe('application/json');
  });

  it('changes a condition status with PATCH', async () => {
    const f = fakeFetch(200, { id: 'c1', status: 'resolved' });
    const api = new ApiClient('https://api.test', async () => 'tok', f.impl);
    await api.updateCondition('p1', 'c1', { status: 'resolved' });
    expect(f.calls[0]?.url).toBe('https://api.test/patients/p1/conditions/c1');
    expect(f.calls[0]?.init.method).toBe('PATCH');
  });
});

describe('ApiClient sign (DIG-95)', () => {
  it('signs with POST and passes the 422 problems through', async () => {
    const f = fakeFetch(422, {
      code: 'sign_blocked',
      message: 'Visit cannot be signed yet',
      problems: [{ code: 'no_diagnosis' }],
    });
    const api = new ApiClient('https://api.test', async () => 'tok', f.impl);
    const err = (await api.signVisit('v1').catch((x: unknown) => x)) as ApiError;
    expect(f.calls[0]?.url).toBe('https://api.test/visits/v1/sign');
    expect(f.calls[0]?.init.method).toBe('POST');
    expect(err.code).toBe('sign_blocked');
    expect(err.details.problems).toEqual([{ code: 'no_diagnosis' }]);
  });
});

describe('report upload body (DIG-65)', () => {
  /** Like an expo-file-system File: Blob-like, with a name, a type and its bytes. */
  class FakeFile {
    readonly name = '1.jpg';
    readonly type = 'image/jpeg';
    async bytes(): Promise<Uint8Array> {
      return new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);
    }
  }

  it('sends the file objects themselves with their names, never React Native { uri } parts', async () => {
    const appended: [string, unknown, unknown][] = [];
    // Record what goes into the form (Expo's fetch turns Blob-like parts into the multipart body;
    // React Native-style { uri, name, type } parts made it fail before sending, 1 Dec 2026).
    class RecordingFormData {
      append(name: string, value: unknown, filename?: unknown) {
        appended.push([name, value, filename]);
      }
    }
    const nodeFormData = globalThis.FormData;
    globalThis.FormData = RecordingFormData as unknown as typeof FormData;
    try {
      const f = fakeFetch(201, { id: 'r1' });
      const api = new ApiClient('https://api.test', async () => 't', f.impl);
      const file = new FakeFile();
      await api.uploadReport('p1', {
        kind: 'lab_report',
        visitId: 'v1',
        clientUploadId: 'c1',
        files: [{ name: '1.jpg', data: file as unknown as Blob }],
      });
      expect(appended).toEqual([
        ['kind', 'lab_report', undefined],
        ['clientUploadId', 'c1', undefined],
        ['visitId', 'v1', undefined],
        ['files', file, '1.jpg'],
      ]);
      expect(f.calls[0]?.url).toBe('https://api.test/patients/p1/reports');
      expect(f.calls[0]?.init.body).toBeInstanceOf(RecordingFormData);
      // Multipart: fetch sets the content type with its boundary.
      expect((f.calls[0]?.init.headers as Record<string, string>)['Content-Type']).toBeUndefined();
    } finally {
      globalThis.FormData = nodeFormData;
    }
  });
});
