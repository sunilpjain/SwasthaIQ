/**
 * Which backend the dashboard talks to, picked from the address it is served at:
 * dev.swasthyaiq.in → dev, swasthyaiq.in → demo, localhost → dev (or VITE_API_URL).
 * Client ids are public (they ship in the page); from the AdminWebClientId output of
 * SwasthyaIQ-<env>-Auth.
 */
export type AdminEnv = 'dev' | 'demo';

export interface AdminSettings {
  env: AdminEnv;
  apiBaseUrl: string;
  cognito: { region: string; clientId: string };
}

const ENVIRONMENTS: Record<AdminEnv, Omit<AdminSettings, 'env'>> = {
  dev: {
    apiBaseUrl: 'https://dev-api.swasthyaiq.in',
    cognito: { region: 'ap-south-1', clientId: '3bnvfr1n7lpbrmaug3c8897ru2' },
  },
  demo: {
    apiBaseUrl: 'https://api.swasthyaiq.in',
    // Set when SwasthyaIQ-demo-Auth is deployed; until then the demo dashboard cannot sign in.
    cognito: { region: 'ap-south-1', clientId: '' },
  },
};

export function resolveSettings(hostname: string, apiOverride?: string): AdminSettings {
  const env: AdminEnv = hostname === 'swasthyaiq.in' ? 'demo' : 'dev';
  const base = ENVIRONMENTS[env];
  const override = apiOverride?.trim().replace(/\/+$/, '');
  return { env, ...base, ...(override ? { apiBaseUrl: override } : {}) };
}
