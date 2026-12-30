import React, { useState } from 'react';
import { Download, Eye, Loader2, Paperclip, Plus, Trash2 } from 'lucide-react';
import { ExcursionAttachment, MeetingProtocol } from '../utils/clubLogic';
import { MAX_UPLOAD_FILE_BYTES, validateUploadFileSize } from '../utils/fileStorageLogic';
import { readFileAsDataUrl, triggerDataUrlDownload } from '../utils/mediaUpload';
import { dbGetFileData } from '../utils/firebaseService';
import { ProtocolReaderModal } from './ProtocolReaderModal';

export const MAX_EVENT_ATTACHMENTS = 10;

/** Anhang im Formular: gespeichert (ohne dataUrl) oder neu ausgewählt (mit dataUrl). */
export type AttachmentDraft = ExcursionAttachment & { dataUrl?: string };

function formatSize(bytes: number): string {
  return bytes >= 1024 * 1024
    ? `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export const EventAttachmentEditor: React.FC<{
  value: AttachmentDraft[];
  onChange: React.Dispatch<React.SetStateAction<AttachmentDraft[]>>;
}> = ({ value, onChange }) => {
  const [error, setError] = useState<string | null>(null);

  const handleFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []) as File[];
    e.target.value = '';
    setError(null);
    let free = MAX_EVENT_ATTACHMENTS - value.length;
    for (const file of files) {
      if (free <= 0) {
        setError(`Höchstens ${MAX_EVENT_ATTACHMENTS} Dateien pro Termin.`);
        break;
      }
      if (file.size > MAX_UPLOAD_FILE_BYTES || !validateUploadFileSize(file.size).valid) {
        setError(`„${file.name}“ ist größer als 10 MB.`);
        continue;
      }
      try {
        const dataUrl = await readFileAsDataUrl(file);
        const draft: AttachmentDraft = {
          fileId: `excfile-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          label: '',
          fileName: file.name.slice(0, 200),
          fileSize: file.size,
          fileType: (file.type || 'application/octet-stream').slice(0, 180),
          dataUrl,
        };
        onChange(prev => [...prev, draft]);
        free -= 1;
      } catch {
        setError(`„${file.name}“ konnte nicht gelesen werden.`);
      }
    }
  };

  return (
    <div className="space-y-2">
      <span className="block font-bold text-slate-700">Dateien (optional)</span>
      {value.map(item => (
        <div key={item.fileId} className="p-2.5 rounded-lg border border-slate-200 bg-slate-50 space-y-1.5">
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={item.label}
              maxLength={80}
              onChange={e => {
                const label = e.target.value;
                onChange(prev => prev.map(a => (a.fileId === item.fileId ? { ...a, label } : a)));
              }}
              placeholder="Was ist das? z.B. Einladung, Zugplan"
              aria-label={`Beschriftung für ${item.fileName}`}
              className="flex-1 min-w-0 px-3 py-2 border border-slate-300 rounded-lg bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-sky-500"
            />
            <button
              type="button"
              onClick={() => onChange(prev => prev.filter(a => a.fileId !== item.fileId))}
              className="p-2 rounded-lg text-rose-600 hover:bg-rose-50 cursor-pointer shrink-0"
              aria-label={`${item.fileName} entfernen`}
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
          <p className="text-[11px] text-slate-500 truncate">
            {item.fileName} · {formatSize(item.fileSize)}
          </p>
        </div>
      ))}
      {value.length < MAX_EVENT_ATTACHMENTS && (
        <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-dashed border-slate-300 text-slate-700 font-semibold hover:bg-slate-50 cursor-pointer">
          <Plus className="w-4 h-4" />
          <span>Datei hinzufügen</span>
          <input type="file" multiple onChange={handleFiles} className="hidden" />
        </label>
      )}
      {error && <p className="text-[11px] text-rose-600">{error}</p>}
    </div>
  );
};

export const EventAttachmentList: React.FC<{ attachments: ExcursionAttachment[] }> = ({ attachments }) => {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<MeetingProtocol | null>(null);

  const load = async (item: ExcursionAttachment, action: 'preview' | 'download') => {
    setError(null);
    setBusyId(item.fileId);
    const data = await dbGetFileData(item.fileId);
    setBusyId(null);
    if (!data) {
      setError(`„${item.fileName}“ konnte nicht geladen werden.`);
      return;
    }
    if (action === 'download') {
      triggerDataUrlDownload(data, item.fileName, item.fileType);
      return;
    }
    setPreview({
      id: item.fileId,
      title: item.label || item.fileName,
      date: new Date().toISOString().split('T')[0],
      meetingType: 'Narrenkreissitzung',
      fileName: item.fileName,
      fileSize: item.fileSize,
      fileType: item.fileType,
      fileData: data,
      uploadedByUserId: '',
      uploadedByUserName: '',
      uploadedAt: new Date().toISOString(),
    });
  };

  const buttonClass =
    'inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold cursor-pointer transition-colors disabled:opacity-60';

  return (
    <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 space-y-2.5">
      <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200">
        <Paperclip className="w-3.5 h-3.5" />
        <span>Dateien ({attachments.length})</span>
      </div>
      {attachments.map(item => (
        <div key={item.fileId} className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0 flex-1">
            <p className="text-xs font-bold text-slate-900 dark:text-white break-words">{item.label || item.fileName}</p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {item.fileName} · {formatSize(item.fileSize)}
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={busyId === item.fileId}
              onClick={() => void load(item, 'preview')}
              className={`${buttonClass} bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200`}
            >
              {busyId === item.fileId ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Eye className="w-3.5 h-3.5" />}
              <span>Vorschau</span>
            </button>
            <button
              type="button"
              disabled={busyId === item.fileId}
              onClick={() => void load(item, 'download')}
              className={`${buttonClass} bg-sky-600 hover:bg-sky-700 text-white`}
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download</span>
            </button>
          </div>
        </div>
      ))}
      {error && <p className="text-[11px] text-rose-600">{error}</p>}
      {preview && (
        <ProtocolReaderModal
          protocol={preview}
          onClose={() => setPreview(null)}
          headerContextLabel="Narrenkreis Bruchsal · Anhang zum Termin"
          documentCategoryLabel="Anhang"
        />
      )}
    </div>
  );
};
