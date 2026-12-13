import type { UserProfile } from './clubLogic';

export const AUTH_PW_SUFFIX = '#NK-Bruchsal';
export const MIN_NEW_PASSWORD_LENGTH = 6;
export const DUPLICATE_LOGIN_NAME_MESSAGE =
  'Dieser Name ist schon vergeben, bitte melde dich mit deiner E-Mail-Adresse an.';

export function applyPasswordSuffix(rawPassword: string): string {
  return `${rawPassword}${AUTH_PW_SUFFIX}`;
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function isValidEmail(email: string): boolean {
  const normalized = normalizeEmail(email);
  if (!normalized || normalized.length > 254) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized);
}

export function normalizeLoginNameKey(name: string): string {
  return name.trim().toLowerCase();
}

export function validateLoginPassword(password: string): { valid: boolean; error?: string } {
  if (!password || password.trim().length === 0) {
    return {
      valid: false,
      error: 'Bitte gib dein Passwort ein. Eine Anmeldung ohne Passwort ist nicht möglich.',
    };
  }
  return { valid: true };
}

export function validateNewPassword(
  password: string,
  confirmPassword?: string
): { valid: boolean; error?: string } {
  if (!password || password.trim().length === 0) {
    return {
      valid: false,
      error: 'Bitte gib ein Passwort ein.',
    };
  }
  if (password.length < MIN_NEW_PASSWORD_LENGTH) {
    return {
      valid: false,
      error: `Das neue Passwort muss mindestens ${MIN_NEW_PASSWORD_LENGTH} Zeichen lang sein.`,
    };
  }
  if (confirmPassword !== undefined && password !== confirmPassword) {
    return {
      valid: false,
      error: 'Die beiden Passwörter stimmen nicht überein.',
    };
  }
  return { valid: true };
}

export interface PasswordResetUrlParams {
  mode: 'resetPassword';
  oobCode: string;
}

export function parsePasswordResetParams(search: string): PasswordResetUrlParams | null {
  if (!search) return null;
  const query = search.startsWith('?') ? search.slice(1) : search;
  const params = new URLSearchParams(query);
  const mode = params.get('mode');
  const oobCode = params.get('oobCode')?.trim() || '';
  if (mode === 'resetPassword' && oobCode.length > 0) {
    return { mode: 'resetPassword', oobCode };
  }
  return null;
}

/**
 * Removes any legacy plaintext password property from a UserProfile object
 * before it enters React client state or localStorage.
 */
export function sanitizeUserProfileForClient(
  user: UserProfile & { password?: unknown }
): UserProfile {
  if (!user || typeof user !== 'object') return user;
  const { password: _removed, ...rest } = user;
  return rest as UserProfile;
}

export function sanitizeUsersForClient(
  users: Array<UserProfile & { password?: unknown }>
): UserProfile[] {
  return users.map(sanitizeUserProfileForClient);
}

/**
 * Converts raw <svg>...</svg> markup safely into a data:image/svg+xml URI
 * so logos are always rendered via <img> without dangerouslySetInnerHTML.
 */
export function svgMarkupToDataUrl(svgMarkup: string): string {
  const trimmed = svgMarkup.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('data:image/')) {
    return trimmed;
  }
  const withXmlns = trimmed.includes('xmlns=')
    ? trimmed
    : trimmed.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(withXmlns)}`;
}

/**
 * Normalizes a club logo into a safe image source URL (https, http, /, data:image).
 * Raw SVG strings are converted to data:image/svg+xml; unsafe schemes are rejected.
 */
export function normalizeClubLogoSrc(logo?: string | null): string | null {
  if (!logo || typeof logo !== 'string') return null;
  const trimmed = logo.trim();
  if (!trimmed) return null;

  if (trimmed.startsWith('data:image/')) {
    return trimmed;
  }
  if (trimmed.startsWith('https://') || trimmed.startsWith('http://') || trimmed.startsWith('/')) {
    return trimmed;
  }
  if (/^<svg[\s>]/i.test(trimmed)) {
    return svgMarkupToDataUrl(trimmed);
  }
  return null;
}

export interface LegacyUserRecord {
  id: string;
  name?: string;
  email?: string;
  authUid?: string;
  password?: unknown;
}

export function extractFirebaseErrorCode(error: unknown): string {
  if (!error || typeof error !== 'object') return '';
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' ? code.toLowerCase() : '';
}

export function isCredentialMismatchErrorCode(code: string): boolean {
  const normalized = code.toLowerCase();
  return (
    normalized === 'auth/user-not-found' ||
    normalized === 'auth/invalid-credential' ||
    normalized === 'auth/wrong-password'
  );
}

/**
 * Signs in with password + AUTH_PW_SUFFIX first. If that fails due to invalid credentials
 * (e.g. password was set on Firebase's standard reset page without suffix), retries once with
 * the raw password without suffix and immediately updates the Firebase Auth password to include
 * AUTH_PW_SUFFIX so the account stays consistent.
 */
export async function authenticateWithSuffixFallback<TUser>(params: {
  email: string;
  rawPassword: string;
  signInWithPasswordFn: (email: string, password: string) => Promise<TUser>;
  updatePasswordFn: (user: TUser, newPassword: string) => Promise<void>;
}): Promise<{ user: TUser; upgradedFromRaw: boolean }> {
  const { email, rawPassword, signInWithPasswordFn, updatePasswordFn } = params;
  const suffixedPassword = applyPasswordSuffix(rawPassword);

  try {
    const user = await signInWithPasswordFn(email, suffixedPassword);
    return { user, upgradedFromRaw: false };
  } catch (suffixedErr) {
    const code = extractFirebaseErrorCode(suffixedErr);
    if (!isCredentialMismatchErrorCode(code)) {
      throw suffixedErr;
    }
  }

  const fallbackUser = await signInWithPasswordFn(email, rawPassword);
  await updatePasswordFn(fallbackUser, suffixedPassword);
  return { user: fallbackUser, upgradedFromRaw: true };
}

/**
 * Re-authenticates the signed-in user with password + AUTH_PW_SUFFIX first and, only on a
 * credential mismatch, once more with the raw password (accounts whose password was set on
 * Firebase's standard reset page). Used before security-sensitive actions such as account deletion.
 */
export async function reauthenticateWithSuffixFallback(params: {
  rawPassword: string;
  reauthenticateFn: (password: string) => Promise<void>;
}): Promise<void> {
  const { rawPassword, reauthenticateFn } = params;
  try {
    await reauthenticateFn(applyPasswordSuffix(rawPassword));
    return;
  } catch (suffixedErr) {
    const code = extractFirebaseErrorCode(suffixedErr);
    if (!isCredentialMismatchErrorCode(code)) {
      throw suffixedErr;
    }
  }
  await reauthenticateFn(rawPassword);
}

/** Text the member has to type to confirm deleting their own account. */
export const ACCOUNT_DELETE_CONFIRM_WORD = 'LÖSCHEN';

export function isAccountDeleteConfirmation(input: string): boolean {
  return input.trim().toLocaleUpperCase('de-DE') === ACCOUNT_DELETE_CONFIRM_WORD;
}

export function mapFirebaseAuthError(error: unknown): string {
  const code = extractFirebaseErrorCode(error);
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'E-Mail-Adresse oder Passwort ist falsch. Bitte überprüfe deine Eingaben.';
    case 'auth/invalid-email':
    case 'auth/invalid-new-email':
      return 'Bitte gib eine gültige E-Mail-Adresse ein.';
    case 'auth/user-disabled':
      return 'Dieses Benutzerkonto wurde deaktiviert. Bitte wende dich an das Präsidium.';
    case 'auth/too-many-requests':
      return 'Zu viele fehlgeschlagene Anmeldeversuche. Bitte warte kurz und versuche es erneut.';
    case 'auth/email-already-in-use':
      return 'Für diese E-Mail-Adresse existiert bereits ein Zugang. Bitte melde dich direkt mit deinem Passwort an.';
    case 'auth/weak-password':
      return `Das Passwort ist zu schwach (mindestens ${MIN_NEW_PASSWORD_LENGTH} Zeichen erforderlich).`;
    case 'auth/requires-recent-login':
      return 'Bitte melde dich erneut an, bevor du diese sicherheitsrelevante Änderung durchführst.';
    case 'auth/expired-action-code':
      return 'Der Link zum Zurücksetzen ist abgelaufen. Bitte fordere einen neuen Link an.';
    case 'auth/invalid-action-code':
      return 'Der Link zum Zurücksetzen ist ungültig oder wurde bereits verwendet.';
    case 'auth/network-request-failed':
      return 'Keine Verbindung zum Anmelde-Server. Bitte prüfe deine Internetverbindung.';
    default: {
      if (error instanceof Error && error.message) {
        return error.message;
      }
      return 'Bei der Anmeldung ist ein Fehler aufgetreten.';
    }
  }
}
