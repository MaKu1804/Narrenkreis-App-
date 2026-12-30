export const MAX_UPLOAD_FILE_BYTES = 10 * 1024 * 1024; // 10 MB
export const FILE_CHUNK_CHAR_LIMIT = 700_000; // <= 700 KB per chunk document

export type StoredFileParentCollection = 'protocols' | 'vereinigungEntries' | 'excursions';

export interface StoredFileMetadata {
  id: string;
  parentCollection: StoredFileParentCollection;
  parentId: string;
  fileName: string;
  fileType: string;
  fileSize: number;
  chunkCount: number;
  ownerUserId: string;
  createdAt: string;
  updatedAt?: string;
}

export interface FileChunkRecord {
  chunkIndex: number;
  data: string;
}

export interface FileMigrationPreview {
  protocolsTotal: number;
  protocolsNeedingMigration: number;
  protocolsAlreadyMigrated: number;
  vereinigungTotalWithAttachment: number;
  vereinigungNeedingMigration: number;
  vereinigungAlreadyMigrated: number;
  totalPending: number;
}

export interface FileMigrationResult {
  totalChecked: number;
  migratedProtocols: number;
  migratedVereinigung: number;
  skippedCount: number;
  errorCount: number;
  errors: Array<{
    collection: StoredFileParentCollection;
    id: string;
    title: string;
    reason: string;
  }>;
  previewAfter: FileMigrationPreview;
}

export function validateUploadFileSize(
  fileSizeBytes: number,
  maxBytes: number = MAX_UPLOAD_FILE_BYTES
): { valid: boolean; error?: string } {
  if (!Number.isFinite(fileSizeBytes) || fileSizeBytes < 0) {
    return { valid: false, error: 'Ungültige Dateigröße.' };
  }
  if (fileSizeBytes > maxBytes) {
    const sizeMb = (fileSizeBytes / (1024 * 1024)).toFixed(1).replace('.', ',');
    const maxMb = Math.round(maxBytes / (1024 * 1024));
    return {
      valid: false,
      error: `Die Datei ist mit ${sizeMb} MB zu groß. Es sind maximal ${maxMb} MB pro Datei erlaubt.`,
    };
  }
  return { valid: true };
}

export function splitPayloadIntoFileChunks(
  payload: string,
  chunkSize: number = FILE_CHUNK_CHAR_LIMIT
): string[] {
  if (!payload) return [];
  const safeLimit = Math.max(10_000, Math.min(FILE_CHUNK_CHAR_LIMIT, chunkSize));
  const chunks: string[] = [];
  for (let offset = 0; offset < payload.length; offset += safeLimit) {
    chunks.push(payload.slice(offset, offset + safeLimit));
  }
  return chunks;
}

export function assembleFileChunks(chunks: FileChunkRecord[]): string {
  if (!Array.isArray(chunks) || chunks.length === 0) return '';
  return [...chunks]
    .sort((a, b) => a.chunkIndex - b.chunkIndex)
    .map((chunk) => chunk.data || '')
    .join('');
}

export function buildDeterministicFileId(
  parentCollection: StoredFileParentCollection,
  parentId: string
): string {
  const safeParentId = parentId.replace(/[^a-zA-Z0-9_-]/g, '_');
  return `file_${parentCollection}_${safeParentId}`;
}

export function buildUniqueFileId(
  parentCollection: StoredFileParentCollection,
  parentId: string,
  suffix: string = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`
): string {
  const safeParentId = parentId.replace(/[^a-zA-Z0-9_-]/g, '_');
  return `file_${parentCollection}_${safeParentId}_${suffix}`;
}

export function doesProtocolNeedFileMigration(proto: {
  fileId?: string;
  fileData?: string;
  chunkCount?: number;
}): boolean {
  const hasInlineData = typeof proto.fileData === 'string' && proto.fileData.length > 0;
  const hasLegacyChunks = typeof proto.chunkCount === 'number' && proto.chunkCount > 0;
  return hasInlineData || hasLegacyChunks;
}

export function doesVereinigungEntryNeedFileMigration(entry: {
  fileId?: string;
  attachmentName?: string;
  attachmentData?: string;
  attachmentChunkCount?: number;
}): boolean {
  const hasInlineData =
    typeof entry.attachmentData === 'string' && entry.attachmentData.length > 0;
  const hasLegacyChunks =
    typeof entry.attachmentChunkCount === 'number' && entry.attachmentChunkCount > 0;
  return hasInlineData || hasLegacyChunks;
}

export function computeFileMigrationPreview(
  protocols: Array<{
    fileId?: string;
    fileData?: string;
    chunkCount?: number;
  }>,
  vereinigungEntries: Array<{
    fileId?: string;
    attachmentName?: string;
    attachmentData?: string;
    attachmentChunkCount?: number;
  }>
): FileMigrationPreview {
  let protocolsNeedingMigration = 0;
  let protocolsAlreadyMigrated = 0;

  for (const proto of protocols) {
    if (doesProtocolNeedFileMigration(proto)) {
      protocolsNeedingMigration += 1;
    } else if (proto.fileId) {
      protocolsAlreadyMigrated += 1;
    }
  }

  let vereinigungTotalWithAttachment = 0;
  let vereinigungNeedingMigration = 0;
  let vereinigungAlreadyMigrated = 0;

  for (const entry of vereinigungEntries) {
    const needs = doesVereinigungEntryNeedFileMigration(entry);
    const hasMigratedFile = Boolean(entry.fileId);
    if (needs || hasMigratedFile || Boolean(entry.attachmentName)) {
      vereinigungTotalWithAttachment += 1;
    }
    if (needs) {
      vereinigungNeedingMigration += 1;
    } else if (hasMigratedFile) {
      vereinigungAlreadyMigrated += 1;
    }
  }

  return {
    protocolsTotal: protocols.length,
    protocolsNeedingMigration,
    protocolsAlreadyMigrated,
    vereinigungTotalWithAttachment,
    vereinigungNeedingMigration,
    vereinigungAlreadyMigrated,
    totalPending: protocolsNeedingMigration + vereinigungNeedingMigration,
  };
}
