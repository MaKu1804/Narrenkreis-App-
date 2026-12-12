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
  analyzeMigrationCandidates,
  authenticateWithSuffixFallback,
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

test('analyzeMigrationCandidates summarizes categories accurately without leaking passwords', () => {
  const preview = analyzeMigrationCandidates([
    { id: 'u1', name: 'Bereits Übernommen', email: 'u1@test.de', authUid: 'uid-1' },
    { id: 'u2', name: 'Kurzpasswort Mitglied', email: 'u2@test.de', password: 'ab12' },
    { id: 'u3', name: 'Langes Passwort', email: 'u3@test.de', password: 'geheim123' },
    { id: 'u4', name: 'Ohne Passwort', email: 'u4@test.de', password: '' },
    { id: 'u5', name: 'Doppel Mail A', email: 'dup@test.de', password: 'pw1234' },
    { id: 'u6', name: 'Doppel Mail B', email: 'DUP@test.de', password: 'pw5678' },
    { id: 'u7', name: 'Ungültige Mail', email: 'keine-mail', password: 'pw9999' },
  ]);

  assert.equal(preview.totalMembers, 7);
  assert.equal(preview.alreadyMigratedCount, 1);
  assert.equal(preview.withPasswordCount, 5);
  assert.equal(preview.shortPasswordCount, 1);
  assert.deepEqual(preview.shortPasswordMembers, [{ id: 'u2', name: 'Kurzpasswort Mitglied' }]);
  assert.equal(preview.withoutPasswordCount, 1);
  assert.equal(preview.duplicateOrInvalidEmailCount, 3);
  assert.deepEqual(preview.readyToMigrateIds, ['u2', 'u3']);

  // Verify zero plaintext passwords leak into the preview object
  const serialized = JSON.stringify(preview);
  assert.equal(serialized.includes('ab12'), false);
  assert.equal(serialized.includes('geheim123'), false);
  assert.equal(serialized.includes('pw1234'), false);
  assert.equal(serialized.includes('pw5678'), false);
  assert.equal(serialized.includes('pw9999'), false);
});

test('analyzeMigrationCandidates detects missing members and loginNames entries for existing authUid profiles', () => {
  const preview = analyzeMigrationCandidates(
    [
      { id: 'u-ok', name: 'Vollständig Da', email: 'ok@test.de', authUid: 'uid-ok' },
      { id: 'u-no-member', name: 'Fehlend Member', email: 'nom@test.de', authUid: 'uid-no-m' },
      { id: 'u-no-login', name: 'Fehlend Name', email: 'nol@test.de', authUid: 'uid-no-l' },
      { id: 'u-both', name: 'Beides Fehlt', email: 'both@test.de', authUid: 'uid-both' },
      { id: 'u-stale', name: 'Veraltete Mail', email: 'new@test.de', authUid: 'uid-stale' },
      { id: 'u-legacy', name: 'Noch Alt', email: 'alt@test.de', password: 'pw1234' },
    ],
    {
      membersByUid: new Map([
        ['uid-ok', 'u-ok'],
        ['uid-no-l', 'u-no-login'],
        ['uid-stale', 'u-stale'],
      ]),
      loginNamesByKey: new Map([
        ['vollständig da', 'ok@test.de'],
        ['fehlend member', 'nom@test.de'],
        ['veraltete mail', 'old@test.de'],
      ]),
    }
  );

  assert.equal(preview.alreadyMigratedCount, 5);
  assert.equal(preview.missingMappingsCount, 4);
  assert.deepEqual(preview.missingMappingMembers, [
    {
      id: 'u-no-member',
      name: 'Fehlend Member',
      email: 'nom@test.de',
      authUid: 'uid-no-m',
      missingMemberMapping: true,
      missingLoginNameMapping: false,
    },
    {
      id: 'u-no-login',
      name: 'Fehlend Name',
      email: 'nol@test.de',
      authUid: 'uid-no-l',
      missingMemberMapping: false,
      missingLoginNameMapping: true,
    },
    {
      id: 'u-both',
      name: 'Beides Fehlt',
      email: 'both@test.de',
      authUid: 'uid-both',
      missingMemberMapping: true,
      missingLoginNameMapping: true,
    },
    {
      id: 'u-stale',
      name: 'Veraltete Mail',
      email: 'new@test.de',
      authUid: 'uid-stale',
      missingMemberMapping: false,
      missingLoginNameMapping: true,
    },
  ]);
  assert.deepEqual(preview.readyToMigrateIds, ['u-legacy']);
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

