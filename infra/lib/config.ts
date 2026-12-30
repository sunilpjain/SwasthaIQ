export type EnvName = 'dev' | 'demo';

export interface EnvConfig {
  envName: EnvName;
  apiDomain: string;
  webDomain: string;
}

/** Route 53 hosted zone for swasthyaiq.in (DIG-20). Empty id = no DNS records or custom domains. */
export interface DnsConfig {
  zoneName: string;
  hostedZoneId: string;
}

export const PROJECT_TAG = { key: 'project', value: 'arihant-prototype' } as const;
export const REGION = 'ap-south-1';

/**
 * The fixed logins (DIG-32). Passwords are set out-of-band; see infra/README.md. `playreview` is
 * a sample doctor for Google Play's app review only (29 Nov): it sees its own synthetic patients,
 * never the clinic's, and the admin disables it when no review is running.
 */
export const FIXED_USERS = [
  { username: 'saiyam', group: 'doctor' },
  { username: 'samradnyee', group: 'doctor' },
  { username: 'admin', group: 'admin' },
  { username: 'playreview', group: 'doctor' },
  // DIG-117: the seven specialty doctors who join the prototype test.
  { username: 'stuti', group: 'doctor' }, // general medicine
  { username: 'ayesha', group: 'doctor' }, // paediatrics
  { username: 'rohan', group: 'doctor' }, // orthopaedics
  { username: 'ashit', group: 'doctor' }, // pain clinic
  { username: 'maithili', group: 'doctor' }, // gynaecology
  { username: 'omkar', group: 'doctor' }, // urology
  { username: 'varsha', group: 'doctor' }, // dermatology
  { username: 'shreesha', group: 'doctor' }, // dermatology (DIG-138)
  { username: 'mugdha', group: 'doctor' }, // gynaecology (DIG-139)
] as const;

export function prefix(env: EnvName): string {
  return `swasthyaiq-${env}`;
}
