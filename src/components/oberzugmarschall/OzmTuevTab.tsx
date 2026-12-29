import React, { Suspense, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ClipboardCheck,
  Plus,
  Calendar,
  Clock,
  MapPin,
  Trash2,
  Edit2,
  CheckCircle2,
  X,
  AlertCircle,
  Users,
  Wand2,
  ShieldCheck,
  Upload,
  FileText,
  Download,
  Eye,
  Loader2,
  Paperclip,
} from 'lucide-react';
import {
  UserProfile,
  Club,
  MeetingProtocol,
  isPraesidiumMember,
} from '../../utils/clubLogic';
import {
  TuevAppointment,
  TuevSlot,
  TuevSlotAttachmentMeta,
  TuevSlotDocKind,
  TuevSlotFile,
  generateTuevSlots,
  resizeTuevSlots,
  validateTuevAppointmentInput,
  validateTuevSlotFileData,
  bookTuevSlot,
  updateTuevSlotDocuments,
  cancelTuevSlotBooking,
  collectTuevAppointmentFileIds,
  canViewTuevSlotDocuments,
  summarizeTuevAppointment,
  resolveTuevBookingClub,
  EXTERNAL_TUEV_CLUB_OPTION,
  type TuevDocumentViewer,
} from '../../utils/oberzugmarschallLogic';
import { readFileAsDataUrl } from '../../utils/mediaUpload';
import { createBlobUrlFromDataUrl } from '../../utils/protocolDocument';
import { dbGetTuevSlotFile } from '../../utils/firebaseService';
const ProtocolReaderModal = React.lazy(() =>
  import('../ProtocolReaderModal').then((m) => ({
    default: m.ProtocolReaderModal,
  }))
);

interface StagedSlotUpload {
  fileName: string;
  fileSize: number;
  fileType: string;
  fileData: string;
}

interface OzmTuevTabProps {
  appointments: TuevAppointment[];
  tuevSlotFiles: TuevSlotFile[];
  currentUser: UserProfile;
  clubs: Club[];
  onSaveAppointment: (appointment: TuevAppointment) => void;
  onDeleteAppointment: (appointmentId: string) => void;
  onSaveSlotFile: (file: TuevSlotFile) => Promise<void> | void;
  onDeleteSlotFile: (fileId: string) => void;
}

const ACCEPTED_SLOT_FILE_EXTENSIONS =
  'image/*,.pdf,.doc,.docx,.odt,.xls,.xlsx,.csv,.txt';

function formatBytes(bytes: number): string {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

interface SlotFileDropzoneProps {
  label: string;
  helperText: string;
  selectedFile: { fileName: string; fileSize: number; fileType?: string } | null;
  isProcessing: boolean;
  onFileSelected: (file: File) => void;
  onClear: () => void;
  testId?: string;
}

const SlotFileDropzone: React.FC<SlotFileDropzoneProps> = ({
  label,
  helperText,
  selectedFile,
  isProcessing,
  onFileSelected,
  onClear,
  testId,
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);

  const handleFiles = (files: FileList | null) => {
    const file = files?.[0];
    if (file) {
      onFileSelected(file);
    }
  };

  return (
    <div className="space-y-1.5">
      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
        {label}
      </label>

      {selectedFile ? (
        <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/70">
          <div className="flex items-center gap-2 min-w-0">
            <FileText className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
            <div className="min-w-0">
              <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                {selectedFile.fileName}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {formatBytes(selectedFile.fileSize)}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              className="px-2 py-1 text-[11px] font-semibold text-sky-700 dark:text-sky-300 hover:bg-sky-100/70 dark:hover:bg-sky-900/40 rounded-lg cursor-pointer"
            >
              Ersetzen
            </button>
            <button
              type="button"
              onClick={onClear}
              className="p-1 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 rounded-lg cursor-pointer"
              title="Datei entfernen"
              aria-label={`${label} entfernen`}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      ) : (
        <div
          role="button"
          tabIndex={0}
          onClick={() => !isProcessing && inputRef.current?.click()}
          onKeyDown={e => {
            if ((e.key === 'Enter' || e.key === ' ') && !isProcessing) {
              e.preventDefault();
              inputRef.current?.click();
            }
          }}
          onDragOver={e => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={e => {
            e.preventDefault();
            setIsDragging(false);
            handleFiles(e.dataTransfer.files);
          }}
          className={`flex items-center gap-3 p-3 rounded-xl border border-dashed transition-colors cursor-pointer ${
            isDragging
              ? 'border-red-500 bg-red-50/70 dark:bg-red-950/30'
              : 'border-slate-300 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-950/50 hover:border-red-400 dark:hover:border-red-700'
          }`}
        >
          <div className="w-8 h-8 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex items-center justify-center shrink-0">
            {isProcessing ? (
              <Loader2 className="w-4 h-4 animate-spin text-red-700 dark:text-red-400" />
            ) : (
              <Upload className="w-4 h-4 text-slate-600 dark:text-slate-300" />
            )}
          </div>
          <div className="min-w-0">
            <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
              {isProcessing ? 'Datei wird vorbereitet…' : 'Datei auswählen oder hierher ziehen'}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {helperText}
            </p>
          </div>
        </div>
      )}

      <input
        ref={inputRef}
        type="file"
        data-testid={testId}
        accept={ACCEPTED_SLOT_FILE_EXTENSIONS}
        className="hidden"
        onChange={e => {
          handleFiles(e.target.files);
          e.target.value = '';
        }}
      />
    </div>
  );
};

export const OzmTuevTab: React.FC<OzmTuevTabProps> = ({
  appointments,
  tuevSlotFiles,
  currentUser,
  clubs,
  onSaveAppointment,
  onDeleteAppointment,
  onSaveSlotFile,
  onDeleteSlotFile,
}) => {
  const isPraesidium = isPraesidiumMember(currentUser);

  const viewer: TuevDocumentViewer = useMemo(
    () => ({
      userId: currentUser.id,
      clubId: currentUser.clubId,
      isAdmin: isPraesidium,
    }),
    [currentUser.id, currentUser.clubId, isPraesidium]
  );

  const allowedFileIds = useMemo(() => {
    const ids = new Set<string>();
    for (const appt of appointments) {
      for (const fileId of collectTuevAppointmentFileIds(appt, viewer)) {
        ids.add(fileId);
      }
    }
    return ids;
  }, [appointments, viewer]);

  const tuevSlotFilesMap = useMemo(() => {
    const map = new Map<string, TuevSlotFile>();
    for (const file of tuevSlotFiles) {
      if (isPraesidium || allowedFileIds.has(file.id)) {
        map.set(file.id, file);
      }
    }
    return map;
  }, [tuevSlotFiles, isPraesidium, allowedFileIds]);

  // Admin Create/Edit Modal State
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingAppointment, setEditingAppointment] = useState<TuevAppointment | null>(null);
  const [date, setDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [title, setTitle] = useState('TÜV-Wagenabnahme');
  const [location, setLocation] = useState('');
  const [notes, setNotes] = useState('');
  const [slotCount, setSlotCount] = useState<number>(4);
  const [autoStartTime, setAutoStartTime] = useState('09:00');
  const [autoInterval, setAutoInterval] = useState<number>(30);
  const [slots, setSlots] = useState<TuevSlot[]>(() => generateTuevSlots(4, '09:00', 30));
  const [formError, setFormError] = useState<string | null>(null);

  // Booking Modal State
  const [bookingTarget, setBookingTarget] = useState<{
    appointment: TuevAppointment;
    slot: TuevSlot;
  } | null>(null);
  const [bookingClubId, setBookingClubId] = useState(currentUser.clubId || '');
  const [bookingExternalClubName, setBookingExternalClubName] = useState('');
  const [bookingVehicleNote, setBookingVehicleNote] = useState('');

  const ownClub = useMemo(
    () => clubs.find(c => c.id === currentUser.clubId),
    [clubs, currentUser.clubId]
  );

  const sortedClubs = useMemo(
    () => [...clubs].sort((a, b) => a.name.localeCompare(b.name, 'de')),
    [clubs]
  );
  const [bookingGutachten, setBookingGutachten] = useState<StagedSlotUpload | null>(null);
  const [bookingVerlaengerung, setBookingVerlaengerung] = useState<StagedSlotUpload | null>(null);
  const [processingKind, setProcessingKind] = useState<TuevSlotDocKind | null>(null);
  const [bookingError, setBookingError] = useState<string | null>(null);

  // Edit Booked Slot Documents Modal State
  const [docEditTarget, setDocEditTarget] = useState<{
    appointment: TuevAppointment;
    slot: TuevSlot;
  } | null>(null);
  const [editVehicleNote, setEditVehicleNote] = useState('');
  // `undefined` = keep existing meta as-is, `null` = explicitly remove, `StagedSlotUpload` = replace with new upload
  const [editGutachtenDraft, setEditGutachtenDraft] = useState<
    StagedSlotUpload | null | undefined
  >(undefined);
  const [editVerlaengerungDraft, setEditVerlaengerungDraft] = useState<
    StagedSlotUpload | null | undefined
  >(undefined);
  const [editDocError, setEditDocError] = useState<string | null>(null);

  // Preview & Export States
  const [previewFile, setPreviewFile] = useState<{
    file: TuevSlotFile;
    appointment: TuevAppointment;
    slot: TuevSlot;
  } | null>(null);
  const [loadingFileId, setLoadingFileId] = useState<string | null>(null);
  const [isSubmittingUpload, setIsSubmittingUpload] = useState(false);
  const [exportingApptId, setExportingApptId] = useState<string | null>(null);
  const [exportProgress, setExportProgress] = useState<string | null>(null);
  const [exportNotice, setExportNotice] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  // Delete Confirmation
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);

  const prepareSlotUpload = async (
    file: File,
    kind: TuevSlotDocKind,
    onSuccess: (staged: StagedSlotUpload) => void,
    onError: (msg: string) => void
  ) => {
    setProcessingKind(kind);
    try {
      const fileData = await readFileAsDataUrl(file);

      const check = validateTuevSlotFileData(fileData);
      if (!check.valid) {
        onError(check.error || 'Datei ungültig.');
        return;
      }

      onSuccess({
        fileName: file.name,
        fileSize: file.size,
        fileType: file.type || 'application/octet-stream',
        fileData,
      });
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Datei konnte nicht geladen werden.');
    } finally {
      setProcessingKind(null);
    }
  };

  const openCreateModal = () => {
    setEditingAppointment(null);
    setDate(new Date().toISOString().split('T')[0]);
    setTitle('TÜV-Wagenabnahme');
    setLocation('');
    setNotes('');
    setSlotCount(4);
    setAutoStartTime('09:00');
    setAutoInterval(30);
    setSlots(generateTuevSlots(4, '09:00', 30));
    setFormError(null);
    setIsFormOpen(true);
  };

  const openEditModal = (appt: TuevAppointment) => {
    setEditingAppointment(appt);
    setDate(appt.date);
    setTitle(appt.title);
    setLocation(appt.location || '');
    setNotes(appt.notes || '');
    setSlotCount(appt.slots.length);
    setAutoStartTime(appt.slots[0]?.time || '09:00');
    setSlots(appt.slots.map(s => ({ ...s })));
    setFormError(null);
    setIsFormOpen(true);
  };

  const handleSlotCountChange = (rawCount: number) => {
    const safeCount = Math.max(1, Math.min(40, Math.floor(rawCount || 1)));
    setSlotCount(safeCount);
    setSlots(prev => resizeTuevSlots(prev, safeCount, autoInterval));
  };

  const handleApplyAutoTimes = () => {
    const generated = generateTuevSlots(slotCount, autoStartTime, autoInterval);
    setSlots(prev =>
      generated.map((genSlot, idx) => {
        const existing = prev[idx];
        if (existing) {
          return {
            ...existing,
            time: genSlot.time,
          };
        }
        return genSlot;
      })
    );
  };

  const handleUpdateSlotTime = (index: number, newTime: string) => {
    setSlots(prev =>
      prev.map((slot, i) => (i === index ? { ...slot, time: newTime } : slot))
    );
  };

  const handleSaveForm = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const check = validateTuevAppointmentInput({
      date,
      title,
      slots,
    });
    if (!check.valid) {
      setFormError(check.error || 'Bitte prüfe alle Angaben.');
      return;
    }

    const nowIso = new Date().toISOString();
    const sortedSlots = [...slots].sort((a, b) => a.time.localeCompare(b.time));

    const payload: TuevAppointment = {
      id: editingAppointment ? editingAppointment.id : `tuev-${Date.now()}`,
      date,
      title: title.trim(),
      location: location.trim() || undefined,
      notes: notes.trim() || undefined,
      slots: sortedSlots,
      createdByUserId: editingAppointment ? editingAppointment.createdByUserId : currentUser.id,
      createdByUserName: editingAppointment
        ? editingAppointment.createdByUserName
        : currentUser.name,
      createdAt: editingAppointment ? editingAppointment.createdAt : nowIso,
      updatedAt: nowIso,
    };

    onSaveAppointment(payload);
    setIsFormOpen(false);
  };

  const buildSlotFileAndMeta = (
    appointmentId: string,
    slotId: string,
    docKind: TuevSlotDocKind,
    staged: StagedSlotUpload,
    timestampIso: string,
    clubId: string
  ): { fileRecord: TuevSlotFile; meta: TuevSlotAttachmentMeta } => {
    const fileId = `tuevfile-${docKind}-${Date.now()}-${Math.random()
      .toString(36)
      .slice(2, 6)}`;
    const fileRecord: TuevSlotFile = {
      id: fileId,
      appointmentId,
      slotId,
      docKind,
      fileName: staged.fileName,
      fileSize: staged.fileSize,
      fileType: staged.fileType,
      fileData: staged.fileData,
      clubId,
      uploadedByUserId: currentUser.id,
      uploadedByUserName: currentUser.name,
      uploadedAt: timestampIso,
    };
    const meta: TuevSlotAttachmentMeta = {
      fileId,
      fileName: staged.fileName,
      fileSize: staged.fileSize,
      fileType: staged.fileType,
      uploadedAt: timestampIso,
    };
    return { fileRecord, meta };
  };

  const handleOpenBookingModal = (appointment: TuevAppointment, slot: TuevSlot) => {
    setBookingTarget({ appointment, slot });
    setBookingClubId(currentUser.clubId || clubs[0]?.id || '');
    setBookingExternalClubName('');
    setBookingVehicleNote('');
    setBookingGutachten(null);
    setBookingVerlaengerung(null);
    setProcessingKind(null);
    setBookingError(null);
  };

  const handleConfirmBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bookingTarget || processingKind || isSubmittingUpload) return;
    setBookingError(null);

    const clubResolution = resolveTuevBookingClub({
      isPraesidium,
      userClubId: currentUser.clubId,
      clubs,
      selectedClubOption: bookingClubId,
      externalClubName: bookingExternalClubName,
    });

    if (!clubResolution.ok) {
      setBookingError(clubResolution.error);
      return;
    }

    const nowIso = new Date().toISOString();
    const filesToPersist: TuevSlotFile[] = [];

    let gutachtenMeta: TuevSlotAttachmentMeta | undefined;
    if (bookingGutachten) {
      const built = buildSlotFileAndMeta(
        bookingTarget.appointment.id,
        bookingTarget.slot.id,
        'brauchtumsgutachten',
        bookingGutachten,
        nowIso,
        clubResolution.isExternalClub ? '' : clubResolution.clubId || ''
      );
      filesToPersist.push(built.fileRecord);
      gutachtenMeta = built.meta;
    }

    let verlaengerungMeta: TuevSlotAttachmentMeta | undefined;
    if (bookingVerlaengerung) {
      const built = buildSlotFileAndMeta(
        bookingTarget.appointment.id,
        bookingTarget.slot.id,
        'verlaengerung',
        bookingVerlaengerung,
        nowIso,
        clubResolution.isExternalClub ? '' : clubResolution.clubId || ''
      );
      filesToPersist.push(built.fileRecord);
      verlaengerungMeta = built.meta;
    }

    const result = bookTuevSlot(bookingTarget.appointment, bookingTarget.slot.id, {
      userId: currentUser.id,
      userName: currentUser.name,
      clubId: clubResolution.clubId,
      clubName: clubResolution.clubName,
      isExternalClub: clubResolution.isExternalClub,
      vehicleNote: bookingVehicleNote,
      brauchtumsgutachten: gutachtenMeta,
      verlaengerung: verlaengerungMeta,
      bookedAt: nowIso,
    });

    if (!result.ok) {
      setBookingError(result.error || 'Buchung fehlgeschlagen.');
      return;
    }

    setIsSubmittingUpload(true);
    try {
      await Promise.all(filesToPersist.map(file => Promise.resolve(onSaveSlotFile(file))));
      onSaveAppointment(result.appointment);
      setBookingTarget(null);
    } catch (err) {
      setBookingError(
        err instanceof Error
          ? `Upload fehlgeschlagen: ${err.message}`
          : 'Die angehängten Dateien konnten nicht gespeichert werden.'
      );
    } finally {
      setIsSubmittingUpload(false);
    }
  };

  const handleOpenDocEditModal = (appointment: TuevAppointment, slot: TuevSlot) => {
    setDocEditTarget({ appointment, slot });
    setEditVehicleNote(slot.vehicleNote || '');
    setEditGutachtenDraft(undefined);
    setEditVerlaengerungDraft(undefined);
    setProcessingKind(null);
    setEditDocError(null);
  };

  const handleSaveSlotDocs = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!docEditTarget || processingKind || isSubmittingUpload) return;
    setEditDocError(null);

    const nowIso = new Date().toISOString();
    const filesToPersist: TuevSlotFile[] = [];

    let nextGutachten: TuevSlotAttachmentMeta | null | undefined = undefined;
    if (editGutachtenDraft === null) {
      nextGutachten = null;
    } else if (editGutachtenDraft) {
      const built = buildSlotFileAndMeta(
        docEditTarget.appointment.id,
        docEditTarget.slot.id,
        'brauchtumsgutachten',
        editGutachtenDraft,
        nowIso,
        docEditTarget.slot.isExternalClub ? '' : docEditTarget.slot.bookedClubId || ''
      );
      filesToPersist.push(built.fileRecord);
      nextGutachten = built.meta;
    }

    let nextVerlaengerung: TuevSlotAttachmentMeta | null | undefined = undefined;
    if (editVerlaengerungDraft === null) {
      nextVerlaengerung = null;
    } else if (editVerlaengerungDraft) {
      const built = buildSlotFileAndMeta(
        docEditTarget.appointment.id,
        docEditTarget.slot.id,
        'verlaengerung',
        editVerlaengerungDraft,
        nowIso,
        docEditTarget.slot.isExternalClub ? '' : docEditTarget.slot.bookedClubId || ''
      );
      filesToPersist.push(built.fileRecord);
      nextVerlaengerung = built.meta;
    }

    const result = updateTuevSlotDocuments(
      docEditTarget.appointment,
      docEditTarget.slot.id,
      currentUser.id,
      isPraesidium,
      {
        vehicleNote: editVehicleNote,
        brauchtumsgutachten: nextGutachten,
        verlaengerung: nextVerlaengerung,
      }
    );

    if (!result.ok) {
      setEditDocError(result.error || 'Unterlagen konnten nicht aktualisiert werden.');
      return;
    }

    setIsSubmittingUpload(true);
    try {
      await Promise.all(filesToPersist.map(file => Promise.resolve(onSaveSlotFile(file))));
      result.removedFileIds.forEach(fileId => onDeleteSlotFile(fileId));
      onSaveAppointment(result.appointment);
      setDocEditTarget(null);
    } catch (err) {
      setEditDocError(
        err instanceof Error
          ? `Upload fehlgeschlagen: ${err.message}`
          : 'Die Unterlagen konnten nicht gespeichert werden.'
      );
    } finally {
      setIsSubmittingUpload(false);
    }
  };

  const handleCancelBooking = (appointment: TuevAppointment, slotId: string) => {
    const result = cancelTuevSlotBooking(appointment, slotId, currentUser.id, isPraesidium);
    if (result.ok) {
      (result.removedFileIds || []).forEach(fid => onDeleteSlotFile(fid));
      onSaveAppointment(result.appointment);
    }
  };

  const resolveSlotFile = async (meta: TuevSlotAttachmentMeta): Promise<TuevSlotFile | null> => {
    const local = tuevSlotFilesMap.get(meta.fileId);
    if (local && local.fileData) return local;
    setLoadingFileId(meta.fileId);
    try {
      return await dbGetTuevSlotFile(meta.fileId);
    } finally {
      setLoadingFileId(null);
    }
  };

  const handleOpenPreview = async (
    appointment: TuevAppointment,
    slot: TuevSlot,
    meta: TuevSlotAttachmentMeta
  ) => {
    if (!canViewTuevSlotDocuments(slot, viewer)) {
      setExportNotice({
        type: 'error',
        message: 'Angehängte Dokumente dürfen nur vom jeweiligen Verein und dem Präsidium angesehen werden.',
      });
      return;
    }
    const stored = await resolveSlotFile(meta);
    if (!stored || !stored.fileData) {
      setExportNotice({
        type: 'error',
        message: `Die Datei „${meta.fileName}“ konnte nicht geladen werden.`,
      });
      return;
    }
    setPreviewFile({ file: stored, appointment, slot });
  };

  const handleDownloadAttachment = async (slot: TuevSlot, meta: TuevSlotAttachmentMeta) => {
    if (!canViewTuevSlotDocuments(slot, viewer)) {
      setExportNotice({
        type: 'error',
        message: 'Angehängte Dokumente dürfen nur vom jeweiligen Verein und dem Präsidium heruntergeladen werden.',
      });
      return;
    }
    const stored = await resolveSlotFile(meta);
    if (!stored || !stored.fileData) {
      setExportNotice({
        type: 'error',
        message: `Die Datei „${meta.fileName}“ steht aktuell nicht zum Download bereit.`,
      });
      return;
    }
    try {
      const blobUrl = createBlobUrlFromDataUrl(stored.fileData, stored.fileType);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = stored.fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(blobUrl), 2500);
    } catch {
      const a = document.createElement('a');
      a.href = stored.fileData;
      a.download = stored.fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    }
  };

  const handleExportAppointment = async (appt: TuevAppointment) => {
    setExportingApptId(appt.id);
    setExportProgress('Unterlagen werden geladen…');
    setExportNotice(null);
    try {
      const mergedMap = new Map(tuevSlotFilesMap);
      const requiredIds = collectTuevAppointmentFileIds(appt, viewer);
      const missingIds = requiredIds.filter(id => !mergedMap.get(id)?.fileData);
      if (missingIds.length > 0) {
        const fetched = await Promise.all(missingIds.map(id => dbGetTuevSlotFile(id)));
        fetched.forEach(item => {
          if (item) mergedMap.set(item.id, item);
        });
      }

      const { exportTuevAppointmentToWord } = await import('../../utils/tuevExport');
      const { blob, fileName, documentCount } = await exportTuevAppointmentToWord(
        appt,
        mergedMap,
        status => setExportProgress(status),
        viewer
      );
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 4000);

      setExportNotice({
        type: 'success',
        message: `Word-Dokument „${fileName}“ erstellt (${documentCount} ${
          documentCount === 1 ? 'eingebettetes Dokument' : 'eingebettete Dokumente'
        } direkt unter dem Termin).`,
      });
    } catch (err) {
      setExportNotice({
        type: 'error',
        message:
          err instanceof Error
            ? `Export fehlgeschlagen: ${err.message}`
            : 'Der TÜV-Termin konnte nicht als Word-Datei exportiert werden.',
      });
    } finally {
      setExportingApptId(null);
      setExportProgress(null);
    }
  };

  const sortedAppointments = [...appointments].sort((a, b) =>
    a.date.localeCompare(b.date)
  );

  const formatGermanDate = (isoDate: string) => {
    const parsed = new Date(`${isoDate}T00:00:00`);
    if (Number.isNaN(parsed.getTime())) return isoDate;
    return parsed.toLocaleDateString('de-DE', {
      weekday: 'long',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    });
  };

  const renderSlotAttachmentRow = (
    appt: TuevAppointment,
    slot: TuevSlot,
    kindLabel: string,
    meta: TuevSlotAttachmentMeta
  ) => {
    const isBusy = loadingFileId === meta.fileId;
    return (
      <div
        key={meta.fileId}
        className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px]"
      >
        <div className="min-w-0">
          <p className="font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1">
            <Paperclip className="w-3 h-3 text-red-700 dark:text-red-400 shrink-0" />
            <span className="truncate">{kindLabel}</span>
          </p>
          <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
            {meta.fileName} ({formatBytes(meta.fileSize)})
          </p>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            disabled={isBusy}
            onClick={() => handleOpenPreview(appt, slot, meta)}
            className="p-1.5 rounded-md text-slate-600 dark:text-slate-300 hover:text-red-700 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer disabled:opacity-50"
            title={`${kindLabel} ansehen`}
            aria-label={`${kindLabel} ansehen`}
          >
            {isBusy ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Eye className="w-3.5 h-3.5" />
            )}
          </button>
          <button
            type="button"
            disabled={isBusy}
            onClick={() => handleDownloadAttachment(slot, meta)}
            className="p-1.5 rounded-md text-slate-600 dark:text-slate-300 hover:text-sky-700 dark:hover:text-sky-400 hover:bg-sky-50 dark:hover:bg-sky-950/40 cursor-pointer disabled:opacity-50"
            title={`${kindLabel} herunterladen`}
            aria-label={`${kindLabel} herunterladen`}
          >
            <Download className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-5">
      {/* Top Info & Admin Button */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
            <ClipboardCheck className="w-4 h-4 text-red-700 dark:text-red-400" />
            <span>TÜV-Termine & Zeitslots für Fastnachtswagen</span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Das Präsidium legt Prüftermine und Zeitslots fest. Beim Buchen können Brauchtumsgutachten und Verlängerung angehängt und der Termin als Word-Datei (.docx) exportiert werden. Angehängte Dokumente sind ausschließlich für den jeweiligen Verein und das Präsidium sichtbar.
          </p>
        </div>

        {isPraesidium ? (
          <button
            type="button"
            onClick={openCreateModal}
            className="min-h-[40px] px-4 py-2 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 rounded-lg shadow-xs transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>TÜV-Termin & Slots anlegen</span>
          </button>
        ) : (
          <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400 px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shrink-0">
            <ShieldCheck className="w-3.5 h-3.5 text-amber-600" />
            <span>Termine werden vom Präsidium eingestellt</span>
          </span>
        )}
      </div>

      {/* Export Status Notice */}
      {exportNotice && (
        <div
          className={`p-3.5 rounded-xl border text-xs flex items-center justify-between gap-3 ${
            exportNotice.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
              : 'bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-800 text-rose-900 dark:text-rose-200'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            {exportNotice.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span className="break-words">{exportNotice.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setExportNotice(null)}
            className="p-1 hover:opacity-75 cursor-pointer shrink-0"
            aria-label="Hinweis schließen"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Appointments List */}
      {sortedAppointments.length === 0 ? (
        <div className="text-center py-12 px-4 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800">
          <ClipboardCheck className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto mb-2" />
          <h4 className="text-sm font-bold text-slate-800 dark:text-slate-200">
            Aktuell keine TÜV-Termine eingetragen
          </h4>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-md mx-auto">
            {isPraesidium
              ? 'Lege als Präsidiumsmitglied ein neues Prüfdatum an und definiere die gewünschten Zeitslots mit Uhrzeiten.'
              : 'Sobald das Präsidium neue TÜV-Termine und Zeitslots freigibt, erscheinen sie hier zur Buchung.'}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {sortedAppointments.map(appt => {
            const summary = summarizeTuevAppointment(appt);
            const attachedCount = collectTuevAppointmentFileIds(appt, viewer).length;
            const isExporting = exportingApptId === appt.id;

            return (
              <section
                key={appt.id}
                className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs p-4 sm:p-5 space-y-4"
              >
                {/* Header */}
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-red-800 dark:text-red-300 bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-900/60 px-2.5 py-1 rounded-lg">
                        <Calendar className="w-3.5 h-3.5" />
                        <span>{formatGermanDate(appt.date)}</span>
                      </span>
                      <span
                        className={`text-xs font-semibold px-2.5 py-1 rounded-lg border ${
                          summary.freeCount > 0
                            ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        {summary.freeCount} von {summary.totalSlots} Slots frei
                      </span>
                      {attachedCount > 0 && (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded-lg bg-sky-50 dark:bg-sky-950/40 text-sky-800 dark:text-sky-300 border border-sky-200 dark:border-sky-800/70">
                          <Paperclip className="w-3 h-3" />
                          <span>
                            {attachedCount} {attachedCount === 1 ? 'Dokument' : 'Dokumente'}
                          </span>
                        </span>
                      )}
                    </div>

                    <h3 className="text-base font-bold text-slate-900 dark:text-white pt-1">
                      {appt.title}
                    </h3>

                    {(appt.location || appt.notes) && (
                      <div className="space-y-0.5 text-xs text-slate-600 dark:text-slate-400">
                        {appt.location && (
                          <p className="flex items-center gap-1.5">
                            <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            <span>{appt.location}</span>
                          </p>
                        )}
                        {appt.notes && (
                          <p className="whitespace-pre-line leading-relaxed">{appt.notes}</p>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      disabled={isExporting}
                      onClick={() => handleExportAppointment(appt)}
                      className="min-h-[34px] px-3 py-1 text-xs font-semibold text-amber-950 dark:text-amber-200 hover:bg-amber-200/80 dark:hover:bg-amber-900/60 bg-amber-100 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-800 rounded-lg flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                      title={
                        isExporting && exportProgress
                          ? exportProgress
                          : 'Alle Termin-Infos, Zeitslots und hochgeladenen Dokumente direkt untereinander als Word-Datei (.docx) herunterladen'
                      }
                    >
                      {isExporting ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <FileText className="w-3.5 h-3.5 text-amber-800 dark:text-amber-400" />
                      )}
                      <span>
                        {isExporting ? exportProgress || 'Word wird erstellt…' : 'Word exportieren'}
                      </span>
                    </button>

                    {isPraesidium && (
                      <>
                        <button
                          type="button"
                          onClick={() => openEditModal(appt)}
                          className="min-h-[34px] px-2.5 py-1 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-sky-700 dark:hover:text-sky-400 hover:bg-sky-50 dark:hover:bg-sky-950/40 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 flex items-center gap-1 cursor-pointer"
                          title="Termin & Zeitslots bearbeiten"
                        >
                          <Edit2 className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                          <span>Bearbeiten</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteConfirmId(appt.id)}
                          className="min-h-[34px] px-2.5 py-1 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-rose-700 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 flex items-center gap-1 cursor-pointer"
                          title="Termin löschen"
                        >
                          <Trash2 className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
                          <span>Löschen</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {/* Slots Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {appt.slots.map((slot, idx) => {
                    const isBooked = Boolean(slot.bookedByUserId);
                    const isMine = slot.bookedByUserId === currentUser.id;
                    const canManage = isBooked && (isMine || isPraesidium);
                    const canViewDocs = isBooked && canViewTuevSlotDocuments(slot, viewer);

                    return (
                      <div
                        key={slot.id}
                        className={`rounded-xl border p-3.5 flex flex-col justify-between gap-2.5 transition-colors ${
                          isBooked
                            ? 'bg-slate-50 dark:bg-slate-950/60 border-slate-200 dark:border-slate-800'
                            : 'bg-emerald-50/40 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-900/60'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <Clock
                              className={`w-4 h-4 ${
                                isBooked
                                  ? 'text-slate-500 dark:text-slate-400'
                                  : 'text-emerald-600 dark:text-emerald-400'
                              }`}
                            />
                            <span className="text-sm font-extrabold font-mono tabular-nums text-slate-900 dark:text-white">
                              {slot.time} Uhr
                            </span>
                          </div>
                          <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                            Slot {idx + 1}
                          </span>
                        </div>

                        {isBooked ? (
                          <div className="space-y-2.5">
                            <div className="text-xs space-y-0.5">
                              <p className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                                <Users className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
                                <span className="truncate">{slot.bookedClubName}</span>
                              </p>
                              {slot.isExternalClub && (
                                <span className="inline-block text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800/70">
                                  Nicht-Narrenkreismitglied
                                </span>
                              )}
                              <p className="text-[11px] text-slate-600 dark:text-slate-400">
                                Gebucht von: {slot.bookedByUserName}
                              </p>
                              {slot.vehicleNote && (
                                <p className="text-[11px] text-slate-500 dark:text-slate-400 italic">
                                  Wagen: {slot.vehicleNote}
                                </p>
                              )}
                            </div>

                            {/* Attached Documents (only visible to owning club or Präsidium admins) */}
                            {canViewDocs && (slot.brauchtumsgutachten || slot.verlaengerung) && (
                              <div className="space-y-1.5">
                                {slot.brauchtumsgutachten &&
                                  renderSlotAttachmentRow(
                                    appt,
                                    slot,
                                    'Brauchtumsgutachten',
                                    slot.brauchtumsgutachten
                                  )}
                                {slot.verlaengerung &&
                                  renderSlotAttachmentRow(
                                    appt,
                                    slot,
                                    'Verlängerung',
                                    slot.verlaengerung
                                  )}
                              </div>
                            )}

                            {canManage && (
                              <div className="flex flex-wrap gap-1.5 pt-0.5">
                                <button
                                  type="button"
                                  onClick={() => handleOpenDocEditModal(appt, slot)}
                                  className="flex-1 min-h-[34px] px-2.5 py-1 text-[11px] font-semibold text-sky-800 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/50 hover:bg-sky-100 dark:hover:bg-sky-900/60 border border-sky-200 dark:border-sky-800 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                                >
                                  Dokumente
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleCancelBooking(appt, slot.id)}
                                  className="flex-1 min-h-[34px] px-2.5 py-1 text-[11px] font-semibold text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/50 hover:bg-rose-100 dark:hover:bg-rose-900/60 border border-rose-200 dark:border-rose-800 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                                >
                                  Stornieren
                                </button>
                              </div>
                            )}
                          </div>
                        ) : (
                          <div className="space-y-2">
                            <p className="text-xs font-semibold text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
                              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                              <span>Verfügbar</span>
                            </p>
                            <button
                              type="button"
                              onClick={() => handleOpenBookingModal(appt, slot)}
                              className="w-full min-h-[36px] px-3 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg shadow-xs transition-colors cursor-pointer"
                            >
                              Slot buchen
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {/* Admin Create / Edit TÜV Termin Modal */}
      {isFormOpen &&
        createPortal(
          <div className="fixed inset-0 z-[90] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
            <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">
              <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-slate-50/70 dark:bg-slate-800/60">
                <div className="flex items-center gap-2">
                  <ClipboardCheck className="w-5 h-5 text-red-700 dark:text-red-400" />
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">
                    {editingAppointment
                      ? 'TÜV-Termin & Zeitslots bearbeiten'
                      : 'Neuen TÜV-Termin & Zeitslots anlegen'}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setIsFormOpen(false)}
                  className="text-slate-400 hover:text-slate-700 dark:hover:text-white p-1 rounded-lg cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleSaveForm} className="p-6 overflow-y-auto space-y-4">
                {formError && (
                  <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 text-xs flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{formError}</span>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Datum *
                    </label>
                    <input
                      type="date"
                      required
                      value={date}
                      onChange={e => setDate(e.target.value)}
                      className="w-full text-sm px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Bezeichnung / Titel *
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="z.B. TÜV-Wagenabnahme Bruchsal"
                      value={title}
                      onChange={e => setTitle(e.target.value)}
                      className="w-full text-sm px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Ort / Treffpunkt (optional)
                    </label>
                    <input
                      type="text"
                      placeholder="z.B. Festplatz / Prüfhalle"
                      value={location}
                      onChange={e => setLocation(e.target.value)}
                      className="w-full text-xs px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Anzahl der Zeitslots *
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={40}
                      required
                      value={slotCount}
                      onChange={e => handleSlotCountChange(Number(e.target.value))}
                      className="w-full text-sm px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white font-mono tabular-nums"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Hinweise für die Vereine (optional)
                  </label>
                  <textarea
                    rows={2}
                    placeholder="z.B. Fahrzeugpapiere & Brauchtumsgutachten bitte bereithalten."
                    value={notes}
                    onChange={e => setNotes(e.target.value)}
                    className="w-full text-xs px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                  />
                </div>

                {/* Quick Slot Time Generator */}
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-3">
                  <div className="flex flex-wrap items-end justify-between gap-2">
                    <div className="flex flex-wrap items-end gap-2">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                          Erster Slot ab
                        </label>
                        <input
                          type="time"
                          value={autoStartTime}
                          onChange={e => setAutoStartTime(e.target.value)}
                          className="text-xs px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                          Abstand (Min.)
                        </label>
                        <select
                          value={autoInterval}
                          onChange={e => setAutoInterval(Number(e.target.value))}
                          className="text-xs px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                        >
                          <option value={15}>15 Min.</option>
                          <option value={20}>20 Min.</option>
                          <option value={30}>30 Min.</option>
                          <option value={45}>45 Min.</option>
                          <option value={60}>60 Min.</option>
                        </select>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={handleApplyAutoTimes}
                      className="min-h-[34px] px-3 py-1.5 text-xs font-semibold text-amber-900 dark:text-amber-200 bg-amber-100 dark:bg-amber-950/60 hover:bg-amber-200 dark:hover:bg-amber-900/70 border border-amber-300 dark:border-amber-800 rounded-lg flex items-center gap-1.5 cursor-pointer"
                    >
                      <Wand2 className="w-3.5 h-3.5" />
                      <span>Uhrzeiten automatisch füllen</span>
                    </button>
                  </div>

                  {/* Individual Slot Times */}
                  <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                    <label className="block text-xs font-bold text-slate-800 dark:text-slate-200">
                      Einzelne Zeitslots mit Uhrzeit ({slots.length} Slots)
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-56 overflow-y-auto pr-1">
                      {slots.map((slot, index) => (
                        <div
                          key={slot.id}
                          className="flex items-center justify-between gap-2 p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"
                        >
                          <div className="min-w-0">
                            <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                              Slot {index + 1}
                            </span>
                            {slot.bookedClubName && (
                              <p className="text-[10px] text-sky-700 dark:text-sky-400 truncate">
                                Gebucht: {slot.bookedClubName}
                              </p>
                            )}
                          </div>
                          <input
                            type="time"
                            required
                            value={slot.time}
                            onChange={e => handleUpdateSlotTime(index, e.target.value)}
                            className="text-xs px-2 py-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white font-mono"
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => setIsFormOpen(false)}
                    className="px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer"
                  >
                    Abbrechen
                  </button>
                  <button
                    type="submit"
                    className="px-5 py-2 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 rounded-lg shadow-xs cursor-pointer"
                  >
                    {editingAppointment ? 'Änderungen speichern' : 'TÜV-Termin veröffentlichen'}
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}

      {/* Slot Booking Modal with Brauchtumsgutachten & Verlängerung Uploads */}
      {bookingTarget &&
        createPortal(
          <div className="fixed inset-0 z-[90] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
            <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden">
              <div className="px-5 sm:px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-slate-50/70 dark:bg-slate-800/60 shrink-0">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    TÜV-Zeitslot reservieren
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {formatGermanDate(bookingTarget.appointment.date)} · {bookingTarget.slot.time} Uhr
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setBookingTarget(null)}
                  className="text-slate-400 hover:text-slate-700 dark:hover:text-white p-1 rounded-lg cursor-pointer"
                  aria-label="Modal schließen"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleConfirmBooking} className="p-5 sm:p-6 overflow-y-auto space-y-4">
                {bookingError && (
                  <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 text-xs flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{bookingError}</span>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Verein *
                  </label>
                  {isPraesidium ? (
                    <div className="space-y-2.5">
                      <select
                        data-testid="tuev-booking-club-select"
                        value={bookingClubId}
                        onChange={e => setBookingClubId(e.target.value)}
                        className="w-full text-xs px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                      >
                        {sortedClubs.map(c => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                        <option value={EXTERNAL_TUEV_CLUB_OPTION}>
                          + Weiterer Verein (Nicht-Narrenkreismitglied manuell eintragen)
                        </option>
                      </select>

                      {bookingClubId === EXTERNAL_TUEV_CLUB_OPTION && (
                        <div className="p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/70 space-y-1.5">
                          <label className="block text-xs font-semibold text-amber-950 dark:text-amber-200">
                            Name des Vereins (Nicht-Narrenkreismitglied) *
                          </label>
                          <input
                            type="text"
                            required
                            data-testid="tuev-booking-external-club-input"
                            placeholder="z.B. Gastverein / Wagenbauergruppe Musterdorf"
                            value={bookingExternalClubName}
                            onChange={e => setBookingExternalClubName(e.target.value)}
                            className="w-full text-xs px-3 py-2 rounded-lg border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                          />
                          <p className="text-[11px] text-amber-800 dark:text-amber-300">
                            Für Wagen von Vereinen oder Gruppen, die kein Mitglied im Narrenkreis Bruchsal sind.
                          </p>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div
                      data-testid="tuev-booking-locked-club"
                      className="px-3 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950/70 space-y-0.5"
                    >
                      <p className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                        <Users className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
                        <span>{ownClub?.name || 'Kein Verein zugeordnet'}</span>
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Mitglieder können TÜV-Slots ausschließlich für ihren eigenen Verein buchen.
                      </p>
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Wagen / Fahrzeug-Hinweis (optional)
                  </label>
                  <input
                    type="text"
                    placeholder="z.B. Großer Prunkwagen / Zugmaschine"
                    value={bookingVehicleNote}
                    onChange={e => setBookingVehicleNote(e.target.value)}
                    className="w-full text-xs px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                  />
                </div>

                <SlotFileDropzone
                  label="Brauchtumsgutachten anhängen (optional)"
                  helperText="JPEG, PNG, PDF, Word, Excel usw. — beliebige Dateigröße (Originalqualität)"
                  selectedFile={bookingGutachten}
                  isProcessing={processingKind === 'brauchtumsgutachten'}
                  testId="tuev-booking-gutachten-input"
                  onFileSelected={file => {
                    setBookingError(null);
                    void prepareSlotUpload(
                      file,
                      'brauchtumsgutachten',
                      staged => setBookingGutachten(staged),
                      msg => setBookingError(msg)
                    );
                  }}
                  onClear={() => setBookingGutachten(null)}
                />

                <SlotFileDropzone
                  label="Verlängerung anhängen (optional)"
                  helperText="JPEG, PNG, PDF, Word, Excel usw. — beliebige Dateigröße (Originalqualität)"
                  selectedFile={bookingVerlaengerung}
                  isProcessing={processingKind === 'verlaengerung'}
                  testId="tuev-booking-verlaengerung-input"
                  onFileSelected={file => {
                    setBookingError(null);
                    void prepareSlotUpload(
                      file,
                      'verlaengerung',
                      staged => setBookingVerlaengerung(staged),
                      msg => setBookingError(msg)
                    );
                  }}
                  onClear={() => setBookingVerlaengerung(null)}
                />

                <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                  <button
                    type="button"
                    disabled={isSubmittingUpload}
                    onClick={() => setBookingTarget(null)}
                    className="px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-60 rounded-lg cursor-pointer"
                  >
                    Abbrechen
                  </button>
                  <button
                    type="submit"
                    disabled={processingKind !== null || isSubmittingUpload}
                    className="px-5 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 rounded-lg shadow-xs cursor-pointer inline-flex items-center gap-1.5"
                  >
                    {isSubmittingUpload && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>{isSubmittingUpload ? 'Wird hochgeladen…' : 'Verbindlich buchen'}</span>
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}

      {/* Manage Documents on Existing Booked Slot Modal */}
      {docEditTarget &&
        createPortal(
          <div className="fixed inset-0 z-[90] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
            <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden">
              <div className="px-5 sm:px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-slate-50/70 dark:bg-slate-800/60 shrink-0">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    Slot-Unterlagen verwalten
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {docEditTarget.slot.bookedClubName} · {docEditTarget.slot.time} Uhr
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setDocEditTarget(null)}
                  className="text-slate-400 hover:text-slate-700 dark:hover:text-white p-1 rounded-lg cursor-pointer"
                  aria-label="Modal schließen"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleSaveSlotDocs} className="p-5 sm:p-6 overflow-y-auto space-y-4">
                {editDocError && (
                  <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 text-xs flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{editDocError}</span>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Wagen / Fahrzeug-Hinweis (optional)
                  </label>
                  <input
                    type="text"
                    placeholder="z.B. Großer Prunkwagen / Zugmaschine"
                    value={editVehicleNote}
                    onChange={e => setEditVehicleNote(e.target.value)}
                    className="w-full text-xs px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                  />
                </div>

                <SlotFileDropzone
                  label="Brauchtumsgutachten"
                  helperText="JPEG, PNG, PDF, Word, Excel usw. — beliebige Dateigröße hochladen oder ersetzen"
                  selectedFile={
                    editGutachtenDraft === undefined
                      ? docEditTarget.slot.brauchtumsgutachten || null
                      : editGutachtenDraft
                  }
                  isProcessing={processingKind === 'brauchtumsgutachten'}
                  testId="tuev-edit-gutachten-input"
                  onFileSelected={file => {
                    setEditDocError(null);
                    void prepareSlotUpload(
                      file,
                      'brauchtumsgutachten',
                      staged => setEditGutachtenDraft(staged),
                      msg => setEditDocError(msg)
                    );
                  }}
                  onClear={() => setEditGutachtenDraft(null)}
                />

                <SlotFileDropzone
                  label="Verlängerung"
                  helperText="JPEG, PNG, PDF, Word, Excel usw. — beliebige Dateigröße hochladen oder ersetzen"
                  selectedFile={
                    editVerlaengerungDraft === undefined
                      ? docEditTarget.slot.verlaengerung || null
                      : editVerlaengerungDraft
                  }
                  isProcessing={processingKind === 'verlaengerung'}
                  testId="tuev-edit-verlaengerung-input"
                  onFileSelected={file => {
                    setEditDocError(null);
                    void prepareSlotUpload(
                      file,
                      'verlaengerung',
                      staged => setEditVerlaengerungDraft(staged),
                      msg => setEditDocError(msg)
                    );
                  }}
                  onClear={() => setEditVerlaengerungDraft(null)}
                />

                <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                  <button
                    type="button"
                    disabled={isSubmittingUpload}
                    onClick={() => setDocEditTarget(null)}
                    className="px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-60 rounded-lg cursor-pointer"
                  >
                    Abbrechen
                  </button>
                  <button
                    type="submit"
                    disabled={processingKind !== null || isSubmittingUpload}
                    className="px-5 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-60 rounded-lg shadow-xs cursor-pointer inline-flex items-center gap-1.5"
                  >
                    {isSubmittingUpload && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>{isSubmittingUpload ? 'Wird hochgeladen…' : 'Unterlagen speichern'}</span>
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}

      {/* Document Reader Modal */}
      {previewFile && (
        <Suspense fallback={null}>
          <ProtocolReaderModal
            protocol={
              {
                id: previewFile.file.id,
                title: `${
                  previewFile.file.docKind === 'brauchtumsgutachten'
                    ? 'Brauchtumsgutachten'
                    : 'Verlängerung'
                } · ${previewFile.slot.bookedClubName || 'Verein'}`,
                date: previewFile.appointment.date,
                meetingType: 'Narrenkreissitzung',
                description: `${previewFile.appointment.title} (${previewFile.slot.time} Uhr) — ${previewFile.file.fileName}`,
                fileName: previewFile.file.fileName,
                fileSize: previewFile.file.fileSize,
                fileType: previewFile.file.fileType,
                fileData: previewFile.file.fileData || '',
                uploadedByUserId: previewFile.file.uploadedByUserId,
                uploadedByUserName: previewFile.file.uploadedByUserName,
                uploadedAt: previewFile.file.uploadedAt,
              } satisfies MeetingProtocol
            }
            headerContextLabel="Narrenkreis Bruchsal · TÜV-Dokumente"
            documentCategoryLabel={
              previewFile.file.docKind === 'brauchtumsgutachten'
                ? 'Brauchtumsgutachten'
                : 'Verlängerung'
            }
            onClose={() => setPreviewFile(null)}
          />
        </Suspense>
      )}

      {/* Delete Appointment Confirmation */}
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
                    TÜV-Termin wirklich löschen?
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Alle eingetragenen Zeitslots und angehängten Dokumente dieses Termins werden entfernt.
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
                    onDeleteAppointment(deleteConfirmId);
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
    </div>
  );
};
