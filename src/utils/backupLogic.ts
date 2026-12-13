// Pure helpers for the Präsidium data backup (Datensicherung).
// No Firebase imports here so everything can be unit-tested.

export const BACKUP_FORMAT = 'narrenkreis-datensicherung';
export const BACKUP_VERSION = 1;

/** Top-level Firestore collections included in a backup, in a readable order. */
export const BACKUP_COLLECTIONS = [
  'users',
  'members',
  'loginNames',
  'clubs',
  'forumPosts',
  'excursions',
  'protocols',
  'files',
  'vereinigungEntries',
  'vereinigungSettings',
  'ozmForumPosts',
  'wurfmaterialCatalogs',
  'tuevAppointments',
  'tuevSlotFiles',
  'ozmFiles',
  'system',
] as const;

/**
 * Collections deliberately left out: private messages can only be read by sender and
 * recipients (not by the Präsidium), and `test` only holds connection checks.
 */
export const BACKUP_EXCLUDED_COLLECTIONS = ['sentEmails', 'test'] as const;

export type BackupCollectionName = (typeof BACKUP_COLLECTIONS)[number];

/** Collections whose documents keep file content in a `chunks` subcollection. */
export const BACKUP_COLLECTIONS_WITH_CHUNKS: readonly BackupCollectionName[] = [
  'protocols',
  'files',
  'vereinigungEntries',
  'wurfmaterialCatalogs',
  'tuevSlotFiles',
  'ozmFiles',
];

export const BACKUP_COLLECTION_LABELS: Record<BackupCollectionName, string> = {
  users: 'Mitglieder',
  members: 'Konto-Zuordnungen',
  loginNames: 'Namens-Anmeldungen',
  clubs: 'Vereine',
  forumPosts: 'Forum',
  excursions: 'Ausflüge und Termine',
  protocols: 'Protokolle',
  files: 'Dateien',
  vereinigungEntries: 'Vereinigung Baden-Pfalz',
  vereinigungSettings: 'Vereinigung Einstellungen',
  ozmForumPosts: 'Oberzugmarschall Forum',
  wurfmaterialCatalogs: 'Wurfmaterial-Kataloge',
  tuevAppointments: 'TÜV-Termine',
  tuevSlotFiles: 'TÜV-Unterlagen',
  ozmFiles: 'Oberzugmarschall Dateien',
  system: 'System',
};

export interface BackupDocument {
  id: string;
  data: Record<string, unknown>;
  chunks?: BackupDocument[];
}

export interface BackupCollectionError {
  collection: string;
  message: string;
}

export interface NarrenkreisBackup {
  format: typeof BACKUP_FORMAT;
  version: typeof BACKUP_VERSION;
  createdAt: string;
  createdBy: { name: string; email: string };
  includesFiles: boolean;
  counts: Record<string, number>;
  chunkCount: number;
  errors: BackupCollectionError[];
  collections: Record<string, BackupDocument[]>;
}

export interface BackupSummary {
  documentCount: number;
  chunkCount: number;
  collectionCount: number;
  errorCount: number;
}

function isTimestampLike(value: object): value is { toDate: () => Date } {
  return typeof (value as { toDate?: unknown }).toDate === 'function';
}

/**
 * Turns Firestore document data into plain JSON. Firestore timestamps become
 * { __type: 'timestamp', iso } and a stray `password` field is never written.
 */
export function serializeBackupValue(value: unknown, isTopLevel = false): unknown {
  if (value === null || value === undefined) return value ?? null;
  if (Array.isArray(value)) {
    return value.map((item) => serializeBackupValue(item));
  }
  if (value instanceof Date) {
    return { __type: 'timestamp', iso: value.toISOString() };
  }
  if (typeof value === 'object') {
    if (isTimestampLike(value)) {
      return { __type: 'timestamp', iso: value.toDate().toISOString() };
    }
    const out: Record<string, unknown> = {};
    for (const [key, inner] of Object.entries(value as Record<string, unknown>)) {
      if (isTopLevel && key === 'password') continue;
      out[key] = serializeBackupValue(inner);
    }
    return out;
  }
  if (typeof value === 'number' && !Number.isFinite(value)) {
    return null;
  }
  return value;
}

export function serializeBackupDocument(
  id: string,
  data: Record<string, unknown>,
  chunks?: BackupDocument[]
): BackupDocument {
  const doc: BackupDocument = {
    id,
    data: serializeBackupValue(data, true) as Record<string, unknown>,
  };
  if (chunks && chunks.length > 0) {
    doc.chunks = chunks;
  }
  return doc;
}

export function buildBackup(params: {
  createdAt: Date;
  createdBy: { name: string; email: string };
  includesFiles: boolean;
  collections: Record<string, BackupDocument[]>;
  errors?: BackupCollectionError[];
}): NarrenkreisBackup {
  const counts: Record<string, number> = {};
  let chunkCount = 0;
  for (const [name, docs] of Object.entries(params.collections)) {
    counts[name] = docs.length;
    for (const d of docs) {
      chunkCount += d.chunks?.length ?? 0;
    }
  }
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    createdAt: params.createdAt.toISOString(),
    createdBy: params.createdBy,
    includesFiles: params.includesFiles,
    counts,
    chunkCount,
    errors: params.errors ?? [],
    collections: params.collections,
  };
}

export function summarizeBackup(backup: NarrenkreisBackup): BackupSummary {
  const documentCount = Object.values(backup.counts).reduce((sum, n) => sum + n, 0);
  return {
    documentCount,
    chunkCount: backup.chunkCount,
    collectionCount: Object.keys(backup.collections).length,
    errorCount: backup.errors.length,
  };
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/** e.g. narrenkreis-datensicherung-2026-12-12-2245.json (local time) */
export function buildBackupFileName(date: Date): string {
  const stamp = `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}-${pad2(
    date.getHours()
  )}${pad2(date.getMinutes())}`;
  return `${BACKUP_FORMAT}-${stamp}.json`;
}

export function formatBackupSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 KB';
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
}
