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

export interface MigrationShortPasswordMember {
  id: string;
  name: string;
}

export interface MigrationInvalidOrDuplicateMember {
  id: string;
  name: string;
  email: string;
  reason: 'missing-email' | 'invalid-email' | 'duplicate-email';
}

export interface MigrationNoPasswordMember {
  id: string;
  name: string;
  email: string;
}

export interface ExistingAuthMappingSnapshot {
  membersByUid?: Map<string, string>;
  loginNamesByKey?: Map<string, string>;
}

export interface MigrationMissingMappingMember {
  id: string;
  name: string;
  email: string;
  authUid: string;
  missingMemberMapping: boolean;
  missingLoginNameMapping: boolean;
}

export interface MigrationPreviewSummary {
  totalMembers: number;
  alreadyMigratedCount: number;
  withPasswordCount: number;
  shortPasswordCount: number;
  shortPasswordMembers: MigrationShortPasswordMember[];
  withoutPasswordCount: number;
  withoutPasswordMembers: MigrationNoPasswordMember[];
  duplicateOrInvalidEmailCount: number;
  duplicateOrInvalidEmailMembers: MigrationInvalidOrDuplicateMember[];
  missingMappingsCount: number;
  missingMappingMembers: MigrationMissingMappingMember[];
  readyToMigrateIds: string[];
}

/**
 * Analyzes Firestore user records for the Präsidium migration preview.
 * Strictly NEVER includes or returns any plaintext password values.
 */
export function analyzeMigrationCandidates(
  records: LegacyUserRecord[],
  mappingSnapshot?: ExistingAuthMappingSnapshot
): MigrationPreviewSummary {
  const emailCounts = new Map<string, number>();
  for (const rec of records) {
    const emailNorm = normalizeEmail(rec.email || '');
    if (emailNorm && isValidEmail(emailNorm)) {
      emailCounts.set(emailNorm, (emailCounts.get(emailNorm) || 0) + 1);
    }
  }

  let alreadyMigratedCount = 0;
  let withPasswordCount = 0;
  const shortPasswordMembers: MigrationShortPasswordMember[] = [];
  const withoutPasswordMembers: MigrationNoPasswordMember[] = [];
  const duplicateOrInvalidEmailMembers: MigrationInvalidOrDuplicateMember[] = [];
  const missingMappingMembers: MigrationMissingMappingMember[] = [];
  const readyToMigrateIds: string[] = [];

  for (const rec of records) {
    const displayName = (rec.name || '').trim() || rec.id;
    const rawEmail = (rec.email || '').trim();
    const emailNorm = normalizeEmail(rawEmail);
    const uid = typeof rec.authUid === 'string' ? rec.authUid.trim() : '';
    const hasAuthUid = uid.length > 0;
    const rawPw = typeof rec.password === 'string' ? rec.password : '';
    const hasLegacyPassword = rawPw.trim().length > 0;

    if (hasAuthUid) {
      alreadyMigratedCount += 1;
      if (mappingSnapshot) {
        const mappedProfileId = mappingSnapshot.membersByUid?.get(uid);
        const missingMemberMapping = mappedProfileId !== rec.id;

        const nameKey = normalizeLoginNameKey(rec.name || '');
        const mappedLoginEmail = nameKey ? mappingSnapshot.loginNamesByKey?.get(nameKey) : undefined;
        const missingLoginNameMapping =
          Boolean(nameKey && isValidEmail(emailNorm)) &&
          mappedLoginEmail !== emailNorm;

        if (missingMemberMapping || missingLoginNameMapping) {
          missingMappingMembers.push({
            id: rec.id,
            name: displayName,
            email: emailNorm || rawEmail,
            authUid: uid,
            missingMemberMapping,
            missingLoginNameMapping,
          });
        }
      }
      continue;
    }

    if (hasLegacyPassword) {
      withPasswordCount += 1;
      if (rawPw.length < MIN_NEW_PASSWORD_LENGTH) {
        shortPasswordMembers.push({ id: rec.id, name: displayName });
      }
    } else {
      withoutPasswordMembers.push({
        id: rec.id,
        name: displayName,
        email: rawEmail,
      });
    }

    if (!emailNorm) {
      duplicateOrInvalidEmailMembers.push({
        id: rec.id,
        name: displayName,
        email: rawEmail,
        reason: 'missing-email',
      });
      continue;
    }

    if (!isValidEmail(emailNorm)) {
      duplicateOrInvalidEmailMembers.push({
        id: rec.id,
        name: displayName,
        email: rawEmail,
        reason: 'invalid-email',
      });
      continue;
    }

    if ((emailCounts.get(emailNorm) || 0) > 1) {
      duplicateOrInvalidEmailMembers.push({
        id: rec.id,
        name: displayName,
        email: rawEmail,
        reason: 'duplicate-email',
      });
      continue;
    }

    if (hasLegacyPassword) {
      readyToMigrateIds.push(rec.id);
    }
  }

  return {
    totalMembers: records.length,
    alreadyMigratedCount,
    withPasswordCount,
    shortPasswordCount: shortPasswordMembers.length,
    shortPasswordMembers,
    withoutPasswordCount: withoutPasswordMembers.length,
    withoutPasswordMembers,
    duplicateOrInvalidEmailCount: duplicateOrInvalidEmailMembers.length,
    duplicateOrInvalidEmailMembers,
    missingMappingsCount: missingMappingMembers.length,
    missingMappingMembers,
    readyToMigrateIds,
  };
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

export function mapFirebaseAuthError(error: unknown): string {
  const code = extractFirebaseErrorCode(error);
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'E-Mail-Adresse oder Passwort ist falsch. Bitte überprüfe deine Eingaben.';
    case 'auth/invalid-email':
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
