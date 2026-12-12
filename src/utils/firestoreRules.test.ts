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

test('firestore.rules enforces global default-deny and zero open reads/writes', () => {
  assert.match(rulesText, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;\s*\}/);
  assert.equal(/\ballow\s+(read|write|get|list|create|update|delete)\s*:\s*if\s+true\b/.test(rulesText), false);
});

test('loginNames allows single-doc get only and restricts list to Praesidium', () => {
  const block = extractMatchBlock(rulesText, 'match /loginNames/{nameKey}');
  assert.match(block, /allow get: if isLoginNameKey\(nameKey\);/);
  assert.match(block, /allow list: if isPraesidium\(\);/);
  assert.equal(/\ballow read\b/.test(block), false);
});

test('isMember and isPraesidium resolve via members/{request.auth.uid}.profileId -> users/{profileId}', () => {
  assert.match(rulesText, /exists\(\/databases\/\$\(database\)\/documents\/members\/\$\(request\.auth\.uid\)\)/);
  assert.match(rulesText, /get\(\/databases\/\$\(database\)\/documents\/members\/\$\(request\.auth\.uid\)\)\.data\.profileId/);
  assert.match(rulesText, /myProfile\(\)\.praesidiumRole in \[/);
});

test('users collection bans password field, restricts foreign edits to Praesidium, and locks roles/authUid on self-edit', () => {
  const block = extractMatchBlock(rulesText, 'match /users/{userId}');
  assert.match(block, /noPasswordField\(incoming\(\)\)/);
  assert.match(block, /isRoleUnchanged\('praesidiumRole'\)/);
  assert.match(block, /isRoleUnchanged\('vereinigungRole'\)/);
  assert.match(block, /incoming\(\)\.authUid == existing\(\)\.authUid/);
  assert.match(block, /allow delete: if isPraesidium\(\)/);
});

test('members/{authUid} creation verifies linked users profile has matching authUid', () => {
  const block = extractMatchBlock(rulesText, 'match /members/{authUid}');
  assert.match(block, /request\.auth\.uid == authUid/);
  assert.match(block, /get\(\/databases\/\$\(database\)\/documents\/users\/\$\(incoming\(\)\.profileId\)\)\.data\.authUid == request\.auth\.uid/);
});

test('clubs mutations require Praesidium and reads require isMember', () => {
  const block = extractMatchBlock(rulesText, 'match /clubs/{clubId}');
  assert.match(block, /allow read: if isMember\(\);/);
  assert.match(block, /allow create, update: if isPraesidium\(\)/);
  assert.match(block, /allow delete: if isPraesidium\(\)/);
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

test('vereinigungEntries and vereinigungSettings restrict read/write to Praesidium and Vereinigung roles and ban attachmentData', () => {
  const entriesBlock = extractMatchBlock(rulesText, 'match /vereinigungEntries/{entryId}');
  assert.match(entriesBlock, /allow read: if canAccessVereinigung\(\);/);
  assert.match(entriesBlock, /isValidVereinigungEntry\(incoming\(\)\)/);

  const validatorIdx = rulesText.indexOf('function isValidVereinigungEntry(data)');
  assert.notEqual(validatorIdx, -1);
  const validatorBlock = rulesText.slice(validatorIdx, rulesText.indexOf('function isValidVereinigungSettings'));
  assert.match(validatorBlock, /'fileId'/);
  assert.match(validatorBlock, /!\('attachmentData' in data\)/);
  assert.equal(/'attachmentData'/.test(validatorBlock.replace("!('attachmentData' in data)", '')), false);

  const settingsBlock = extractMatchBlock(rulesText, 'match /vereinigungSettings/{settingId}');
  assert.match(settingsBlock, /allow read: if canAccessVereinigung\(\);/);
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
