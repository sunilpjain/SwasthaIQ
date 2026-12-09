import type { AdminUserRow, OcrEngineSetting } from '@swasthyaiq/shared';

/** DIG-76: what the Controls page offers and says. */
export const OCR_CHOICES: Record<OcrEngineSetting, { label: string; hint: string }> = {
  both: { label: 'Both (Textract and Claude vision)', hint: 'a fixed rule picks the reading shown; default' },
  textract: { label: 'Textract only', hint: 'cheaper and faster; weaker on handwriting' },
  vision: { label: 'Claude vision only', hint: 'better on handwriting; slower' },
};

export interface LoginAction {
  id: 'turn-off' | 'turn-on' | 'sign-out';
  label: string;
  confirm: (name: string) => string;
  done: (name: string) => string;
}

const TURN_OFF: LoginAction = {
  id: 'turn-off',
  label: 'Turn off',
  confirm: (name) => `Turn off ${name}'s login and sign their phones out?`,
  done: (name) => `${name}'s login is off and their phones are signed out.`,
};
const TURN_ON: LoginAction = {
  id: 'turn-on',
  label: 'Turn on',
  confirm: (name) => `Turn ${name}'s login back on?`,
  done: (name) => `${name}'s login is on. They sign in again on the phone.`,
};
const SIGN_OUT: LoginAction = {
  id: 'sign-out',
  label: 'Sign out phones',
  confirm: (name) => `Sign ${name} out on every phone now?`,
  done: (name) => `${name} is signed out everywhere; the login stays on.`,
};

/** Doctor logins only: the API refuses these for the admin login. */
export function loginActions(u: Pick<AdminUserRow, 'role' | 'enabled'>): LoginAction[] {
  if (u.role !== 'doctor') return [];
  return u.enabled ? [SIGN_OUT, TURN_OFF] : [TURN_ON];
}
