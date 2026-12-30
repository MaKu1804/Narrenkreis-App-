import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
const rulesText = fs.readFileSync(rulesPath, 'utf8');

function extractMatchBlock(source: string, matchHeader: string): string {
  const startIdx = source.indexOf(matchHeader);
  assert.notEqual(startIdx, -1, `Expected block "${matchHeader}" in firestore.rules`);
  const braceStart = source.indexOf('{', startIdx + matchHeader.length);
  assert.notEqual(braceStart, -1, `Expected opening brace for "${matchHeader}"`);
  let depth = 0;
  for (let i = braceStart; i < source.length; i++) {
    if (source[i] === '{') depth++;
    else if (source[i] === '}') {
      depth--;
      if (depth === 0) {
        return source.slice(startIdx, i + 1);
      }
    }
  }
  throw new Error(`Unclosed block for "${matchHeader}"`);
}

test('firestore.rules enforces global default-deny and zero unapproved open reads/writes', () => {
  assert.match(rulesText, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;\s*\}/);
  const clubsBlock = extractMatchBlock(rulesText, 'match /clubs/{clubId}');
  const rulesWithoutClubsPublicRead = rulesText.replace(
    clubsBlock,
    clubsBlock.replace('allow read: if true;', 'allow read: if isMember();')
  );
  assert.equal(
    /\ballow\s+(read|write|get|list|create|update|delete)\s*:\s*if\s+true\b/.test(
      rulesWithoutClubsPublicRead
    ),
    false
  );
});

test('loginNames allows single-doc get only, prevents overwrite, and uses token email only', () => {
  const block = extractMatchBlock(rulesText, 'match /loginNames/{nameKey}');
  assert.match(block, /allow get: if isLoginNameKey\(nameKey\);/);
  assert.match(block, /allow list: if isPraesidium\(\);/);
  assert.match(block, /allow create:/);
  assert.match(block, /!exists\(\/databases\/\$\(database\)\/documents\/loginNames\/\$\(nameKey\)\)/);
  assert.match(block, /allow update:/);
  assert.match(block, /authTokenEmailMatches\(existing\(\)\.email\)/);
  assert.match(block, /authTokenEmailMatches\(incoming\(\)\.email\)/);
  assert.equal(/\ballow read\b/.test(block), false);
  assert.equal(/myProfile\(\)\.email/.test(rulesText), false);
});

test('isMember and isPraesidium resolve via members/{request.auth.uid}.profileId -> users/{profileId}', () => {
  assert.match(rulesText, /exists\(\/databases\/\$\(database\)\/documents\/members\/\$\(request\.auth\.uid\)\)/);
  assert.match(rulesText, /get\(\/databases\/\$\(database\)\/documents\/members\/\$\(request\.auth\.uid\)\)\.data\.profileId/);
  assert.match(rulesText, /myProfile\(\)\.praesidiumRole in \[/);
});

test('users collection bans password field, validates token email on create, and locks roles/flags/email/authUid on self-edit', () => {
  const block = extractMatchBlock(rulesText, 'match /users/{userId}');
  assert.match(block, /noPasswordField\(incoming\(\)\)/);
  assert.match(block, /authTokenEmailMatches\(incoming\(\)\.email\)/);
  assert.match(block, /incoming\(\)\.email\.lower\(\) == existing\(\)\.email\.lower\(\)/);
  assert.match(block, /isRoleUnchanged\('praesidiumRole'\)/);
  assert.match(block, /isRoleUnchanged\('vereinigungRole'\)/);
  assert.match(block, /isBoolFlagUnchanged\('isPraesident'\)/);
  assert.match(block, /isBoolFlagUnchanged\('isZugmarschall'\)/);
  assert.match(block, /incoming\(\)\.authUid == existing\(\)\.authUid/);
  assert.match(block, /allow delete: if isValidId\(userId\)\s*&& \(\s*isPraesidium\(\)\s*\|\|\s*\(\s*isSignedIn\(\)\s*&& 'authUid' in existing\(\)\s*&& existing\(\)\.authUid == request\.auth\.uid\s*\)\s*\);/);
});

test('members/{authUid} creation verifies linked users profile has matching authUid', () => {
  const block = extractMatchBlock(rulesText, 'match /members/{authUid}');
  assert.match(block, /request\.auth\.uid == authUid/);
  assert.match(block, /get\(\/databases\/\$\(database\)\/documents\/users\/\$\(incoming\(\)\.profileId\)\)\.data\.authUid == request\.auth\.uid/);
});

test('clubs allows public read for registration while mutations require Praesidium', () => {
  const block = extractMatchBlock(rulesText, 'match /clubs/{clubId}');
  assert.match(block, /allow read: if true;/);
  assert.match(block, /allow create, update: if isPraesidium\(\)/);
  assert.match(block, /allow delete: if isPraesidium\(\)/);
});

test('sentEmails are private: only sender and token email recipients may read or delete, nobody may update', () => {
  const block = extractMatchBlock(rulesText, 'match /sentEmails/{emailId}');
  assert.equal(/allow read:\s*if\s*isMember\(\)/.test(block), false);
  assert.match(block, /allow get:/);
  assert.match(block, /allow list:/);
  const listSection = block.slice(block.indexOf('allow list:'), block.indexOf('allow create:'));
  assert.equal(/is list/.test(listSection), false);
  assert.equal(/'recipientEmails' in existing\(\)/.test(listSection), false);
  assert.match(block, /existing\(\)\.senderUserId == myProfileId\(\)/);
  assert.match(block, /request\.auth\.token\.email in existing\(\)\.recipientEmails/);
  assert.equal(/isPraesidium\(\)/.test(block), false);
  assert.match(block, /allow update: if false;/);
  assert.equal(/myProfile\(\)\.email/.test(block), false);
});

test('forumPosts, ozmForumPosts, excursions, and protocols enforce author ownership and scoped member interactions', () => {
  const forumBlock = extractMatchBlock(rulesText, 'match /forumPosts/{postId}');
  assert.match(forumBlock, /incoming\(\)\.authorId == myProfileId\(\)/);
  assert.match(forumBlock, /isForumPostMemberInteraction\(\)/);

  const ozmForumBlock = extractMatchBlock(rulesText, 'match /ozmForumPosts/{postId}');
  assert.match(ozmForumBlock, /incoming\(\)\.authorId == myProfileId\(\)/);
  assert.match(ozmForumBlock, /isForumPostMemberInteraction\(\)/);

  const excursionBlock = extractMatchBlock(rulesText, 'match /excursions/{excursionId}');
  assert.match(excursionBlock, /incoming\(\)\.organizerId == myProfileId\(\)/);
  assert.match(excursionBlock, /affectedKeys\(\)\.hasOnly\(\['registrations'\]\)/);

  const protocolBlock = extractMatchBlock(rulesText, 'match /protocols/{protocolId}');
  assert.match(protocolBlock, /incoming\(\)\.uploadedByUserId == myProfileId\(\)/);
  assert.match(protocolBlock, /allow delete: if isValidId\(protocolId\)\s*&& \(isPraesidium\(\) \|\| \(isMember\(\) && existing\(\)\.uploadedByUserId == myProfileId\(\)\)\);/);
});

test('members read Vereinigung news and settings; other entries and all writes stay restricted; no attachmentData', () => {
  const entriesBlock = extractMatchBlock(rulesText, 'match /vereinigungEntries/{entryId}');
  assert.match(entriesBlock, /allow read: if canAccessVereinigung\(\) \|\| \(isMember\(\) && resource\.data\.type == 'news'\);/);
  assert.match(entriesBlock, /allow create: if canAccessVereinigung\(\)/);
  assert.match(entriesBlock, /isValidVereinigungEntry\(incoming\(\)\)/);

  const validatorIdx = rulesText.indexOf('function isValidVereinigungEntry(data)');
  assert.notEqual(validatorIdx, -1);
  const validatorBlock = rulesText.slice(validatorIdx, rulesText.indexOf('function isValidVereinigungSettings'));
  assert.match(validatorBlock, /'fileId'/);
  assert.match(validatorBlock, /!\('attachmentData' in data\)/);
  assert.equal(/'attachmentData'/.test(validatorBlock.replace("!('attachmentData' in data)", '')), false);

  const settingsBlock = extractMatchBlock(rulesText, 'match /vereinigungSettings/{settingId}');
  assert.match(settingsBlock, /allow read: if isMember\(\);/);
  assert.match(settingsBlock, /allow create, update: if canAccessVereinigung\(\)/);
  assert.match(settingsBlock, /isValidVereinigungSettings\(incoming\(\)\)/);
});

test('files and chunks mirror protocol read access for members and restrict mutations to parent editors', () => {
  const filesBlock = extractMatchBlock(rulesText, 'match /files/{fileId}');
  assert.match(filesBlock, /allow read: if isMember\(\);/);
  assert.match(filesBlock, /canManageStoredFileParent\(incoming\(\)\.parentCollection, incoming\(\)\.parentId\)/);
  assert.match(filesBlock, /canManageStoredFileParent\(existing\(\)\.parentCollection, existing\(\)\.parentId\)/);

  const chunksBlock = extractMatchBlock(filesBlock, 'match /chunks/{chunkId}');
  assert.match(chunksBlock, /allow read: if isMember\(\);/);
  assert.match(chunksBlock, /get\(\/databases\/\$\(database\)\/documents\/files\/\$\(fileId\)\)\.data\.parentCollection/);
});

test('system and test collections are restricted to Praesidium only', () => {
  const systemBlock = extractMatchBlock(rulesText, 'match /system/{systemId}');
  assert.match(systemBlock, /allow read: if isPraesidium\(\)/);
  assert.match(systemBlock, /allow create, update: if isPraesidium\(\)/);
  assert.match(systemBlock, /allow delete: if isPraesidium\(\)/);

  const testBlock = extractMatchBlock(rulesText, 'match /test/{testId}');
  assert.match(testBlock, /allow read: if isPraesidium\(\)/);
  assert.match(testBlock, /allow create, update: if isPraesidium\(\)/);
  assert.match(testBlock, /allow delete: if isPraesidium\(\)/);
});

test('members may delete only their own profile and members mapping (account deletion)', () => {
  const usersBlock = extractMatchBlock(rulesText, 'match /users/{userId}');
  const usersDelete = usersBlock.slice(usersBlock.indexOf('allow delete'));
  assert.match(usersDelete, /existing\(\)\.authUid == request\.auth\.uid/);
  assert.doesNotMatch(usersDelete, /isMember\(\)\s*\)/);

  const membersBlock = extractMatchBlock(rulesText, 'match /members/{authUid}');
  assert.match(
    membersBlock,
    /allow delete: if isValidId\(authUid\)\s*&& \(isPraesidium\(\) \|\| \(isSignedIn\(\) && request\.auth\.uid == authUid\)\);/
  );

  const loginNamesBlock = extractMatchBlock(rulesText, 'match /loginNames/{nameKey}');
  assert.match(loginNamesBlock, /allow delete: if isLoginNameKey\(nameKey\)\s*&& \(\s*isPraesidium\(\)\s*\|\| authTokenEmailMatches\(existing\(\)\.email\)\s*\|\| \('profileId' in existing\(\) && existing\(\)\.profileId == myProfileId\(\)\)\s*\);/);
});

test('profile e-mail may only change to the login e-mail confirmed by Firebase', () => {
  const block = extractMatchBlock(rulesText, 'match /users/{userId}');
  const update = block.slice(block.indexOf('allow update'), block.indexOf('allow delete'));
  // member branch: unchanged or equal to the auth token e-mail
  assert.match(
    update,
    /incoming\(\)\.email\.lower\(\) == existing\(\)\.email\.lower\(\)\s*\|\|\s*authTokenEmailMatches\(incoming\(\)\.email\)/
  );
  // Präsidium branch: cannot change the login e-mail of other members with an account
  assert.match(update, /isPraesidium\(\)[\s\S]*!\('authUid' in existing\(\)\)/);
  assert.match(update, /existing\(\)\.authUid == request\.auth\.uid && authTokenEmailMatches\(incoming\(\)\.email\)/);
});

test('loginNames entries can carry their owner profileId, and only the owner may move them', () => {
  assert.match(rulesText, /hasOnly\(\['email', 'profileId'\]\)/);
  assert.match(rulesText, /function isOwnLoginNameOwner\(data\)/);
  const block = extractMatchBlock(rulesText, 'match /loginNames/{nameKey}');
  assert.match(block, /authTokenEmailMatches\(incoming\(\)\.email\) && isOwnLoginNameOwner\(incoming\(\)\)/);
  assert.match(
    block,
    /existing\(\)\.profileId == myProfileId\(\)\s*&& 'profileId' in incoming\(\)\s*&& incoming\(\)\.profileId == myProfileId\(\)\s*&& authTokenEmailMatches\(incoming\(\)\.email\)/
  );
});

test('TÜV slot files are readable only by Praesidium, uploader and the booked club', () => {
  const block = extractMatchBlock(rulesText, 'match /tuevSlotFiles/{fileId}');
  assert.match(block, /allow read: if isMember\(\) && canReadTuevFile\(resource\.data\);/);
  const chunks = extractMatchBlock(block, 'match /chunks/{chunkId}');
  assert.match(chunks, /canReadTuevFile\(get\(/);
  assert.doesNotMatch(block, /allow read: if isMember\(\);/);
});

test('event attachments: stored files only for organizer or Praesidium, list is capped', () => {
  assert.match(rulesText, /parentCollection == 'excursions'/);
  assert.match(rulesText, /data\.attachments\.size\(\) <= 10/);
});

test('event attachments: file metadata accepts the excursions parent', () => {
  assert.match(rulesText, /data\.parentCollection in \['protocols', 'vereinigungEntries', 'excursions'\]/);
});
