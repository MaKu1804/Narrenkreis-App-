import {
  User as FirebaseUser,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut,
  updatePassword,
  sendPasswordResetEmail,
  confirmPasswordReset,
  verifyPasswordResetCode,
  sendEmailVerification,
  reauthenticateWithCredential,
  EmailAuthProvider,
} from 'firebase/auth';
import { auth, getMigrationAuth } from './firebase';
import { UserProfile } from './clubLogic';
import {
  applyPasswordSuffix,
  normalizeEmail,
  isValidEmail,
  validateLoginPassword,
  validateNewPassword,
  sanitizeUserProfileForClient,
  analyzeMigrationCandidates,
  MigrationPreviewSummary,
  extractFirebaseErrorCode,
  isCredentialMismatchErrorCode,
  authenticateWithSuffixFallback,
  mapFirebaseAuthError,
} from './authLogic';
import {
  dbGetAllRawUsersForAuth,
  dbGetAuthMappingSnapshot,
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
  isPermissionDeniedError,
} from './firebaseService';

export type ResolvedAuthProfileResult =
  | { status: 'authenticated'; profile: UserProfile }
  | { status: 'needs-email-verification'; email: string; profileId: string; name: string }
  | { status: 'missing' };

export type SignInResult =
  | { status: 'signed-in'; profile: UserProfile }
  | { status: 'needs-password-setup'; profileId: string; email: string; name: string }
  | { status: 'needs-email-verification'; profileId: string; email: string; name: string };

export interface BatchMigrationItemResult {
  id: string;
  name: string;
  email: string;
  status: 'migrated' | 'backfilled' | 'skipped' | 'error';
  reason?: string;
}

export interface BatchMigrationResult {
  migratedCount: number;
  backfilledCount: number;
  skippedCount: number;
  errorCount: number;
  items: BatchMigrationItemResult[];
  summaryAfter: MigrationPreviewSummary;
}

/**
 * Resolves a signed-in Firebase Auth user to their Narrenkreis UserProfile.
 * Uses members/{authUid} first, then falls back to users where authUid == uid,
 * ensures missing members / loginNames entries are automatically created,
 * and handles passwordless profiles after email verification.
 */
export async function resolveProfileForFirebaseUser(
  firebaseUser: FirebaseUser
): Promise<ResolvedAuthProfileResult> {
  // 1. Primary lookup via members/{authUid}
  const mappedProfileId = await dbGetMemberMapping(firebaseUser.uid);
  if (mappedProfileId) {
    const profile = await dbGetUserById(mappedProfileId);
    if (profile) {
      await dbEnsureMemberAndLoginMappings({
        authUid: firebaseUser.uid,
        profile,
        fallbackEmail: firebaseUser.email,
      });
      return { status: 'authenticated', profile };
    }
  }

  // 2. Fallback lookup via users where authUid == firebaseUser.uid
  const byAuthUid = await dbFindRawUserByAuthUid(firebaseUser.uid);
  if (byAuthUid) {
    await dbEnsureMemberAndLoginMappings({
      authUid: firebaseUser.uid,
      profile: byAuthUid,
      fallbackEmail: firebaseUser.email,
    });
    return { status: 'authenticated', profile: byAuthUid };
  }

  // 3. Fallback for unlinked passwordless profile claiming
  const fbEmail = normalizeEmail(firebaseUser.email || '');
  if (fbEmail) {
    const rawCandidate = await dbFindRawUserByEmail(fbEmail);
    if (rawCandidate && !rawCandidate.authUid) {
      const hasLegacyPw =
        typeof rawCandidate.password === 'string' && rawCandidate.password.trim().length > 0;
      if (!hasLegacyPw) {
        if (firebaseUser.emailVerified) {
          const linked = await dbLinkUserAuthAndCleanupLegacy({
            profileId: rawCandidate.id,
            authUid: firebaseUser.uid,
            email: fbEmail,
            name: rawCandidate.name,
          });
          if (linked) {
            return { status: 'authenticated', profile: linked };
          }
        } else {
          return {
            status: 'needs-email-verification',
            email: fbEmail,
            profileId: rawCandidate.id,
            name: rawCandidate.name || fbEmail,
          };
        }
      }
    }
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
      'Die Anmeldung über den Namen benötigt die erweiterten Firestore-Regeln (Schritt 2). Bitte melde dich aktuell mit deiner E-Mail-Adresse an.'
    );
  }
  if (!lookup.email) {
    throw new Error(
      'Kein Konto zu diesem Namen gefunden. Bitte melde dich mit deiner E-Mail-Adresse an.'
    );
  }
  return lookup.email;
}

async function completeSignInForFirebaseUser(
  firebaseUser: FirebaseUser,
  email: string
): Promise<SignInResult> {
  const resolved = await resolveProfileForFirebaseUser(firebaseUser);

  if (resolved.status === 'authenticated') {
    return { status: 'signed-in', profile: resolved.profile };
  }
  if (resolved.status === 'needs-email-verification') {
    return {
      status: 'needs-email-verification',
      profileId: resolved.profileId,
      email: resolved.email,
      name: resolved.name,
    };
  }

  // Account exists in Firebase Auth and password matched; link matching profile by email if needed
  const matchingRaw = await dbFindRawUserByEmail(email);
  if (matchingRaw && !matchingRaw.authUid) {
    const linked = await dbLinkUserAuthAndCleanupLegacy({
      profileId: matchingRaw.id,
      authUid: firebaseUser.uid,
      email,
      name: matchingRaw.name,
    });
    if (linked) {
      return { status: 'signed-in', profile: linked };
    }
  }

  throw new Error(
    'Für diesen Login wurde kein zugehöriges Mitgliederprofil gefunden. Bitte wende dich an das Präsidium.'
  );
}

/**
 * Authenticates via Firebase Auth (trying password + suffix first, then once without suffix
 * plus immediate updatePassword upgrade if successful) or executes transition rule 2 for legacy profiles.
 */
export async function signInWithNameOrEmail(
  identifier: string,
  rawPassword: string
): Promise<SignInResult> {
  const pwCheck = validateLoginPassword(rawPassword);
  if (!pwCheck.valid) {
    throw new Error(pwCheck.error);
  }

  const email = await resolveLoginEmail(identifier);
  const suffixedPassword = applyPasswordSuffix(rawPassword);

  try {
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
    return await completeSignInForFirebaseUser(user, email);
  } catch (signInErr) {
    const code = extractFirebaseErrorCode(signInErr);
    if (!isCredentialMismatchErrorCode(code)) {
      throw new Error(mapFirebaseAuthError(signInErr));
    }

    let legacy = null;
    try {
      legacy = await dbFindRawUserByEmail(email);
    } catch (lookupErr) {
      if (isPermissionDeniedError(lookupErr)) {
        throw new Error('E-Mail-Adresse oder Passwort ist falsch. Bitte überprüfe deine Eingaben.');
      }
      throw lookupErr;
    }

    if (!legacy) {
      throw new Error(mapFirebaseAuthError(signInErr));
    }

    if (legacy.authUid) {
      // Already linked to Firebase Auth -> submitted password was wrong
      throw new Error('E-Mail-Adresse oder Passwort ist falsch. Bitte überprüfe deine Eingaben.');
    }

    const storedLegacyPw = typeof legacy.password === 'string' ? legacy.password : '';
    if (storedLegacyPw.trim().length > 0) {
      // Rule 2a: Legacy password present -> verify exact non-empty match before creating Auth user
      if (storedLegacyPw !== rawPassword) {
        throw new Error('E-Mail-Adresse oder Passwort ist falsch. Bitte überprüfe deine Eingaben.');
      }

      try {
        const cred = await createUserWithEmailAndPassword(auth, email, suffixedPassword);
        const linkedProfile = await dbLinkUserAuthAndCleanupLegacy({
          profileId: legacy.id,
          authUid: cred.user.uid,
          email,
          name: legacy.name,
        });
        const fallbackProfile =
          linkedProfile || (await dbGetUserById(legacy.id));
        if (!fallbackProfile) {
          throw new Error('Mitgliederprofil konnte nach der Übernahme nicht geladen werden.');
        }
        return { status: 'signed-in', profile: fallbackProfile };
      } catch (createErr) {
        const createCode = extractFirebaseErrorCode(createErr);
        if (createCode === 'auth/email-already-in-use') {
          throw new Error('E-Mail-Adresse oder Passwort ist falsch. Bitte überprüfe deine Eingaben.');
        }
        throw new Error(mapFirebaseAuthError(createErr));
      }
    } else {
      // Rule 2b: Profile without password -> require new password & email verification
      return {
        status: 'needs-password-setup',
        profileId: legacy.id,
        email,
        name: legacy.name || email,
      };
    }
  }
}

/**
 * Transition rule 2b: Profile without stored password chooses a new >= 6-char password,
 * creates Firebase Auth user, sends verification mail, and awaits confirmation before linking.
 */
export async function claimPasswordlessProfile(params: {
  profileId: string;
  email: string;
  newPassword: string;
  confirmPassword: string;
}): Promise<{ email: string; profileId: string }> {
  const pwValidation = validateNewPassword(params.newPassword, params.confirmPassword);
  if (!pwValidation.valid) {
    throw new Error(pwValidation.error);
  }
  const email = normalizeEmail(params.email);
  const suffixed = applyPasswordSuffix(params.newPassword);

  try {
    const cred = await createUserWithEmailAndPassword(auth, email, suffixed);
    await sendEmailVerification(cred.user, {
      url: window.location.origin,
      handleCodeInApp: false,
    });
    return { email, profileId: params.profileId };
  } catch (err) {
    throw new Error(mapFirebaseAuthError(err));
  }
}

/**
 * Checks whether the currently signed-in user verified their email address;
 * ONLY once verified does it link authUid, members, and loginNames.
 */
export async function checkVerificationAndLinkProfile(
  profileId: string
): Promise<{ verified: boolean; profile?: UserProfile }> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Aktuell ist keine Sitzung aktiv. Bitte melde dich erneut an.');
  }
  await user.reload();
  if (!user.emailVerified) {
    return { verified: false };
  }

  const profile = await dbGetUserById(profileId);
  if (!profile) {
    throw new Error('Das zugehörige Mitgliederprofil wurde nicht gefunden.');
  }

  const linked = await dbLinkUserAuthAndCleanupLegacy({
    profileId: profile.id,
    authUid: user.uid,
    email: user.email || profile.email,
    name: profile.name,
  });

  return { verified: true, profile: linked || { ...profile, authUid: user.uid } };
}

export async function resendVerificationEmailForCurrentUser(): Promise<void> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Keine aktive Sitzung zum erneuten Versenden gefunden.');
  }
  await sendEmailVerification(user, {
    url: window.location.origin,
    handleCodeInApp: false,
  });
}

/**
 * Registers a brand new member via Firebase Authentication + Firestore profile.
 * Never persists any plaintext password and never overwrites an existing loginNames entry.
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

  try {
    const cred = await createUserWithEmailAndPassword(
      auth,
      normalizedEmail,
      applyPasswordSuffix(params.password)
    );
    const newUser: UserProfile = sanitizeUserProfileForClient({
      ...params.profile,
      id: `user-${Date.now()}`,
      email: normalizedEmail,
      authUid: cred.user.uid,
    });

    await dbSaveUser(newUser);
    await dbWriteMemberMapping(cred.user.uid, newUser.id);
    let loginNameConflict = false;
    if (newUser.name.trim()) {
      const writeResult = await dbWriteLoginName(newUser.name, normalizedEmail);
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

  try {
    const credential = EmailAuthProvider.credential(
      user.email,
      applyPasswordSuffix(params.currentPassword)
    );
    await reauthenticateWithCredential(user, credential);
    await updatePassword(user, applyPasswordSuffix(params.newPassword));
  } catch (err) {
    throw new Error(mapFirebaseAuthError(err));
  }
}

export async function signOutFirebaseUser(): Promise<void> {
  await signOut(auth);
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
    const writeResult = await dbWriteLoginName(nextName, nextEmail);
    return { loginNameConflict: writeResult.conflict };
  }
  return { loginNameConflict: false };
}

/**
 * Admin member creation using the secondary "migration" Firebase app instance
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

  const migrationAuth = getMigrationAuth();
  try {
    await signOut(migrationAuth).catch(() => {});
    const cred = await createUserWithEmailAndPassword(
      migrationAuth,
      normalizedEmail,
      applyPasswordSuffix(params.password)
    );
    const uid = cred.user.uid;
    await signOut(migrationAuth);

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
    throw new Error(mapFirebaseAuthError(err));
  } finally {
    await signOut(migrationAuth).catch(() => {});
  }
}

/**
 * Read-only Präsidium preview of member migration status including missing
 * members and loginNames mapping entries. Never returns any plaintext passwords.
 */
export async function getMigrationPreviewStats(): Promise<MigrationPreviewSummary> {
  const [rawRecords, mappingSnapshot] = await Promise.all([
    dbGetAllRawUsersForAuth(),
    dbGetAuthMappingSnapshot(),
  ]);
  return analyzeMigrationCandidates(rawRecords, mappingSnapshot);
}

/**
 * Präsidium batch migration:
 * 1) Backfills missing members/{authUid} and loginNames/{name} for existing authUid profiles
 * 2) Creates Firebase Auth accounts for eligible members with legacy password and unique valid email
 *    using the isolated "migration" Auth instance, signing out after each account.
 * Idempotent and safe to re-run.
 */
export async function runMemberBatchMigration(
  onProgress?: (current: number, total: number, memberName: string) => void
): Promise<BatchMigrationResult> {
  const [rawRecords, mappingSnapshot] = await Promise.all([
    dbGetAllRawUsersForAuth(),
    dbGetAuthMappingSnapshot(),
  ]);
  const initialSummary = analyzeMigrationCandidates(rawRecords, mappingSnapshot);
  const byId = new Map(rawRecords.map((r) => [r.id, r]));

  const items: BatchMigrationItemResult[] = [];
  let migratedCount = 0;
  let backfilledCount = 0;
  let skippedCount = 0;
  let errorCount = 0;

  const backfillTargets = initialSummary.missingMappingMembers;
  const migrationTargets = initialSummary.readyToMigrateIds;
  const totalWork = backfillTargets.length + migrationTargets.length;
  let stepIndex = 0;

  // Step A: Backfill missing members and loginNames entries for profiles that already have authUid
  for (const missing of backfillTargets) {
    stepIndex += 1;
    onProgress?.(stepIndex, totalWork, missing.name);

    try {
      const addedParts: string[] = [];
      if (missing.missingMemberMapping) {
        await dbWriteMemberMapping(missing.authUid, missing.id);
        addedParts.push('members');
      }
      if (missing.missingLoginNameMapping && missing.name && missing.email) {
        const res = await dbWriteLoginName(missing.name, missing.email);
        if (res.written) {
          addedParts.push('loginNames');
        }
      }
      if (addedParts.length > 0) {
        backfilledCount += 1;
        items.push({
          id: missing.id,
          name: missing.name,
          email: missing.email,
          status: 'backfilled',
          reason: `${addedParts.join(' & ')} nachgetragen`,
        });
      } else {
        skippedCount += 1;
        items.push({
          id: missing.id,
          name: missing.name,
          email: missing.email,
          status: 'skipped',
          reason: 'Name bereits einem anderen Konto zugeordnet',
        });
      }
    } catch (err) {
      errorCount += 1;
      items.push({
        id: missing.id,
        name: missing.name,
        email: missing.email,
        status: 'error',
        reason: mapFirebaseAuthError(err),
      });
    }
  }

  // Record non-migrated categories as skipped in the report without altering them
  for (const noPw of initialSummary.withoutPasswordMembers) {
    skippedCount += 1;
    items.push({
      id: noPw.id,
      name: noPw.name,
      email: noPw.email,
      status: 'skipped',
      reason: 'Kein altes Passwort hinterlegt (Mitglied wählt beim ersten Login ein neues Passwort)',
    });
  }

  for (const invalid of initialSummary.duplicateOrInvalidEmailMembers) {
    skippedCount += 1;
    items.push({
      id: invalid.id,
      name: invalid.name,
      email: invalid.email,
      status: 'skipped',
      reason:
        invalid.reason === 'duplicate-email'
          ? 'Doppelte E-Mail-Adresse (nicht automatisch übernommen)'
          : invalid.reason === 'invalid-email'
            ? 'Ungültige E-Mail-Adresse'
            : 'Keine E-Mail-Adresse vorhanden',
    });
  }

  // Step B: Create Auth accounts for members with legacy password and unique valid email
  const migrationAuth = getMigrationAuth();
  await signOut(migrationAuth).catch(() => {});

  for (const id of migrationTargets) {
    const rec = byId.get(id);
    if (!rec) continue;

    const displayName = (rec.name || '').trim() || id;
    const email = normalizeEmail(rec.email || '');
    const rawPw = typeof rec.password === 'string' ? rec.password : '';

    stepIndex += 1;
    onProgress?.(stepIndex, totalWork, displayName);

    if (rec.authUid || !rawPw.trim() || !isValidEmail(email)) {
      skippedCount += 1;
      items.push({
        id,
        name: displayName,
        email,
        status: 'skipped',
        reason: rec.authUid ? 'Bereits übernommen' : 'Voraussetzungen nicht erfüllt',
      });
      continue;
    }

    try {
      const cred = await createUserWithEmailAndPassword(
        migrationAuth,
        email,
        applyPasswordSuffix(rawPw)
      );
      const uid = cred.user.uid;
      await signOut(migrationAuth);

      await dbLinkUserAuthAndCleanupLegacy({
        profileId: id,
        authUid: uid,
        email,
        name: rec.name,
      });

      migratedCount += 1;
      items.push({
        id,
        name: displayName,
        email,
        status: 'migrated',
      });
    } catch (err) {
      const code = extractFirebaseErrorCode(err);
      if (code === 'auth/email-already-in-use') {
        skippedCount += 1;
        items.push({
          id,
          name: displayName,
          email,
          status: 'skipped',
          reason: 'Firebase-Konto für diese E-Mail existiert bereits (übersprungen)',
        });
      } else {
        errorCount += 1;
        items.push({
          id,
          name: displayName,
          email,
          status: 'error',
          reason: mapFirebaseAuthError(err),
        });
      }
    } finally {
      await signOut(migrationAuth).catch(() => {});
    }
  }

  const [updatedRawRecords, updatedMappings] = await Promise.all([
    dbGetAllRawUsersForAuth(),
    dbGetAuthMappingSnapshot(),
  ]);
  const summaryAfter = analyzeMigrationCandidates(updatedRawRecords, updatedMappings);

  return {
    migratedCount,
    backfilledCount,
    skippedCount,
    errorCount,
    items,
    summaryAfter,
  };
}
