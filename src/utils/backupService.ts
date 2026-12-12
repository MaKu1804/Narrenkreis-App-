import { collection, doc, getDoc, getDocs, setDoc } from 'firebase/firestore';
import { db } from './firebase';
import {
  BACKUP_COLLECTIONS,
  BACKUP_COLLECTIONS_WITH_CHUNKS,
  BACKUP_COLLECTION_LABELS,
  BackupCollectionError,
  BackupDocument,
  NarrenkreisBackup,
  buildBackup,
  serializeBackupDocument,
} from './backupLogic';

export interface BackupInfo {
  lastBackupAt: string;
  lastBackupBy: string;
  documentCount: number;
  includesFiles: boolean;
}

const BACKUP_INFO_DOC_ID = 'backup';

function errorMessage(err: unknown): string {
  if (err instanceof Error && err.message) return err.message;
  return String(err);
}

/**
 * Reads every collection (and, if wanted, every file chunk) for a Präsidium backup.
 * A collection that cannot be read is listed in `errors` instead of aborting the whole backup.
 */
export async function createFullBackup(params: {
  createdBy: { name: string; email: string };
  includeFiles: boolean;
  onProgress?: (label: string) => void;
}): Promise<NarrenkreisBackup> {
  const collections: Record<string, BackupDocument[]> = {};
  const errors: BackupCollectionError[] = [];

  for (const name of BACKUP_COLLECTIONS) {
    params.onProgress?.(`Lese ${BACKUP_COLLECTION_LABELS[name]}…`);
    try {
      const snap = await getDocs(collection(db, name));
      const docs: BackupDocument[] = [];
      const withChunks = params.includeFiles && BACKUP_COLLECTIONS_WITH_CHUNKS.includes(name);

      for (const docSnap of snap.docs) {
        let chunks: BackupDocument[] | undefined;
        if (withChunks) {
          const chunkSnap = await getDocs(collection(db, name, docSnap.id, 'chunks'));
          chunks = chunkSnap.docs
            .map((c) => serializeBackupDocument(c.id, c.data() as Record<string, unknown>))
            .sort((a, b) => a.id.localeCompare(b.id, 'de', { numeric: true }));
        }
        docs.push(serializeBackupDocument(docSnap.id, docSnap.data() as Record<string, unknown>, chunks));
      }
      collections[name] = docs;
    } catch (err) {
      errors.push({ collection: name, message: errorMessage(err) });
    }
  }

  return buildBackup({
    createdAt: new Date(),
    createdBy: params.createdBy,
    includesFiles: params.includeFiles,
    collections,
    errors,
  });
}

/** Offers the backup as a JSON download and returns its size in bytes. */
export function downloadBackupFile(backup: NarrenkreisBackup, fileName: string): number {
  const json = JSON.stringify(backup);
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
  return blob.size;
}

export async function loadBackupInfo(): Promise<BackupInfo | null> {
  try {
    const snap = await getDoc(doc(db, 'system', BACKUP_INFO_DOC_ID));
    if (!snap.exists()) return null;
    const data = snap.data() as Partial<BackupInfo>;
    if (typeof data.lastBackupAt !== 'string') return null;
    return {
      lastBackupAt: data.lastBackupAt,
      lastBackupBy: typeof data.lastBackupBy === 'string' ? data.lastBackupBy : '',
      documentCount: typeof data.documentCount === 'number' ? data.documentCount : 0,
      includesFiles: data.includesFiles === true,
    };
  } catch (err) {
    console.warn('[Datensicherung] Letzte Sicherung konnte nicht gelesen werden:', err);
    return null;
  }
}

export async function saveBackupInfo(info: BackupInfo): Promise<void> {
  try {
    await setDoc(doc(db, 'system', BACKUP_INFO_DOC_ID), info);
  } catch (err) {
    console.warn('[Datensicherung] Zeitpunkt konnte nicht gespeichert werden:', err);
  }
}
