import { Poll, PostRating, ForumComment } from './clubLogic';

// ================= FORUM (OBERZUGMARSCHALL) =================

export const OZM_FORUM_CATEGORIES = [
  'Allgemein',
  'Zugstrecke & Sicherheit',
  'Umfrage',
  'Wichtig',
] as const;

export type OzmForumCategory = typeof OZM_FORUM_CATEGORIES[number];

export interface OzmForumPost {
  id: string;
  title: string;
  content: string;
  category: OzmForumCategory;
  authorId: string;
  authorName: string;
  authorClubId?: string;
  createdAt: string;
  updatedAt?: string;
  images?: string[];
  upvotes: string[];
  ratings: PostRating[];
  poll?: Poll;
  comments: ForumComment[];
}

// ================= WURFMATERIAL =================

export interface WurfmaterialCatalog {
  id: string;
  name: string;
  contactName: string;
  contactPhone?: string;
  contactEmail?: string;
  notes?: string;
  fileName: string;
  fileSize: number;
  fileType: string;
  fileData: string;
  chunkCount?: number;
  createdByUserId: string;
  createdByUserName: string;
  createdAt: string;
}

// ================= TÜV TERMINE =================

export type TuevSlotDocKind = 'brauchtumsgutachten' | 'verlaengerung';

export interface TuevSlotAttachmentMeta {
  fileId: string;
  fileName: string;
  fileSize: number;
  fileType: string;
  uploadedAt: string;
}

export interface TuevSlotFile {
  id: string;
  appointmentId: string;
  slotId: string;
  docKind: TuevSlotDocKind;
  fileName: string;
  fileSize: number;
  fileType: string;
  fileData: string;
  chunkCount?: number;
  /** Gebuchter Verein; steuert, wer die Datei lesen darf (leer bei externen Vereinen). */
  clubId?: string;
  uploadedByUserId: string;
  uploadedByUserName: string;
  uploadedAt: string;
}

export interface TuevSlot {
  id: string;
  time: string; // HH:MM
  bookedByUserId?: string;
  bookedByUserName?: string;
  bookedClubId?: string;
  bookedClubName?: string;
  isExternalClub?: boolean;
  bookedAt?: string;
  vehicleNote?: string;
  brauchtumsgutachten?: TuevSlotAttachmentMeta;
  verlaengerung?: TuevSlotAttachmentMeta;
}

export interface TuevAppointment {
  id: string;
  date: string; // YYYY-MM-DD
  title: string;
  location?: string;
  notes?: string;
  slots: TuevSlot[];
  createdByUserId: string;
  createdByUserName: string;
  createdAt: string;
  updatedAt?: string;
}

// ================= DATEIEN =================

export type OzmFileMode = 'created' | 'uploaded';

export const OZM_FILE_CATEGORIES = [
  'Allgemein',
  'Zugaufstellung',
  'Checkliste',
  'Sicherheit',
  'Finanzen',
] as const;

export type OzmFileCategory = typeof OZM_FILE_CATEGORIES[number];

export interface OberzugmarschallFile {
  id: string;
  title: string; // Pflicht-Überschrift
  mode: OzmFileMode;
  category?: string;
  description?: string;
  textContent?: string;
  fileName?: string;
  fileSize?: number;
  fileType?: string;
  fileData?: string;
  chunkCount?: number;
  authorId: string;
  authorName: string;
  authorClubId?: string;
  createdAt: string;
  updatedAt?: string;
}

// ================= CONSTANTS =================

export const MAX_OZM_FORUM_IMAGES = 4;
// Safe chunk size (~600 KB) so each Firestore chunk document stays well below 1 MiB
export const TUEV_FILE_CHUNK_SIZE = 600_000;
export const FIRESTORE_FILE_CHUNK_SIZE = TUEV_FILE_CHUNK_SIZE;
export const EXTERNAL_TUEV_CLUB_OPTION = '__external_club__';

// ================= PURE BUSINESS LOGIC =================

export function validateOzmPostInput(input: {
  title: string;
  content: string;
  includePoll?: boolean;
  pollQuestion?: string;
  pollOptions?: string[];
}): { valid: boolean; error?: string } {
  if (!input.title.trim()) {
    return { valid: false, error: 'Bitte gib einen Titel für das Thema ein.' };
  }
  if (!input.content.trim()) {
    return { valid: false, error: 'Bitte gib einen Inhalt bzw. eine Beschreibung ein.' };
  }
  if (input.includePoll) {
    if (!input.pollQuestion || !input.pollQuestion.trim()) {
      return { valid: false, error: 'Bitte gib eine Abstimmungs-Frage ein.' };
    }
    const validOpts = (input.pollOptions || []).map(o => o.trim()).filter(Boolean);
    if (validOpts.length < 2) {
      return { valid: false, error: 'Eine Abstimmung benötigt mindestens 2 Antwort-Optionen.' };
    }
  }
  return { valid: true };
}

export function toggleOzmPollVote(
  poll: Poll,
  userId: string,
  optionId: string
): Poll {
  const isMultiple = Boolean(poll.allowMultiple);

  const updatedOptions = poll.options.map(opt => {
    const userAlreadyVoted = opt.votes.includes(userId);
    if (isMultiple) {
      if (opt.id === optionId) {
        return {
          ...opt,
          votes: userAlreadyVoted
            ? opt.votes.filter(id => id !== userId)
            : [...opt.votes, userId],
        };
      }
      return opt;
    } else {
      const votesWithoutUser = opt.votes.filter(id => id !== userId);
      if (opt.id === optionId) {
        return {
          ...opt,
          votes: userAlreadyVoted ? votesWithoutUser : [...votesWithoutUser, userId],
        };
      }
      return { ...opt, votes: votesWithoutUser };
    }
  });

  return {
    ...poll,
    options: updatedOptions,
  };
}

export function validateWurfmaterialInput(input: {
  name: string;
  contactName: string;
  fileName?: string;
  fileData?: string;
  chunkCount?: number;
}): { valid: boolean; error?: string } {
  if (!input.name.trim()) {
    return { valid: false, error: 'Bitte gib einen Namen für den Katalog ein.' };
  }
  if (!input.contactName.trim()) {
    return { valid: false, error: 'Bitte gib einen Ansprechpartner / Kontakt an.' };
  }
  const hasFileContent = Boolean(input.fileData) || (input.chunkCount || 0) > 0;
  if (!input.fileName || !hasFileContent) {
    return { valid: false, error: 'Bitte ziehe eine Katalog-Datei (z. B. PDF) hinein oder wähle sie aus.' };
  }
  return { valid: true };
}

/**
 * Generates N time slots starting at `startTime` (HH:MM) spaced by `intervalMinutes`.
 */
export function generateTuevSlots(
  count: number,
  startTime = '09:00',
  intervalMinutes = 30,
  idPrefix = 'slot'
): TuevSlot[] {
  const safeCount = Math.max(1, Math.min(40, Math.floor(count || 1)));
  const safeInterval = Math.max(5, Math.min(240, Math.floor(intervalMinutes || 30)));

  const match = startTime.match(/^(\d{1,2}):(\d{2})$/);
  const baseHours = match ? Math.min(23, Math.max(0, parseInt(match[1], 10))) : 9;
  const baseMinutes = match ? Math.min(59, Math.max(0, parseInt(match[2], 10))) : 0;
  let totalMinutes = baseHours * 60 + baseMinutes;

  const slots: TuevSlot[] = [];
  for (let i = 0; i < safeCount; i++) {
    const wrappedMinutes = totalMinutes % (24 * 60);
    const h = String(Math.floor(wrappedMinutes / 60)).padStart(2, '0');
    const m = String(wrappedMinutes % 60).padStart(2, '0');
    slots.push({
      id: `${idPrefix}-${i + 1}-${Date.now()}`,
      time: `${h}:${m}`,
    });
    totalMinutes += safeInterval;
  }

  return slots;
}

/**
 * Resizes an existing slot array to match targetCount while preserving booked slots and existing times.
 */
export function resizeTuevSlots(
  currentSlots: TuevSlot[],
  targetCount: number,
  intervalMinutes = 30
): TuevSlot[] {
  const safeTarget = Math.max(1, Math.min(40, Math.floor(targetCount || 1)));
  if (currentSlots.length === safeTarget) return currentSlots;
  if (currentSlots.length > safeTarget) {
    return currentSlots.slice(0, safeTarget);
  }

  const next = [...currentSlots];
  const lastSlotTime = currentSlots[currentSlots.length - 1]?.time || '09:00';
  const match = lastSlotTime.match(/^(\d{1,2}):(\d{2})$/);
  let nextTotalMinutes = match
    ? parseInt(match[1], 10) * 60 + parseInt(match[2], 10) + intervalMinutes
    : 9 * 60;

  while (next.length < safeTarget) {
    const wrapped = nextTotalMinutes % (24 * 60);
    const h = String(Math.floor(wrapped / 60)).padStart(2, '0');
    const m = String(wrapped % 60).padStart(2, '0');
    next.push({
      id: `slot-${next.length + 1}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      time: `${h}:${m}`,
    });
    nextTotalMinutes += intervalMinutes;
  }

  return next;
}

export function validateTuevAppointmentInput(input: {
  date: string;
  title: string;
  slots: TuevSlot[];
}): { valid: boolean; error?: string } {
  if (!input.date.trim()) {
    return { valid: false, error: 'Bitte wähle ein Datum für den TÜV-Termin.' };
  }
  if (!input.title.trim()) {
    return { valid: false, error: 'Bitte gib einen Titel für den TÜV-Termin ein.' };
  }
  if (!input.slots || input.slots.length === 0) {
    return { valid: false, error: 'Mindestens ein Zeitslot muss angelegt werden.' };
  }
  for (let i = 0; i < input.slots.length; i++) {
    if (!/^\d{2}:\d{2}$/.test(input.slots[i].time)) {
      return { valid: false, error: `Bitte gib eine gültige Uhrzeit für Slot ${i + 1} an.` };
    }
  }
  return { valid: true };
}

export function splitDataUrlIntoChunks(
  dataUrl: string,
  chunkSize = TUEV_FILE_CHUNK_SIZE
): string[] {
  if (!dataUrl) return [];
  const safeSize = Math.max(1024, Math.floor(chunkSize));
  const chunks: string[] = [];
  for (let i = 0; i < dataUrl.length; i += safeSize) {
    chunks.push(dataUrl.slice(i, i + safeSize));
  }
  return chunks;
}

export function assembleDataUrlFromChunks(
  chunks: Array<{ chunkIndex: number; data: string }>
): string {
  return [...chunks]
    .sort((a, b) => a.chunkIndex - b.chunkIndex)
    .map(c => c.data)
    .join('');
}

export function validateTuevSlotFileData(fileData: string): {
  valid: boolean;
  error?: string;
} {
  if (!fileData) {
    return { valid: false, error: 'Die ausgewählte Datei ist leer.' };
  }
  return { valid: true };
}

export function resolveTuevBookingClub(params: {
  isPraesidium: boolean;
  userClubId?: string;
  clubs: Array<{ id: string; name: string }>;
  selectedClubOption?: string;
  externalClubName?: string;
}):
  | { ok: true; clubId: string; clubName: string; isExternalClub: boolean }
  | { ok: false; error: string } {
  const { isPraesidium, userClubId, clubs, selectedClubOption, externalClubName } = params;

  if (!isPraesidium) {
    const ownClub = clubs.find(c => c.id === userClubId);
    if (!ownClub) {
      return {
        ok: false,
        error: 'Deinem Profil ist kein gültiger Mitgliedsverein zugeordnet.',
      };
    }
    return {
      ok: true,
      clubId: ownClub.id,
      clubName: ownClub.name,
      isExternalClub: false,
    };
  }

  if (selectedClubOption === EXTERNAL_TUEV_CLUB_OPTION) {
    const trimmed = (externalClubName || '').trim();
    if (trimmed.length < 2) {
      return {
        ok: false,
        error: 'Bitte gib den Namen des Vereins (Nicht-Narrenkreismitglied) ein.',
      };
    }
    return {
      ok: true,
      clubId: 'external',
      clubName: trimmed,
      isExternalClub: true,
    };
  }

  const chosen =
    clubs.find(c => c.id === selectedClubOption) ||
    clubs.find(c => c.id === userClubId);
  if (!chosen) {
    return {
      ok: false,
      error: 'Bitte wähle einen Verein aus.',
    };
  }
  return {
    ok: true,
    clubId: chosen.id,
    clubName: chosen.name,
    isExternalClub: false,
  };
}

export function bookTuevSlot(
  appointment: TuevAppointment,
  slotId: string,
  booking: {
    userId: string;
    userName: string;
    clubId: string;
    clubName: string;
    isExternalClub?: boolean;
    vehicleNote?: string;
    brauchtumsgutachten?: TuevSlotAttachmentMeta;
    verlaengerung?: TuevSlotAttachmentMeta;
    bookedAt?: string;
  }
): { ok: boolean; appointment: TuevAppointment; error?: string } {
  const targetSlot = appointment.slots.find(s => s.id === slotId);
  if (!targetSlot) {
    return { ok: false, appointment, error: 'Zeitslot nicht gefunden.' };
  }
  if (targetSlot.bookedByUserId) {
    return { ok: false, appointment, error: 'Dieser Zeitslot ist bereits vergeben.' };
  }

  const nowIso = booking.bookedAt || new Date().toISOString();
  const updatedSlots: TuevSlot[] = appointment.slots.map(slot =>
    slot.id === slotId
      ? {
          id: slot.id,
          time: slot.time,
          bookedByUserId: booking.userId,
          bookedByUserName: booking.userName,
          bookedClubId: booking.clubId,
          bookedClubName: booking.clubName,
          ...(booking.isExternalClub ? { isExternalClub: true } : {}),
          bookedAt: nowIso,
          ...(booking.vehicleNote?.trim() ? { vehicleNote: booking.vehicleNote.trim() } : {}),
          ...(booking.brauchtumsgutachten ? { brauchtumsgutachten: booking.brauchtumsgutachten } : {}),
          ...(booking.verlaengerung ? { verlaengerung: booking.verlaengerung } : {}),
        }
      : slot
  );

  return {
    ok: true,
    appointment: {
      ...appointment,
      slots: updatedSlots,
      updatedAt: nowIso,
    },
  };
}

export function updateTuevSlotDocuments(
  appointment: TuevAppointment,
  slotId: string,
  actingUserId: string,
  isAdmin: boolean,
  updates: {
    vehicleNote?: string;
    brauchtumsgutachten?: TuevSlotAttachmentMeta | null;
    verlaengerung?: TuevSlotAttachmentMeta | null;
  }
): {
  ok: boolean;
  appointment: TuevAppointment;
  removedFileIds: string[];
  error?: string;
} {
  const targetSlot = appointment.slots.find(s => s.id === slotId);
  if (!targetSlot) {
    return { ok: false, appointment, removedFileIds: [], error: 'Zeitslot nicht gefunden.' };
  }
  if (!targetSlot.bookedByUserId) {
    return { ok: false, appointment, removedFileIds: [], error: 'Dieser Zeitslot ist noch nicht gebucht.' };
  }
  if (!isAdmin && targetSlot.bookedByUserId !== actingUserId) {
    return {
      ok: false,
      appointment,
      removedFileIds: [],
      error: 'Nur der Buchende oder das Präsidium darf Dokumente dieses Slots ändern.',
    };
  }

  const removedFileIds: string[] = [];
  if (
    updates.brauchtumsgutachten !== undefined &&
    targetSlot.brauchtumsgutachten &&
    targetSlot.brauchtumsgutachten.fileId !== updates.brauchtumsgutachten?.fileId
  ) {
    removedFileIds.push(targetSlot.brauchtumsgutachten.fileId);
  }
  if (
    updates.verlaengerung !== undefined &&
    targetSlot.verlaengerung &&
    targetSlot.verlaengerung.fileId !== updates.verlaengerung?.fileId
  ) {
    removedFileIds.push(targetSlot.verlaengerung.fileId);
  }

  const nextGutachten =
    updates.brauchtumsgutachten === undefined
      ? targetSlot.brauchtumsgutachten
      : updates.brauchtumsgutachten || undefined;

  const nextVerlaengerung =
    updates.verlaengerung === undefined
      ? targetSlot.verlaengerung
      : updates.verlaengerung || undefined;

  const nextVehicleNote =
    updates.vehicleNote === undefined
      ? targetSlot.vehicleNote
      : updates.vehicleNote.trim() || undefined;

  const nowIso = new Date().toISOString();
  const updatedSlots: TuevSlot[] = appointment.slots.map(slot => {
    if (slot.id !== slotId) return slot;
    return {
      id: slot.id,
      time: slot.time,
      bookedByUserId: slot.bookedByUserId,
      bookedByUserName: slot.bookedByUserName,
      bookedClubId: slot.bookedClubId,
      bookedClubName: slot.bookedClubName,
      ...(slot.isExternalClub ? { isExternalClub: true } : {}),
      bookedAt: slot.bookedAt,
      ...(nextVehicleNote ? { vehicleNote: nextVehicleNote } : {}),
      ...(nextGutachten ? { brauchtumsgutachten: nextGutachten } : {}),
      ...(nextVerlaengerung ? { verlaengerung: nextVerlaengerung } : {}),
    };
  });

  return {
    ok: true,
    appointment: {
      ...appointment,
      slots: updatedSlots,
      updatedAt: nowIso,
    },
    removedFileIds,
  };
}

export function cancelTuevSlotBooking(
  appointment: TuevAppointment,
  slotId: string,
  actingUserId: string,
  isAdmin: boolean
): {
  ok: boolean;
  appointment: TuevAppointment;
  removedFileIds?: string[];
  error?: string;
} {
  const targetSlot = appointment.slots.find(s => s.id === slotId);
  if (!targetSlot) {
    return { ok: false, appointment, error: 'Zeitslot nicht gefunden.' };
  }
  if (!targetSlot.bookedByUserId) {
    return { ok: false, appointment, error: 'Dieser Zeitslot ist bereits frei.' };
  }
  if (!isAdmin && targetSlot.bookedByUserId !== actingUserId) {
    return {
      ok: false,
      appointment,
      error: 'Nur der Buchende oder das Präsidium darf diese Buchung stornieren.',
    };
  }

  const removedFileIds: string[] = [];
  if (targetSlot.brauchtumsgutachten?.fileId) {
    removedFileIds.push(targetSlot.brauchtumsgutachten.fileId);
  }
  if (targetSlot.verlaengerung?.fileId) {
    removedFileIds.push(targetSlot.verlaengerung.fileId);
  }

  const updatedSlots: TuevSlot[] = appointment.slots.map(slot =>
    slot.id === slotId
      ? {
          id: slot.id,
          time: slot.time,
        }
      : slot
  );

  return {
    ok: true,
    appointment: {
      ...appointment,
      slots: updatedSlots,
      updatedAt: new Date().toISOString(),
    },
    removedFileIds,
  };
}

export interface TuevDocumentViewer {
  userId: string;
  clubId?: string;
  isAdmin: boolean;
}

/**
 * Only the club that booked a slot (or the booking user) and Präsidium admins
 * may view, download, or export documents attached to that slot.
 */
export function canViewTuevSlotDocuments(
  slot: Pick<TuevSlot, 'bookedByUserId' | 'bookedClubId' | 'isExternalClub'>,
  viewer: TuevDocumentViewer
): boolean {
  if (!slot.bookedByUserId) return false;
  if (viewer.isAdmin) return true;
  if (slot.bookedByUserId === viewer.userId) return true;
  if (
    !slot.isExternalClub &&
    Boolean(viewer.clubId) &&
    Boolean(slot.bookedClubId) &&
    slot.bookedClubId === viewer.clubId
  ) {
    return true;
  }
  return false;
}

export function collectTuevAppointmentFileIds(
  appointment: TuevAppointment,
  viewer?: TuevDocumentViewer
): string[] {
  const ids: string[] = [];
  for (const slot of appointment.slots) {
    if (viewer && !canViewTuevSlotDocuments(slot, viewer)) {
      continue;
    }
    if (slot.brauchtumsgutachten?.fileId) ids.push(slot.brauchtumsgutachten.fileId);
    if (slot.verlaengerung?.fileId) ids.push(slot.verlaengerung.fileId);
  }
  return ids;
}

export function summarizeTuevAppointment(appointment: TuevAppointment): {
  totalSlots: number;
  bookedCount: number;
  freeCount: number;
} {
  const totalSlots = appointment.slots.length;
  const bookedCount = appointment.slots.filter(s => Boolean(s.bookedByUserId)).length;
  return {
    totalSlots,
    bookedCount,
    freeCount: Math.max(0, totalSlots - bookedCount),
  };
}

export function validateOzmFileInput(input: {
  title: string;
  mode: OzmFileMode;
  textContent?: string;
  fileName?: string;
  fileData?: string;
  chunkCount?: number;
}): { valid: boolean; error?: string } {
  if (!input.title.trim()) {
    return { valid: false, error: 'Bitte gib eine Überschrift ein (Pflichtfeld).' };
  }
  if (input.mode === 'created') {
    if (!input.textContent || !input.textContent.trim()) {
      return { valid: false, error: 'Bitte gib den Inhalt für das Dokument ein.' };
    }
    return { valid: true };
  }
  const hasFileContent = Boolean(input.fileData) || (input.chunkCount || 0) > 0;
  if (!input.fileName || !hasFileContent) {
    return { valid: false, error: 'Bitte ziehe eine Datei hinein oder wähle sie aus.' };
  }
  return { valid: true };
}

export function buildDownloadableTextFileName(title: string): string {
  const slug = title
    .trim()
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return `${slug || 'dokument'}.txt`;
}

export function detectOzmFileBadge(file: Pick<OberzugmarschallFile, 'mode' | 'fileName' | 'fileType'>): string {
  if (file.mode === 'created') return 'Direkt erstellt';
  const name = (file.fileName || '').toLowerCase();
  const type = (file.fileType || '').toLowerCase();
  if (name.endsWith('.pdf') || type.includes('pdf')) return 'PDF';
  if (name.endsWith('.xlsx') || name.endsWith('.xls') || name.endsWith('.csv') || type.includes('spreadsheet') || type.includes('excel')) return 'Excel';
  if (name.endsWith('.docx') || name.endsWith('.doc') || type.includes('word')) return 'Word';
  if (type.includes('image') || /\.(png|jpe?g|webp|gif)$/i.test(name)) return 'Bild';
  if (name.endsWith('.txt') || name.endsWith('.md') || type.startsWith('text/')) return 'Text';
  return 'Datei';
}
