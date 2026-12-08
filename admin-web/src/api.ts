import type { UserSummary } from '@swasthyaiq/shared';

/** A non-2xx answer from the API. `code` is the API's error code (e.g. "forbidden"). */
export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

type Fetch = typeof fetch;

/** GET/POST/PUT against the API with a bearer token. Never logs bodies. */
export async function apiRequest<T>(
  baseUrl: string,
  token: string,
  path: string,
  init: { method?: string; body?: unknown } = {},
  fetchImpl: Fetch = (...a) => fetch(...a),
): Promise<T> {
  let res: Response;
  try {
    res = await fetchImpl(`${baseUrl}${path}`, {
      method: init.method ?? 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        ...(init.body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
  } catch {
    throw new ApiError(0, 'network', 'No connection to the server. Try again');
  }
  const json = (await res.json().catch(() => null)) as { code?: string; message?: string } | null;
  if (!res.ok) {
    throw new ApiError(res.status, json?.code ?? 'error', json?.message ?? `Request failed (${res.status})`);
  }
  return json as T;
}

export const loadMe =
  (baseUrl: string, fetchImpl?: Fetch) =>
  (token: string): Promise<UserSummary> =>
    apiRequest<UserSummary>(baseUrl, token, '/me', {}, fetchImpl);
