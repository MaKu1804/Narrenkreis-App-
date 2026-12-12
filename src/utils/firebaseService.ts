import { 
  collection, 
  doc, 
  setDoc, 
  deleteDoc, 
  deleteField,
  getDoc,
  getDocs, 
  onSnapshot,
  query,
  where,
  limit
} from 'firebase/firestore';
import { db, auth } from './firebase';
import {
  sanitizeUserProfileForClient,
  sanitizeUsersForClient,
  normalizeLoginNameKey,
  normalizeEmail,
  isValidEmail,
  LegacyUserRecord,
  ExistingAuthMappingSnapshot,
} from './authLogic';
import { 
  Club, 
  UserProfile, 
  MeetingProtocol, 
  ForumPost, 
  Excursion, 
  SentEmail,
  VereinigungEntry,
  VereinigungSettings,
  SentEmailMigrationPreview,
  SentEmailMigrationResult,
  buildCompleteRecipientEmails,
  doesSentEmailNeedRecipientBackfill,
  computeSentEmailMigrationPreview,
} from './clubLogic';
import {
  OzmForumPost,
  WurfmaterialCatalog,
  TuevAppointment,
  TuevSlotFile,
  OberzugmarschallFile,
  FIRESTORE_FILE_CHUNK_SIZE,
  splitDataUrlIntoChunks,
  assembleDataUrlFromChunks,
} from './oberzugmarschallLogic';
import {
  FILE_CHUNK_CHAR_LIMIT,
  StoredFileParentCollection,
  StoredFileMetadata,
  FileMigrationPreview,
  FileMigrationResult,
  splitPayloadIntoFileChunks,
  assembleFileChunks,
  buildDeterministicFileId,
  doesProtocolNeedFileMigration,
  doesVereinigungEntryNeedFileMigration,
  computeFileMigrationPreview,
} from './fileStorageLogic';
import { 
  INITIAL_CLUBS, 
  INITIAL_USERS, 
  INITIAL_PROTOCOLS, 
  INITIAL_FORUM_POSTS, 
  INITIAL_EXCURSIONS, 
  INITIAL_SENT_EMAILS 
} from '../data/mockData';

// ================= ERROR HANDLING AS PER SKILL =================

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const currentUser = auth.currentUser;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: currentUser?.uid ?? null,
      email: currentUser?.email ?? null,
      emailVerified: currentUser?.emailVerified ?? null,
      isAnonymous: currentUser?.isAnonymous ?? null,
      tenantId: currentUser?.tenantId ?? null,
      providerInfo:
        currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  return errInfo;
}

// ================= SYNC & SEEDING =================

/**
 * Initialisiert die Cloud-Datenbank mit den 11 offiziellen Vereinen
 * und Standard-Daten, falls Sammlungen noch leer sind.
 */
export async function initializeFirestoreData() {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return;
  }
  const isAlreadyInit = localStorage.getItem('narrenkreis_firestore_seeded_v3_clean') === 'true';
  if (isAlreadyInit) {
    return;
  }

  try {
    // 1. Clubs prüfen & initialisieren
    const clubsSnap = await getDocs(collection(db, 'clubs'));
    if (clubsSnap.empty) {
      console.log('[Firestore] Initialisiere 11 Vereine in Firestore...');
      for (const club of INITIAL_CLUBS) {
        await setDoc(doc(db, 'clubs', club.id), sanitizeForFirestore(club), { merge: true });
      }
    } else {
      const existingClubsById = new Map(clubsSnap.docs.map(d => [d.id, d.data() as Club]));
      for (const club of INITIAL_CLUBS) {
        const existingClub = existingClubsById.get(club.id);
        if (!existingClub) {
          await setDoc(doc(db, 'clubs', club.id), sanitizeForFirestore(club), { merge: true });
        } else if (club.website && !existingClub.website) {
          // Enrich existing club documents with official website only when missing
          await setDoc(doc(db, 'clubs', club.id), { website: club.website }, { merge: true });
        }
      }
    }

    // 2. Users prüfen & initialisieren
    const usersSnap = await getDocs(collection(db, 'users'));
    if (usersSnap.empty) {
      console.log('[Firestore] Initialisiere Benutzer in Firestore...');
      for (const user of INITIAL_USERS) {
        await setDoc(doc(db, 'users', user.id), sanitizeForFirestore(user), { merge: true });
      }
    }

    // 3. Protokolle prüfen & initialisieren
    const seedMetaRef = doc(db, 'system', 'seed_state');
    const seedMetaSnap = await getDoc(seedMetaRef);
    const hasBeenSeeded = seedMetaSnap.exists() && seedMetaSnap.data()?.protocolsSeeded === true;

    if (!hasBeenSeeded) {
      const protocolsSnap = await getDocs(collection(db, 'protocols'));
      if (protocolsSnap.empty) {
        for (const proto of INITIAL_PROTOCOLS) {
          await setDoc(doc(db, 'protocols', proto.id), sanitizeForFirestore(proto), { merge: true });
        }
      }
      await setDoc(seedMetaRef, { protocolsSeeded: true }, { merge: true });
    }

    if (auth.currentUser) {
      localStorage.setItem('narrenkreis_firestore_seeded_v3_clean', 'true');
    }
  } catch (err) {
    console.warn('[Firestore Seeding Notice]:', err);
  }
}

// ================= REAL-TIME SUBSCRIPTIONS & DIRECT SYNC =================

/**
 * Loads public clubs catalog once from Firestore (allowed even without sign-in)
 * without writing anything to localStorage. Returns null if empty or unreachable.
 */
export async function dbLoadClubsOnce(): Promise<Club[] | null> {
  try {
    const snap = await getDocs(collection(db, 'clubs'));
    if (snap.empty) {
      return null;
    }
    const list: Club[] = [];
    snap.forEach((docSnap) => {
      const c = docSnap.data() as Club;
      const init = INITIAL_CLUBS.find(
        (i) =>
          i.id === c.id ||
          i.name.toLowerCase() === (c.name || '').toLowerCase() ||
          (i.shortName &&
            c.shortName &&
            i.shortName.toLowerCase() === c.shortName.toLowerCase())
      );
      list.push({
        ...c,
        website: c.website || init?.website,
      });
    });
    return list.length > 0 ? list : null;
  } catch (err) {
    console.warn('[Firestore dbLoadClubsOnce Hinweis]:', err);
    return null;
  }
}

function getScopedAuthTokenEmail(fallbackEmail?: string): string {
  return normalizeEmail(auth.currentUser?.email || fallbackEmail || '');
}

async function fetchScopedSentEmails(params: {
  isPraesidium?: boolean;
  profileId?: string;
  userEmail?: string;
}): Promise<SentEmail[]> {
  if (params.isPraesidium) {
    const snap = await getDocs(collection(db, 'sentEmails'));
    const list: SentEmail[] = [];
    snap.forEach((d) => {
      const data = d.data() as SentEmail;
      list.push({ ...data, id: data.id || d.id });
    });
    list.sort((a, b) => new Date(b.sentAt).getTime() - new Date(a.sentAt).getTime());
    return list;
  }

  const profileId = (params.profileId || '').trim();
  const tokenEmail = getScopedAuthTokenEmail(params.userEmail);
  const queries: Array<ReturnType<typeof getDocs>> = [];

  if (profileId) {
    queries.push(
      getDocs(query(collection(db, 'sentEmails'), where('senderUserId', '==', profileId)))
    );
  }
  if (tokenEmail) {
    queries.push(
      getDocs(
        query(collection(db, 'sentEmails'), where('recipientEmails', 'array-contains', tokenEmail))
      )
    );
  }

  if (queries.length === 0) {
    return [];
  }

  const snapshots = await Promise.all(queries);
  const byId = new Map<string, SentEmail>();
  for (const snap of snapshots) {
    snap.forEach((d) => {
      const data = d.data() as SentEmail;
      const id = data.id || d.id;
      byId.set(id, { ...data, id });
    });
  }

  const merged = Array.from(byId.values());
  merged.sort((a, b) => new Date(b.sentAt).getTime() - new Date(a.sentAt).getTime());
  return merged;
}

export async function syncAllFromFirestore(options?: {
  includeVereinigung?: boolean;
  isPraesidium?: boolean;
  profileId?: string;
  userEmail?: string;
}): Promise<{
  users: UserProfile[];
  clubs: Club[];
  protocols: MeetingProtocol[];
  forumPosts: ForumPost[];
  excursions: Excursion[];
  sentEmails: SentEmail[];
  vereinigungEntries: VereinigungEntry[];
  vereinigungSettings: VereinigungSettings;
  ozmForumPosts: OzmForumPost[];
  wurfmaterialCatalogs: WurfmaterialCatalog[];
  tuevAppointments: TuevAppointment[];
  tuevSlotFiles: TuevSlotFile[];
  ozmFiles: OberzugmarschallFile[];
}> {
  const includeVereinigung = Boolean(options?.includeVereinigung);
  try {
    const [
      uSnap,
      cSnap,
      pSnap,
      fSnap,
      eSnap,
      scopedSentEmails,
      vSnap,
      vsSnap,
      ozmPostSnap,
      wurfSnap,
      tuevSnap,
      tuevFileSnap,
      ozmFileSnap,
    ] = await Promise.all([
      getDocs(collection(db, 'users')),
      getDocs(collection(db, 'clubs')),
      getDocs(collection(db, 'protocols')),
      getDocs(collection(db, 'forumPosts')),
      getDocs(collection(db, 'excursions')),
      fetchScopedSentEmails({
        isPraesidium: options?.isPraesidium,
        profileId: options?.profileId,
        userEmail: options?.userEmail,
      }),
      includeVereinigung ? getDocs(collection(db, 'vereinigungEntries')) : Promise.resolve(null),
      includeVereinigung
        ? getDoc(doc(db, 'vereinigungSettings', 'vereinigung_config'))
        : Promise.resolve(null),
      getDocs(collection(db, 'ozmForumPosts')),
      getDocs(collection(db, 'wurfmaterialCatalogs')),
      getDocs(collection(db, 'tuevAppointments')),
      getDocs(collection(db, 'tuevSlotFiles')),
      getDocs(collection(db, 'ozmFiles')),
    ]);

    const users: UserProfile[] = [];
    uSnap.forEach(d => users.push(sanitizeUserProfileForClient(d.data() as UserProfile)));

    const clubs: Club[] = [];
    cSnap.forEach(d => clubs.push(d.data() as Club));

    let deletedLocal: string[] = [];
    try {
      deletedLocal = JSON.parse(localStorage.getItem('narrenkreis_bruchsal_v3_clean_deleted_protocols') || '[]');
    } catch {}

    const protocols: MeetingProtocol[] = [];
    pSnap.forEach(d => {
      const data = d.data() as MeetingProtocol;
      if (!deletedLocal.includes(data.id)) {
        protocols.push(data);
      }
    });
    protocols.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

    const forumPosts: ForumPost[] = [];
    fSnap.forEach(d => forumPosts.push(d.data() as ForumPost));
    forumPosts.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    const excursions: Excursion[] = [];
    eSnap.forEach(d => excursions.push(d.data() as Excursion));
    excursions.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

    const sentEmails: SentEmail[] = scopedSentEmails;

    const vereinigungEntries: VereinigungEntry[] = [];
    if (vSnap) {
      vSnap.forEach(d => vereinigungEntries.push(d.data() as VereinigungEntry));
      vereinigungEntries.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime() || new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    }

    const vereinigungSettings: VereinigungSettings = vsSnap && vsSnap.exists()
      ? (vsSnap.data() as VereinigungSettings)
      : { id: 'vereinigung_config', notificationEmails: [] };

    const ozmForumPosts: OzmForumPost[] = [];
    ozmPostSnap.forEach(d => ozmForumPosts.push(d.data() as OzmForumPost));
    ozmForumPosts.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    const wurfmaterialCatalogs: WurfmaterialCatalog[] = [];
    wurfSnap.forEach(d => wurfmaterialCatalogs.push(d.data() as WurfmaterialCatalog));
    wurfmaterialCatalogs.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    const tuevAppointments: TuevAppointment[] = [];
    tuevSnap.forEach(d => tuevAppointments.push(d.data() as TuevAppointment));
    tuevAppointments.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

    const tuevSlotFiles: TuevSlotFile[] = [];
    tuevFileSnap.forEach(d => tuevSlotFiles.push(d.data() as TuevSlotFile));

    const ozmFiles: OberzugmarschallFile[] = [];
    ozmFileSnap.forEach(d => ozmFiles.push(d.data() as OberzugmarschallFile));
    ozmFiles.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    return {
      users,
      clubs,
      protocols,
      forumPosts,
      excursions,
      sentEmails,
      vereinigungEntries,
      vereinigungSettings,
      ozmForumPosts,
      wurfmaterialCatalogs,
      tuevAppointments,
      tuevSlotFiles,
      ozmFiles
    };
  } catch (err) {
    console.error('[Firestore syncAllFromFirestore Fehler]:', err);
    throw err;
  }
}

export function subscribeToUsers(onUpdate: (users: UserProfile[]) => void) {
  return onSnapshot(collection(db, 'users'), (snapshot) => {
    if (!snapshot.empty) {
      const list: UserProfile[] = [];
      snapshot.forEach(docSnap => {
        list.push(sanitizeUserProfileForClient(docSnap.data() as UserProfile));
      });
      onUpdate(sanitizeUsersForClient(list));
    }
  }, (err) => {
    handleFirestoreError(err, OperationType.GET, 'users');
  });
}

export function subscribeToClubs(onUpdate: (clubs: Club[]) => void) {
  return onSnapshot(collection(db, 'clubs'), (snapshot) => {
    if (!snapshot.empty) {
      const list: Club[] = [];
      snapshot.forEach(docSnap => {
        list.push(docSnap.data() as Club);
      });
      onUpdate(list);
    }
  }, (err) => {
    handleFirestoreError(err, OperationType.GET, 'clubs');
  });
}

export function subscribeToProtocols(onUpdate: (protocols: MeetingProtocol[]) => void) {
  return onSnapshot(collection(db, 'protocols'), (snapshot) => {
    let deletedLocal: string[] = [];
    try {
      deletedLocal = JSON.parse(localStorage.getItem('narrenkreis_bruchsal_v3_clean_deleted_protocols') || '[]');
    } catch {
      // ignore
    }

    const list: MeetingProtocol[] = [];
    snapshot.forEach(docSnap => {
      const data = docSnap.data() as MeetingProtocol;
      if (!deletedLocal.includes(data.id)) {
        list.push(data);
      }
    });
    // Sortieren nach Datum absteigend
    list.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
    onUpdate(list);
  }, (err) => {
    console.error('[Firestore Protocols Snapshot Fehler]:', err);
  });
}

export function subscribeToForum(onUpdate: (posts: ForumPost[]) => void) {
  return onSnapshot(collection(db, 'forumPosts'), (snapshot) => {
    const list: ForumPost[] = [];
    snapshot.forEach(docSnap => {
      list.push(docSnap.data() as ForumPost);
    });
    list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    onUpdate(list);
  }, (err) => {
    console.error('[Firestore Forum Snapshot Fehler]:', err);
  });
}

export function subscribeToExcursions(onUpdate: (excursions: Excursion[]) => void) {
  return onSnapshot(collection(db, 'excursions'), (snapshot) => {
    const list: Excursion[] = [];
    snapshot.forEach(docSnap => {
      list.push(docSnap.data() as Excursion);
    });
    list.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
    onUpdate(list);
  }, (err) => {
    console.error('[Firestore Excursions Snapshot Fehler]:', err);
  });
}

export function subscribeToSentEmails(
  params: {
    isPraesidium: boolean;
    profileId?: string;
    userEmail?: string;
  },
  onUpdate: (emails: SentEmail[]) => void
): () => void {
  if (params.isPraesidium) {
    return onSnapshot(
      collection(db, 'sentEmails'),
      (snapshot) => {
        const list: SentEmail[] = [];
        snapshot.forEach((docSnap) => {
          const data = docSnap.data() as SentEmail;
          list.push({ ...data, id: data.id || docSnap.id });
        });
        list.sort((a, b) => new Date(b.sentAt).getTime() - new Date(a.sentAt).getTime());
        onUpdate(list);
      },
      (err) => {
        handleFirestoreError(err, OperationType.GET, 'sentEmails');
      }
    );
  }

  const profileId = (params.profileId || '').trim();
  const tokenEmail = getScopedAuthTokenEmail(params.userEmail);
  const sentMap = new Map<string, SentEmail>();
  const receivedMap = new Map<string, SentEmail>();

  const emitMerged = () => {
    const merged = new Map<string, SentEmail>();
    sentMap.forEach((val, key) => merged.set(key, val));
    receivedMap.forEach((val, key) => merged.set(key, val));
    const list = Array.from(merged.values());
    list.sort((a, b) => new Date(b.sentAt).getTime() - new Date(a.sentAt).getTime());
    onUpdate(list);
  };

  const unsubscribers: Array<() => void> = [];

  if (profileId) {
    const sentQ = query(
      collection(db, 'sentEmails'),
      where('senderUserId', '==', profileId)
    );
    unsubscribers.push(
      onSnapshot(
        sentQ,
        (snapshot) => {
          sentMap.clear();
          snapshot.forEach((docSnap) => {
            const data = docSnap.data() as SentEmail;
            const id = data.id || docSnap.id;
            sentMap.set(id, { ...data, id });
          });
          emitMerged();
        },
        (err) => {
          handleFirestoreError(err, OperationType.GET, 'sentEmails(sender)');
        }
      )
    );
  }

  if (tokenEmail) {
    const inboxQ = query(
      collection(db, 'sentEmails'),
      where('recipientEmails', 'array-contains', tokenEmail)
    );
    unsubscribers.push(
      onSnapshot(
        inboxQ,
        (snapshot) => {
          receivedMap.clear();
          snapshot.forEach((docSnap) => {
            const data = docSnap.data() as SentEmail;
            const id = data.id || docSnap.id;
            receivedMap.set(id, { ...data, id });
          });
          emitMerged();
        },
        (err) => {
          handleFirestoreError(err, OperationType.GET, 'sentEmails(recipient)');
        }
      )
    );
  }

  if (unsubscribers.length === 0) {
    onUpdate([]);
  }

  return () => {
    unsubscribers.forEach((unsub) => unsub());
  };
}

export function subscribeToVereinigungEntries(onUpdate: (entries: VereinigungEntry[]) => void) {
  return onSnapshot(collection(db, 'vereinigungEntries'), (snapshot) => {
    const list: VereinigungEntry[] = [];
    snapshot.forEach(docSnap => {
      list.push(docSnap.data() as VereinigungEntry);
    });
    list.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime() || new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    onUpdate(list);
  }, (err) => {
    handleFirestoreError(err, OperationType.GET, 'vereinigungEntries');
  });
}

export function subscribeToVereinigungSettings(onUpdate: (settings: VereinigungSettings) => void) {
  return onSnapshot(doc(db, 'vereinigungSettings', 'vereinigung_config'), (snapshot) => {
    if (snapshot.exists()) {
      onUpdate(snapshot.data() as VereinigungSettings);
    } else {
      onUpdate({ id: 'vereinigung_config', notificationEmails: [] });
    }
  }, (err) => {
    handleFirestoreError(err, OperationType.GET, 'vereinigungSettings/vereinigung_config');
  });
}

export function subscribeToOzmForumPosts(onUpdate: (posts: OzmForumPost[]) => void) {
  return onSnapshot(collection(db, 'ozmForumPosts'), (snapshot) => {
    const list: OzmForumPost[] = [];
    snapshot.forEach(docSnap => {
      list.push(docSnap.data() as OzmForumPost);
    });
    list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    onUpdate(list);
  }, (err) => {
    handleFirestoreError(err, OperationType.GET, 'ozmForumPosts');
  });
}

export function subscribeToWurfmaterialCatalogs(onUpdate: (catalogs: WurfmaterialCatalog[]) => void) {
  return onSnapshot(collection(db, 'wurfmaterialCatalogs'), (snapshot) => {
    const list: WurfmaterialCatalog[] = [];
    snapshot.forEach(docSnap => {
      list.push(docSnap.data() as WurfmaterialCatalog);
    });
    list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    onUpdate(list);
  }, (err) => {
    handleFirestoreError(err, OperationType.GET, 'wurfmaterialCatalogs');
  });
}

export function subscribeToTuevAppointments(onUpdate: (appointments: TuevAppointment[]) => void) {
  return onSnapshot(collection(db, 'tuevAppointments'), (snapshot) => {
    const list: TuevAppointment[] = [];
    snapshot.forEach(docSnap => {
      list.push(docSnap.data() as TuevAppointment);
    });
    list.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
    onUpdate(list);
  }, (err) => {
    handleFirestoreError(err, OperationType.GET, 'tuevAppointments');
  });
}

export function subscribeToTuevSlotFiles(onUpdate: (files: TuevSlotFile[]) => void) {
  return onSnapshot(collection(db, 'tuevSlotFiles'), (snapshot) => {
    const list: TuevSlotFile[] = [];
    snapshot.forEach(docSnap => {
      list.push(docSnap.data() as TuevSlotFile);
    });
    onUpdate(list);
  }, (err) => {
    handleFirestoreError(err, OperationType.GET, 'tuevSlotFiles');
  });
}

export function subscribeToOzmFiles(onUpdate: (files: OberzugmarschallFile[]) => void) {
  return onSnapshot(collection(db, 'ozmFiles'), (snapshot) => {
    const list: OberzugmarschallFile[] = [];
    snapshot.forEach(docSnap => {
      list.push(docSnap.data() as OberzugmarschallFile);
    });
    list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    onUpdate(list);
  }, (err) => {
    handleFirestoreError(err, OperationType.GET, 'ozmFiles');
  });
}

// ================= HELPER: SANITIZE FOR FIRESTORE =================

/**
 * Entfernt rekursiv alle 'undefined' Werte, da Firestore setDoc()
 * bei Feldern mit dem Wert 'undefined' einen Fehler wirft.
 */
export function sanitizeForFirestore<T>(data: T): T {
  if (data === null || data === undefined) {
    return data;
  }
  if (Array.isArray(data)) {
    return data
      .filter(item => item !== undefined)
      .map(item => sanitizeForFirestore(item)) as unknown as T;
  }
  if (typeof data === 'object') {
    const clean: Record<string, any> = {};
    for (const [key, value] of Object.entries(data)) {
      if (value !== undefined) {
        clean[key] = sanitizeForFirestore(value);
      }
    }
    return clean as T;
  }
  return data;
}

// ================= CRUD MUTATIONS =================

export async function dbSaveUser(user: UserProfile): Promise<void> {
  try {
    const sanitized = sanitizeUserProfileForClient(user);
    const clean = sanitizeForFirestore(sanitized);
    await setDoc(doc(db, 'users', user.id), clean, { merge: true });
  } catch (err) {
    console.error('[Firestore dbSaveUser Fehler]:', err);
  }
}

export async function dbDeleteUser(userId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'users', userId));
  } catch (err) {
    console.error('[Firestore dbDeleteUser Fehler]:', err);
  }
}

// ================= AUTH LOOKUP, LINKING & MIGRATION HELPERS =================

export function isPermissionDeniedError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const code = (error as { code?: unknown }).code;
  const msg = (error as { message?: unknown }).message;
  const codeStr = typeof code === 'string' ? code.toLowerCase() : '';
  const msgStr = typeof msg === 'string' ? msg.toLowerCase() : '';
  return codeStr === 'permission-denied' || msgStr.includes('missing or insufficient permissions');
}

export async function dbGetAllRawUsersForAuth(): Promise<LegacyUserRecord[]> {
  const snap = await getDocs(collection(db, 'users'));
  const records: LegacyUserRecord[] = [];
  snap.forEach((docSnap) => {
    const data = docSnap.data() as Record<string, unknown>;
    records.push({
      id: (typeof data.id === 'string' && data.id) || docSnap.id,
      name: typeof data.name === 'string' ? data.name : '',
      email: typeof data.email === 'string' ? data.email : '',
      authUid: typeof data.authUid === 'string' ? data.authUid : undefined,
      password: data.password,
    });
  });
  return records;
}

export async function dbFindRawUserByEmail(email: string): Promise<LegacyUserRecord | null> {
  const normalized = normalizeEmail(email);
  if (!normalized) return null;

  try {
    const exactQ = query(collection(db, 'users'), where('email', '==', normalized), limit(1));
    const exactSnap = await getDocs(exactQ);
    if (!exactSnap.empty) {
      const d = exactSnap.docs[0];
      const data = d.data() as Record<string, unknown>;
      return {
        id: (typeof data.id === 'string' && data.id) || d.id,
        name: typeof data.name === 'string' ? data.name : '',
        email: typeof data.email === 'string' ? data.email : '',
        authUid: typeof data.authUid === 'string' ? data.authUid : undefined,
        password: data.password,
      };
    }
  } catch (err) {
    console.warn('[Firestore Email-Query Hinweis]:', err);
  }

  // Fallback for legacy profiles stored with mixed-case email
  const all = await dbGetAllRawUsersForAuth();
  return all.find((r) => normalizeEmail(r.email || '') === normalized) || null;
}

export async function dbFindRawUserByAuthUid(authUid: string): Promise<UserProfile | null> {
  if (!authUid) return null;
  const q = query(collection(db, 'users'), where('authUid', '==', authUid), limit(1));
  const snap = await getDocs(q);
  if (snap.empty) return null;
  return sanitizeUserProfileForClient(snap.docs[0].data() as UserProfile);
}

export async function dbGetUserById(profileId: string): Promise<UserProfile | null> {
  if (!profileId) return null;
  const snap = await getDoc(doc(db, 'users', profileId));
  if (!snap.exists()) return null;
  return sanitizeUserProfileForClient(snap.data() as UserProfile);
}

export async function dbGetMemberMapping(authUid: string): Promise<string | null> {
  if (!authUid) return null;
  try {
    const snap = await getDoc(doc(db, 'members', authUid));
    if (!snap.exists()) return null;
    const data = snap.data() as { profileId?: unknown };
    return typeof data.profileId === 'string' && data.profileId ? data.profileId : null;
  } catch (err) {
    if (isPermissionDeniedError(err)) {
      console.warn('[Auth] members-Zuordnung wartet auf Firestore-Regeln (Schritt 2).');
      return null;
    }
    throw err;
  }
}

export async function dbWriteMemberMapping(authUid: string, profileId: string): Promise<void> {
  if (!authUid || !profileId) return;
  try {
    await setDoc(doc(db, 'members', authUid), { profileId });
  } catch (err) {
    if (isPermissionDeniedError(err)) {
      console.warn('[Auth] Schreibzugriff auf members wartet auf Firestore-Regeln (Schritt 2).');
      return;
    }
    handleFirestoreError(err, OperationType.WRITE, `members/${authUid}`);
  }
}

export async function dbDeleteMemberMapping(authUid: string): Promise<void> {
  if (!authUid) return;
  try {
    await deleteDoc(doc(db, 'members', authUid));
  } catch (err) {
    if (isPermissionDeniedError(err)) return;
    console.error('[Firestore dbDeleteMemberMapping Fehler]:', err);
  }
}

export async function dbGetLoginNameEmail(
  nameInput: string
): Promise<{ email: string | null; permissionDenied?: boolean }> {
  const key = normalizeLoginNameKey(nameInput);
  if (!key) return { email: null };
  try {
    const snap = await getDoc(doc(db, 'loginNames', key));
    if (!snap.exists()) return { email: null };
    const data = snap.data() as { email?: unknown };
    const email = typeof data.email === 'string' ? normalizeEmail(data.email) : null;
    return { email };
  } catch (err) {
    if (isPermissionDeniedError(err)) {
      console.warn('[Auth] loginNames-Lookup wartet auf Firestore-Regeln (Schritt 2).');
      return { email: null, permissionDenied: true };
    }
    throw err;
  }
}

export async function dbWriteLoginName(
  name: string,
  email: string
): Promise<{ written: boolean; conflict: boolean }> {
  const key = normalizeLoginNameKey(name);
  const normalizedEmail = normalizeEmail(email);
  if (!key || !normalizedEmail) {
    return { written: false, conflict: false };
  }

  try {
    const existing = await dbGetLoginNameEmail(name);
    if (!existing.permissionDenied && existing.email && existing.email !== normalizedEmail) {
      return { written: false, conflict: true };
    }

    await setDoc(doc(db, 'loginNames', key), { email: normalizedEmail });
    return { written: true, conflict: false };
  } catch (err) {
    if (isPermissionDeniedError(err)) {
      return { written: false, conflict: true };
    }
    handleFirestoreError(err, OperationType.WRITE, `loginNames/${key}`);
    return { written: false, conflict: false };
  }
}

export async function dbDeleteLoginName(
  name: string,
  expectedOwnerEmail?: string
): Promise<void> {
  const key = normalizeLoginNameKey(name);
  if (!key) return;
  try {
    if (expectedOwnerEmail) {
      const normalizedExpected = normalizeEmail(expectedOwnerEmail);
      const existing = await dbGetLoginNameEmail(name);
      if (
        !existing.permissionDenied &&
        existing.email &&
        normalizedExpected &&
        existing.email !== normalizedExpected
      ) {
        return;
      }
    }
    await deleteDoc(doc(db, 'loginNames', key));
  } catch (err) {
    if (isPermissionDeniedError(err)) return;
    console.error('[Firestore dbDeleteLoginName Fehler]:', err);
  }
}

export async function dbGetAuthMappingSnapshot(): Promise<ExistingAuthMappingSnapshot> {
  const membersByUid = new Map<string, string>();
  const loginNamesByKey = new Map<string, string>();

  try {
    const membersSnap = await getDocs(collection(db, 'members'));
    membersSnap.forEach((d) => {
      const data = d.data() as { profileId?: unknown };
      if (typeof data.profileId === 'string' && data.profileId.trim()) {
        membersByUid.set(d.id, data.profileId.trim());
      }
    });
  } catch (err) {
    if (!isPermissionDeniedError(err)) {
      console.warn('[Firestore members Snapshot Hinweis]:', err);
    }
  }

  try {
    const loginNamesSnap = await getDocs(collection(db, 'loginNames'));
    loginNamesSnap.forEach((d) => {
      const data = d.data() as { email?: unknown };
      if (typeof data.email === 'string' && data.email.trim()) {
        loginNamesByKey.set(d.id, normalizeEmail(data.email));
      }
    });
  } catch (err) {
    if (!isPermissionDeniedError(err)) {
      console.warn('[Firestore loginNames Snapshot Hinweis]:', err);
    }
  }

  return { membersByUid, loginNamesByKey };
}

/**
 * Ensures both members/{authUid} and loginNames/{lowercaseName} exist and match
 * for a signed-in member. Never overwrites a loginNames entry belonging to another email.
 */
export async function dbEnsureMemberAndLoginMappings(params: {
  authUid: string;
  profile: Pick<UserProfile, 'id' | 'name' | 'email'>;
  fallbackEmail?: string | null;
}): Promise<{ loginNameConflict: boolean }> {
  const { authUid, profile, fallbackEmail } = params;
  if (!authUid || !profile?.id) {
    return { loginNameConflict: false };
  }

  let loginNameConflict = false;
  const tasks: Promise<void>[] = [];

  const existingMemberProfileId = await dbGetMemberMapping(authUid);
  if (existingMemberProfileId !== profile.id) {
    tasks.push(dbWriteMemberMapping(authUid, profile.id));
  }

  const targetEmail = normalizeEmail(profile.email || fallbackEmail || '');
  const trimmedName = (profile.name || '').trim();
  if (trimmedName && isValidEmail(targetEmail)) {
    const existingLogin = await dbGetLoginNameEmail(trimmedName);
    if (!existingLogin.permissionDenied) {
      if (existingLogin.email && existingLogin.email !== targetEmail) {
        loginNameConflict = true;
      } else if (!existingLogin.email) {
        tasks.push(
          dbWriteLoginName(trimmedName, targetEmail).then((res) => {
            if (res.conflict) loginNameConflict = true;
          })
        );
      }
    }
  }

  if (tasks.length > 0) {
    await Promise.all(tasks);
  }

  return { loginNameConflict };
}

/**
 * Links a Firebase Auth UID to a Firestore user profile, writes members/{uid} and
 * loginNames/{lowercaseName} (when not colliding), and removes any legacy plaintext password field.
 */
export async function dbLinkUserAuthAndCleanupLegacy(params: {
  profileId: string;
  authUid: string;
  email: string;
  name?: string;
}): Promise<UserProfile | null> {
  const { profileId, authUid, email, name } = params;
  const normalizedEmail = normalizeEmail(email);

  await setDoc(
    doc(db, 'users', profileId),
    {
      authUid,
      email: normalizedEmail,
      password: deleteField(),
    },
    { merge: true }
  );

  await Promise.all([
    dbWriteMemberMapping(authUid, profileId),
    name ? dbWriteLoginName(name, normalizedEmail).then(() => {}) : Promise.resolve(),
  ]);

  return dbGetUserById(profileId);
}

export async function dbSaveClub(club: Club): Promise<void> {
  try {
    const clean = sanitizeForFirestore(club);
    await setDoc(doc(db, 'clubs', club.id), clean, { merge: true });
  } catch (err) {
    console.error('[Firestore dbSaveClub Fehler]:', err);
  }
}

export async function dbDeleteClub(clubId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'clubs', clubId));
  } catch (err) {
    console.error('[Firestore dbDeleteClub Fehler]:', err);
  }
}

// ================= GENERIC CHUNKED FILE STORAGE HELPERS =================

async function deleteSubcollectionChunks(collectionName: string, docId: string, startFromIndex = 0): Promise<void> {
  const chunksSnap = await getDocs(collection(db, collectionName, docId, 'chunks'));
  if (chunksSnap.empty) return;

  const docsToDelete = startFromIndex > 0
    ? chunksSnap.docs.filter(d => {
        const idx = (d.data() as { chunkIndex?: number })?.chunkIndex;
        return typeof idx === 'number' && idx >= startFromIndex;
      })
    : chunksSnap.docs;

  const BATCH_SIZE = 8;
  for (let i = 0; i < docsToDelete.length; i += BATCH_SIZE) {
    await Promise.all(docsToDelete.slice(i, i + BATCH_SIZE).map(d => deleteDoc(d.ref)));
  }
}

async function saveChunkedCollectionDoc<T extends Record<string, any>>(params: {
  collectionName: string;
  docId: string;
  record: T;
  dataField: keyof T & string;
  chunkCountField: keyof T & string;
  merge?: boolean;
}): Promise<void> {
  const { collectionName, docId, record, dataField, chunkCountField, merge = false } = params;
  const rawData = typeof record[dataField] === 'string' ? (record[dataField] as string) : '';
  const existingChunkCount = typeof record[chunkCountField] === 'number' ? (record[chunkCountField] as number) : 0;

  // Case 1: Large payload -> write/update header doc first so parent ownership exists for chunk rules, then write chunks
  if (rawData.length > FIRESTORE_FILE_CHUNK_SIZE) {
    const chunks = splitDataUrlIntoChunks(rawData, FIRESTORE_FILE_CHUNK_SIZE);
    const headerDoc = sanitizeForFirestore({
      ...record,
      [dataField]: '',
      [chunkCountField]: chunks.length,
    });
    if (merge) {
      await setDoc(doc(db, collectionName, docId), headerDoc, { merge: true });
    } else {
      await setDoc(doc(db, collectionName, docId), headerDoc);
    }

    const BATCH_SIZE = 4;
    for (let i = 0; i < chunks.length; i += BATCH_SIZE) {
      const batch = chunks.slice(i, i + BATCH_SIZE);
      await Promise.all(
        batch.map((chunkData, offset) => {
          const chunkIndex = i + offset;
          return setDoc(
            doc(db, collectionName, docId, 'chunks', String(chunkIndex)),
            { chunkIndex, data: chunkData }
          );
        })
      );
    }

    await deleteSubcollectionChunks(collectionName, docId, chunks.length);
    return;
  }

  // Case 2: Metadata/comment update on already chunked doc -> preserve existing chunks
  if (!rawData && existingChunkCount > 0) {
    const headerDoc = sanitizeForFirestore({
      ...record,
      [dataField]: '',
      [chunkCountField]: existingChunkCount,
    });
    if (merge) {
      await setDoc(doc(db, collectionName, docId), headerDoc, { merge: true });
    } else {
      await setDoc(doc(db, collectionName, docId), headerDoc);
    }
    return;
  }

  // Case 3: Inline payload (or no file attached) -> write directly and clean up any old chunks
  const cleanPayload = sanitizeForFirestore(
    rawData
      ? { ...record, [chunkCountField]: 0 }
      : { ...record, [chunkCountField]: undefined }
  );
  if (merge) {
    await setDoc(doc(db, collectionName, docId), cleanPayload, { merge: true });
  } else {
    await setDoc(doc(db, collectionName, docId), cleanPayload);
  }
  await deleteSubcollectionChunks(collectionName, docId, 0);
}

async function loadChunkedField(
  collectionName: string,
  docId: string,
  dataField: string
): Promise<string | null> {
  const snap = await getDoc(doc(db, collectionName, docId));
  if (!snap.exists()) return null;
  const docData = snap.data() as Record<string, any>;
  if (typeof docData[dataField] === 'string' && docData[dataField].length > 0) {
    return docData[dataField] as string;
  }
  const chunksSnap = await getDocs(collection(db, collectionName, docId, 'chunks'));
  if (chunksSnap.empty) return null;
  const chunkList: Array<{ chunkIndex: number; data: string }> = [];
  chunksSnap.forEach(cSnap => {
    chunkList.push(cSnap.data() as { chunkIndex: number; data: string });
  });
  const assembled = assembleDataUrlFromChunks(chunkList);
  return assembled || null;
}

function omitRecordFields<T extends Record<string, any>>(
  record: T,
  keysToOmit: string[]
): Record<string, any> {
  const copy: Record<string, any> = { ...record };
  for (const key of keysToOmit) {
    delete copy[key];
  }
  return copy;
}

// ================= EXTERNALIZED FILES COLLECTION =================

export async function dbSaveStoredFile(params: {
  fileId: string;
  parentCollection: StoredFileParentCollection;
  parentId: string;
  fileName: string;
  fileType: string;
  fileSize: number;
  dataUrl: string;
  ownerUserId: string;
  createdAt?: string;
}): Promise<StoredFileMetadata> {
  const {
    fileId,
    parentCollection,
    parentId,
    fileName,
    fileType,
    fileSize,
    dataUrl,
    ownerUserId,
    createdAt,
  } = params;

  const chunks = splitPayloadIntoFileChunks(dataUrl, FILE_CHUNK_CHAR_LIMIT);
  const nowIso = new Date().toISOString();
  const metadata: StoredFileMetadata = {
    id: fileId,
    parentCollection,
    parentId,
    fileName: fileName || 'datei',
    fileType: fileType || 'application/octet-stream',
    fileSize: typeof fileSize === 'number' && fileSize >= 0 ? fileSize : 0,
    chunkCount: chunks.length,
    ownerUserId: ownerUserId || '',
    createdAt: createdAt || nowIso,
    updatedAt: nowIso,
  };

  await setDoc(doc(db, 'files', fileId), sanitizeForFirestore(metadata));

  const BATCH_SIZE = 4;
  for (let i = 0; i < chunks.length; i += BATCH_SIZE) {
    const batch = chunks.slice(i, i + BATCH_SIZE);
    await Promise.all(
      batch.map((chunkData, offset) => {
        const chunkIndex = i + offset;
        return setDoc(doc(db, 'files', fileId, 'chunks', String(chunkIndex)), {
          chunkIndex,
          data: chunkData,
        });
      })
    );
  }

  await deleteSubcollectionChunks('files', fileId, chunks.length);
  return metadata;
}

export async function dbGetFileData(fileId: string): Promise<string | null> {
  if (!fileId) return null;
  try {
    const chunksSnap = await getDocs(collection(db, 'files', fileId, 'chunks'));
    if (chunksSnap.empty) return null;
    const chunkList: Array<{ chunkIndex: number; data: string }> = [];
    chunksSnap.forEach((cSnap) => {
      chunkList.push(cSnap.data() as { chunkIndex: number; data: string });
    });
    const assembled = assembleFileChunks(chunkList);
    return assembled || null;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `files/${fileId}/chunks`);
    return null;
  }
}

export async function dbDeleteStoredFile(fileId: string): Promise<void> {
  if (!fileId) return;
  try {
    await deleteSubcollectionChunks('files', fileId);
    await deleteDoc(doc(db, 'files', fileId));
  } catch (err) {
    if (!isPermissionDeniedError(err)) {
      handleFirestoreError(err, OperationType.DELETE, `files/${fileId}`);
    }
  }
}

// ================= PROTOCOLS CRUD =================

export async function dbGetProtocolData(
  protoId: string,
  knownFileId?: string
): Promise<string | null> {
  try {
    let resolvedFileId = knownFileId;
    if (!resolvedFileId) {
      const snap = await getDoc(doc(db, 'protocols', protoId));
      if (!snap.exists()) return null;
      const data = snap.data() as MeetingProtocol;
      resolvedFileId = data.fileId;
      if (!resolvedFileId && typeof data.fileData === 'string' && data.fileData.length > 0) {
        return data.fileData;
      }
    }

    if (resolvedFileId) {
      const fromFiles = await dbGetFileData(resolvedFileId);
      if (fromFiles) return fromFiles;
    }

    return await loadChunkedField('protocols', protoId, 'fileData');
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `protocols/${protoId}`);
    return null;
  }
}

export async function dbSaveProtocol(proto: MeetingProtocol): Promise<MeetingProtocol> {
  try {
    const rawData = typeof proto.fileData === 'string' ? proto.fileData : '';
    const targetFileId =
      proto.fileId || (rawData ? buildDeterministicFileId('protocols', proto.id) : undefined);

    const headerRecord = omitRecordFields(
      {
        ...proto,
        fileId: targetFileId,
      },
      ['fileData', 'chunkCount']
    );

    await setDoc(doc(db, 'protocols', proto.id), sanitizeForFirestore(headerRecord));

    if (rawData && targetFileId) {
      await dbSaveStoredFile({
        fileId: targetFileId,
        parentCollection: 'protocols',
        parentId: proto.id,
        fileName: proto.fileName,
        fileType: proto.fileType || 'application/octet-stream',
        fileSize: proto.fileSize || 0,
        dataUrl: rawData,
        ownerUserId: proto.uploadedByUserId,
        createdAt: proto.uploadedAt,
      });
      await deleteSubcollectionChunks('protocols', proto.id, 0);
    }

    return headerRecord as MeetingProtocol;
  } catch (err) {
    console.error('[Firestore dbSaveProtocol Fehler]:', err);
    throw err;
  }
}

export async function dbDeleteProtocol(
  protoId: string,
  knownFileId?: string
): Promise<void> {
  try {
    let resolvedFileId = knownFileId;
    if (!resolvedFileId) {
      try {
        const snap = await getDoc(doc(db, 'protocols', protoId));
        if (snap.exists()) {
          resolvedFileId = (snap.data() as MeetingProtocol).fileId;
        }
      } catch {
        // Ignore lookup error before delete
      }
    }

    if (resolvedFileId) {
      await dbDeleteStoredFile(resolvedFileId);
    }
    await deleteSubcollectionChunks('protocols', protoId);
    await deleteDoc(doc(db, 'protocols', protoId));
    // Als gelöscht markieren und Protokoll-Seeding dauerhaft sperren
    await setDoc(doc(db, 'system', 'seed_state'), {
      protocolsSeeded: true
    }, { merge: true });

    // LocalStorage Tracking damit beim Reload kein Re-Init erfolgt (nur angemeldet)
    if (auth.currentUser) {
      try {
        const saved = localStorage.getItem('narrenkreis_bruchsal_v3_clean_deleted_protocols') || '[]';
        const deleted: string[] = JSON.parse(saved);
        if (!deleted.includes(protoId)) {
          deleted.push(protoId);
          localStorage.setItem('narrenkreis_bruchsal_v3_clean_deleted_protocols', JSON.stringify(deleted));
        }
      } catch {
        // Ignore
      }
    }
  } catch (err) {
    console.error('[Firestore dbDeleteProtocol Fehler]:', err);
  }
}

export async function dbSaveForumPost(post: ForumPost): Promise<void> {
  try {
    const clean = sanitizeForFirestore(post);
    await setDoc(doc(db, 'forumPosts', post.id), clean, { merge: true });
  } catch (err) {
    console.error('[Firestore dbSaveForumPost Fehler]:', err);
  }
}

export async function dbDeleteForumPost(postId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'forumPosts', postId));
  } catch (err) {
    console.error('[Firestore dbDeleteForumPost Fehler]:', err);
  }
}

export async function dbSaveExcursion(exc: Excursion): Promise<void> {
  try {
    const clean = sanitizeForFirestore(exc);
    await setDoc(doc(db, 'excursions', exc.id), clean, { merge: true });
  } catch (err) {
    console.error('[Firestore dbSaveExcursion Fehler]:', err);
  }
}

export async function dbDeleteExcursion(excId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'excursions', excId));
  } catch (err) {
    console.error('[Firestore dbDeleteExcursion Fehler]:', err);
  }
}

export async function dbSaveSentEmail(email: SentEmail): Promise<void> {
  try {
    const seen = new Set<string>();
    const normalizedRecipients: string[] = [];
    for (const entry of email.recipientEmails || []) {
      const cleaned = normalizeEmail(entry || '');
      if (cleaned && isValidEmail(cleaned) && !seen.has(cleaned)) {
        seen.add(cleaned);
        normalizedRecipients.push(cleaned);
        if (normalizedRecipients.length >= 500) break;
      }
    }
    const clean = sanitizeForFirestore({
      ...email,
      fromEmail: normalizeEmail(email.fromEmail || ''),
      recipientEmails: normalizedRecipients,
    });
    await setDoc(doc(db, 'sentEmails', email.id), clean, { merge: true });
  } catch (err) {
    console.error('[Firestore dbSaveSentEmail Fehler]:', err);
  }
}

export async function dbDeleteSentEmail(emailId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'sentEmails', emailId));
  } catch (err) {
    console.error('[Firestore dbDeleteSentEmail Fehler]:', err);
  }
}

// ================= ONE-TIME IDEMPOTENT SENT EMAIL RECIPIENT BACKFILL =================

export async function getSentEmailMigrationPreviewStats(
  users: UserProfile[],
  clubs: Club[]
): Promise<SentEmailMigrationPreview> {
  const snap = await getDocs(collection(db, 'sentEmails'));
  const emails: SentEmail[] = [];
  snap.forEach((d) => {
    const data = d.data() as SentEmail;
    emails.push({ ...data, id: data.id || d.id });
  });
  return computeSentEmailMigrationPreview(emails, users, clubs);
}

export async function runSentEmailRecipientMigration(
  users: UserProfile[],
  clubs: Club[],
  onProgress?: (current: number, total: number, label: string) => void
): Promise<SentEmailMigrationResult> {
  const snap = await getDocs(collection(db, 'sentEmails'));
  const emails: SentEmail[] = [];
  snap.forEach((d) => {
    const data = d.data() as SentEmail;
    emails.push({ ...data, id: data.id || d.id });
  });

  const pending = emails.filter((e) => doesSentEmailNeedRecipientBackfill(e, users, clubs));
  let updatedCount = 0;
  let skippedCount = 0;
  const errors: SentEmailMigrationResult['errors'] = [];

  for (let idx = 0; idx < pending.length; idx++) {
    const mail = pending[idx];
    onProgress?.(idx + 1, pending.length, mail.subject || mail.id);

    try {
      const completeRecipients = buildCompleteRecipientEmails(mail, users, clubs);
      const updatedDoc = sanitizeForFirestore({
        ...mail,
        id: mail.id,
        recipientEmails: completeRecipients,
      });
      await setDoc(doc(db, 'sentEmails', mail.id), updatedDoc);
      updatedCount += 1;
    } catch (err) {
      errors.push({
        id: mail.id,
        subject: mail.subject || mail.id,
        reason: err instanceof Error ? err.message : String(err),
      });
    }
  }

  const previewAfter = await getSentEmailMigrationPreviewStats(users, clubs);
  return {
    totalChecked: emails.length,
    updatedCount,
    skippedCount,
    errorCount: errors.length,
    errors,
    previewAfter,
  };
}

export async function dbGetVereinigungAttachmentData(
  entryId: string,
  knownFileId?: string
): Promise<string | null> {
  try {
    let resolvedFileId = knownFileId;
    if (!resolvedFileId) {
      const snap = await getDoc(doc(db, 'vereinigungEntries', entryId));
      if (!snap.exists()) return null;
      const data = snap.data() as VereinigungEntry;
      resolvedFileId = data.fileId;
      if (!resolvedFileId && typeof data.attachmentData === 'string' && data.attachmentData.length > 0) {
        return data.attachmentData;
      }
    }

    if (resolvedFileId) {
      const fromFiles = await dbGetFileData(resolvedFileId);
      if (fromFiles) return fromFiles;
    }

    return await loadChunkedField('vereinigungEntries', entryId, 'attachmentData');
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `vereinigungEntries/${entryId}`);
    return null;
  }
}

export async function dbSaveVereinigungEntry(
  entry: VereinigungEntry
): Promise<VereinigungEntry> {
  try {
    const rawData = typeof entry.attachmentData === 'string' ? entry.attachmentData : '';
    const hasNewAttachmentData = rawData.length > 0;
    const hasAttachmentMeta = Boolean(entry.attachmentName);

    let previousFileId: string | undefined;
    try {
      const existingSnap = await getDoc(doc(db, 'vereinigungEntries', entry.id));
      if (existingSnap.exists()) {
        previousFileId = (existingSnap.data() as VereinigungEntry).fileId;
      }
    } catch {
      // Ignore pre-check error
    }

    const targetFileId = hasNewAttachmentData
      ? entry.fileId || buildDeterministicFileId('vereinigungEntries', entry.id)
      : hasAttachmentMeta
        ? entry.fileId
        : undefined;

    if (previousFileId && (!targetFileId || previousFileId !== targetFileId)) {
      await dbDeleteStoredFile(previousFileId);
    }

    const cleanEntry = omitRecordFields(
      {
        ...entry,
        fileId: targetFileId,
        attachmentName: hasAttachmentMeta ? entry.attachmentName : undefined,
        attachmentSize: hasAttachmentMeta ? entry.attachmentSize : undefined,
        attachmentType: hasAttachmentMeta ? entry.attachmentType : undefined,
      },
      ['attachmentData', 'attachmentChunkCount']
    );

    await setDoc(doc(db, 'vereinigungEntries', entry.id), sanitizeForFirestore(cleanEntry));

    if (hasNewAttachmentData && targetFileId) {
      await dbSaveStoredFile({
        fileId: targetFileId,
        parentCollection: 'vereinigungEntries',
        parentId: entry.id,
        fileName: entry.attachmentName || 'Anhang',
        fileType: entry.attachmentType || 'application/octet-stream',
        fileSize: entry.attachmentSize || 0,
        dataUrl: rawData,
        ownerUserId: entry.authorId,
        createdAt: entry.createdAt,
      });
      await deleteSubcollectionChunks('vereinigungEntries', entry.id, 0);
    }

    return cleanEntry as VereinigungEntry;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `vereinigungEntries/${entry.id}`);
    throw err;
  }
}

export async function dbDeleteVereinigungEntry(
  entryId: string,
  knownFileId?: string
): Promise<void> {
  try {
    let resolvedFileId = knownFileId;
    if (!resolvedFileId) {
      try {
        const snap = await getDoc(doc(db, 'vereinigungEntries', entryId));
        if (snap.exists()) {
          resolvedFileId = (snap.data() as VereinigungEntry).fileId;
        }
      } catch {
        // Ignore lookup error
      }
    }

    if (resolvedFileId) {
      await dbDeleteStoredFile(resolvedFileId);
    }
    await deleteSubcollectionChunks('vereinigungEntries', entryId);
    await deleteDoc(doc(db, 'vereinigungEntries', entryId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `vereinigungEntries/${entryId}`);
  }
}

// ================= ONE-TIME IDEMPOTENT FILE MIGRATION =================

export async function getFileMigrationPreviewStats(): Promise<FileMigrationPreview> {
  const [protocolsSnap, vereinigungSnap] = await Promise.all([
    getDocs(collection(db, 'protocols')),
    getDocs(collection(db, 'vereinigungEntries')),
  ]);

  const protocols: MeetingProtocol[] = [];
  protocolsSnap.forEach((d) => protocols.push(d.data() as MeetingProtocol));

  const vereinigungEntries: VereinigungEntry[] = [];
  vereinigungSnap.forEach((d) => vereinigungEntries.push(d.data() as VereinigungEntry));

  return computeFileMigrationPreview(protocols, vereinigungEntries);
}

export async function runFileStorageMigration(
  onProgress?: (current: number, total: number, label: string) => void
): Promise<FileMigrationResult> {
  const [protocolsSnap, vereinigungSnap] = await Promise.all([
    getDocs(collection(db, 'protocols')),
    getDocs(collection(db, 'vereinigungEntries')),
  ]);

  const protocols: MeetingProtocol[] = [];
  protocolsSnap.forEach((d) => protocols.push(d.data() as MeetingProtocol));

  const vereinigungEntries: VereinigungEntry[] = [];
  vereinigungSnap.forEach((d) => vereinigungEntries.push(d.data() as VereinigungEntry));

  const pendingProtocols = protocols.filter((p) => doesProtocolNeedFileMigration(p));
  const pendingVereinigung = vereinigungEntries.filter((e) =>
    doesVereinigungEntryNeedFileMigration(e)
  );

  const totalPending = pendingProtocols.length + pendingVereinigung.length;
  let processed = 0;
  let migratedProtocols = 0;
  let migratedVereinigung = 0;
  let skippedCount = 0;
  const errors: FileMigrationResult['errors'] = [];

  for (const proto of pendingProtocols) {
    processed += 1;
    onProgress?.(processed, totalPending, `Protokoll: ${proto.title}`);

    try {
      const payload =
        (typeof proto.fileData === 'string' && proto.fileData.length > 0
          ? proto.fileData
          : await loadChunkedField('protocols', proto.id, 'fileData')) || '';

      if (!payload) {
        if (proto.fileId) {
          const cleanProto = omitRecordFields(proto, ['fileData', 'chunkCount']);
          await setDoc(doc(db, 'protocols', proto.id), sanitizeForFirestore(cleanProto));
          await deleteSubcollectionChunks('protocols', proto.id);
          migratedProtocols += 1;
        } else {
          skippedCount += 1;
        }
        continue;
      }

      const targetFileId = proto.fileId || buildDeterministicFileId('protocols', proto.id);
      const cleanProto = omitRecordFields(
        {
          ...proto,
          fileId: targetFileId,
        },
        ['fileData', 'chunkCount']
      );

      await setDoc(doc(db, 'protocols', proto.id), sanitizeForFirestore(cleanProto));
      await dbSaveStoredFile({
        fileId: targetFileId,
        parentCollection: 'protocols',
        parentId: proto.id,
        fileName: proto.fileName,
        fileType: proto.fileType || 'application/octet-stream',
        fileSize: proto.fileSize || 0,
        dataUrl: payload,
        ownerUserId: proto.uploadedByUserId,
        createdAt: proto.uploadedAt,
      });
      await deleteSubcollectionChunks('protocols', proto.id);
      migratedProtocols += 1;
    } catch (err) {
      errors.push({
        collection: 'protocols',
        id: proto.id,
        title: proto.title,
        reason: err instanceof Error ? err.message : String(err),
      });
    }
  }

  for (const entry of pendingVereinigung) {
    processed += 1;
    onProgress?.(processed, totalPending, `Vereinigung: ${entry.title}`);

    try {
      const payload =
        (typeof entry.attachmentData === 'string' && entry.attachmentData.length > 0
          ? entry.attachmentData
          : await loadChunkedField('vereinigungEntries', entry.id, 'attachmentData')) || '';

      if (!payload) {
        if (entry.fileId) {
          const cleanEntry = omitRecordFields(entry, [
            'attachmentData',
            'attachmentChunkCount',
          ]);
          await setDoc(
            doc(db, 'vereinigungEntries', entry.id),
            sanitizeForFirestore(cleanEntry)
          );
          await deleteSubcollectionChunks('vereinigungEntries', entry.id);
          migratedVereinigung += 1;
        } else {
          skippedCount += 1;
        }
        continue;
      }

      const targetFileId =
        entry.fileId || buildDeterministicFileId('vereinigungEntries', entry.id);
      const cleanEntry = omitRecordFields(
        {
          ...entry,
          fileId: targetFileId,
        },
        ['attachmentData', 'attachmentChunkCount']
      );

      await setDoc(
        doc(db, 'vereinigungEntries', entry.id),
        sanitizeForFirestore(cleanEntry)
      );
      await dbSaveStoredFile({
        fileId: targetFileId,
        parentCollection: 'vereinigungEntries',
        parentId: entry.id,
        fileName: entry.attachmentName || 'Anhang',
        fileType: entry.attachmentType || 'application/octet-stream',
        fileSize: entry.attachmentSize || 0,
        dataUrl: payload,
        ownerUserId: entry.authorId,
        createdAt: entry.createdAt,
      });
      await deleteSubcollectionChunks('vereinigungEntries', entry.id);
      migratedVereinigung += 1;
    } catch (err) {
      errors.push({
        collection: 'vereinigungEntries',
        id: entry.id,
        title: entry.title,
        reason: err instanceof Error ? err.message : String(err),
      });
    }
  }

  const previewAfter = await getFileMigrationPreviewStats();
  return {
    totalChecked: protocols.length + vereinigungEntries.length,
    migratedProtocols,
    migratedVereinigung,
    skippedCount,
    errorCount: errors.length,
    errors,
    previewAfter,
  };
}

export async function dbSaveVereinigungSettings(settings: VereinigungSettings): Promise<void> {
  try {
    const clean = sanitizeForFirestore(settings);
    await setDoc(doc(db, 'vereinigungSettings', 'vereinigung_config'), clean, { merge: true });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'vereinigungSettings/vereinigung_config');
  }
}

export async function dbSaveOzmForumPost(post: OzmForumPost): Promise<void> {
  try {
    const clean = sanitizeForFirestore(post);
    await setDoc(doc(db, 'ozmForumPosts', post.id), clean);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `ozmForumPosts/${post.id}`);
  }
}

export async function dbDeleteOzmForumPost(postId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'ozmForumPosts', postId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `ozmForumPosts/${postId}`);
  }
}

export async function dbGetWurfmaterialCatalogData(catalogId: string): Promise<string | null> {
  try {
    return await loadChunkedField('wurfmaterialCatalogs', catalogId, 'fileData');
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `wurfmaterialCatalogs/${catalogId}`);
    return null;
  }
}

export async function dbSaveWurfmaterialCatalog(catalog: WurfmaterialCatalog): Promise<void> {
  try {
    await saveChunkedCollectionDoc({
      collectionName: 'wurfmaterialCatalogs',
      docId: catalog.id,
      record: catalog,
      dataField: 'fileData',
      chunkCountField: 'chunkCount',
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `wurfmaterialCatalogs/${catalog.id}`);
    throw err;
  }
}

export async function dbDeleteWurfmaterialCatalog(catalogId: string): Promise<void> {
  try {
    await deleteSubcollectionChunks('wurfmaterialCatalogs', catalogId);
    await deleteDoc(doc(db, 'wurfmaterialCatalogs', catalogId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `wurfmaterialCatalogs/${catalogId}`);
  }
}

export async function dbSaveTuevAppointment(appointment: TuevAppointment): Promise<void> {
  try {
    const clean = sanitizeForFirestore(appointment);
    await setDoc(doc(db, 'tuevAppointments', appointment.id), clean);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `tuevAppointments/${appointment.id}`);
  }
}

export async function dbDeleteTuevAppointment(appointmentId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'tuevAppointments', appointmentId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `tuevAppointments/${appointmentId}`);
  }
}

export async function dbGetTuevSlotFile(fileId: string): Promise<TuevSlotFile | null> {
  try {
    const snap = await getDoc(doc(db, 'tuevSlotFiles', fileId));
    if (!snap.exists()) return null;
    const data = snap.data() as TuevSlotFile;
    if ((data.chunkCount || 0) > 0 && !data.fileData) {
      const assembled = await loadChunkedField('tuevSlotFiles', fileId, 'fileData');
      return {
        ...data,
        fileData: assembled || '',
      };
    }
    return data;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `tuevSlotFiles/${fileId}`);
    return null;
  }
}

export async function dbSaveTuevSlotFile(file: TuevSlotFile): Promise<void> {
  try {
    await saveChunkedCollectionDoc({
      collectionName: 'tuevSlotFiles',
      docId: file.id,
      record: file,
      dataField: 'fileData',
      chunkCountField: 'chunkCount',
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `tuevSlotFiles/${file.id}`);
    throw err;
  }
}

export async function dbDeleteTuevSlotFile(fileId: string): Promise<void> {
  try {
    await deleteSubcollectionChunks('tuevSlotFiles', fileId);
    await deleteDoc(doc(db, 'tuevSlotFiles', fileId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `tuevSlotFiles/${fileId}`);
  }
}

export async function dbGetOzmFileData(fileId: string): Promise<string | null> {
  try {
    return await loadChunkedField('ozmFiles', fileId, 'fileData');
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `ozmFiles/${fileId}`);
    return null;
  }
}

export async function dbSaveOzmFile(file: OberzugmarschallFile): Promise<void> {
  try {
    await saveChunkedCollectionDoc({
      collectionName: 'ozmFiles',
      docId: file.id,
      record: file,
      dataField: 'fileData',
      chunkCountField: 'chunkCount',
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `ozmFiles/${file.id}`);
    throw err;
  }
}

export async function dbDeleteOzmFile(fileId: string): Promise<void> {
  try {
    await deleteSubcollectionChunks('ozmFiles', fileId);
    await deleteDoc(doc(db, 'ozmFiles', fileId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `ozmFiles/${fileId}`);
  }
}
