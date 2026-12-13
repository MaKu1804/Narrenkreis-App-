import {
  User as FirebaseUser,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut,
  updatePassword,
  sendPasswordResetEmail,
  confirmPasswordReset,
  verifyPasswordResetCode,
  reauthenticateWithCredential,
  EmailAuthProvider,
  deleteUser,
  verifyBeforeUpdateEmail,
} from 'firebase/auth';
import { auth, getSecondaryAdminAuth } from './firebase';
import { UserProfile } from './clubLogic';
import {
  applyPasswordSuffix,
  normalizeEmail,
  isValidEmail,
  validateLoginPassword,
  validateNewPassword,
  sanitizeUserProfileForClient,
  extractFirebaseErrorCode,
  isCredentialMismatchErrorCode,
  authenticateWithSuffixFallback,
  reauthenticateWithSuffixFallback,
  isAccountDeleteConfirmation,
  ACCOUNT_DELETE_CONFIRM_WORD,
  mapFirebaseAuthError,
} from './authLogic';
import {
  dbEnsureMemberAndLoginMappings,
  dbFindRawUserByEmail,
  dbFindRawUserByAuthUid,
  dbGetUserById,
  dbGetMemberMapping,
  dbWriteMemberMapping,
  dbGetLoginNameEmail,
  dbWriteLoginName,
  dbDeleteLoginName,
  dbLinkUserAuthAndCleanupLegacy,
  dbSaveUser,
  dbDeleteOwnMemberData,
  isPermissionDeniedError,
} from './firebaseService';

export type ResolvedAuthProfileResult =
  | { status: 'authenticated'; profile: UserProfile }
  | { status: 'missing' };

export const MISSING_PROFILE_MESSAGE =
  'Zu diesem Anmeldekonto gibt es kein Mitgliedsprofil mehr. Du kannst dich unter „Registrieren“ mit derselben E-Mail-Adresse und deinem bisherigen Passwort neu anlegen.';

/**
 * The login e-mail (Firebase Auth) is the single source of truth. If the profile shows another
 * address – after a confirmed e-mail change or an old edit in the Präsidium – the profile is
 * updated to the login e-mail so name login, messages and password reset work again.
 */
async function syncProfileEmailWithLogin(
  profile: UserProfile,
  firebaseUser: FirebaseUser
): Promise<UserProfile> {
  const loginEmail = normalizeEmail(firebaseUser.email || '');
  if (!loginEmail || normalizeEmail(profile.email || '') === loginEmail) {
    return profile;
  }
  const updated: UserProfile = { ...profile, email: loginEmail };
  await dbSaveUser(updated);
  return updated;
}

/**
 * Resolves a signed-in Firebase Auth user to their Narrenkreis UserProfile.
 * Uses members/{authUid} first, then falls back to users where authUid == uid,
 * and re-creates missing members / loginNames entries on the way.
 */
export async function resolveProfileForFirebaseUser(
  firebaseUser: FirebaseUser
): Promise<ResolvedAuthProfileResult> {
  const mappedProfileId = await dbGetMemberMapping(firebaseUser.uid);
  if (mappedProfileId) {
    const storedProfile = await dbGetUserById(mappedProfileId);
    if (storedProfile) {
      const profile = await syncProfileEmailWithLogin(storedProfile, firebaseUser);
      await dbEnsureMemberAndLoginMappings({
        authUid: firebaseUser.uid,
        profile,
        fallbackEmail: firebaseUser.email,
      });
      return { status: 'authenticated', profile };
    }
  }

  const byAuthUid = await dbFindRawUserByAuthUid(firebaseUser.uid);
  if (byAuthUid) {
    const profile = await syncProfileEmailWithLogin(byAuthUid, firebaseUser);
    await dbEnsureMemberAndLoginMappings({
      authUid: firebaseUser.uid,
      profile,
      fallbackEmail: firebaseUser.email,
    });
    return { status: 'authenticated', profile };
  }

  return { status: 'missing' };
}

/**
 * Resolves either an email address directly or a member name strictly via
 * the single document loginNames/{lowercaseName}.
 */
export async function resolveLoginEmail(identifier: string): Promise<string> {
  const trimmed = identifier.trim();
  if (!trimmed) {
    throw new Error('Bitte gib deine E-Mail-Adresse oder deinen Namen ein.');
  }
  if (trimmed.includes('@')) {
    if (!isValidEmail(trimmed)) {
      throw new Error('Bitte gib eine gültige E-Mail-Adresse ein.');
    }
    return normalizeEmail(trimmed);
  }

  const lookup = await dbGetLoginNameEmail(trimmed);
  if (lookup.permissionDenied) {
    throw new Error(
      'Die Anmeldung mit dem Namen ist gerade nicht möglich. Bitte melde dich mit deiner E-Mail-Adresse an.'
    );
  }
  if (!lookup.email) {
    throw new Error(
      'Kein Konto zu diesem Namen gefunden. Bitte melde dich mit deiner E-Mail-Adresse an.'
    );
  }
  return lookup.email;
}

async function signInWithSuffix(email: string, rawPassword: string): Promise<FirebaseUser> {
  const { user } = await authenticateWithSuffixFallback({
    email,
    rawPassword,
    signInWithPasswordFn: async (targetEmail, passwordAttempt) => {
      const cred = await signInWithEmailAndPassword(auth, targetEmail, passwordAttempt);
      return cred.user;
    },
    updatePasswordFn: async (firebaseUser, unifiedPassword) => {
      await updatePassword(firebaseUser, unifiedPassword);
    },
  });
  return user;
}

/**
 * Authenticates via Firebase Auth (password + suffix first, then once without suffix
 * plus immediate updatePassword upgrade) and resolves the member profile.
 */
export async function signInWithNameOrEmail(
  identifier: string,
  rawPassword: string
): Promise<UserProfile> {
  const pwCheck = validateLoginPassword(rawPassword);
  if (!pwCheck.valid) {
    throw new Error(pwCheck.error);
  }

  const email = await resolveLoginEmail(identifier);

  let firebaseUser: FirebaseUser;
  try {
    firebaseUser = await signInWithSuffix(email, rawPassword);
  } catch (signInErr) {
    throw new Error(mapFirebaseAuthError(signInErr));
  }

  const resolved = await resolveProfileForFirebaseUser(firebaseUser);
  if (resolved.status === 'authenticated') {
    return resolved.profile;
  }

  await signOut(auth).catch(() => {});
  throw new Error(MISSING_PROFILE_MESSAGE);
}

/**
 * Registration hit "email already in use": the Firebase account may be left over from a
 * deleted profile. Sign in with the entered password; only if no profile exists for that
 * account, the caller may create a fresh profile for it.
 */
async function reclaimOrphanedAuthAccount(email: string, rawPassword: string): Promise<FirebaseUser> {
  let firebaseUser: FirebaseUser;
  try {
    firebaseUser = await signInWithSuffix(email, rawPassword);
  } catch (signInErr) {
    if (isCredentialMismatchErrorCode(extractFirebaseErrorCode(signInErr))) {
      throw new Error(
        'Für diese E-Mail-Adresse gibt es bereits ein Anmeldekonto. Wenn es deins ist, gib dein bisheriges Passwort ein oder setze es über „Passwort vergessen“ zurück und registriere dich danach erneut.'
      );
    }
    throw new Error(mapFirebaseAuthError(signInErr));
  }

  const resolved = await resolveProfileForFirebaseUser(firebaseUser);
  if (resolved.status === 'authenticated') {
    await signOut(auth).catch(() => {});
    throw new Error(
      'Für diese E-Mail-Adresse gibt es bereits ein Mitgliedsprofil. Bitte melde dich unter „Anmelden“ an.'
    );
  }
  return firebaseUser;
}

/**
 * Registers a new member via Firebase Authentication + Firestore profile.
 * Also lets former members whose profile was deleted re-register with their old account.
 * Never persists any plaintext password.
 */
export async function registerMemberWithAuth(params: {
  profile: Omit<UserProfile, 'id' | 'authUid'>;
  password: string;
}): Promise<{ user: UserProfile; loginNameConflict: boolean }> {
  const pwCheck = validateNewPassword(params.password);
  if (!pwCheck.valid) {
    throw new Error(pwCheck.error);
  }

  const normalizedEmail = normalizeEmail(params.profile.email);
  if (!isValidEmail(normalizedEmail)) {
    throw new Error('Bitte gib eine gültige E-Mail-Adresse ein.');
  }

  let firebaseUser: FirebaseUser;
  try {
    const cred = await createUserWithEmailAndPassword(
      auth,
      normalizedEmail,
      applyPasswordSuffix(params.password)
    );
    firebaseUser = cred.user;
  } catch (err) {
    if (extractFirebaseErrorCode(err) !== 'auth/email-already-in-use') {
      throw new Error(mapFirebaseAuthError(err));
    }
    firebaseUser = await reclaimOrphanedAuthAccount(normalizedEmail, params.password);
  }

  try {
    const newUser: UserProfile = sanitizeUserProfileForClient({
      ...params.profile,
      id: `user-${Date.now()}`,
      email: normalizeEmail(firebaseUser.email || normalizedEmail),
      authUid: firebaseUser.uid,
    });

    await dbSaveUser(newUser);
    await dbWriteMemberMapping(firebaseUser.uid, newUser.id);
    let loginNameConflict = false;
    if (newUser.name.trim()) {
      const writeResult = await dbWriteLoginName(newUser.name, newUser.email, newUser.id);
      loginNameConflict = writeResult.conflict;
    }

    return { user: newUser, loginNameConflict };
  } catch (err) {
    throw new Error(mapFirebaseAuthError(err));
  }
}

export async function requestPasswordReset(identifier: string): Promise<string> {
  const email = await resolveLoginEmail(identifier);
  try {
    await sendPasswordResetEmail(auth, email, {
      url: window.location.origin,
      handleCodeInApp: false,
    });
    return email;
  } catch (err) {
    throw new Error(mapFirebaseAuthError(err));
  }
}

export async function verifyResetCodeEmail(oobCode: string): Promise<string> {
  try {
    return await verifyPasswordResetCode(auth, oobCode);
  } catch (err) {
    throw new Error(mapFirebaseAuthError(err));
  }
}

export async function confirmPasswordResetWithSuffix(
  oobCode: string,
  newPassword: string,
  confirmPassword: string
): Promise<void> {
  const pwCheck = validateNewPassword(newPassword, confirmPassword);
  if (!pwCheck.valid) {
    throw new Error(pwCheck.error);
  }
  try {
    await confirmPasswordReset(auth, oobCode, applyPasswordSuffix(newPassword));
  } catch (err) {
    throw new Error(mapFirebaseAuthError(err));
  }
}

export async function changeCurrentUserPassword(params: {
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
}): Promise<void> {
  const currentCheck = validateLoginPassword(params.currentPassword);
  if (!currentCheck.valid) {
    throw new Error('Bitte gib dein aktuelles Passwort ein.');
  }
  const newCheck = validateNewPassword(params.newPassword, params.confirmPassword);
  if (!newCheck.valid) {
    throw new Error(newCheck.error);
  }

  const user = auth.currentUser;
  if (!user || !user.email) {
    throw new Error('Kein angemeldetes Firebase-Konto gefunden. Bitte melde dich erneut an.');
  }

  const userEmail = user.email;
  try {
    await reauthenticateWithSuffixFallback({
      rawPassword: params.currentPassword,
      reauthenticateFn: async (passwordAttempt) => {
        await reauthenticateWithCredential(
          user,
          EmailAuthProvider.credential(userEmail, passwordAttempt)
        );
      },
    });
    await updatePassword(user, applyPasswordSuffix(params.newPassword));
  } catch (err) {
    throw new Error(mapFirebaseAuthError(err));
  }
}

/**
 * Starts an e-mail change for the signed-in member. Firebase sends a confirmation link to the
 * new address; only after clicking it does the login e-mail change. The profile follows
 * automatically on the next sign-in (syncProfileEmailWithLogin).
 */
export async function requestOwnEmailChange(params: {
  newEmail: string;
  password: string;
}): Promise<string> {
  const newEmail = normalizeEmail(params.newEmail);
  if (!isValidEmail(newEmail)) {
    throw new Error('Bitte gib eine gültige E-Mail-Adresse ein.');
  }
  if (!params.password.trim()) {
    throw new Error('Bitte gib dein Passwort ein.');
  }
  const user = auth.currentUser;
  if (!user || !user.email) {
    throw new Error('Kein angemeldetes Konto gefunden. Bitte melde dich erneut an.');
  }
  if (newEmail === normalizeEmail(user.email)) {
    throw new Error('Das ist bereits deine Anmelde-E-Mail-Adresse.');
  }

  const currentEmail = user.email;
  try {
    await reauthenticateWithSuffixFallback({
      rawPassword: params.password,
      reauthenticateFn: async (passwordAttempt) => {
        await reauthenticateWithCredential(
          user,
          EmailAuthProvider.credential(currentEmail, passwordAttempt)
        );
      },
    });
    await verifyBeforeUpdateEmail(user, newEmail, {
      url: window.location.origin,
      handleCodeInApp: false,
    });
  } catch (err) {
    throw new Error(mapFirebaseAuthError(err));
  }
  return newEmail;
}

export async function signOutFirebaseUser(): Promise<void> {
  await signOut(auth);
}

/**
 * Deletes the signed-in member's own account: profile, members mapping, name login and the
 * Firebase Auth account. Requires the current password (re-authentication) and the typed
 * confirmation word. Präsidium office holders cannot delete themselves.
 */
export async function deleteOwnAccount(params: {
  profile: UserProfile;
  password: string;
  confirmation: string;
}): Promise<void> {
  const { profile, password, confirmation } = params;

  if (profile.praesidiumRole) {
    throw new Error(
      'Als Mitglied des Präsidiums kannst du dein Konto nicht selbst löschen. Lass dir zuerst das Amt von einem anderen Präsidiumsmitglied entziehen.'
    );
  }
  if (!isAccountDeleteConfirmation(confirmation)) {
    throw new Error(`Bitte gib zur Bestätigung „${ACCOUNT_DELETE_CONFIRM_WORD}“ ein.`);
  }
  const pwCheck = validateLoginPassword(password);
  if (!pwCheck.valid) {
    throw new Error('Bitte gib dein Passwort ein.');
  }

  const user = auth.currentUser;
  if (!user || !user.email) {
    throw new Error('Kein angemeldetes Konto gefunden. Bitte melde dich erneut an.');
  }
  if (profile.authUid && profile.authUid !== user.uid) {
    throw new Error('Das Profil gehört nicht zum angemeldeten Konto. Bitte melde dich erneut an.');
  }
  const userEmail = user.email;

  try {
    await reauthenticateWithSuffixFallback({
      rawPassword: password,
      reauthenticateFn: async (passwordAttempt) => {
        await reauthenticateWithCredential(
          user,
          EmailAuthProvider.credential(userEmail, passwordAttempt)
        );
      },
    });
  } catch (err) {
    throw new Error(mapFirebaseAuthError(err));
  }

  try {
    await dbDeleteOwnMemberData({
      profileId: profile.id,
      authUid: user.uid,
      name: profile.name,
      email: userEmail,
    });
  } catch (err) {
    if (isPermissionDeniedError(err)) {
      throw new Error(
        'Das Konto konnte nicht gelöscht werden, weil die Datenbank es nicht erlaubt hat. Bitte wende dich an das Präsidium.'
      );
    }
    throw new Error('Das Konto konnte nicht gelöscht werden. Bitte versuche es später erneut.');
  }

  try {
    await deleteUser(user);
  } catch (err) {
    // Profile data is already gone; the leftover login account can be reused for a new registration.
    console.error('[Auth] Anmeldekonto konnte nicht gelöscht werden:', err);
  }
}

export async function syncLoginNameAfterProfileUpdate(
  previousUser: UserProfile | undefined,
  updatedUser: UserProfile
): Promise<{ loginNameConflict: boolean }> {
  const prevName = previousUser?.name?.trim() || '';
  const nextName = updatedUser.name.trim();
  const prevEmail = normalizeEmail(previousUser?.email || updatedUser.email);
  const nextEmail = normalizeEmail(updatedUser.email);

  if (prevName && prevName.toLowerCase() !== nextName.toLowerCase()) {
    await dbDeleteLoginName(prevName, prevEmail);
  }
  if (nextName && nextEmail) {
    const writeResult = await dbWriteLoginName(nextName, nextEmail, updatedUser.id);
    return { loginNameConflict: writeResult.conflict };
  }
  return { loginNameConflict: false };
}

/**
 * Admin member creation using the secondary admin Firebase app instance
 * so the currently signed-in Präsidium admin stays logged in.
 */
export async function createMemberWithAuthFromAdmin(params: {
  profile: Omit<UserProfile, 'id' | 'authUid'>;
  password: string;
}): Promise<UserProfile> {
  const pwCheck = validateNewPassword(params.password);
  if (!pwCheck.valid) {
    throw new Error(pwCheck.error);
  }

  const normalizedEmail = normalizeEmail(params.profile.email);
  if (!isValidEmail(normalizedEmail)) {
    throw new Error('Bitte eine gültige E-Mail-Adresse eingeben.');
  }

  const existing = await dbFindRawUserByEmail(normalizedEmail);
  if (existing) {
    throw new Error('Diese E-Mail-Adresse ist bereits vergeben.');
  }

  const secondaryAuth = getSecondaryAdminAuth();
  try {
    await signOut(secondaryAuth).catch(() => {});
    const cred = await createUserWithEmailAndPassword(
      secondaryAuth,
      normalizedEmail,
      applyPasswordSuffix(params.password)
    );
    const uid = cred.user.uid;
    await signOut(secondaryAuth);

    const newUser: UserProfile = sanitizeUserProfileForClient({
      ...params.profile,
      id: `user-${Date.now()}`,
      email: normalizedEmail,
      authUid: uid,
    });

    await dbSaveUser(newUser);
    await dbLinkUserAuthAndCleanupLegacy({
      profileId: newUser.id,
      authUid: uid,
      email: normalizedEmail,
      name: newUser.name,
    });
    return newUser;
  } catch (err) {
    if (extractFirebaseErrorCode(err) === 'auth/email-already-in-use') {
      throw new Error(
        'Für diese E-Mail-Adresse gibt es noch ein Anmeldekonto (z. B. von einem gelöschten Mitglied). Die Person kann sich selbst unter „Registrieren“ mit derselben E-Mail-Adresse und ihrem bisherigen Passwort neu anlegen.'
      );
    }
    throw new Error(mapFirebaseAuthError(err));
  } finally {
    await signOut(secondaryAuth).catch(() => {});
  }
}
