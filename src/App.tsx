import React, { Suspense, useState, useEffect, useMemo, useCallback, useRef } from 'react';
import type { AttachmentDraft } from './components/EventAttachments';
import { onAuthStateChanged } from 'firebase/auth';
import { useAppNotifications } from './utils/notifications';
import { 
  INITIAL_CLUBS, 
  INITIAL_FORUM_POSTS, 
  INITIAL_EXCURSIONS,
  INITIAL_SENT_EMAILS,
  INITIAL_PROTOCOLS
} from './data/mockData';
import { 
  Club, 
  UserProfile, 
  ForumPost, 
  Excursion,
  ExcursionAttachment,
  SentEmail,
  MeetingProtocol,
  PraesidiumRole,
  VereinigungRole,
  VereinigungEntry,
  VereinigungSettings,
  VEREINIGUNG_LOGO_URL,
  isPraesidiumMember,
  canManageVereinigungNews,
  isVereinigungNewsManager,
  clearMailboxForUser,
  deleteSingleEmail
} from './utils/clubLogic';
import {
  sanitizeUsersForClient,
  sanitizeUserProfileForClient,
  parsePasswordResetParams,
  normalizeClubLogoSrc,
  DUPLICATE_LOGIN_NAME_MESSAGE,
  normalizeEmail,
  isValidEmail,
} from './utils/authLogic';
import {
  resolveProfileForFirebaseUser,
  signOutFirebaseUser,
  syncLoginNameAfterProfileUpdate,
} from './utils/authService';
import { Navbar, TabType } from './components/Navbar';
import type { ProfileSubTab } from './components/ProfileView';
import type { PraesidiumTab } from './components/PraesidiumView';
import type { VereinigungSubTab } from './components/VereinigungBadenPfalzSection';

const ForumView = React.lazy(() =>
  import('./components/ForumView').then((m) => ({ default: m.ForumView }))
);
const CalendarView = React.lazy(() =>
  import('./components/CalendarView').then((m) => ({ default: m.CalendarView }))
);
const ClubDirectory = React.lazy(() =>
  import('./components/ClubDirectory').then((m) => ({ default: m.ClubDirectory }))
);
const ProtocolsView = React.lazy(() =>
  import('./components/ProtocolsView').then((m) => ({ default: m.ProtocolsView }))
);
const ProfileView = React.lazy(() =>
  import('./components/ProfileView').then((m) => ({ default: m.ProfileView }))
);
const OberzugmarschallView = React.lazy(() =>
  import('./components/OberzugmarschallView').then((m) => ({
    default: m.OberzugmarschallView,
  }))
);
const PraesidiumView = React.lazy(() =>
  import('./components/PraesidiumView').then((m) => ({
    default: m.PraesidiumView,
  }))
);
const VereinigungBadenPfalzSection = React.lazy(() =>
  import('./components/VereinigungBadenPfalzSection').then((m) => ({
    default: m.VereinigungBadenPfalzSection,
  }))
);
import {
  OzmForumPost,
  OzmForumCategory,
  WurfmaterialCatalog,
  TuevAppointment,
  TuevSlotFile,
  OberzugmarschallFile,
  FIRESTORE_FILE_CHUNK_SIZE,
  toggleOzmPollVote,
  collectTuevAppointmentFileIds,
} from './utils/oberzugmarschallLogic';
import { AuthModal } from './components/AuthModal';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LegalModal } from './components/LegalModal';
import { PWAInstallBanner } from './components/PWAInstallBanner';
import { OfflineIndicator } from './components/OfflineIndicator';
import { LogIn, Share2, Check, Smartphone, Sun, Moon, AlertCircle, X } from 'lucide-react';
import { auth, testConnection, reconnectFirestoreNetwork, clearFirestoreOfflineCache } from './utils/firebase';
import {
  STORAGE_KEY_PREFIX,
  clearClubDataFromLocalStorage,
  writeProtectedClubStorage,
} from './utils/storagePrivacy';
import { 
  initializeFirestoreData, 
  dbLoadClubsOnce,
  subscribeToUsers, 
  subscribeToClubs, 
  subscribeToProtocols, 
  subscribeToForum, 
  subscribeToExcursions, 
  subscribeToSentEmails,
  subscribeToVereinigungEntries,
  subscribeToVereinigungSettings,
  subscribeToOzmForumPosts,
  subscribeToWurfmaterialCatalogs,
  subscribeToTuevAppointments,
  subscribeToTuevSlotFiles,
  subscribeToOzmFiles,
  dbSaveUser,
  dbDeleteUser,
  dbDeleteLoginName,
  dbDeleteMemberMapping,
  dbSaveClub,
  dbDeleteClub,
  dbSaveProtocol,
  dbDeleteProtocol,
  dbSaveForumPost,
  dbDeleteForumPost,
  dbSaveExcursion,
  dbSaveStoredFile,
  dbDeleteStoredFile,
  dbSaveExcursionStrict,
  dbDeleteExcursion,
  dbSaveSentEmail,
  dbDeleteSentEmail,
  dbSaveVereinigungEntry,
  dbDeleteVereinigungEntry,
  dbSaveVereinigungSettings,
  dbSaveOzmForumPost,
  dbDeleteOzmForumPost,
  dbSaveWurfmaterialCatalog,
  dbDeleteWurfmaterialCatalog,
  dbSaveTuevAppointment,
  dbDeleteTuevAppointment,
  dbSaveTuevSlotFile,
  dbDeleteTuevSlotFile,
  dbSaveOzmFile,
  dbDeleteOzmFile,
  syncAllFromFirestore
} from './utils/firebaseService';
import { disablePush, notifyPush, syncPush } from './utils/pushService';

export default function App() {
  // LocalStorage state with Narrenkreis Bruchsal defaults (11 offizielle Mitgliedsvereine)
  const [clubs, setClubs] = useState<Club[]>(() => {
    try {
      const saved = localStorage.getItem(`${STORAGE_KEY_PREFIX}clubs`);
      if (!saved) return INITIAL_CLUBS;
      const parsed: Club[] = JSON.parse(saved);
      // Ensure the 11 authentic clubs from the register are present
      const hasAllClubs = parsed.some(c => c.name.includes('Drehfüchs')) && 
                          parsed.some(c => c.name.includes('Hambrücker')) && 
                          parsed.some(c => c.name.includes('Schmagges'));
      if (!hasAllClubs) {
        return INITIAL_CLUBS;
      }
      return parsed.map(c => {
        const init = INITIAL_CLUBS.find(i => i.id === c.id);
        return {
          ...c,
          website: c.website || init?.website
        };
      });
    } catch {
      return INITIAL_CLUBS;
    }
  });

  const [users, setUsers] = useState<UserProfile[]>(() => {
    try {
      const saved = localStorage.getItem(`${STORAGE_KEY_PREFIX}users`);
      if (!saved) return [];
      const parsed: UserProfile[] = JSON.parse(saved);
      return sanitizeUsersForClient(parsed);
    } catch {
      return [];
    }
  });

  // Firebase Authentication State (sole source of truth for login session)
  const [authLoading, setAuthLoading] = useState<boolean>(true);
  const [authUserProfile, setAuthUserProfile] = useState<UserProfile | null>(null);
  const authUserProfileRef = useRef<UserProfile | null>(null);
  const [resetOobCode, setResetOobCode] = useState<string | null>(() => {
    try {
      return parsePasswordResetParams(window.location.search)?.oobCode || null;
    } catch {
      return null;
    }
  });
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  const [forumPosts, setForumPosts] = useState<ForumPost[]>(() => {
    try {
      const saved = localStorage.getItem(`${STORAGE_KEY_PREFIX}forumPosts`);
      if (!saved) return [];
      const parsed = JSON.parse(saved);
      return parsed.map((p: any) => ({
        ...p,
        category: p.category === 'Vereins-News' ? 'Narrenkreis-News' : p.category
      }));
    } catch {
      return [];
    }
  });

  const [excursions, setExcursions] = useState<Excursion[]>(() => {
    try {
      const saved = localStorage.getItem(`${STORAGE_KEY_PREFIX}excursions`);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const [sentEmails, setSentEmails] = useState<SentEmail[]>(() => {
    try {
      const saved = localStorage.getItem(`${STORAGE_KEY_PREFIX}sentEmails`);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const [protocols, setProtocols] = useState<MeetingProtocol[]>(() => {
    try {
      const deletedLocal: string[] = JSON.parse(localStorage.getItem('narrenkreis_bruchsal_v3_clean_deleted_protocols') || '[]');
      const saved = localStorage.getItem(`${STORAGE_KEY_PREFIX}protocols`);
      if (saved) {
        const list: MeetingProtocol[] = JSON.parse(saved);
        return list.filter(p => !deletedLocal.includes(p.id));
      }
      return [];
    } catch {
      return [];
    }
  });

  const [vereinigungEntries, setVereinigungEntries] = useState<VereinigungEntry[]>(() => {
    try {
      const saved = localStorage.getItem(`${STORAGE_KEY_PREFIX}vereinigungEntries`);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const [vereinigungSettings, setVereinigungSettings] = useState<VereinigungSettings>(() => {
    try {
      const saved = localStorage.getItem(`${STORAGE_KEY_PREFIX}vereinigungSettings`);
      return saved ? JSON.parse(saved) : { id: 'vereinigung_config', notificationEmails: [] };
    } catch {
      return { id: 'vereinigung_config', notificationEmails: [] };
    }
  });

  const [ozmForumPosts, setOzmForumPosts] = useState<OzmForumPost[]>(() => {
    try {
      const saved = localStorage.getItem(`${STORAGE_KEY_PREFIX}ozmForumPosts`);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const [wurfmaterialCatalogs, setWurfmaterialCatalogs] = useState<WurfmaterialCatalog[]>(() => {
    try {
      const saved = localStorage.getItem(`${STORAGE_KEY_PREFIX}wurfmaterialCatalogs`);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const [tuevAppointments, setTuevAppointments] = useState<TuevAppointment[]>(() => {
    try {
      const saved = localStorage.getItem(`${STORAGE_KEY_PREFIX}tuevAppointments`);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  // In-memory only (synced via Firestore /tuevSlotFiles) so base64 payloads never exceed localStorage quota
  const [tuevSlotFiles, setTuevSlotFiles] = useState<TuevSlotFile[]>([]);

  const [ozmFiles, setOzmFiles] = useState<OberzugmarschallFile[]>(() => {
    try {
      const saved = localStorage.getItem(`${STORAGE_KEY_PREFIX}ozmFiles`);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const handleClearResetParams = useCallback(() => {
    setResetOobCode(null);
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('mode');
      url.searchParams.delete('oobCode');
      url.searchParams.delete('apiKey');
      url.searchParams.delete('lang');
      window.history.replaceState({}, document.title, url.pathname + url.search + url.hash);
    } catch {
      // Ignore history API errors
    }
  }, []);

  // Tabs in order: FORUM, Kalender, Vereine, Protokolle, Vereinigung, Profil, Präsidium
  const [activeTab, setActiveTab] = useState<TabType>('forum');
  const [profileSubTab, setProfileSubTab] = useState<ProfileSubTab>('profile');
  const [praesidiumSubTab, setPraesidiumSubTab] = useState<PraesidiumTab>('vereine');
  const [vereinigungSubTab, setVereinigungSubTab] = useState<VereinigungSubTab>('news');
  const [isVereinigungCreateOpen, setIsVereinigungCreateOpen] = useState(false);
  const [messengerTargetUserId, setMessengerTargetUserId] = useState<string | null>(null);
  const [isCreateEventModalOpen, setIsCreateEventModalOpen] = useState(false);
  const [createEventInitialDate, setCreateEventInitialDate] = useState<string | undefined>(undefined);

  // Auth and Legal portal modals
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [isLegalModalOpen, setIsLegalModalOpen] = useState(false);
  const [legalModalTab, setLegalModalTab] = useState<'impressum' | 'datenschutz'>('impressum');

  // Dark Mode Theme (persisted in localStorage, sets .dark on document.documentElement)
  const [isDarkMode, setIsDarkMode] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('narrenkreis_theme_dark');
      if (saved !== null) return saved === 'true';
      return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    } catch {
      return false;
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem('narrenkreis_theme_dark', String(isDarkMode));
    } catch {}
    if (isDarkMode) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [isDarkMode]);

  const handleToggleTheme = () => {
    setIsDarkMode(prev => !prev);
  };

  const handleOpenMessengerForUser = (userId: string) => {
    setMessengerTargetUserId(userId);
    setProfileSubTab('messenger');
    setActiveTab('profile');
  };

  const [copiedLink, setCopiedLink] = useState(false);
  const [isPwaBannerDismissed, setIsPwaBannerDismissed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('narrenkreis_pwa_banner_dismissed') === 'true';
    } catch {
      return false;
    }
  });

  const handleDismissPwaBanner = () => {
    setIsPwaBannerDismissed(true);
    try {
      localStorage.setItem('narrenkreis_pwa_banner_dismissed', 'true');
    } catch {}
  };

  const handleShareApp = async () => {
    const url = window.location.origin;
    if (navigator.share) {
      try {
        await navigator.share({
          title: 'Narrenkreis Bruchsal App',
          text: 'Offizielles Portal des Narrenkreis Bruchsal für alle Mitgliedsvereine (Tipp: Im normalen Browser Safari oder Chrome öffnen):\n',
          url
        });
        return;
      } catch {
        // Fallback to clipboard
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2500);
    } catch {
      // Ignore
    }
  };

  const handleOpenLegal = (tab: 'impressum' | 'datenschutz') => {
    setLegalModalTab(tab);
    setIsLegalModalOpen(true);
  };

  // Keep currentUser synchronized when Firestore updates the signed-in profile
  const syncedAuthProfile = useMemo(() => {
    if (!authUserProfile) return null;
    const updatedFromList = users.find((u) => u.id === authUserProfile.id);
    return sanitizeUserProfileForClient(updatedFromList || authUserProfile);
  }, [authUserProfile, users]);

  const currentUser: UserProfile = syncedAuthProfile || {
    id: '',
    name: '',
    email: '',
    mobile: '',
    clubId: '',
    positionInClub: '',
    avatar: 'NK',
    joinedDate: '',
  };
  const currentClub = syncedAuthProfile ? clubs.find(c => c.id === currentUser.clubId) : undefined;
  const isPraesidium = syncedAuthProfile ? isPraesidiumMember(currentUser) : false;
  const canManageVereinigung = syncedAuthProfile ? canManageVereinigungNews(currentUser) : false;
  const authenticatedMemberUid = syncedAuthProfile?.authUid || null;

  // Angemeldetes Gerät dem Mitglied zuordnen und Tipps auf Benachrichtigungen öffnen.
  useEffect(() => {
    if (authenticatedMemberUid) void syncPush();
  }, [authenticatedMemberUid]);

  useEffect(() => {
    const openTab = (tab: string | null) => {
      if (tab === 'forum' || tab === 'calendar') setActiveTab(tab);
      if (tab === 'messages') {
        setProfileSubTab('messenger');
        setActiveTab('profile');
      }
    };
    openTab(new URLSearchParams(window.location.search).get('tab'));
    if (!('serviceWorker' in navigator)) return;
    const onMessage = (event: MessageEvent) => {
      if (event.data?.type === 'OPEN_TAB') openTab(event.data.tab);
    };
    navigator.serviceWorker.addEventListener('message', onMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onMessage);
  }, []);

  const handleLogout = async () => {
    authUserProfileRef.current = null;
    setAuthUserProfile(null);
    setAuthNotice(null);
    setUsers([]);
    setClubs(INITIAL_CLUBS);
    setForumPosts([]);
    setExcursions([]);
    setSentEmails([]);
    setProtocols([]);
    setVereinigungEntries([]);
    setVereinigungSettings({ id: 'vereinigung_config', notificationEmails: [] });
    setOzmForumPosts([]);
    setWurfmaterialCatalogs([]);
    setTuevAppointments([]);
    setTuevSlotFiles([]);
    setOzmFiles([]);
    // Abgemeldete Geräte bekommen keine Nachrichten mehr; höchstens 3 Sekunden warten.
    await Promise.race([disablePush().catch(() => {}), new Promise(resolve => setTimeout(resolve, 3000))]);
    try {
      await signOutFirebaseUser();
    } catch (err) {
      console.error('[Auth SignOut Fehler]:', err);
    }
    clearClubDataFromLocalStorage();
    await clearFirestoreOfflineCache();
    window.location.reload();
  };

  const handleUpdateClubLogo = (clubId: string, newLogo: string) => {
    const safeLogo = normalizeClubLogoSrc(newLogo) || '';
    setClubs(prev => {
      const next = prev.map(c => c.id === clubId ? { ...c, logo: safeLogo } : c);
      const target = next.find(c => c.id === clubId);
      if (target) dbSaveClub(target);
      return next;
    });
  };

  const safeLocalStorageSet = useCallback((key: string, value: string) => {
    writeProtectedClubStorage(key, value, Boolean(authenticatedMemberUid));
  }, [authenticatedMemberUid]);

  // Persistence effects (never persist passwords or bypass login flags)
  useEffect(() => {
    safeLocalStorageSet(`${STORAGE_KEY_PREFIX}clubs`, JSON.stringify(clubs));
  }, [clubs, safeLocalStorageSet]);

  useEffect(() => {
    safeLocalStorageSet(`${STORAGE_KEY_PREFIX}users`, JSON.stringify(sanitizeUsersForClient(users)));
  }, [users, safeLocalStorageSet]);

  useEffect(() => {
    safeLocalStorageSet(`${STORAGE_KEY_PREFIX}forumPosts`, JSON.stringify(forumPosts));
  }, [forumPosts, safeLocalStorageSet]);

  useEffect(() => {
    safeLocalStorageSet(`${STORAGE_KEY_PREFIX}excursions`, JSON.stringify(excursions));
  }, [excursions, safeLocalStorageSet]);

  useEffect(() => {
    safeLocalStorageSet(`${STORAGE_KEY_PREFIX}sentEmails`, JSON.stringify(sentEmails));
  }, [sentEmails, safeLocalStorageSet]);

  useEffect(() => {
    const compactProtocols = protocols.map(p => ({
      ...p,
      fileData: undefined,
      chunkCount: undefined,
    }));
    safeLocalStorageSet(`${STORAGE_KEY_PREFIX}protocols`, JSON.stringify(compactProtocols));
    safeLocalStorageSet(`${STORAGE_KEY_PREFIX}protocols_initialized`, 'true');
  }, [protocols, safeLocalStorageSet]);

  useEffect(() => {
    const compactEntries = vereinigungEntries.map(e => ({
      ...e,
      attachmentData: undefined,
      attachmentChunkCount: undefined,
    }));
    safeLocalStorageSet(`${STORAGE_KEY_PREFIX}vereinigungEntries`, JSON.stringify(compactEntries));
  }, [vereinigungEntries, safeLocalStorageSet]);

  useEffect(() => {
    safeLocalStorageSet(`${STORAGE_KEY_PREFIX}vereinigungSettings`, JSON.stringify(vereinigungSettings));
  }, [vereinigungSettings, safeLocalStorageSet]);

  useEffect(() => {
    safeLocalStorageSet(`${STORAGE_KEY_PREFIX}ozmForumPosts`, JSON.stringify(ozmForumPosts));
  }, [ozmForumPosts, safeLocalStorageSet]);

  useEffect(() => {
    const compactCatalogs = wurfmaterialCatalogs.map(c => {
      const hasLargeData = (c.fileData?.length || 0) > FIRESTORE_FILE_CHUNK_SIZE;
      if (hasLargeData || (c.chunkCount || 0) > 0) {
        return {
          ...c,
          fileData: '',
          chunkCount: c.chunkCount || Math.ceil((c.fileData?.length || 0) / FIRESTORE_FILE_CHUNK_SIZE),
        };
      }
      return c;
    });
    safeLocalStorageSet(`${STORAGE_KEY_PREFIX}wurfmaterialCatalogs`, JSON.stringify(compactCatalogs));
  }, [wurfmaterialCatalogs, safeLocalStorageSet]);

  useEffect(() => {
    safeLocalStorageSet(`${STORAGE_KEY_PREFIX}tuevAppointments`, JSON.stringify(tuevAppointments));
  }, [tuevAppointments, safeLocalStorageSet]);

  useEffect(() => {
    const compactFiles = ozmFiles.map(f => {
      const hasLargeData = (f.fileData?.length || 0) > FIRESTORE_FILE_CHUNK_SIZE;
      if (hasLargeData || (f.chunkCount || 0) > 0) {
        return {
          ...f,
          fileData: '',
          chunkCount: f.chunkCount || Math.ceil((f.fileData?.length || 0) / FIRESTORE_FILE_CHUNK_SIZE),
        };
      }
      return f;
    });
    safeLocalStorageSet(`${STORAGE_KEY_PREFIX}ozmFiles`, JSON.stringify(compactFiles));
  }, [ozmFiles, safeLocalStorageSet]);

  const [isSyncing, setIsSyncing] = useState(false);

  const handleManualSync = useCallback(async () => {
    if (!authenticatedMemberUid) return;
    setIsSyncing(true);
    try {
      await reconnectFirestoreNetwork();
      const fresh = await syncAllFromFirestore({
        vereinigungNewsOnly: !(isPraesidium || canManageVereinigung),
        isPraesidium,
        profileId: currentUser.id,
        userEmail: currentUser.email,
        clubId: currentUser.clubId,
      });
      if (fresh.users.length > 0) {
        setUsers(sanitizeUsersForClient(fresh.users));
      }
      if (fresh.clubs.length > 0) {
        const enriched = fresh.clubs.map(c => {
          const init = INITIAL_CLUBS.find(i => i.id === c.id || i.name.toLowerCase() === c.name.toLowerCase() || (i.shortName && i.shortName.toLowerCase() === c.shortName?.toLowerCase()));
          return {
            ...c,
            website: c.website || init?.website
          };
        });
        setClubs(enriched);
      }
      if (fresh.protocols.length > 0) {
        setProtocols(fresh.protocols);
      }
      if (fresh.forumPosts.length > 0) {
        setForumPosts(fresh.forumPosts);
      }
      if (fresh.excursions.length > 0) {
        setExcursions(fresh.excursions);
      }
      setSentEmails(fresh.sentEmails);
      setVereinigungEntries(fresh.vereinigungEntries);
      setVereinigungSettings(fresh.vereinigungSettings);
      setOzmForumPosts(fresh.ozmForumPosts);
      setWurfmaterialCatalogs(prev => {
        const prevById = new Map(prev.map(c => [c.id, c]));
        return fresh.wurfmaterialCatalogs.map(item => {
          const cached = prevById.get(item.id);
          return !item.fileData && cached?.fileData
            ? { ...item, fileData: cached.fileData }
            : item;
        });
      });
      setTuevAppointments(fresh.tuevAppointments);
      setTuevSlotFiles(prev => {
        const prevById = new Map(prev.map(f => [f.id, f]));
        return fresh.tuevSlotFiles.map(item => {
          const cached = prevById.get(item.id);
          return !item.fileData && cached?.fileData
            ? { ...item, fileData: cached.fileData }
            : item;
        });
      });
      setOzmFiles(prev => {
        const prevById = new Map(prev.map(f => [f.id, f]));
        return fresh.ozmFiles.map(item => {
          const cached = prevById.get(item.id);
          return !item.fileData && cached?.fileData
            ? { ...item, fileData: cached.fileData }
            : item;
        });
      });
      console.log(`[Cloud Sync] Erfolgreich synchronisiert: ${fresh.users.length} Benutzer, ${fresh.clubs.length} Vereine.`);
    } catch (err) {
      console.error('[Cloud Sync Fehler]:', err);
    } finally {
      setIsSyncing(false);
    }
  }, [authenticatedMemberUid, isPraesidium, canManageVereinigung, currentUser.id, currentUser.email, currentUser.clubId]);

  // Firestore Cloud Database Realtime Sync & Initialization (nur für angemeldete Mitglieder)
  useEffect(() => {
    if (!authenticatedMemberUid) {
      return;
    }

    if (isPraesidium) {
      testConnection();
      initializeFirestoreData();
    }

    const unsubUsers = subscribeToUsers((freshUsers) => {
      if (freshUsers.length > 0) {
        setUsers(sanitizeUsersForClient(freshUsers));
      }
    });
    const unsubClubs = subscribeToClubs((freshClubs) => {
      if (freshClubs.length > 0) {
        const enriched = freshClubs.map(c => {
          const init = INITIAL_CLUBS.find(i => i.id === c.id || i.name.toLowerCase() === c.name.toLowerCase() || (i.shortName && i.shortName.toLowerCase() === c.shortName?.toLowerCase()));
          return {
            ...c,
            website: c.website || init?.website
          };
        });
        setClubs(enriched);
      }
    });
    const unsubProtocols = subscribeToProtocols((freshProtocols) => {
      setProtocols(freshProtocols);
    });
    const unsubForum = subscribeToForum((freshPosts) => {
      setForumPosts(freshPosts);
    });
    const unsubExcursions = subscribeToExcursions((freshExcursions) => {
      setExcursions(freshExcursions);
    });
    const unsubEmails = subscribeToSentEmails(
      {
        isPraesidium,
        profileId: currentUser.id,
        userEmail: currentUser.email,
      },
      (freshEmails) => {
        setSentEmails(freshEmails);
      }
    );

    const unsubVereinigung = subscribeToVereinigungEntries((freshEntries) => {
      setVereinigungEntries(freshEntries);
    }, !(isPraesidium || canManageVereinigung));
    const unsubVereinigungSettings = subscribeToVereinigungSettings((freshSettings) => {
      setVereinigungSettings(freshSettings);
    });

    const unsubOzmForum = subscribeToOzmForumPosts((freshOzmPosts) => {
      setOzmForumPosts(freshOzmPosts);
    });
    const unsubWurfmaterial = subscribeToWurfmaterialCatalogs((freshCatalogs) => {
      setWurfmaterialCatalogs(prev => {
        const prevById = new Map(prev.map(c => [c.id, c]));
        return freshCatalogs.map(item => {
          const cached = prevById.get(item.id);
          return !item.fileData && cached?.fileData
            ? { ...item, fileData: cached.fileData }
            : item;
        });
      });
    });
    const unsubTuev = subscribeToTuevAppointments((freshAppointments) => {
      setTuevAppointments(freshAppointments);
    });
    const unsubTuevSlotFiles = subscribeToTuevSlotFiles((freshSlotFiles) => {
      setTuevSlotFiles(prev => {
        const prevById = new Map(prev.map(f => [f.id, f]));
        return freshSlotFiles.map(item => {
          const cached = prevById.get(item.id);
          return !item.fileData && cached?.fileData
            ? { ...item, fileData: cached.fileData }
            : item;
        });
      });
    }, { isPraesidium, profileId: currentUser.id, clubId: currentUser.clubId });
    const unsubOzmFiles = subscribeToOzmFiles((freshFiles) => {
      setOzmFiles(prev => {
        const prevById = new Map(prev.map(f => [f.id, f]));
        return freshFiles.map(item => {
          const cached = prevById.get(item.id);
          return !item.fileData && cached?.fileData
            ? { ...item, fileData: cached.fileData }
            : item;
        });
      });
    });

    return () => {
      unsubUsers();
      unsubClubs();
      unsubProtocols();
      unsubForum();
      unsubExcursions();
      unsubEmails();
      unsubVereinigung();
      unsubVereinigungSettings();
      unsubOzmForum();
      unsubWurfmaterial();
      unsubTuev();
      unsubTuevSlotFiles();
      unsubOzmFiles();
    };
  }, [authenticatedMemberUid, isPraesidium, canManageVereinigung, currentUser.id, currentUser.email, currentUser.clubId]);

  // Einmalige Bereinigung: Entfernt veraltete Beispieldaten sowie alte unsichere Auth-Speicherwerte aus localStorage
  useEffect(() => {
    try {
      localStorage.removeItem('narrenkreis_bruchsal_forumPosts');
      localStorage.removeItem('narrenkreis_bruchsal_excursions');
      localStorage.removeItem('narrenkreis_bruchsal_sentEmails');
      localStorage.removeItem('narrenkreis_bruchsal_v2_forumPosts');
      localStorage.removeItem('narrenkreis_bruchsal_v2_excursions');
      localStorage.removeItem('narrenkreis_bruchsal_v2_sentEmails');
      localStorage.removeItem(`${STORAGE_KEY_PREFIX}isLoggedIn`);
      localStorage.removeItem(`${STORAGE_KEY_PREFIX}currentUserId`);
    } catch {
      // Ignore
    }
  }, []);

  // Subscribe to Firebase Authentication state
  useEffect(() => {
    let active = true;
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      if (!active) return;

      if (!firebaseUser) {
        authUserProfileRef.current = null;
        setAuthUserProfile(null);
        setUsers([]);
        setClubs(INITIAL_CLUBS);
        setForumPosts([]);
        setExcursions([]);
        setSentEmails([]);
        setProtocols([]);
        setVereinigungEntries([]);
        setVereinigungSettings({ id: 'vereinigung_config', notificationEmails: [] });
        setOzmForumPosts([]);
        setWurfmaterialCatalogs([]);
        setTuevAppointments([]);
        setTuevSlotFiles([]);
        setOzmFiles([]);
        clearClubDataFromLocalStorage();
        setAuthLoading(false);

        // Load public clubs catalog once from Firestore so registration lists all clubs (fallback stays INITIAL_CLUBS)
        void dbLoadClubsOnce().then((publicClubs) => {
          if (!active || auth.currentUser) return;
          if (publicClubs && publicClubs.length > 0) {
            setClubs(publicClubs);
          }
        });
        return;
      }

      try {
        const resolved = await resolveProfileForFirebaseUser(firebaseUser);
        if (!active) return;

        if (resolved.status === 'authenticated') {
          const cleanProfile = sanitizeUserProfileForClient(resolved.profile);
          authUserProfileRef.current = cleanProfile;
          setAuthUserProfile(cleanProfile);
        } else {
          // Guard against race while handleLogin/handleRegister finishes linking authUid
          const inMemory = authUserProfileRef.current;
          if (!inMemory || inMemory.authUid !== firebaseUser.uid) {
            authUserProfileRef.current = null;
            setAuthUserProfile(null);
          }
        }
      } catch (err) {
        console.error('[Auth] Profilauflösung fehlgeschlagen:', err);
        const inMemory = authUserProfileRef.current;
        if (!inMemory || inMemory.authUid !== firebaseUser.uid) {
          authUserProfileRef.current = null;
          setAuthUserProfile(null);
        }
      } finally {
        if (active) {
          setAuthLoading(false);
        }
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  // Auth state moved above Firestore listeners so subscriptions are gated on signed-in member status.

  // Profile-specific inbox emails for notifications
  const userInboxEmails = useMemo(() => {
    const normCurrentEmail = normalizeEmail(currentUser.email || '');
    return sentEmails.filter(m => {
      const isSender =
        m.senderUserId === currentUser.id ||
        (!m.senderUserId && Boolean(normCurrentEmail) && normalizeEmail(m.fromEmail || '') === normCurrentEmail);
      if (isSender) return false;
      if (
        Array.isArray(m.recipientEmails) &&
        Boolean(normCurrentEmail) &&
        m.recipientEmails.some(e => typeof e === 'string' && normalizeEmail(e) === normCurrentEmail)
      ) return true;
      if (m.recipientType === 'club' && m.targetId === currentUser.clubId) return true;
      if (m.recipientType === 'all') return true;
      if (m.recipientType === 'verteiler_praesident' && currentUser.isPraesident) return true;
      if (m.recipientType === 'verteiler_zugmarschall' && currentUser.isZugmarschall) return true;
      return false;
    });
  }, [sentEmails, currentUser]);

  const { unreadCounts, unreadItems, markAllAsRead } = useAppNotifications({
    forumPosts,
    excursions,
    protocols,
    userInboxEmails,
    activeTab,
    isAuthenticated: Boolean(authenticatedMemberUid),
  });

  // Automatically kick non-praesidium members out of the praesidium tab
  useEffect(() => {
    if (activeTab === 'praesidium' && !isPraesidium) {
      setActiveTab('forum');
    }
  }, [activeTab, isPraesidium]);

  const handleTabChange = (tab: TabType) => {
    if (tab === 'praesidium' && !isPraesidium) {
      setActiveTab('forum');
      return;
    }
    setActiveTab(tab);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleAddClub = (newClub: Club) => {
    if (!isPraesidium) return;
    setClubs(prev => [...prev, newClub]);
    dbSaveClub(newClub);
  };

  const handleEditClub = (clubId: string, updated: Partial<Club>) => {
    if (!isPraesidium) return;
    setClubs(prev => {
      const next = prev.map(c => c.id === clubId ? { ...c, ...updated } : c);
      const target = next.find(c => c.id === clubId);
      if (target) dbSaveClub(target);
      return next;
    });
  };

  const handleDeleteClub = (clubId: string) => {
    if (!isPraesidium) return;
    setClubs(prev => prev.filter(c => c.id !== clubId));
    dbDeleteClub(clubId);
    // If current user belonged to deleted club, reassign to remaining first club
    const remainingClubId = clubs.find(c => c.id !== clubId)?.id || '';
    setUsers(prev => {
      const next = prev.map(u => u.clubId === clubId ? { ...u, clubId: remainingClubId } : u);
      next.filter(u => u.clubId === remainingClubId).forEach(u => dbSaveUser(u));
      return next;
    });
  };

  // User management
  const handleUpdateUser = (updated: UserProfile) => {
    const cleanUpdated = sanitizeUserProfileForClient(updated);
    if (!isPraesidium && cleanUpdated.id !== currentUser.id) return;
    const previousUser =
      users.find(u => u.id === cleanUpdated.id) ||
      (cleanUpdated.id === currentUser.id ? currentUser : undefined);

    const effectiveUpdated: UserProfile =
      !isPraesidium && previousUser
        ? {
            ...cleanUpdated,
            email: previousUser.email,
            isPraesident: previousUser.isPraesident,
            isZugmarschall: previousUser.isZugmarschall,
            praesidiumRole: previousUser.praesidiumRole ?? null,
            vereinigungRole: previousUser.vereinigungRole ?? null,
            authUid: previousUser.authUid,
          }
        : cleanUpdated;

    setUsers(prev => prev.map(u => u.id === effectiveUpdated.id ? effectiveUpdated : u));
    if (authUserProfileRef.current?.id === effectiveUpdated.id) {
      authUserProfileRef.current = effectiveUpdated;
      setAuthUserProfile(effectiveUpdated);
    }
    dbSaveUser(effectiveUpdated);
    void syncLoginNameAfterProfileUpdate(previousUser, effectiveUpdated).then(({ loginNameConflict }) => {
      if (loginNameConflict) {
        setAuthNotice(DUPLICATE_LOGIN_NAME_MESSAGE);
      }
    });
  };

  const handleDeleteUser = (userId: string) => {
    if (!isPraesidium) return;
    const target = users.find(u => u.id === userId);
    setUsers(prev => prev.filter(u => u.id !== userId));
    dbDeleteUser(userId);
    if (target?.name) {
      void dbDeleteLoginName(target.name, target.email);
    }
    if (target?.authUid) {
      void dbDeleteMemberMapping(target.authUid);
    }
    if (authUserProfileRef.current?.id === userId) {
      void handleLogout();
    }
  };

  const handleCreateUser = (newUser: UserProfile) => {
    if (!isPraesidium) return;
    const cleanUser = sanitizeUserProfileForClient(newUser);
    setUsers(prev => [...prev, cleanUser]);
    dbSaveUser(cleanUser);
  };

  const handleUpdateUserRole = (userId: string, newRole: PraesidiumRole | null) => {
    if (!isPraesidium) return;
    setUsers(prev => {
      const next = prev.map(u => u.id === userId ? { ...u, praesidiumRole: newRole } : u);
      const target = next.find(u => u.id === userId);
      if (target) dbSaveUser(target);
      return next;
    });
  };

  const handleUpdateUserVereinigungRole = (userId: string, newRole: VereinigungRole | null) => {
    if (!isPraesidium) return;
    setUsers(prev => {
      const next = prev.map(u => u.id === userId ? { ...u, vereinigungRole: newRole } : u);
      const target = next.find(u => u.id === userId);
      if (target) dbSaveUser(target);
      return next;
    });
  };

  const handleSaveVereinigungSettings = (settings: VereinigungSettings) => {
    if (!isPraesidium && !canManageVereinigung) return;
    setVereinigungSettings(settings);
    dbSaveVereinigungSettings(settings);
  };

  // Messenger & Mailbox handlers
  const handleSendEmail = (email: SentEmail) => {
    const seen = new Set<string>();
    const normalizedRecipients: string[] = [];
    for (const raw of email.recipientEmails || []) {
      const clean = normalizeEmail(raw || '');
      if (clean && isValidEmail(clean) && !seen.has(clean)) {
        seen.add(clean);
        normalizedRecipients.push(clean);
        if (normalizedRecipients.length >= 500) break;
      }
    }
    const normalizedEmail: SentEmail = {
      ...email,
      fromEmail: normalizeEmail(email.fromEmail || ''),
      recipientEmails: normalizedRecipients,
    };
    setSentEmails(prev => [normalizedEmail, ...prev]);
    void dbSaveSentEmail(normalizedEmail).then(() => {
      if (normalizedRecipients.length) return notifyPush('nachricht', normalizedRecipients);
    });
  };

  const handleClearMailbox = (folder: 'sent' | 'inbox' | 'all') => {
    const remaining = clearMailboxForUser(currentUser.id, currentUser.email, sentEmails, folder);
    const deletedIds = sentEmails.filter(m => !remaining.some(r => r.id === m.id)).map(m => m.id);
    setSentEmails(remaining);
    deletedIds.forEach(id => dbDeleteSentEmail(id));
  };

  const handleDeleteEmail = (emailId: string) => {
    setSentEmails(prev => deleteSingleEmail(emailId, prev));
    dbDeleteSentEmail(emailId);
  };

  // Forum handlers
  const handleAddPost = (newPost: ForumPost) => {
    setForumPosts(prev => [newPost, ...prev]);
    void dbSaveForumPost(newPost).then(() => notifyPush('forum'));
  };

  const handleEditPost = (postId: string, updated: { title: string; content: string; category: ForumPost['category'] }) => {
    setForumPosts(prev => {
      const next = prev.map(p => p.id === postId ? { ...p, ...updated } : p);
      const target = next.find(p => p.id === postId);
      if (target) dbSaveForumPost(target);
      return next;
    });
  };

  const handleDeletePost = (postId: string) => {
    setForumPosts(prev => prev.filter(p => p.id !== postId));
    dbDeleteForumPost(postId);
  };

  // Auth handlers (guarded by active Firebase Auth session)
  const handleLogin = (user: UserProfile) => {
    const fbUser = auth.currentUser;
    if (!fbUser) return;
    if (user.authUid && user.authUid !== fbUser.uid) return;
    const cleanProfile = sanitizeUserProfileForClient({
      ...user,
      authUid: user.authUid || fbUser.uid,
    });
    authUserProfileRef.current = cleanProfile;
    setAuthUserProfile(cleanProfile);
    setUsers(prev => {
      const exists = prev.some(u => u.id === cleanProfile.id);
      return exists
        ? prev.map(u => u.id === cleanProfile.id ? cleanProfile : u)
        : [cleanProfile, ...prev];
    });
  };

  const handleRegister = (
    newUser: UserProfile,
    meta?: { duplicateLoginName?: boolean }
  ) => {
    const fbUser = auth.currentUser;
    if (!fbUser) return;
    if (newUser.authUid && newUser.authUid !== fbUser.uid) return;
    const cleanUser = sanitizeUserProfileForClient({
      ...newUser,
      authUid: newUser.authUid || fbUser.uid,
    });
    setUsers(prev => {
      const exists = prev.some(u => u.id === cleanUser.id || u.email.toLowerCase() === cleanUser.email.toLowerCase());
      if (exists) {
        return prev.map(u => (u.id === cleanUser.id || u.email.toLowerCase() === cleanUser.email.toLowerCase()) ? cleanUser : u);
      }
      return [cleanUser, ...prev];
    });
    authUserProfileRef.current = cleanUser;
    setAuthUserProfile(cleanUser);
    setAuthNotice(meta?.duplicateLoginName ? DUPLICATE_LOGIN_NAME_MESSAGE : null);
  };

  const handleRatePost = (postId: string, score: number) => {
    setForumPosts(prev => {
      const next = prev.map(post => {
        if (post.id !== postId) return post;
        const existing = post.ratings.findIndex(r => r.userId === currentUser.id);
        let updatedRatings = [...post.ratings];
        if (existing >= 0) {
          updatedRatings[existing] = { userId: currentUser.id, score };
        } else {
          updatedRatings.push({ userId: currentUser.id, score });
        }
        return { ...post, ratings: updatedRatings };
      });
      const target = next.find(p => p.id === postId);
      if (target) dbSaveForumPost(target);
      return next;
    });
  };

  const handleUpvotePost = (postId: string) => {
    setForumPosts(prev => {
      const next = prev.map(post => {
        if (post.id !== postId) return post;
        const hasUpvoted = post.upvotes.includes(currentUser.id);
        return {
          ...post,
          upvotes: hasUpvoted 
            ? post.upvotes.filter(id => id !== currentUser.id)
            : [...post.upvotes, currentUser.id]
        };
      });
      const target = next.find(p => p.id === postId);
      if (target) dbSaveForumPost(target);
      return next;
    });
  };

  const handleVotePoll = (postId: string, optionId: string) => {
    setForumPosts(prev => {
      const next = prev.map(post => {
        if (post.id !== postId || !post.poll) return post;

        // Check if multiple choice is active or indicated in title/content
        const isMultiple = Boolean(
          post.poll.allowMultiple ||
          post.title.toLowerCase().includes('mehrfach') ||
          post.content.toLowerCase().includes('mehrfach')
        );

        const updatedOptions = post.poll.options.map(opt => {
          const userAlreadyVoted = opt.votes.includes(currentUser.id);
          
          if (isMultiple) {
            // In multiple choice mode: toggle this option only
            if (opt.id === optionId) {
              const newVotes = userAlreadyVoted
                ? opt.votes.filter(id => id !== currentUser.id)
                : [...opt.votes, currentUser.id];
              return { ...opt, votes: newVotes };
            }
            return opt;
          } else {
            // Single choice mode: if clicking already selected, toggle off; otherwise move vote
            const votesWithoutUser = opt.votes.filter(id => id !== currentUser.id);
            if (opt.id === optionId) {
              return {
                ...opt,
                votes: userAlreadyVoted ? votesWithoutUser : [...votesWithoutUser, currentUser.id]
              };
            }
            return { ...opt, votes: votesWithoutUser };
          }
        });

        return {
          ...post,
          poll: { ...post.poll, options: updatedOptions }
        };
      });
      const target = next.find(p => p.id === postId);
      if (target) dbSaveForumPost(target);
      return next;
    });
  };

  const handleAddComment = (postId: string, content: string) => {
    setForumPosts(prev => {
      const next = prev.map(post => {
        if (post.id !== postId) return post;
        const newComment = {
          id: `comm-${Date.now()}`,
          authorId: currentUser.id,
          authorName: currentUser.name,
          authorClubId: currentUser.clubId,
          content,
          createdAt: new Date().toISOString(),
          upvotes: []
        };
        return { ...post, comments: [...post.comments, newComment] };
      });
      const target = next.find(p => p.id === postId);
      if (target) dbSaveForumPost(target);
      return next;
    });
  };

  // Excursion handlers (for calendar and event planning)
  /**
   * Speichert einen Termin samt Anhängen. Reihenfolge ist wichtig: Die Regeln erlauben
   * Dateien nur zu einem Termin, den es schon gibt.
   */
  const saveExcursionWithFiles = async (
    target: Excursion,
    previous: ExcursionAttachment[],
    drafts: AttachmentDraft[]
  ) => {
    const apply = (exc: Excursion) => setExcursions(prev => prev.map(e => (e.id === exc.id ? exc : e)));
    const toMeta = ({ dataUrl: _dataUrl, label, ...rest }: AttachmentDraft): ExcursionAttachment => ({
      ...rest,
      label: label.trim(),
    });
    const kept = drafts.filter(d => !d.dataUrl).map(toMeta);
    const added = drafts.filter(d => d.dataUrl);
    const base: Excursion = previous.length > 0 ? { ...target, attachments: kept } : target;
    try {
      await dbSaveExcursionStrict(base);
      const uploaded: ExcursionAttachment[] = [];
      for (const draft of added) {
        await dbSaveStoredFile({
          fileId: draft.fileId,
          parentCollection: 'excursions',
          parentId: target.id,
          fileName: draft.fileName,
          fileType: draft.fileType,
          fileSize: draft.fileSize,
          dataUrl: draft.dataUrl as string,
          ownerUserId: currentUser.id,
        });
        uploaded.push(toMeta(draft));
      }
      if (uploaded.length > 0) {
        const complete = { ...base, attachments: [...kept, ...uploaded] };
        await dbSaveExcursionStrict(complete);
        apply(complete);
      } else {
        apply(base);
      }
      const keptIds = new Set(kept.map(k => k.fileId));
      await Promise.all(previous.filter(p => !keptIds.has(p.fileId)).map(p => dbDeleteStoredFile(p.fileId)));
    } catch (err) {
      console.error('[Termin speichern]:', err);
      window.alert('Die Dateien zum Termin konnten nicht gespeichert werden. Bitte öffne den Termin und versuche es erneut.');
    }
  };

  const handleAddExcursion = (newExcursion: Excursion, drafts: AttachmentDraft[] = []) => {
    setExcursions(prev => [newExcursion, ...prev]);
    const saved = drafts.length > 0
      ? saveExcursionWithFiles(newExcursion, [], drafts)
      : dbSaveExcursion(newExcursion);
    void saved.then(() => notifyPush('termin'));
  };

  const handleRegisterAttendees = (excursionId: string, attendeeNames: string[]) => {
    setExcursions(prev => {
      const next = prev.map(exc => {
        if (exc.id !== excursionId) return exc;

        const newRegistration = {
          id: `reg-${Date.now()}`,
          registeredByUserId: currentUser.id,
          registeredByUserName: currentUser.name,
          clubId: currentUser.clubId,
          clubName: currentClub?.name || 'Unabhängig',
          attendees: attendeeNames.map(name => ({
            name,
            notes: name === currentUser.name ? `${currentUser.positionInClub}` : 'Vereinsmitglied'
          })),
          registeredAt: new Date().toISOString()
        };

        return {
          ...exc,
          registrations: [...exc.registrations, newRegistration]
        };
      });
      const target = next.find(e => e.id === excursionId);
      if (target) dbSaveExcursion(target);
      return next;
    });
  };

  const handleCancelRegistration = (excursionId: string, registrationId: string) => {
    setExcursions(prev => {
      const next = prev.map(exc => {
        if (exc.id !== excursionId) return exc;
        return {
          ...exc,
          registrations: exc.registrations.filter(r => r.id !== registrationId)
        };
      });
      const target = next.find(e => e.id === excursionId);
      if (target) dbSaveExcursion(target);
      return next;
    });
  };

  const handleEditExcursion = (excursionId: string, updated: Partial<Excursion>, drafts?: AttachmentDraft[]) => {
    const current = excursions.find(exc => exc.id === excursionId);
    const previous = current?.attachments || [];
    if (current && drafts && (drafts.length > 0 || previous.length > 0)) {
      const target = { ...current, ...updated };
      setExcursions(prev => prev.map(exc => (exc.id === excursionId ? target : exc)));
      void saveExcursionWithFiles(target, previous, drafts);
      return;
    }
    setExcursions(prev => {
      const next = prev.map(exc => exc.id === excursionId ? { ...exc, ...updated } : exc);
      const target = next.find(e => e.id === excursionId);
      if (target) dbSaveExcursion(target);
      return next;
    });
  };

  const handleDeleteExcursion = (excursionId: string) => {
    const files = excursions.find(exc => exc.id === excursionId)?.attachments || [];
    setExcursions(prev => prev.filter(exc => exc.id !== excursionId));
    // Erst die Dateien löschen: Dafür muss der Termin noch existieren.
    void Promise.all(files.map(f => dbDeleteStoredFile(f.fileId))).then(() => dbDeleteExcursion(excursionId));
  };

  const handleAddProtocol = async (protocol: MeetingProtocol): Promise<void> => {
    const savedMeta = await dbSaveProtocol(protocol);
    setProtocols(prev => [savedMeta, ...prev.filter(p => p.id !== savedMeta.id)]);
  };

  const handleDeleteProtocol = (protocolId: string) => {
    if (!isPraesidium) {
      console.warn('Nur Präsidiumsmitglieder dürfen Protokolle löschen.');
      return;
    }
    const target = protocols.find(p => p.id === protocolId);
    setProtocols(prev => prev.filter(p => p.id !== protocolId));
    void dbDeleteProtocol(protocolId, target?.fileId);
  };

  // Vereinigung Baden Pfalz handlers (Präsidium & Vereinigung roles only)
  const handleSaveVereinigungEntry = async (entry: VereinigungEntry): Promise<void> => {
    if (!canManageVereinigungNews(currentUser)) return;
    if (entry.type === 'news' && !isVereinigungNewsManager(currentUser)) return;
    const existing = vereinigungEntries.find(e => e.id === entry.id);
    if (entry.type !== 'news' && existing && !isPraesidium && existing.authorId !== currentUser.id) {
      return;
    }

    const savedMeta = await dbSaveVereinigungEntry(entry);
    setVereinigungEntries(prev => {
      const exists = prev.some(e => e.id === savedMeta.id);
      const next = exists
        ? prev.map(e => e.id === savedMeta.id ? savedMeta : e)
        : [savedMeta, ...prev];
      return [...next].sort(
        (a, b) =>
          new Date(b.date).getTime() - new Date(a.date).getTime() ||
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );
    });
  };

  const handleDeleteVereinigungEntry = (entryId: string) => {
    if (!canManageVereinigungNews(currentUser)) return;
    const target = vereinigungEntries.find(e => e.id === entryId);
    if (!target) return;
    if (target.type === 'news' && !isVereinigungNewsManager(currentUser)) return;

    if (target.type !== 'news' && !isPraesidium && target.authorId !== currentUser.id) {
      return;
    }

    setVereinigungEntries(prev => prev.filter(e => e.id !== entryId));
    void dbDeleteVereinigungEntry(entryId, target.fileId);
  };

  const handleAddVereinigungComment = (entryId: string, content: string) => {
    if (!canManageVereinigungNews(currentUser)) return;
    if (vereinigungEntries.find(e => e.id === entryId)?.type === 'news' && !isVereinigungNewsManager(currentUser)) return;
    const trimmed = content.trim().slice(0, 2000);
    if (!trimmed) return;
    const nowIso = new Date().toISOString();
    const newComment = {
      id: `vcomm-${Date.now()}`,
      authorId: currentUser.id,
      authorName: currentUser.name,
      authorClubId: currentUser.clubId || '',
      content: trimmed,
      createdAt: nowIso,
    };

    setVereinigungEntries(prev => {
      let updatedTarget: VereinigungEntry | undefined;
      const next = prev.map(entry => {
        if (entry.id !== entryId) return entry;
        updatedTarget = {
          ...entry,
          comments: [...(entry.comments || []), newComment].slice(-200),
          updatedAt: nowIso,
        };
        return updatedTarget;
      });
      if (updatedTarget) {
        void dbSaveVereinigungEntry(updatedTarget).catch(() => {});
      }
      return next;
    });
  };

  const handleDeleteVereinigungComment = (entryId: string, commentId: string) => {
    if (!canManageVereinigungNews(currentUser)) return;
    setVereinigungEntries(prev => {
      let updatedTarget: VereinigungEntry | undefined;
      const next = prev.map(entry => {
        if (entry.id !== entryId) return entry;
        const targetComment = (entry.comments || []).find(c => c.id === commentId);
        if (!targetComment) return entry;
        const allowed =
          targetComment.authorId === currentUser.id ||
          isPraesidium ||
          (entry.type === 'news' && canManageVereinigungNews(currentUser));
        if (!allowed) return entry;

        updatedTarget = {
          ...entry,
          comments: (entry.comments || []).filter(c => c.id !== commentId),
          updatedAt: new Date().toISOString(),
        };
        return updatedTarget;
      });
      if (updatedTarget) {
        void dbSaveVereinigungEntry(updatedTarget).catch(() => {});
      }
      return next;
    });
  };

  // Oberzugmarschall handlers
  const handleAddOzmForumPost = (newPost: OzmForumPost) => {
    setOzmForumPosts(prev => [newPost, ...prev]);
    dbSaveOzmForumPost(newPost);
  };

  const handleEditOzmForumPost = (
    postId: string,
    updated: {
      title: string;
      content: string;
      category: OzmForumCategory;
      images?: string[];
    }
  ) => {
    setOzmForumPosts(prev => {
      let updatedTarget: OzmForumPost | undefined;
      const next = prev.map(p => {
        if (p.id !== postId) return p;
        if (p.authorId !== currentUser.id && !isPraesidium) return p;
        updatedTarget = {
          ...p,
          title: updated.title,
          content: updated.content,
          category: updated.category,
          images: updated.images && updated.images.length > 0 ? updated.images : undefined,
          updatedAt: new Date().toISOString(),
        };
        return updatedTarget;
      });
      if (updatedTarget) dbSaveOzmForumPost(updatedTarget);
      return next;
    });
  };

  const handleDeleteOzmForumPost = (postId: string) => {
    const target = ozmForumPosts.find(p => p.id === postId);
    if (!target || (target.authorId !== currentUser.id && !isPraesidium)) return;
    setOzmForumPosts(prev => prev.filter(p => p.id !== postId));
    dbDeleteOzmForumPost(postId);
  };

  const handleRateOzmForumPost = (postId: string, score: number) => {
    setOzmForumPosts(prev => {
      let updatedTarget: OzmForumPost | undefined;
      const next = prev.map(post => {
        if (post.id !== postId) return post;
        const ratings = post.ratings || [];
        const existingIdx = ratings.findIndex(r => r.userId === currentUser.id);
        const updatedRatings = [...ratings];
        if (existingIdx >= 0) {
          updatedRatings[existingIdx] = { userId: currentUser.id, score };
        } else {
          updatedRatings.push({ userId: currentUser.id, score });
        }
        updatedTarget = { ...post, ratings: updatedRatings };
        return updatedTarget;
      });
      if (updatedTarget) dbSaveOzmForumPost(updatedTarget);
      return next;
    });
  };

  const handleUpvoteOzmForumPost = (postId: string) => {
    setOzmForumPosts(prev => {
      let updatedTarget: OzmForumPost | undefined;
      const next = prev.map(post => {
        if (post.id !== postId) return post;
        const upvotes = post.upvotes || [];
        const hasUpvoted = upvotes.includes(currentUser.id);
        updatedTarget = {
          ...post,
          upvotes: hasUpvoted
            ? upvotes.filter(id => id !== currentUser.id)
            : [...upvotes, currentUser.id],
        };
        return updatedTarget;
      });
      if (updatedTarget) dbSaveOzmForumPost(updatedTarget);
      return next;
    });
  };

  const handleVoteOzmPoll = (postId: string, optionId: string) => {
    setOzmForumPosts(prev => {
      let updatedTarget: OzmForumPost | undefined;
      const next = prev.map(post => {
        if (post.id !== postId || !post.poll) return post;
        updatedTarget = {
          ...post,
          poll: toggleOzmPollVote(post.poll, currentUser.id, optionId),
        };
        return updatedTarget;
      });
      if (updatedTarget) dbSaveOzmForumPost(updatedTarget);
      return next;
    });
  };

  const handleAddOzmForumComment = (postId: string, content: string) => {
    const trimmed = content.trim().slice(0, 2000);
    if (!trimmed) return;
    setOzmForumPosts(prev => {
      let updatedTarget: OzmForumPost | undefined;
      const next = prev.map(post => {
        if (post.id !== postId) return post;
        const newComment = {
          id: `ozmcomm-${Date.now()}`,
          authorId: currentUser.id,
          authorName: currentUser.name,
          authorClubId: currentUser.clubId || '',
          content: trimmed,
          createdAt: new Date().toISOString(),
          upvotes: [],
        };
        updatedTarget = {
          ...post,
          comments: [...(post.comments || []), newComment].slice(-300),
        };
        return updatedTarget;
      });
      if (updatedTarget) dbSaveOzmForumPost(updatedTarget);
      return next;
    });
  };

  const handleDeleteOzmForumComment = (postId: string, commentId: string) => {
    setOzmForumPosts(prev => {
      let updatedTarget: OzmForumPost | undefined;
      const next = prev.map(post => {
        if (post.id !== postId) return post;
        const target = (post.comments || []).find(c => c.id === commentId);
        if (!target || (target.authorId !== currentUser.id && !isPraesidium)) return post;
        updatedTarget = {
          ...post,
          comments: (post.comments || []).filter(c => c.id !== commentId),
        };
        return updatedTarget;
      });
      if (updatedTarget) dbSaveOzmForumPost(updatedTarget);
      return next;
    });
  };

  const handleAddWurfmaterialCatalog = async (catalog: WurfmaterialCatalog): Promise<void> => {
    setWurfmaterialCatalogs(prev => [catalog, ...prev]);
    await dbSaveWurfmaterialCatalog(catalog);
  };

  const handleDeleteWurfmaterialCatalog = (catalogId: string) => {
    const target = wurfmaterialCatalogs.find(c => c.id === catalogId);
    if (!target || (target.createdByUserId !== currentUser.id && !isPraesidium)) return;
    setWurfmaterialCatalogs(prev => prev.filter(c => c.id !== catalogId));
    dbDeleteWurfmaterialCatalog(catalogId);
  };

  const handleSaveTuevAppointment = (appointment: TuevAppointment) => {
    const isExisting = tuevAppointments.some(a => a.id === appointment.id);
    if (!isExisting && !isPraesidium) return;
    setTuevAppointments(prev => {
      const exists = prev.some(a => a.id === appointment.id);
      const next = exists
        ? prev.map(a => (a.id === appointment.id ? appointment : a))
        : [...prev, appointment];
      return [...next].sort((a, b) => a.date.localeCompare(b.date));
    });
    dbSaveTuevAppointment(appointment);
  };

  const handleSaveTuevSlotFile = async (file: TuevSlotFile): Promise<void> => {
    setTuevSlotFiles(prev => {
      const exists = prev.some(f => f.id === file.id);
      return exists ? prev.map(f => (f.id === file.id ? file : f)) : [...prev, file];
    });
    await dbSaveTuevSlotFile(file);
  };

  const handleDeleteTuevSlotFile = (fileId: string) => {
    setTuevSlotFiles(prev => prev.filter(f => f.id !== fileId));
    dbDeleteTuevSlotFile(fileId);
  };

  const handleDeleteTuevAppointment = (appointmentId: string) => {
    if (!isPraesidium) return;
    const target = tuevAppointments.find(a => a.id === appointmentId);
    if (target) {
      const fileIds = collectTuevAppointmentFileIds(target);
      if (fileIds.length > 0) {
        setTuevSlotFiles(prev => prev.filter(f => !fileIds.includes(f.id)));
        fileIds.forEach(fid => {
          dbDeleteTuevSlotFile(fid);
        });
      }
    }
    setTuevAppointments(prev => prev.filter(a => a.id !== appointmentId));
    dbDeleteTuevAppointment(appointmentId);
  };

  const handleSaveOzmFile = async (file: OberzugmarschallFile): Promise<void> => {
    const existing = ozmFiles.find(f => f.id === file.id);
    if (existing && existing.authorId !== currentUser.id && !isPraesidium) return;
    setOzmFiles(prev => {
      const exists = prev.some(f => f.id === file.id);
      const next = exists
        ? prev.map(f => (f.id === file.id ? file : f))
        : [file, ...prev];
      return [...next].sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );
    });
    await dbSaveOzmFile(file);
  };

  const handleDeleteOzmFile = (fileId: string) => {
    const target = ozmFiles.find(f => f.id === fileId);
    if (!target || (target.authorId !== currentUser.id && !isPraesidium)) return;
    setOzmFiles(prev => prev.filter(f => f.id !== fileId));
    dbDeleteOzmFile(fileId);
  };


  // While Firebase Auth restores session on startup
  if (authLoading) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex items-center justify-center p-6 font-sans">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-sm px-8 py-7 flex flex-col items-center gap-3 text-center">
          <div className="w-9 h-9 rounded-full border-3 border-red-200 border-t-red-700 animate-spin" />
          <p className="text-sm font-bold text-slate-800 dark:text-slate-100">
            Prüfe Anmeldestatus...
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Verbindung zu Firebase Authentication wird hergestellt.
          </p>
        </div>
      </div>
    );
  }

  // If not authenticated via Firebase Auth, show Landing Login & Registration Screen
  if (!syncedAuthProfile) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col font-sans relative overflow-x-hidden w-full max-w-full transition-colors duration-200">
        {/* Heraldic Watermark Background on every page (Screenshot 104014) - Kräftiger dargestellt */}
        <div 
          aria-hidden="true"
          className="fixed inset-0 pointer-events-none z-0 flex items-center justify-center overflow-hidden select-none max-w-full"
        >
          <img
            src="/assets/narrenkreis_wappen_wasserzeichen.png"
            alt=""
            className="w-[90vw] max-w-[680px] max-h-[85vh] object-contain opacity-[0.24] dark:opacity-[0.12] filter contrast-125 saturate-110 drop-shadow-sm pointer-events-none"
          />
        </div>

        {/* Realtime Offline Notice */}
        <OfflineIndicator onSyncNow={handleManualSync} />

        {/* Top Header */}
        <header className="relative z-10 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 py-3.5 px-4 sm:px-6 shadow-2xs transition-colors">
          <div className="max-w-5xl mx-auto flex items-center justify-between">
            <a
              href="https://narrenkreis-bruchsal.de/"
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-2.5 group hover:opacity-90 transition-opacity no-underline cursor-pointer"
              title="Offizielle Website: https://narrenkreis-bruchsal.de/"
            >
              <img
                src="/assets/narrenkreis_logo.png"
                alt="Narrenkreis Bruchsal Logo"
                className="w-9 h-11 object-contain shrink-0 drop-shadow-xs group-hover:scale-105 transition-transform"
              />
              <div>
                <span className="font-extrabold text-red-950 dark:text-red-300 text-base sm:text-lg block leading-tight group-hover:text-red-800 dark:group-hover:text-red-200 transition-colors">
                  Narrenkreis Bruchsal
                </span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 font-medium hidden sm:block">
                  Interessensgemeinschaft in Sachen Fasnacht
                </span>
              </div>
            </a>

            <div className="flex items-center gap-2 sm:gap-2.5 text-xs text-slate-500 dark:text-slate-400 font-medium">
              {/* Dark Mode Switcher for evening meetings / dark halls */}
              <button
                type="button"
                onClick={handleToggleTheme}
                className="p-1.5 sm:px-2.5 sm:py-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 transition-colors cursor-pointer inline-flex items-center gap-1.5"
                title={isDarkMode ? 'Helles Design aktivieren' : 'Dunkles Design aktivieren (Sitzungen / Festhallen)'}
                aria-label="Design umschalten"
              >
                {isDarkMode ? <Sun className="w-3.5 h-3.5 text-amber-400" /> : <Moon className="w-3.5 h-3.5 text-slate-600 dark:text-slate-300" />}
                <span className="hidden sm:inline text-xs font-semibold">{isDarkMode ? 'Hell' : 'Dunkel'}</span>
              </button>

              <button
                type="button"
                onClick={handleShareApp}
                className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 bg-red-50 hover:bg-red-100 dark:bg-red-950/50 dark:hover:bg-red-900/50 text-red-800 dark:text-red-300 border border-red-200 dark:border-red-900/50 rounded-lg text-xs font-semibold shadow-2xs transition-colors cursor-pointer whitespace-nowrap shrink-0"
                title="Diesen Link für Mitglieder kopieren oder per WhatsApp teilen"
              >
                {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Share2 className="w-3.5 h-3.5 text-red-700 dark:text-red-400" />}
                <span className="sm:hidden">{copiedLink ? 'Kopiert!' : 'Teilen'}</span>
                <span className="hidden sm:inline">{copiedLink ? 'Link kopiert!' : 'App-Link teilen'}</span>
              </button>
              <span className="hidden sm:inline text-slate-300 dark:text-slate-700">·</span>
              <button
                type="button"
                onClick={() => handleOpenLegal('impressum')}
                className="hover:text-red-700 dark:hover:text-red-400 underline cursor-pointer hidden sm:inline"
              >
                Impressum
              </button>
              <span className="hidden sm:inline text-slate-300 dark:text-slate-700">·</span>
              <button
                type="button"
                onClick={() => handleOpenLegal('datenschutz')}
                className="hover:text-red-700 dark:hover:text-red-400 underline cursor-pointer hidden sm:inline"
              >
                Datenschutz
              </button>
            </div>
          </div>
        </header>

        {/* Main Landing Login / Register Form */}
        <main className="relative z-10 flex-1 flex flex-col items-center justify-center px-4 py-8 sm:py-12">
          {!isPwaBannerDismissed && (
            <div className="w-full max-w-md mb-4">
              <PWAInstallBanner onDismiss={handleDismissPwaBanner} />
            </div>
          )}

          <div className="text-center mb-6 max-w-md">
            <span className="inline-block px-3 py-1 bg-red-100 dark:bg-red-950/70 text-red-900 dark:text-red-300 text-xs font-bold rounded-full mb-2 border border-red-200/60 dark:border-red-800/60">
              Geschützter Mitgliederbereich
            </span>
            <h1 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
              Willkommen beim Narrenkreis Bruchsal
            </h1>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-1.5 leading-relaxed">
              Bitte melde dich an oder registriere dich als Mitglied deines Fastnachtsvereins, um auf Termine, Vereinsregister und das Forum zuzugreifen.
            </p>
          </div>

          <AuthModal
            isOpen={true}
            isLandingPage={true}
            onClose={() => {}}
            onLogin={handleLogin}
            onRegister={handleRegister}
            clubs={clubs}
            onOpenLegal={handleOpenLegal}
            initialResetOobCode={resetOobCode}
            onClearResetParams={handleClearResetParams}
          />
        </main>

        {/* Footer */}
        <footer className="relative z-10 border-t border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-xs py-4 px-4 text-xs text-slate-500 dark:text-slate-400 text-center transition-colors">
          <div className="max-w-5xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-2">
            <span>© Narrenkreis Bruchsal · 76646 Bruchsal</span>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => handleOpenLegal('impressum')}
                className="hover:text-red-700 dark:hover:text-red-400 underline cursor-pointer"
              >
                Impressum
              </button>
              <span className="text-slate-300 dark:text-slate-700">·</span>
              <button
                type="button"
                onClick={() => handleOpenLegal('datenschutz')}
                className="hover:text-red-700 dark:hover:text-red-400 underline cursor-pointer"
              >
                Datenschutzerklärung
              </button>
              <span className="text-slate-300 dark:text-slate-700">·</span>
              <span className="font-medium text-slate-500 dark:text-slate-400">designed by Martin Kuntzsch</span>
            </div>
          </div>
        </footer>

        {/* Legal Modal */}
        <LegalModal
          isOpen={isLegalModalOpen}
          onClose={() => setIsLegalModalOpen(false)}
          initialTab={legalModalTab}
        />
      </div>
    );
  }

  const isVereinigungWatermark = activeTab === 'vereinigung';

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col font-sans relative overflow-x-clip w-full max-w-full transition-colors duration-200">
      {/* Heraldic Watermark Background: Vereinigung Baden Pfalz Wimpel nur beim entsprechenden Reiter */}
      <div 
        aria-hidden="true"
        className="fixed inset-0 pointer-events-none z-0 flex items-center justify-center overflow-hidden select-none max-w-full"
      >
        {isVereinigungWatermark ? (
          <img
            src={VEREINIGUNG_LOGO_URL}
            alt=""
            className="w-[86vw] max-w-[540px] max-h-[80vh] object-contain opacity-[0.22] dark:opacity-[0.14] mix-blend-multiply dark:mix-blend-normal rounded-3xl filter contrast-110 drop-shadow-sm pointer-events-none"
          />
        ) : (
          <img
            src="/assets/narrenkreis_wappen_wasserzeichen.png"
            alt=""
            className="w-[90vw] max-w-[680px] max-h-[85vh] object-contain opacity-[0.24] dark:opacity-[0.10] filter contrast-125 saturate-110 drop-shadow-sm pointer-events-none"
          />
        )}
      </div>

      {/* Realtime Offline Notice */}
      <OfflineIndicator onSyncNow={handleManualSync} />

      {/* Top Bar & Mobile Sticky Tile Navigation */}
      <Navbar
        activeTab={activeTab}
        onTabChange={handleTabChange}
        currentUser={currentUser}
        currentClub={currentClub}
        onOpenAuthModal={() => setIsAuthModalOpen(true)}
        onLogout={handleLogout}
        onShareApp={handleShareApp}
        copiedLink={copiedLink}
        unreadCounts={unreadCounts}
        unreadItems={unreadItems}
        onMarkAllAsRead={markAllAsRead}
        onSyncDatabase={handleManualSync}
        isSyncing={isSyncing}
        usersCount={users.length}
        isDarkMode={isDarkMode}
        onToggleTheme={handleToggleTheme}
      />

      {/* Main Container */}
      <main className="relative z-10 flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
        {/* PWA Install Banner */}
        {!isPwaBannerDismissed && (
          <PWAInstallBanner onDismiss={handleDismissPwaBanner} />
        )}

        <ErrorBoundary
          variant="section"
          resetKey={activeTab}
          onGoHome={() => setActiveTab('forum')}
        >

        {/* Duplicate Login Name Notice Banner */}
        {authNotice && (
          <div
            role="status"
            className="p-3.5 bg-amber-50 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-800 text-amber-950 dark:text-amber-200 rounded-xl text-xs flex items-center justify-between gap-3 shadow-2xs"
          >
            <div className="flex items-start sm:items-center gap-2.5">
              <AlertCircle className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5 sm:mt-0" />
              <span className="font-medium leading-relaxed">{authNotice}</span>
            </div>
            <button
              type="button"
              onClick={() => setAuthNotice(null)}
              className="p-1 rounded-lg hover:bg-amber-200/60 dark:hover:bg-amber-900/50 text-amber-800 dark:text-amber-300 shrink-0 cursor-pointer"
              aria-label="Hinweis schließen"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Tab 1: FORUM */}
        {activeTab === 'forum' && (
          <Suspense
            fallback={
              <div className="py-12 flex items-center justify-center text-sm text-slate-500 dark:text-slate-400">
                Forum wird geladen…
              </div>
            }
          >
            <ForumView
              posts={forumPosts}
              currentUser={currentUser}
              users={users}
              clubs={clubs}
              onAddPost={handleAddPost}
              onRatePost={handleRatePost}
              onUpvotePost={handleUpvotePost}
              onVotePoll={handleVotePoll}
              onAddComment={handleAddComment}
              onEditPost={handleEditPost}
              onDeletePost={handleDeletePost}
            />
          </Suspense>
        )}

        {/* Tab 2: KALENDER */}
        {activeTab === 'calendar' && (
          <Suspense
            fallback={
              <div className="py-12 flex items-center justify-center text-sm text-slate-500 dark:text-slate-400">
                Kalender wird geladen…
              </div>
            }
          >
            <CalendarView
              excursions={excursions}
              clubs={clubs}
              currentUser={currentUser}
              onSelectExcursion={() => {}}
              onOpenCreateExcursion={(defaultDate) => {
                setCreateEventInitialDate(defaultDate);
                setIsCreateEventModalOpen(true);
              }}
              onAddExcursion={handleAddExcursion}
              onEditExcursion={handleEditExcursion}
              onDeleteExcursion={handleDeleteExcursion}
              onRegisterAttendees={handleRegisterAttendees}
              onCancelRegistration={handleCancelRegistration}
              isCreateOpen={isCreateEventModalOpen}
              onCloseCreate={() => setIsCreateEventModalOpen(false)}
              initialCreateDate={createEventInitialDate}
            />
          </Suspense>
        )}

        {/* Tab 3: VEREINE */}
        {activeTab === 'clubs' && (
          <Suspense
            fallback={
              <div className="py-12 flex items-center justify-center text-sm text-slate-500 dark:text-slate-400">
                Vereine werden geladen…
              </div>
            }
          >
            <ClubDirectory
              clubs={clubs}
              users={users}
              currentUser={currentUser}
              onSelectClubToJoin={(clubId) => {
                handleUpdateUser({
                  ...currentUser,
                  clubId
                });
                handleTabChange('profile');
              }}
              onOpenMessengerForUser={handleOpenMessengerForUser}
              onNavigateToPraesidium={() => handleTabChange('praesidium')}
              onSyncDatabase={handleManualSync}
              isSyncing={isSyncing}
            />
          </Suspense>
        )}

        {/* Tab 4: PROTOKOLLE */}
        {activeTab === 'protokolle' && (
          <Suspense
            fallback={
              <div className="py-12 flex items-center justify-center text-sm text-slate-500 dark:text-slate-400">
                Protokolle werden geladen…
              </div>
            }
          >
            <ProtocolsView
              protocols={protocols}
              currentUser={currentUser}
              onAddProtocol={handleAddProtocol}
              onDeleteProtocol={handleDeleteProtocol}
            />
          </Suspense>
        )}

        {/* Tab 5: OBERZUGMARSCHALL (Forum, Wurfmaterial, TÜV Termine, Dateien) */}
        {activeTab === 'oberzugmarschall' && (
          <Suspense
            fallback={
              <div className="py-12 flex items-center justify-center text-sm text-slate-500 dark:text-slate-400">
                Bereich wird geladen…
              </div>
            }
          >
            <OberzugmarschallView
              currentUser={currentUser}
              users={users}
              clubs={clubs}
              forumPosts={ozmForumPosts}
              wurfmaterialCatalogs={wurfmaterialCatalogs}
              tuevAppointments={tuevAppointments}
              tuevSlotFiles={tuevSlotFiles}
              ozmFiles={ozmFiles}
              onAddForumPost={handleAddOzmForumPost}
              onEditForumPost={handleEditOzmForumPost}
              onDeleteForumPost={handleDeleteOzmForumPost}
              onRateForumPost={handleRateOzmForumPost}
              onUpvoteForumPost={handleUpvoteOzmForumPost}
              onVoteForumPoll={handleVoteOzmPoll}
              onAddForumComment={handleAddOzmForumComment}
              onDeleteForumComment={handleDeleteOzmForumComment}
              onAddWurfmaterialCatalog={handleAddWurfmaterialCatalog}
              onDeleteWurfmaterialCatalog={handleDeleteWurfmaterialCatalog}
              onSaveTuevAppointment={handleSaveTuevAppointment}
              onDeleteTuevAppointment={handleDeleteTuevAppointment}
              onSaveTuevSlotFile={handleSaveTuevSlotFile}
              onDeleteTuevSlotFile={handleDeleteTuevSlotFile}
              onSaveOzmFile={handleSaveOzmFile}
              onDeleteOzmFile={handleDeleteOzmFile}
            />
          </Suspense>
        )}

        {/* Tab 6: VEREINIGUNG BADEN PFALZ (Für alle Vereine · Änderungsportal & Verbands-News) */}
        {activeTab === 'vereinigung' && (
          <Suspense
            fallback={
              <div className="py-12 flex items-center justify-center text-sm text-slate-500 dark:text-slate-400">
                Bereich wird geladen…
              </div>
            }
          >
            <VereinigungBadenPfalzSection
              currentUser={currentUser}
              users={users}
              clubs={clubs}
              entries={vereinigungEntries}
              additionalNotificationEmails={vereinigungSettings.notificationEmails}
              activeSubTab={vereinigungSubTab}
              onSubTabChange={setVereinigungSubTab}
              onSaveEntry={handleSaveVereinigungEntry}
              onDeleteEntry={handleDeleteVereinigungEntry}
              onAddComment={handleAddVereinigungComment}
              onDeleteComment={handleDeleteVereinigungComment}
              onSendEmail={handleSendEmail}
              isCreateOpen={isVereinigungCreateOpen}
              onOpenCreate={() => setIsVereinigungCreateOpen(true)}
              onCloseCreate={() => setIsVereinigungCreateOpen(false)}
            />
          </Suspense>
        )}

        {/* Tab 6: PROFIL (Mit Unter-Reitern: Mein Profil & E-Mail Messenger) */}
        {activeTab === 'profile' && (
          <Suspense
            fallback={
              <div className="py-12 flex items-center justify-center text-sm text-slate-500 dark:text-slate-400">
                Profil wird geladen…
              </div>
            }
          >
            <ProfileView
              currentUser={currentUser}
              allUsers={users}
              clubs={clubs}
              sentEmails={sentEmails}
              onUpdateUser={handleUpdateUser}
              onCreateUser={handleCreateUser}
              onClearMailbox={handleClearMailbox}
              onDeleteEmail={handleDeleteEmail}
              onSendEmail={handleSendEmail}
              activeSubTab={profileSubTab}
              onSubTabChange={setProfileSubTab}
              initialRecipientUserId={messengerTargetUserId}
              onAccountDeleted={() => void handleLogout()}
            />
          </Suspense>
        )}

        {/* Tab 7: PRÄSIDIUM (Ausschließlich für gewählte Präsidiumsmitglieder) */}
        {activeTab === 'praesidium' && isPraesidium && (
          <Suspense
            fallback={
              <div className="py-12 flex items-center justify-center text-sm text-slate-500 dark:text-slate-400">
                Präsidiumsbereich wird geladen…
              </div>
            }
          >
            <PraesidiumView
              currentUser={currentUser}
              allUsers={users}
              clubs={clubs}
              onAddClub={handleAddClub}
              onEditClub={handleEditClub}
              onDeleteClub={handleDeleteClub}
              onUpdateUserRole={handleUpdateUserRole}
              onUpdateUserVereinigungRole={handleUpdateUserVereinigungRole}
              onUpdateClubLogo={handleUpdateClubLogo}
              onUpdateUser={handleUpdateUser}
              onDeleteUser={handleDeleteUser}
              onCreateUser={handleCreateUser}
              activeSubTab={praesidiumSubTab}
              onSubTabChange={setPraesidiumSubTab}
              vereinigungSettings={vereinigungSettings}
              onSaveVereinigungSettings={handleSaveVereinigungSettings}
            />
          </Suspense>
        )}
        </ErrorBoundary>
      </main>

      {/* Footer */}
      <footer className="relative z-10 border-t border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-xs py-6 mt-12 text-xs text-slate-500 dark:text-slate-400 transition-colors">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 flex flex-col md:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <a
              href="https://narrenkreis-bruchsal.de/"
              target="_blank"
              rel="noopener noreferrer"
              className="font-extrabold text-red-950 dark:text-red-300 hover:text-red-800 dark:hover:text-red-200 transition-colors cursor-pointer"
              title="Offizielle Website: https://narrenkreis-bruchsal.de/"
            >
              Narrenkreis Bruchsal
            </a>
            <span className="text-slate-300 dark:text-slate-700">·</span>
            <span>Interessensgemeinschaft in Sachen Fasnacht</span>
          </div>

          {/* Legal, PWA and Auth Links */}
          <div className="flex flex-wrap items-center justify-center gap-3 sm:gap-4 text-xs">
            <button
              type="button"
              onClick={() => setIsPwaBannerDismissed(false)}
              className="text-amber-900 dark:text-amber-300 hover:text-amber-950 font-bold flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-100 dark:bg-amber-950/60 hover:bg-amber-200 dark:hover:bg-amber-900/60 border border-amber-300 dark:border-amber-800/80 transition-colors cursor-pointer shadow-2xs"
              title="Anleitung: Als App auf dem Handy-Startbildschirm installieren"
            >
              <Smartphone className="w-3.5 h-3.5 text-amber-800 dark:text-amber-400" />
              <span>App aufs Handy</span>
            </button>
            <span className="text-slate-300 dark:text-slate-700">·</span>
            <button
              type="button"
              onClick={() => handleOpenLegal('impressum')}
              className="text-slate-600 dark:text-slate-300 hover:text-red-700 dark:hover:text-red-400 font-semibold underline transition-colors cursor-pointer"
            >
              Impressum
            </button>
            <span className="text-slate-300 dark:text-slate-700">·</span>
            <button
              type="button"
              onClick={() => handleOpenLegal('datenschutz')}
              className="text-slate-600 dark:text-slate-300 hover:text-red-700 dark:hover:text-red-400 font-semibold underline transition-colors cursor-pointer"
            >
              Datenschutzerklärung
            </button>
            <span className="text-slate-300 dark:text-slate-700">·</span>
            <button
              type="button"
              onClick={() => setIsAuthModalOpen(true)}
              className="text-slate-700 dark:text-slate-300 hover:text-red-700 dark:hover:text-red-400 font-bold flex items-center gap-1 transition-colors cursor-pointer"
            >
              <LogIn className="w-3.5 h-3.5 text-red-700 dark:text-red-400" />
              <span>Login-Portal & Registrierung</span>
            </button>
            <span className="text-slate-300 dark:text-slate-700">·</span>
            <span className="text-slate-500 dark:text-slate-400 font-medium">designed by Martin Kuntzsch</span>
          </div>
        </div>
      </footer>

      {/* Auth Modal (Login, Registration & Passwort-Reset) */}
      <AuthModal
        isOpen={isAuthModalOpen || Boolean(resetOobCode)}
        onClose={() => setIsAuthModalOpen(false)}
        onLogin={handleLogin}
        onRegister={handleRegister}
        clubs={clubs}
        onOpenLegal={handleOpenLegal}
        initialResetOobCode={resetOobCode}
        onClearResetParams={handleClearResetParams}
      />

      {/* Legal Modal (Impressum & Datenschutzerklärung gemäß § 5 TMG / DSGVO) */}
      <LegalModal
        isOpen={isLegalModalOpen}
        onClose={() => setIsLegalModalOpen(false)}
        initialTab={legalModalTab}
      />
    </div>
  );
}
