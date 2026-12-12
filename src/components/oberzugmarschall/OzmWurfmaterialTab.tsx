import React, { Suspense, useState, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  Package,
  Plus,
  Search,
  UploadCloud,
  FileText,
  Eye,
  Download,
  Trash2,
  User,
  Phone,
  Mail,
  X,
  AlertCircle,
  CheckCircle,
  Loader2,
} from 'lucide-react';
import { UserProfile, MeetingProtocol, isPraesidiumMember } from '../../utils/clubLogic';
import {
  WurfmaterialCatalog,
  validateWurfmaterialInput,
} from '../../utils/oberzugmarschallLogic';
import { readFileAsDataUrl, triggerDataUrlDownload } from '../../utils/mediaUpload';
import { dbGetWurfmaterialCatalogData } from '../../utils/firebaseService';
const ProtocolReaderModal = React.lazy(() =>
  import('../ProtocolReaderModal').then((m) => ({
    default: m.ProtocolReaderModal,
  }))
);

interface OzmWurfmaterialTabProps {
  catalogs: WurfmaterialCatalog[];
  currentUser: UserProfile;
  onAddCatalog: (catalog: WurfmaterialCatalog) => Promise<void> | void;
  onDeleteCatalog: (catalogId: string) => void;
}

export const OzmWurfmaterialTab: React.FC<OzmWurfmaterialTabProps> = ({
  catalogs,
  currentUser,
  onAddCatalog,
  onDeleteCatalog,
}) => {
  const isPraesidium = isPraesidiumMember(currentUser);
  const [searchQuery, setSearchQuery] = useState('');
  const [isCreateOpen, setIsCreateOpen] = useState(false);

  // Form states
  const [name, setName] = useState('');
  const [contactName, setContactName] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [notes, setNotes] = useState('');
  const [stagedFile, setStagedFile] = useState<{
    fileName: string;
    fileSize: number;
    fileType: string;
    fileData: string;
  } | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  // Reader, loading & Delete states
  const [readingCatalog, setReadingCatalog] = useState<WurfmaterialCatalog | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [loadingActionId, setLoadingActionId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const formatFileSize = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  const handleFileSelected = async (file: File) => {
    setFormError(null);
    try {
      const dataUrl = await readFileAsDataUrl(file);
      setStagedFile({
        fileName: file.name,
        fileSize: Math.round(file.size),
        fileType: file.type || 'application/pdf',
        fileData: dataUrl,
      });
      if (!name.trim()) {
        setName(file.name.replace(/\.[^/.]+$/, '').replace(/_/g, ' '));
      }
    } catch {
      setFormError('Die Katalog-Datei konnte nicht gelesen werden.');
    }
  };

  const resetForm = () => {
    setName('');
    setContactName('');
    setContactPhone('');
    setContactEmail('');
    setNotes('');
    setStagedFile(null);
    setFormError(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleSaveCatalog = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;
    setFormError(null);

    const check = validateWurfmaterialInput({
      name,
      contactName,
      fileName: stagedFile?.fileName,
      fileData: stagedFile?.fileData,
    });
    if (!check.valid || !stagedFile) {
      setFormError(check.error || 'Bitte prüfe alle Pflichtfelder.');
      return;
    }

    const newCatalog: WurfmaterialCatalog = {
      id: `wurf-${Date.now()}`,
      name: name.trim(),
      contactName: contactName.trim(),
      contactPhone: contactPhone.trim() || undefined,
      contactEmail: contactEmail.trim() || undefined,
      notes: notes.trim() || undefined,
      fileName: stagedFile.fileName,
      fileSize: stagedFile.fileSize,
      fileType: stagedFile.fileType,
      fileData: stagedFile.fileData,
      createdByUserId: currentUser.id,
      createdByUserName: currentUser.name,
      createdAt: new Date().toISOString(),
    };

    setIsSaving(true);
    try {
      await onAddCatalog(newCatalog);
      resetForm();
      setIsCreateOpen(false);
      setStatusMessage(`Wurfmaterial-Katalog „${newCatalog.name}“ gespeichert.`);
      setTimeout(() => setStatusMessage(null), 4000);
    } catch {
      setFormError('Katalog konnte nicht gespeichert werden. Bitte erneut versuchen.');
    } finally {
      setIsSaving(false);
    }
  };

  const resolveCatalogFileData = async (catalog: WurfmaterialCatalog): Promise<string | null> => {
    if (catalog.fileData) return catalog.fileData;
    return await dbGetWurfmaterialCatalogData(catalog.id);
  };

  const handleOpenCatalogReader = async (catalog: WurfmaterialCatalog) => {
    setActionError(null);
    if (catalog.fileData) {
      setReadingCatalog(catalog);
      return;
    }
    setLoadingActionId(`read:${catalog.id}`);
    try {
      const resolvedData = await resolveCatalogFileData(catalog);
      if (!resolvedData) {
        setActionError(`Die Katalog-Datei „${catalog.fileName}“ konnte nicht geladen werden.`);
        return;
      }
      setReadingCatalog({ ...catalog, fileData: resolvedData });
    } finally {
      setLoadingActionId(null);
    }
  };

  const handleDownloadCatalog = async (catalog: WurfmaterialCatalog) => {
    setActionError(null);
    setLoadingActionId(`dl:${catalog.id}`);
    try {
      const resolvedData = await resolveCatalogFileData(catalog);
      if (!resolvedData) {
        setActionError(`Die Katalog-Datei „${catalog.fileName}“ konnte nicht heruntergeladen werden.`);
        return;
      }
      triggerDataUrlDownload(resolvedData, catalog.fileName, catalog.fileType || 'application/pdf');
    } finally {
      setLoadingActionId(null);
    }
  };

  const filteredCatalogs = catalogs.filter(c => {
    const q = searchQuery.toLowerCase().trim();
    if (!q) return true;
    return (
      c.name.toLowerCase().includes(q) ||
      c.contactName.toLowerCase().includes(q) ||
      (c.contactEmail || '').toLowerCase().includes(q) ||
      (c.notes || '').toLowerCase().includes(q) ||
      c.fileName.toLowerCase().includes(q)
    );
  });

  const toReaderProtocol = (catalog: WurfmaterialCatalog): MeetingProtocol => ({
    id: catalog.id,
    title: catalog.name,
    date: catalog.createdAt.split('T')[0],
    meetingType: 'Narrenkreissitzung',
    description: `Kontakt: ${catalog.contactName}${catalog.contactPhone ? ` · Tel: ${catalog.contactPhone}` : ''}`,
    fileName: catalog.fileName,
    fileSize: catalog.fileSize,
    fileType: catalog.fileType,
    fileData: catalog.fileData,
    uploadedByUserId: catalog.createdByUserId,
    uploadedByUserName: catalog.createdByUserName,
    uploadedAt: catalog.createdAt,
  });

  return (
    <div className="space-y-5">
      {/* Top Action Bar */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            placeholder="Katalog, Anbieter oder Kontakt suchen..."
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-red-500/20 focus:border-red-600"
          />
        </div>

        <button
          type="button"
          onClick={() => {
            resetForm();
            setIsCreateOpen(true);
          }}
          className="min-h-[40px] px-4 py-2 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 rounded-lg shadow-xs transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>Neuen Katalog anlegen</span>
        </button>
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

      {/* Catalog Grid */}
      {filteredCatalogs.length === 0 ? (
        <div className="text-center py-12 px-4 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800">
          <Package className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto mb-2" />
          <h4 className="text-sm font-bold text-slate-800 dark:text-slate-200">
            Noch keine Wurfmaterial-Kataloge hinterlegt
          </h4>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-md mx-auto">
            Lege einen neuen Katalog mit Name und Kontakt an und ziehe das Katalog-PDF hinein, um es für alle Vereine sofort lesbar zu machen.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredCatalogs.map(cat => {
            const canDelete = cat.createdByUserId === currentUser.id || isPraesidium;
            const isPdf =
              cat.fileName.toLowerCase().endsWith('.pdf') ||
              cat.fileType.toLowerCase().includes('pdf');

            return (
              <div
                key={cat.id}
                className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-xl bg-red-50 dark:bg-red-950/60 border border-red-200/70 dark:border-red-900/60 text-red-700 dark:text-red-400 flex items-center justify-center shrink-0">
                        <FileText className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-sm font-bold text-slate-900 dark:text-white leading-snug break-words">
                          {cat.name}
                        </h3>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                          {isPdf ? 'PDF-Katalog' : 'Datei'} · {cat.fileName} ({formatFileSize(cat.fileSize)})
                        </p>
                      </div>
                    </div>

                    {canDelete && (
                      <button
                        type="button"
                        onClick={() => setDeleteConfirmId(cat.id)}
                        className="p-1.5 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer shrink-0"
                        title="Katalog löschen"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>

                  {/* Contact Info Box */}
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800 space-y-1.5 text-xs">
                    <div className="flex items-center gap-2 text-slate-800 dark:text-slate-200 font-semibold">
                      <User className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                      <span>Kontakt: {cat.contactName}</span>
                    </div>
                    {cat.contactPhone && (
                      <div className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
                        <Phone className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <a href={`tel:${cat.contactPhone}`} className="hover:underline">
                          {cat.contactPhone}
                        </a>
                      </div>
                    )}
                    {cat.contactEmail && (
                      <div className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
                        <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <a href={`mailto:${cat.contactEmail}`} className="hover:underline truncate">
                          {cat.contactEmail}
                        </a>
                      </div>
                    )}
                    {cat.notes && (
                      <p className="text-[11px] text-slate-600 dark:text-slate-400 pt-1 border-t border-slate-200/70 dark:border-slate-800 whitespace-pre-line">
                        {cat.notes}
                      </p>
                    )}
                  </div>
                </div>

                {/* Actions: Immediate Read & Download */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                  <span className="text-[11px] text-slate-400 dark:text-slate-500">
                    Von {cat.createdByUserName} ·{' '}
                    {new Date(cat.createdAt).toLocaleDateString('de-DE')}
                  </span>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={loadingActionId !== null}
                      onClick={() => void handleOpenCatalogReader(cat)}
                      className="min-h-[38px] px-3.5 py-1.5 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 disabled:opacity-60 rounded-lg shadow-xs flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      {loadingActionId === `read:${cat.id}` ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Eye className="w-3.5 h-3.5" />
                      )}
                      <span>Öffnen & Lesen</span>
                    </button>

                    <button
                      type="button"
                      disabled={loadingActionId !== null}
                      onClick={() => void handleDownloadCatalog(cat)}
                      className="min-h-[38px] px-3.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-60 border border-slate-200 dark:border-slate-700 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      {loadingActionId === `dl:${cat.id}` ? (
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

      {/* Create Catalog Modal */}
      {isCreateOpen &&
        createPortal(
          <div className="fixed inset-0 z-[90] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-slate-50/70 dark:bg-slate-800/60">
              <div className="flex items-center gap-2">
                <Package className="w-5 h-5 text-red-700 dark:text-red-400" />
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  Neuen Wurfmaterial-Katalog anlegen
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsCreateOpen(false)}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-white p-1 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveCatalog} className="p-6 overflow-y-auto space-y-4">
              {formError && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 text-xs flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Name des Katalogs / Lieferanten *
                </label>
                <input
                  type="text"
                  required
                  placeholder="z.B. Süßwaren Großhandel 2027"
                  value={name}
                  onChange={e => setName(e.target.value)}
                  className="w-full text-sm px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Kontakt / Ansprechpartner *
                </label>
                <input
                  type="text"
                  required
                  placeholder="z.B. Max Mustermann / Vertrieb Süd"
                  value={contactName}
                  onChange={e => setContactName(e.target.value)}
                  className="w-full text-sm px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Telefon (optional)
                  </label>
                  <input
                    type="tel"
                    placeholder="z.B. 07251 12345"
                    value={contactPhone}
                    onChange={e => setContactPhone(e.target.value)}
                    className="w-full text-xs px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    E-Mail (optional)
                  </label>
                  <input
                    type="email"
                    placeholder="kontakt@beispiel.de"
                    value={contactEmail}
                    onChange={e => setContactEmail(e.target.value)}
                    className="w-full text-xs px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Notiz / Konditionen (optional)
                </label>
                <textarea
                  rows={2}
                  placeholder="z.B. Vereinsrabatt 10 % bei Sammelbestellung bis November"
                  value={notes}
                  onChange={e => setNotes(e.target.value)}
                  className="w-full text-xs px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                />
              </div>

              {/* PDF / Catalog Drag & Drop */}
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Katalog-Datei reinziehen (meist PDF) *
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
                    const file = e.dataTransfer.files?.[0];
                    if (file) void handleFileSelected(file);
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
                    accept=".pdf,application/pdf,.docx,.doc,.png,.jpg,.jpeg,.webp"
                    className="hidden"
                    onChange={e => {
                      const file = e.target.files?.[0];
                      if (file) void handleFileSelected(file);
                    }}
                  />
                  {stagedFile ? (
                    <div className="flex items-center justify-between gap-3 text-left bg-white dark:bg-slate-900 p-3 rounded-lg border border-emerald-300 dark:border-emerald-800">
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                          {stagedFile.fileName}
                        </p>
                        <p className="text-[11px] text-emerald-700 dark:text-emerald-400">
                          Bereit zum Speichern ({formatFileSize(stagedFile.fileSize)})
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={e => {
                          e.stopPropagation();
                          setStagedFile(null);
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
                        Katalog-PDF hierher ziehen oder klicken zum Auswählen
                      </span>
                      <span className="text-[11px]">Beliebige Dateigröße unterstützt (PDF, Word, Bild usw.)</span>
                    </div>
                  )}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setIsCreateOpen(false)}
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
                  <span>{isSaving ? 'Wird gespeichert...' : 'Katalog speichern'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>,
          document.body
        )}

      {/* Delete Confirmation Modal */}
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
                  Katalog wirklich löschen?
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Der Katalog und die Kontaktdaten werden dauerhaft entfernt.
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
                  onDeleteCatalog(deleteConfirmId);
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

      {/* Immediate Reader Modal */}
      {readingCatalog && (
        <Suspense fallback={null}>
          <ProtocolReaderModal
            protocol={toReaderProtocol(readingCatalog)}
            onClose={() => setReadingCatalog(null)}
            headerContextLabel="Oberzugmarschall · Wurfmaterial-Katalog"
            documentCategoryLabel={`Kontakt: ${readingCatalog.contactName}`}
          />
        </Suspense>
      )}
    </div>
  );
};
