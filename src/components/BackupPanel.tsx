import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle, DatabaseBackup, Download } from 'lucide-react';
import { UserProfile } from '../utils/clubLogic';
import {
  BACKUP_COLLECTION_LABELS,
  BackupCollectionName,
  buildBackupFileName,
  formatBackupSize,
  summarizeBackup,
} from '../utils/backupLogic';
import {
  BackupInfo,
  createFullBackup,
  downloadBackupFile,
  loadBackupInfo,
  saveBackupInfo,
} from '../utils/backupService';

interface BackupPanelProps {
  currentUser: UserProfile;
}

interface BackupResult {
  documentCount: number;
  chunkCount: number;
  sizeLabel: string;
  fileName: string;
  errors: { label: string; message: string }[];
}

function formatGermanDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('de-DE', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const BackupPanel: React.FC<BackupPanelProps> = ({ currentUser }) => {
  const [includeFiles, setIncludeFiles] = useState(true);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<BackupResult | null>(null);
  const [lastInfo, setLastInfo] = useState<BackupInfo | null>(null);

  useEffect(() => {
    let active = true;
    void loadBackupInfo().then((info) => {
      if (active) setLastInfo(info);
    });
    return () => {
      active = false;
    };
  }, []);

  const handleCreateBackup = async () => {
    setRunning(true);
    setError(null);
    setResult(null);
    setProgress('Starte Datensicherung…');
    try {
      const backup = await createFullBackup({
        createdBy: { name: currentUser.name, email: currentUser.email },
        includeFiles,
        onProgress: setProgress,
      });
      const summary = summarizeBackup(backup);
      if (summary.documentCount === 0) {
        throw new Error('Es konnten keine Daten gelesen werden. Bitte prüfe deine Internetverbindung.');
      }

      setProgress('Erstelle Datei…');
      const fileName = buildBackupFileName(new Date(backup.createdAt));
      const size = downloadBackupFile(backup, fileName);

      const info: BackupInfo = {
        lastBackupAt: backup.createdAt,
        lastBackupBy: currentUser.name,
        documentCount: summary.documentCount,
        includesFiles: backup.includesFiles,
      };
      await saveBackupInfo(info);
      setLastInfo(info);

      setResult({
        documentCount: summary.documentCount,
        chunkCount: summary.chunkCount,
        sizeLabel: formatBackupSize(size),
        fileName,
        errors: backup.errors.map((e) => ({
          label: BACKUP_COLLECTION_LABELS[e.collection as BackupCollectionName] || e.collection,
          message: e.message,
        })),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Die Datensicherung ist fehlgeschlagen.');
    } finally {
      setRunning(false);
      setProgress(null);
    }
  };

  return (
    <div className="bg-white rounded-2xl border border-emerald-200 p-5 shadow-xs space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 border-b border-slate-100 pb-3.5">
        <div className="min-w-0">
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <DatabaseBackup className="w-4 h-4 text-emerald-700" />
            <span>Datensicherung</span>
          </h3>
          <p className="text-xs text-slate-500 mt-1 leading-relaxed">
            Lädt alle Daten der App als eine Datei auf dieses Gerät: Mitglieder, Vereine, Forum, Termine,
            Protokolle, Vereinigung und Oberzugmarschall-Bereich. Private Nachrichten sind nicht enthalten. Firebase legt im kostenlosen
            Tarif keine automatischen Sicherungen an.
          </p>
          <p className="text-[11px] text-slate-500 mt-1.5">
            {lastInfo
              ? `Letzte Sicherung: ${formatGermanDateTime(lastInfo.lastBackupAt)}${
                  lastInfo.lastBackupBy ? ` von ${lastInfo.lastBackupBy}` : ''
                }${lastInfo.includesFiles ? '' : ' (ohne Dateien)'}`
              : 'Es wurde noch keine Sicherung erstellt.'}
          </p>
        </div>
      </div>

      <div className="p-3 bg-amber-50 border border-amber-200 text-amber-900 rounded-xl text-xs flex items-start gap-2">
        <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
        <span>
          Die Datei enthält alle Mitgliederdaten mit Telefonnummern und Adressen. Bewahre sie sicher auf und
          gib sie nicht weiter.
        </span>
      </div>

      <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer select-none">
        <input
          type="checkbox"
          checked={includeFiles}
          onChange={(e) => setIncludeFiles(e.target.checked)}
          disabled={running}
          className="mt-0.5 w-4 h-4 accent-emerald-700"
        />
        <span>
          Dateien mitsichern (Protokolle, Anhänge, Kataloge, TÜV-Unterlagen). Die Sicherung wird dadurch
          größer und dauert länger.
        </span>
      </label>

      <button
        type="button"
        onClick={handleCreateBackup}
        disabled={running}
        className="w-full sm:w-auto px-5 py-2.5 text-xs font-bold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 rounded-lg shadow-xs transition-colors flex items-center justify-center gap-2 cursor-pointer"
      >
        <Download className="w-4 h-4" />
        <span>{running ? 'Sicherung läuft…' : 'Datensicherung herunterladen'}</span>
      </button>

      {progress && (
        <p className="text-xs text-slate-600" aria-live="polite">
          {progress}
        </p>
      )}

      {error && (
        <div className="p-3 bg-rose-50 border border-rose-200 text-rose-800 rounded-xl text-xs flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {result && (
        <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-xl text-xs space-y-1.5">
          <p className="font-semibold flex items-center gap-2">
            <CheckCircle className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>Sicherung heruntergeladen: {result.fileName}</span>
          </p>
          <p>
            {result.documentCount} Einträge
            {result.chunkCount > 0 ? `, ${result.chunkCount} Dateistücke` : ''}, {result.sizeLabel}
          </p>
          {result.errors.length > 0 && (
            <div className="pt-1 text-amber-900">
              <p className="font-semibold">Nicht gesichert:</p>
              <ul className="list-disc pl-4">
                {result.errors.map((e) => (
                  <li key={e.label}>
                    {e.label}: {e.message}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
