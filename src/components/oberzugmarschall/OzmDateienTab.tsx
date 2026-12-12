import React, { Suspense, useState, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  FolderOpen,
  Plus,
  Search,
  UploadCloud,
  FileText,
  FileSpreadsheet,
  PenLine,
  Eye,
  Download,
  Trash2,
  Edit2,
  X,
  AlertCircle,
  CheckCircle,
  Loader2,
} from 'lucide-react';
import { UserProfile, Club, MeetingProtocol, isPraesidiumMember } from '../../utils/clubLogic';
import {
  OberzugmarschallFile,
  OzmFileMode,
  OZM_FILE_CATEGORIES,
  validateOzmFileInput,
  buildDownloadableTextFileName,
  detectOzmFileBadge,
} from '../../utils/oberzugmarschallLogic';
import { readFileAsDataUrl, triggerDataUrlDownload } from '../../utils/mediaUpload';
import { dbGetOzmFileData } from '../../utils/firebaseService';
const ProtocolReaderModal = React.lazy(() =>
  import('../ProtocolReaderModal').then((m) => ({
    default: m.ProtocolReaderModal,
  }))
);

interface OzmDateienTabProps {
  files: OberzugmarschallFile[];
  currentUser: UserProfile;
  clubs: Club[];
  onSaveFile: (file: OberzugmarschallFile) => Promise<void> | void;
  onDeleteFile: (fileId: string) => void;
}

export const OzmDateienTab: React.FC<OzmDateienTabProps> = ({
  files,
  currentUser,
  clubs,
  onSaveFile,
  onDeleteFile,
}) => {
  const isPraesidium = isPraesidiumMember(currentUser);

  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('Alle');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingFile, setEditingFile] = useState<OberzugmarschallFile | null>(null);

  // Modal fields
  const [title, setTitle] = useState(''); // Pflichtfeld Überschrift
  const [mode, setMode] = useState<OzmFileMode>('created');
  const [category, setCategory] = useState<string>('Allgemein');
  const [description, setDescription] = useState('');
  const [textContent, setTextContent] = useState('');
  const [stagedUpload, setStagedUpload] = useState<{
    fileName: string;
    fileSize: number;
    fileType: string;
    fileData: string;
  } | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const [readingFile, setReadingFile] = useState<OberzugmarschallFile | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [loadingActionId, setLoadingActionId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const formatFileSize = (bytes?: number) => {
    if (!bytes) return '';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  const openCreateModal = (initialMode: OzmFileMode = 'created') => {
    setEditingFile(null);
    setTitle('');
    setMode(initialMode);
    setCategory('Allgemein');
    setDescription('');
    setTextContent('');
    setStagedUpload(null);
    setFormError(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
    setIsModalOpen(true);
  };

  const openEditModal = (file: OberzugmarschallFile) => {
    setEditingFile(file);
    setTitle(file.title);
    setMode(file.mode);
    setCategory(file.category || 'Allgemein');
    setDescription(file.description || '');
    setTextContent(file.textContent || '');
    if (file.mode === 'uploaded' && file.fileName && (file.fileData || (file.chunkCount || 0) > 0)) {
      setStagedUpload({
        fileName: file.fileName,
        fileSize: file.fileSize || 0,
        fileType: file.fileType || 'application/octet-stream',
        fileData: file.fileData || '',
      });
    } else {
      setStagedUpload(null);
    }
    setFormError(null);
    setIsModalOpen(true);
  };

  const handleUploadSelected = async (file: File) => {
    setFormError(null);
    try {
      const dataUrl = await readFileAsDataUrl(file);
      setStagedUpload({
        fileName: file.name,
        fileSize: Math.round(file.size),
        fileType: file.type || 'application/octet-stream',
        fileData: dataUrl,
      });
    } catch {
      setFormError('Die Datei konnte nicht eingelesen werden.');
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;
    setFormError(null);

    const existingChunkCount =
      editingFile && stagedUpload && stagedUpload.fileData === '' && editingFile.fileName === stagedUpload.fileName
        ? editingFile.chunkCount
        : undefined;

    const validation = validateOzmFileInput({
      title,
      mode,
      textContent,
      fileName: stagedUpload?.fileName,
      fileData: stagedUpload?.fileData,
      chunkCount: existingChunkCount,
    });
    if (!validation.valid) {
      setFormError(validation.error || 'Bitte prüfe deine Eingaben.');
      return;
    }

    const nowIso = new Date().toISOString();
    const record: OberzugmarschallFile = {
      id: editingFile ? editingFile.id : `ozmfile-${Date.now()}`,
      title: title.trim(),
      mode,
      category,
      description: description.trim() || undefined,
      textContent: mode === 'created' ? textContent.trim() : undefined,
      fileName:
        mode === 'uploaded'
          ? stagedUpload?.fileName
          : buildDownloadableTextFileName(title),
      fileSize:
        mode === 'uploaded'
          ? stagedUpload?.fileSize
          : Math.round(new Blob([textContent.trim()]).size),
      fileType:
        mode === 'uploaded' ? stagedUpload?.fileType : 'text/plain;charset=utf-8',
      fileData: mode === 'uploaded' ? stagedUpload?.fileData : undefined,
      chunkCount: mode === 'uploaded' ? existingChunkCount : undefined,
      authorId: editingFile ? editingFile.authorId : currentUser.id,
      authorName: editingFile ? editingFile.authorName : currentUser.name,
      authorClubId: editingFile ? editingFile.authorClubId : currentUser.clubId || '',
      createdAt: editingFile ? editingFile.createdAt : nowIso,
      updatedAt: nowIso,
    };

    setIsSaving(true);
    try {
      await onSaveFile(record);
      setIsModalOpen(false);
      setStatusMessage(`Datei „${record.title}“ gespeichert.`);
      setTimeout(() => setStatusMessage(null), 4000);
    } catch {
      setFormError('Die Datei konnte nicht gespeichert werden. Bitte erneut versuchen.');
    } finally {
      setIsSaving(false);
    }
  };

  const getDownloadName = (file: OberzugmarschallFile): string => {
    return file.fileName || buildDownloadableTextFileName(file.title);
  };

  const resolveOzmFileData = async (file: OberzugmarschallFile): Promise<string | null> => {
    if (file.mode === 'created') {
      return file.textContent || '';
    }
    if (file.fileData) return file.fileData;
    return await dbGetOzmFileData(file.id);
  };

  const handleOpenReader = async (file: OberzugmarschallFile) => {
    setActionError(null);
    if (file.mode === 'created' || file.fileData) {
      setReadingFile(file);
      return;
    }
    setLoadingActionId(`read:${file.id}`);
    try {
      const resolvedData = await resolveOzmFileData(file);
      if (!resolvedData) {
        setActionError(`Die Datei „${file.title}“ konnte nicht geladen werden.`);
        return;
      }
      setReadingFile({ ...file, fileData: resolvedData });
    } finally {
      setLoadingActionId(null);
    }
  };

  const handleDownloadFile = async (file: OberzugmarschallFile) => {
    setActionError(null);
    const fileName = getDownloadName(file);
    if (file.mode === 'created') {
      const content = `${file.title}\n${'='.repeat(file.title.length)}\n\n${file.textContent || ''}`;
      triggerDataUrlDownload(
        `data:text/plain;charset=utf-8,${encodeURIComponent(content)}`,
        fileName,
        'text/plain;charset=utf-8'
      );
      return;
    }

    setLoadingActionId(`dl:${file.id}`);
    try {
      const resolvedData = await resolveOzmFileData(file);
      if (!resolvedData) {
        setActionError(`Die Datei „${file.title}“ konnte nicht heruntergeladen werden.`);
        return;
      }
      triggerDataUrlDownload(resolvedData, fileName, file.fileType || 'application/octet-stream');
    } finally {
      setLoadingActionId(null);
    }
  };

  const toReaderProtocol = (file: OberzugmarschallFile): MeetingProtocol => ({
    id: file.id,
    title: file.title,
    date: file.createdAt.split('T')[0],
    meetingType: 'Narrenkreissitzung',
    description: file.description,
    fileName: getDownloadName(file),
    fileSize: file.fileSize || 0,
    fileType: file.fileType || 'text/plain',
    fileData:
      file.mode === 'uploaded' && file.fileData
        ? file.fileData
        : file.textContent || '',
    uploadedByUserId: file.authorId,
    uploadedByUserName: file.authorName,
    uploadedAt: file.createdAt,
  });

  const filteredFiles = files.filter(f => {
    const matchesCat = categoryFilter === 'Alle' || f.category === categoryFilter;
    const q = searchQuery.toLowerCase().trim();
    const matchesQuery =
      !q ||
      f.title.toLowerCase().includes(q) ||
      (f.description || '').toLowerCase().includes(q) ||
      (f.textContent || '').toLowerCase().includes(q) ||
      (f.fileName || '').toLowerCase().includes(q) ||
      f.authorName.toLowerCase().includes(q);
    return matchesCat && matchesQuery;
  });

  const renderBadgeIcon = (badge: string) => {
    if (badge === 'Excel') return <FileSpreadsheet className="w-5 h-5" />;
    if (badge === 'Direkt erstellt') return <PenLine className="w-5 h-5" />;
    return <FileText className="w-5 h-5" />;
  };

  return (
    <div className="space-y-5">
      {/* Top Action Bar */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            placeholder="Überschrift, Inhalt oder Dateiname suchen..."
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-red-500/20 focus:border-red-600"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => openCreateModal('created')}
            className="min-h-[40px] px-3.5 py-2 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 rounded-lg shadow-xs transition-colors flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Dokument erstellen</span>
          </button>
          <button
            type="button"
            onClick={() => openCreateModal('uploaded')}
            className="min-h-[40px] px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 rounded-lg shadow-2xs transition-colors flex items-center gap-1.5 cursor-pointer"
          >
            <UploadCloud className="w-4 h-4 text-red-700 dark:text-red-400" />
            <span>Datei hochladen</span>
          </button>
        </div>
      </div>

      {/* Category Filter */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none text-xs">
        {['Alle', ...OZM_FILE_CATEGORIES].map(cat => (
          <button
            key={cat}
            type="button"
            onClick={() => setCategoryFilter(cat)}
            className={`px-3 py-1.5 rounded-lg font-semibold whitespace-nowrap transition-colors cursor-pointer ${
              categoryFilter === cat
                ? 'bg-slate-900 dark:bg-red-700 text-white'
                : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700'
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      {statusMessage && (
        <div className="p-3.5 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 rounded-xl text-xs flex items-center gap-2">
          <CheckCircle className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <span className="font-medium">{statusMessage}</span>
        </div>
      )}

      {actionError && (
        <div className="p-3.5 bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 rounded-xl text-xs flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{actionError}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionError(null)}
            className="p-1 hover:opacity-75 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Files Grid / List */}
      {filteredFiles.length === 0 ? (
        <div className="text-center py-12 px-4 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800">
          <FolderOpen className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto mb-2" />
          <h4 className="text-sm font-bold text-slate-800 dark:text-slate-200">
            Noch keine Dateien oder Dokumente hinterlegt
          </h4>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-md mx-auto">
            Erstelle ein Dokument direkt hier in der App oder ziehe PDF-, Excel- oder Word-Dateien mit einer Überschrift hinein.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredFiles.map(file => {
            const badge = detectOzmFileBadge(file);
            const authorClub = clubs.find(c => c.id === file.authorClubId);
            const canModify = file.authorId === currentUser.id || isPraesidium;

            return (
              <div
                key={file.id}
                className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-xl bg-red-50 dark:bg-red-950/60 border border-red-200/70 dark:border-red-900/60 text-red-700 dark:text-red-400 flex items-center justify-center shrink-0">
                        {renderBadgeIcon(badge)}
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-sm font-bold text-slate-900 dark:text-white leading-snug break-words">
                          {file.title}
                        </h3>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 flex flex-wrap items-center gap-1.5">
                          <span className="font-semibold text-slate-700 dark:text-slate-300">
                            {badge}
                          </span>
                          {file.category && (
                            <>
                              <span>·</span>
                              <span>{file.category}</span>
                            </>
                          )}
                          {file.fileSize ? (
                            <>
                              <span>·</span>
                              <span>{formatFileSize(file.fileSize)}</span>
                            </>
                          ) : null}
                        </p>
                      </div>
                    </div>

                    {canModify && (
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => openEditModal(file)}
                          className="p-1.5 text-slate-400 hover:text-sky-600 dark:hover:text-sky-400 rounded-lg hover:bg-sky-50 dark:hover:bg-sky-950/40 cursor-pointer"
                          title="Datei / Überschrift bearbeiten"
                        >
                          <Edit2 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteConfirmId(file.id)}
                          className="p-1.5 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                          title="Datei löschen"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    )}
                  </div>

                  {file.description && (
                    <p className="text-xs text-slate-600 dark:text-slate-400">
                      {file.description}
                    </p>
                  )}

                  {file.mode === 'created' && file.textContent && (
                    <p className="text-xs text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800 rounded-xl p-3 line-clamp-3 whitespace-pre-line">
                      {file.textContent}
                    </p>
                  )}

                  {file.mode === 'uploaded' && file.fileName && (
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      Dateiname: {file.fileName}
                    </p>
                  )}
                </div>

                {/* Actions */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                  <span className="text-[11px] text-slate-400 dark:text-slate-500 truncate">
                    {file.authorName}
                    {authorClub ? ` (${authorClub.shortName})` : ''} ·{' '}
                    {new Date(file.createdAt).toLocaleDateString('de-DE')}
                  </span>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={loadingActionId !== null}
                      onClick={() => void handleOpenReader(file)}
                      className="min-h-[38px] px-3.5 py-1.5 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 disabled:opacity-60 rounded-lg shadow-xs flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      {loadingActionId === `read:${file.id}` ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Eye className="w-3.5 h-3.5" />
                      )}
                      <span>Öffnen & Lesen</span>
                    </button>

                    <button
                      type="button"
                      disabled={loadingActionId !== null}
                      onClick={() => void handleDownloadFile(file)}
                      className="min-h-[38px] px-3.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-60 border border-slate-200 dark:border-slate-700 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      {loadingActionId === `dl:${file.id}` ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Download className="w-3.5 h-3.5" />
                      )}
                      <span>Download</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create / Edit File Modal */}
      {isModalOpen &&
        createPortal(
          <div className="fixed inset-0 z-[90] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-slate-50/70 dark:bg-slate-800/60">
              <div className="flex items-center gap-2">
                <FolderOpen className="w-5 h-5 text-red-700 dark:text-red-400" />
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  {editingFile ? 'Datei / Dokument bearbeiten' : 'Neue Datei anlegen oder hochladen'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-white p-1 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="p-6 overflow-y-auto space-y-4">
              {formError && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 text-xs flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              {/* Mandatory Überschrift */}
              <div>
                <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">
                  Überschrift * (Pflichtfeld)
                </label>
                <input
                  type="text"
                  required
                  placeholder="z.B. Zugaufstellung 2027 oder Sicherheits-Checkliste"
                  value={title}
                  onChange={e => setTitle(e.target.value)}
                  className="w-full text-sm px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                />
              </div>

              {/* Mode Switcher */}
              <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => setMode('created')}
                  className={`py-2 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                    mode === 'created'
                      ? 'bg-white dark:bg-slate-900 text-red-700 dark:text-red-400 shadow-2xs'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <PenLine className="w-3.5 h-3.5" />
                  <span>Direkt erstellen</span>
                </button>
                <button
                  type="button"
                  onClick={() => setMode('uploaded')}
                  className={`py-2 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                    mode === 'uploaded'
                      ? 'bg-white dark:bg-slate-900 text-red-700 dark:text-red-400 shadow-2xs'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <UploadCloud className="w-3.5 h-3.5" />
                  <span>Datei reinziehen</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Kategorie
                  </label>
                  <select
                    value={category}
                    onChange={e => setCategory(e.target.value)}
                    className="w-full text-xs px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                  >
                    {OZM_FILE_CATEGORIES.map(c => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Kurzbeschreibung (optional)
                  </label>
                  <input
                    type="text"
                    placeholder="z.B. Stand Januar 2027"
                    value={description}
                    onChange={e => setDescription(e.target.value)}
                    className="w-full text-xs px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              {mode === 'created' ? (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Inhalt des Dokuments *
                  </label>
                  <textarea
                    required={mode === 'created'}
                    rows={7}
                    placeholder="Schreibe hier deinen Text, Checkliste oder Aufstellungsplan direkt rein..."
                    value={textContent}
                    onChange={e => setTextContent(e.target.value)}
                    className="w-full text-sm px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                  />
                </div>
              ) : (
                <div className="space-y-2">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Datei reinziehen (PDF, Excel, Word, Bilder usw.) *
                  </label>
                  <div
                    onDragOver={e => {
                      e.preventDefault();
                      setIsDragging(true);
                    }}
                    onDragLeave={() => setIsDragging(false)}
                    onDrop={e => {
                      e.preventDefault();
                      setIsDragging(false);
                      const dropped = e.dataTransfer.files?.[0];
                      if (dropped) void handleUploadSelected(dropped);
                    }}
                    onClick={() => fileInputRef.current?.click()}
                    className={`border-2 border-dashed rounded-xl p-5 text-center cursor-pointer transition-colors ${
                      isDragging
                        ? 'border-red-500 bg-red-50/70 dark:bg-red-950/30'
                        : 'border-slate-300 dark:border-slate-700 hover:border-red-400 bg-slate-50/60 dark:bg-slate-950/40'
                    }`}
                  >
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".pdf,.xlsx,.xls,.csv,.docx,.doc,.odt,.txt,.md,.png,.jpg,.jpeg,.webp"
                      className="hidden"
                      onChange={e => {
                        const selected = e.target.files?.[0];
                        if (selected) void handleUploadSelected(selected);
                      }}
                    />
                    {stagedUpload ? (
                      <div className="flex items-center justify-between gap-3 text-left bg-white dark:bg-slate-900 p-3 rounded-lg border border-emerald-300 dark:border-emerald-800">
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                            {stagedUpload.fileName}
                          </p>
                          <p className="text-[11px] text-emerald-700 dark:text-emerald-400">
                            Ausgewählt ({formatFileSize(stagedUpload.fileSize)})
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={e => {
                            e.stopPropagation();
                            setStagedUpload(null);
                            if (fileInputRef.current) fileInputRef.current.value = '';
                          }}
                          className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                          title="Datei entfernen"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    ) : (
                      <div className="flex flex-col items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400">
                        <UploadCloud className="w-6 h-6 text-red-700 dark:text-red-400" />
                        <span className="font-semibold text-slate-800 dark:text-slate-200">
                          PDF, Excel (.xlsx/.csv), Word (.docx) oder Bild hierher ziehen
                        </span>
                        <span className="text-[11px]">
                          Oder klicken zum Auswählen (beliebige Dateigröße)
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  disabled={isSaving}
                  className="px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                >
                  Abbrechen
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="px-5 py-2 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 disabled:opacity-60 rounded-lg shadow-xs flex items-center gap-1.5 cursor-pointer"
                >
                  {isSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{isSaving ? 'Wird gespeichert...' : 'Speichern'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>,
          document.body
        )}

      {/* Delete Confirmation */}
      {deleteConfirmId &&
        createPortal(
          <div className="fixed inset-0 z-[90] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-md p-6 space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-rose-50 dark:bg-rose-950/60 flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5 text-rose-600 dark:text-rose-400" />
              </div>
              <div>
                <h3 className="font-bold text-slate-900 dark:text-white text-sm">
                  Datei wirklich löschen?
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Dieser Eintrag wird dauerhaft entfernt.
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setDeleteConfirmId(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
              >
                Abbrechen
              </button>
              <button
                type="button"
                onClick={() => {
                  onDeleteFile(deleteConfirmId);
                  setDeleteConfirmId(null);
                }}
                className="px-4 py-2 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-lg shadow-xs cursor-pointer"
              >
                Endgültig löschen
              </button>
            </div>
          </div>
        </div>,
          document.body
        )}

      {/* Direct Document Reader Modal */}
      {readingFile && (
        <Suspense fallback={null}>
          <ProtocolReaderModal
            protocol={toReaderProtocol(readingFile)}
            onClose={() => setReadingFile(null)}
            headerContextLabel="Oberzugmarschall · Datei & Dokument"
            documentCategoryLabel={readingFile.category || detectOzmFileBadge(readingFile)}
          />
        </Suspense>
      )}
    </div>
  );
};
