import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AUTH_PW_SUFFIX,
  applyPasswordSuffix,
  validateLoginPassword,
  validateNewPassword,
  parsePasswordResetParams,
  sanitizeUserProfileForClient,
  sanitizeUsersForClient,
  svgMarkupToDataUrl,
  normalizeClubLogoSrc,
  authenticateWithSuffixFallback,
  reauthenticateWithSuffixFallback,
  isAccountDeleteConfirmation,
  ACCOUNT_DELETE_CONFIRM_WORD,
  mapFirebaseAuthError,
} from './authLogic';

test('applyPasswordSuffix appends fixed Narrenkreis suffix cleanly', () => {
  assert.equal(AUTH_PW_SUFFIX, '#NK-Bruchsal');
  assert.equal(applyPasswordSuffix('ab12'), 'ab12#NK-Bruchsal');
  assert.ok(applyPasswordSuffix('ab12').length >= 6);
  assert.equal(applyPasswordSuffix('geheim123'), 'geheim123#NK-Bruchsal');
});

test('validateLoginPassword rejects empty/whitespace and accepts legacy 4-char passwords', () => {
  assert.equal(validateLoginPassword('').valid, false);
  assert.equal(validateLoginPassword('   ').valid, false);
  assert.equal(validateLoginPassword('ab12').valid, true);
  assert.equal(validateLoginPassword('geheim123').valid, true);
});

test('validateNewPassword enforces >= 6 chars and matching confirmation', () => {
  assert.equal(validateNewPassword('').valid, false);
  assert.equal(validateNewPassword('12345').valid, false);
  assert.equal(validateNewPassword('123456').valid, true);
  assert.equal(validateNewPassword('123456', '1234567').valid, false);
  assert.equal(validateNewPassword('123456', '123456').valid, true);
});

test('parsePasswordResetParams extracts mode=resetPassword and oobCode only when valid', () => {
  assert.deepEqual(
    parsePasswordResetParams('?mode=resetPassword&oobCode=abc123XYZ&apiKey=test'),
    { mode: 'resetPassword', oobCode: 'abc123XYZ' }
  );
  assert.equal(parsePasswordResetParams('?mode=verifyEmail&oobCode=abc123'), null);
  assert.equal(parsePasswordResetParams('?mode=resetPassword&oobCode='), null);
  assert.equal(parsePasswordResetParams(''), null);
});

test('sanitizeUserProfileForClient & sanitizeUsersForClient strip password completely', () => {
  const dirty = {
    id: 'u1',
    name: 'Max Muster',
    email: 'max@example.de',
    clubId: 'c1',
    role: 'Vorstand',
    status: 'Aktiv',
    joinedDate: '2026-01-01',
    authUid: 'uid-1',
    password: 'secret-legacy-password',
  };

  const clean = sanitizeUserProfileForClient(dirty as never);
  assert.equal('password' in clean, false);
  assert.equal(clean.authUid, 'uid-1');
  assert.equal(clean.name, 'Max Muster');

  const list = sanitizeUsersForClient([dirty as never]);
  assert.equal(list.length, 1);
  assert.equal('password' in list[0], false);
});

test('svgMarkupToDataUrl and normalizeClubLogoSrc allow safe image URLs and convert SVGs cleanly', () => {
  const rawSvg = '<svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="40" fill="red" /></svg>';
  const encoded = svgMarkupToDataUrl(rawSvg);
  assert.ok(encoded.startsWith('data:image/svg+xml;charset=utf-8,'));
  assert.equal(normalizeClubLogoSrc(rawSvg), encoded);

  assert.equal(normalizeClubLogoSrc('https://example.com/logo.png'), 'https://example.com/logo.png');
  assert.equal(normalizeClubLogoSrc('/assets/logo.png'), '/assets/logo.png');
  assert.equal(normalizeClubLogoSrc('data:image/png;base64,AAA'), 'data:image/png;base64,AAA');

  // Block dangerous HTML/script payloads
  assert.equal(normalizeClubLogoSrc('<img src=x onerror=alert(1)>'), null);
  assert.equal(normalizeClubLogoSrc('javascript:alert(1)'), null);
  assert.equal(normalizeClubLogoSrc(''), null);
});

test('authenticateWithSuffixFallback tries suffixed first, falls back once to raw + updatePassword, and propagates errors', async () => {
  // 1. Suffixed succeeds directly
  const attempts1: string[] = [];
  let updated1 = '';
  const res1 = await authenticateWithSuffixFallback({
    email: 'a@b.de',
    rawPassword: 'newpw123',
    signInWithPasswordFn: async (_email, pw) => {
      attempts1.push(pw);
      return { uid: 'u1' };
    },
    updatePasswordFn: async (_user, nextPw) => {
      updated1 = nextPw;
    },
  });
  assert.deepEqual(attempts1, [`newpw123${AUTH_PW_SUFFIX}`]);
  assert.equal(updated1, '');
  assert.equal(res1.upgradedFromRaw, false);

  // 2. Suffixed fails with auth/invalid-credential, raw succeeds -> upgrades immediately via updatePassword
  const attempts2: string[] = [];
  let updated2 = '';
  const res2 = await authenticateWithSuffixFallback({
    email: 'a@b.de',
    rawPassword: 'newpw123',
    signInWithPasswordFn: async (_email, pw) => {
      attempts2.push(pw);
      if (pw === `newpw123${AUTH_PW_SUFFIX}`) {
        throw { code: 'auth/invalid-credential' };
      }
      return { uid: 'u2' };
    },
    updatePasswordFn: async (_user, nextPw) => {
      updated2 = nextPw;
    },
  });
  assert.deepEqual(attempts2, [`newpw123${AUTH_PW_SUFFIX}`, 'newpw123']);
  assert.equal(updated2, `newpw123${AUTH_PW_SUFFIX}`);
  assert.equal(res2.upgradedFromRaw, true);

  // 3. Rate limit error does NOT retry raw password
  const attempts3: string[] = [];
  await assert.rejects(
    () =>
      authenticateWithSuffixFallback({
        email: 'a@b.de',
        rawPassword: 'newpw123',
        signInWithPasswordFn: async (_email, pw) => {
          attempts3.push(pw);
          throw { code: 'auth/too-many-requests' };
        },
        updatePasswordFn: async () => {},
      }),
    (err: { code?: string }) => err.code === 'auth/too-many-requests'
  );
  assert.deepEqual(attempts3, [`newpw123${AUTH_PW_SUFFIX}`]);

  // 4. Both suffixed and raw fail -> throws without updatePassword
  let updateCalled4 = false;
  await assert.rejects(
    () =>
      authenticateWithSuffixFallback({
        email: 'a@b.de',
        rawPassword: 'wrong',
        signInWithPasswordFn: async () => {
          throw { code: 'auth/invalid-credential' };
        },
        updatePasswordFn: async () => {
          updateCalled4 = true;
        },
      }),
    (err: { code?: string }) => err.code === 'auth/invalid-credential'
  );
  assert.equal(updateCalled4, false);
});

test('mapFirebaseAuthError returns German error messages for Firebase Auth error codes', () => {
  assert.match(
    mapFirebaseAuthError({ code: 'auth/invalid-credential' }),
    /falsch/i
  );
  assert.match(
    mapFirebaseAuthError({ code: 'auth/email-already-in-use' }),
    /existiert bereits/i
  );
  assert.match(
    mapFirebaseAuthError({ code: 'auth/expired-action-code' }),
    /abgelaufen/i
  );
});

test('reauthenticateWithSuffixFallback tries suffixed first and falls back to raw only on credential mismatch', async () => {
  const attempts: string[] = [];
  await reauthenticateWithSuffixFallback({
    rawPassword: 'geheim1',
    reauthenticateFn: async (pw) => {
      attempts.push(pw);
    },
  });
  assert.deepEqual(attempts, [`geheim1${AUTH_PW_SUFFIX}`]);

  const attempts2: string[] = [];
  await reauthenticateWithSuffixFallback({
    rawPassword: 'geheim1',
    reauthenticateFn: async (pw) => {
      attempts2.push(pw);
      if (pw.endsWith(AUTH_PW_SUFFIX)) {
        throw Object.assign(new Error('bad'), { code: 'auth/invalid-credential' });
      }
    },
  });
  assert.deepEqual(attempts2, [`geheim1${AUTH_PW_SUFFIX}`, 'geheim1']);

  const attempts3: string[] = [];
  await assert.rejects(
    reauthenticateWithSuffixFallback({
      rawPassword: 'geheim1',
      reauthenticateFn: async (pw) => {
        attempts3.push(pw);
        throw Object.assign(new Error('offline'), { code: 'auth/network-request-failed' });
      },
    }),
    /offline/
  );
  assert.deepEqual(attempts3, [`geheim1${AUTH_PW_SUFFIX}`]);
});

test('isAccountDeleteConfirmation accepts the confirm word case-insensitively only', () => {
  assert.equal(ACCOUNT_DELETE_CONFIRM_WORD, 'LÖSCHEN');
  assert.equal(isAccountDeleteConfirmation('LÖSCHEN'), true);
  assert.equal(isAccountDeleteConfirmation('  löschen '), true);
  assert.equal(isAccountDeleteConfirmation('loeschen'), false);
  assert.equal(isAccountDeleteConfirmation(''), false);
  assert.equal(isAccountDeleteConfirmation('ja'), false);
});
