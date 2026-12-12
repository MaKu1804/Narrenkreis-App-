import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_UPLOAD_FILE_BYTES,
  FILE_CHUNK_CHAR_LIMIT,
  validateUploadFileSize,
  splitPayloadIntoFileChunks,
  assembleFileChunks,
  buildDeterministicFileId,
  doesProtocolNeedFileMigration,
  doesVereinigungEntryNeedFileMigration,
  computeFileMigrationPreview,
} from './fileStorageLogic';

describe('fileStorageLogic', () => {
  it('enforces a strict 10 MB upload file size limit', () => {
    assert.equal(MAX_UPLOAD_FILE_BYTES, 10 * 1024 * 1024);
    assert.equal(validateUploadFileSize(0).valid, true);
    assert.equal(validateUploadFileSize(2.5 * 1024 * 1024).valid, true);
    assert.equal(validateUploadFileSize(MAX_UPLOAD_FILE_BYTES).valid, true);

    const tooLarge = validateUploadFileSize(MAX_UPLOAD_FILE_BYTES + 1);
    assert.equal(tooLarge.valid, false);
    assert.match(tooLarge.error || '', /10 MB/);
  });

  it('splits payloads into chunks of at most 700 KB chars and reassembles them in order', () => {
    assert.equal(FILE_CHUNK_CHAR_LIMIT, 700_000);
    const payload = 'A'.repeat(700_000) + 'B'.repeat(700_000) + 'C'.repeat(12_345);
    const chunks = splitPayloadIntoFileChunks(payload);

    assert.equal(chunks.length, 3);
    assert.ok(chunks.every((c) => c.length <= FILE_CHUNK_CHAR_LIMIT));

    const shuffled = [
      { chunkIndex: 2, data: chunks[2] },
      { chunkIndex: 0, data: chunks[0] },
      { chunkIndex: 1, data: chunks[1] },
    ];
    assert.equal(assembleFileChunks(shuffled), payload);
  });

  it('builds deterministic migration file IDs and computes preview counts accurately', () => {
    assert.equal(
      buildDeterministicFileId('protocols', 'proto-123'),
      'file_protocols_proto-123'
    );

    assert.equal(
      doesProtocolNeedFileMigration({ fileData: 'data:application/pdf;base64,AAA' }),
      true
    );
    assert.equal(
      doesProtocolNeedFileMigration({ fileId: 'file_protocols_p1', chunkCount: 2 }),
      true
    );
    assert.equal(
      doesProtocolNeedFileMigration({ fileId: 'file_protocols_p1' }),
      false
    );

    assert.equal(
      doesVereinigungEntryNeedFileMigration({ attachmentData: 'data:text/plain;base64,QQ==' }),
      true
    );
    assert.equal(
      doesVereinigungEntryNeedFileMigration({ fileId: 'file_vereinigungEntries_v1', attachmentName: 'doc.pdf' }),
      false
    );

    const preview = computeFileMigrationPreview(
      [
        { fileData: 'data:application/pdf;base64,123' },
        { fileId: 'file_protocols_ok' },
        { fileData: '', chunkCount: 3 },
      ],
      [
        { attachmentName: 'rundschreiben.pdf', attachmentData: 'data:application/pdf;base64,xyz' },
        { attachmentName: 'info.pdf', fileId: 'file_vereinigungEntries_v2' },
        { attachmentName: undefined },
      ]
    );

    assert.equal(preview.protocolsTotal, 3);
    assert.equal(preview.protocolsNeedingMigration, 2);
    assert.equal(preview.protocolsAlreadyMigrated, 1);
    assert.equal(preview.vereinigungTotalWithAttachment, 2);
    assert.equal(preview.vereinigungNeedingMigration, 1);
    assert.equal(preview.vereinigungAlreadyMigrated, 1);
    assert.equal(preview.totalPending, 3);
  });
});
