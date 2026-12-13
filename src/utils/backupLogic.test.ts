import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  BACKUP_COLLECTIONS,
  BACKUP_COLLECTIONS_WITH_CHUNKS,
  BACKUP_COLLECTION_LABELS,
  BACKUP_EXCLUDED_COLLECTIONS,
  BACKUP_FORMAT,
  buildBackup,
  buildBackupFileName,
  formatBackupSize,
  serializeBackupDocument,
  serializeBackupValue,
  summarizeBackup,
} from './backupLogic';

test('serializeBackupValue converts timestamps, keeps nesting and drops top-level password', () => {
  const ts = { toDate: () => new Date('2026-12-12T10:00:00.000Z'), seconds: 1 };
  const out = serializeBackupValue(
    {
      name: 'Martin',
      password: 'never',
      createdAt: ts,
      nested: { password: 'kept-as-data', when: new Date('2026-01-02T03:04:05.000Z') },
      list: [1, 'a', { x: ts }],
      broken: Number.NaN,
      missing: undefined,
    },
    true
  ) as Record<string, unknown>;

  assert.equal('password' in out, false);
  assert.deepEqual(out.createdAt, { __type: 'timestamp', iso: '2026-12-12T10:00:00.000Z' });
  assert.deepEqual(out.nested, {
    password: 'kept-as-data',
    when: { __type: 'timestamp', iso: '2026-01-02T03:04:05.000Z' },
  });
  assert.deepEqual(out.list, [1, 'a', { x: { __type: 'timestamp', iso: '2026-12-12T10:00:00.000Z' } }]);
  assert.equal(out.broken, null);
  assert.equal(out.missing, null);
});

test('buildBackup counts documents and chunks, summarizeBackup adds them up', () => {
  const backup = buildBackup({
    createdAt: new Date('2026-12-12T21:45:00.000Z'),
    createdBy: { name: 'Martin', email: 'm@example.de' },
    includesFiles: true,
    collections: {
      users: [serializeBackupDocument('u1', { name: 'A' }), serializeBackupDocument('u2', { name: 'B' })],
      files: [
        serializeBackupDocument('f1', { fileName: 'x.pdf' }, [
          serializeBackupDocument('0', { data: 'AAA' }),
          serializeBackupDocument('1', { data: 'BBB' }),
        ]),
      ],
    },
    errors: [{ collection: 'system', message: 'denied' }],
  });

  assert.equal(backup.format, BACKUP_FORMAT);
  assert.equal(backup.version, 1);
  assert.equal(backup.createdAt, '2026-12-12T21:45:00.000Z');
  assert.deepEqual(backup.counts, { users: 2, files: 1 });
  assert.equal(backup.chunkCount, 2);
  assert.deepEqual(summarizeBackup(backup), {
    documentCount: 3,
    chunkCount: 2,
    collectionCount: 2,
    errorCount: 1,
  });
  assert.equal(serializeBackupDocument('x', { a: 1 }).chunks, undefined);
});

test('buildBackupFileName and formatBackupSize produce readable German output', () => {
  assert.equal(
    buildBackupFileName(new Date(2026, 11, 12, 9, 5)),
    'narrenkreis-datensicherung-2026-12-12-0905.json'
  );
  assert.equal(formatBackupSize(500), '1 KB');
  assert.equal(formatBackupSize(200 * 1024), '200 KB');
  assert.equal(formatBackupSize(5.25 * 1024 * 1024), '5,3 MB');
  assert.equal(formatBackupSize(-1), '0 KB');
});

test('backup covers every top-level collection and every chunk subcollection in firestore.rules', () => {
  const rulesText = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
  const topLevel = new Set<string>();
  const withChunks = new Set<string>();
  let current = '';
  for (const line of rulesText.split('\n')) {
    const m = line.match(/^ {4}match \/([A-Za-z]+)\/\{/);
    if (m) current = m[1];
    if (m) topLevel.add(m[1]);
    if (/^ {6}match \/chunks\/\{chunkId\}/.test(line)) withChunks.add(current);
  }
  for (const excluded of BACKUP_EXCLUDED_COLLECTIONS) {
    assert.ok(topLevel.delete(excluded), `excluded collection ${excluded} exists in rules`);
  }

  assert.deepEqual([...topLevel].sort(), [...BACKUP_COLLECTIONS].sort());
  assert.deepEqual([...withChunks].sort(), [...BACKUP_COLLECTIONS_WITH_CHUNKS].sort());
  for (const name of BACKUP_COLLECTIONS) {
    assert.ok(BACKUP_COLLECTION_LABELS[name], `label for ${name}`);
  }
});
