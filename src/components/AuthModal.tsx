import React, { useState, useEffect } from 'react';
import {
  X,
  Mail,
  Smartphone,
  Lock,
  Check,
  AlertCircle,
  LogIn,
  UserPlus,
  KeyRound,
  ArrowLeft,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { UserProfile, Club, validateProfile } from '../utils/clubLogic';
import {
  MIN_NEW_PASSWORD_LENGTH,
  DUPLICATE_LOGIN_NAME_MESSAGE,
  validateLoginPassword,
  validateNewPassword,
} from '../utils/authLogic';
import {
  signInWithNameOrEmail,
  registerMemberWithAuth,
  requestPasswordReset,
  verifyResetCodeEmail,
  confirmPasswordResetWithSuffix,
  claimPasswordlessProfile,
  checkVerificationAndLinkProfile,
  resendVerificationEmailForCurrentUser,
  signOutFirebaseUser,
} from '../utils/authService';
import { ClubSelector } from './ClubSelector';

export interface VerificationContext {
  profileId: string;
  email: string;
  name: string;
}

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  onLogin: (user: UserProfile) => void;
  onRegister: (newUser: UserProfile, meta?: { duplicateLoginName?: boolean }) => void;
  clubs: Club[];
  onOpenLegal: (tab: 'impressum' | 'datenschutz') => void;
  isLandingPage?: boolean;
  initialResetOobCode?: string | null;
  onClearResetParams?: () => void;
  pendingVerificationContext?: VerificationContext | null;
  onClearVerificationContext?: () => void;
}

type AuthModalMode =
  | 'login'
  | 'register'
  | 'forgot'
  | 'reset-confirm'
  | 'claim-passwordless'
  | 'verify-email';

export const AuthModal: React.FC<AuthModalProps> = ({
  isOpen,
  onClose,
  onLogin,
  onRegister,
  clubs,
  onOpenLegal,
  isLandingPage = false,
  initialResetOobCode = null,
  onClearResetParams,
  pendingVerificationContext = null,
  onClearVerificationContext,
}) => {
  const [mode, setMode] = useState<AuthModalMode>(
    initialResetOobCode
      ? 'reset-confirm'
      : pendingVerificationContext
        ? 'verify-email'
        : 'login'
  );
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Login Form
  const [loginIdentifier, setLoginIdentifier] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginError, setLoginError] = useState<string | null>(null);

  // Register Form
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [mobile, setMobile] = useState('');
  const [secondaryMobile, setSecondaryMobile] = useState('');
  const [clubId, setClubId] = useState(clubs[0]?.id || '');
  const [positionInClub, setPositionInClub] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [consentTerms, setConsentTerms] = useState(false);
  const [registerErrors, setRegisterErrors] = useState<string[]>([]);
  const [registerSuccess, setRegisterSuccess] = useState(false);
  const [registerLoginNameNotice, setRegisterLoginNameNotice] = useState<string | null>(null);

  // Forgot Password (Firebase sendPasswordResetEmail)
  const [forgotIdentifier, setForgotIdentifier] = useState('');
  const [forgotError, setForgotError] = useState<string | null>(null);
  const [forgotSuccess, setForgotSuccess] = useState<string | null>(null);

  // Custom Reset Password Confirmation (?mode=resetPassword&oobCode=...)
  const [resetOobCode, setResetOobCode] = useState(initialResetOobCode || '');
  const [resetEmailDisplay, setResetEmailDisplay] = useState<string | null>(null);
  const [resetValidatingCode, setResetValidatingCode] = useState(false);
  const [resetNewPassword, setResetNewPassword] = useState('');
  const [resetConfirmPassword, setResetConfirmPassword] = useState('');
  const [resetError, setResetError] = useState<string | null>(null);
  const [resetSuccess, setResetSuccess] = useState<string | null>(null);

  // Passwordless Legacy Profile Claim & Email Verification
  const [claimContext, setClaimContext] = useState<VerificationContext | null>(
    pendingVerificationContext
  );
  const [claimPassword, setClaimPassword] = useState('');
  const [claimConfirmPassword, setClaimConfirmPassword] = useState('');
  const [claimError, setClaimError] = useState<string | null>(null);
  const [verifyMessage, setVerifyMessage] = useState<string | null>(null);
  const [verifyError, setVerifyError] = useState<string | null>(null);

  useEffect(() => {
    if ((!clubId || !clubs.some((c) => c.id === clubId)) && clubs.length > 0) {
      setClubId(clubs[0].id);
    }
  }, [clubs, clubId]);

  // Detect reset link parameters (?mode=resetPassword&oobCode=...)
  useEffect(() => {
    if (!initialResetOobCode) return;
    setResetOobCode(initialResetOobCode);
    setMode('reset-confirm');
    setResetError(null);
    setResetSuccess(null);
    setResetValidatingCode(true);

    let cancelled = false;
    verifyResetCodeEmail(initialResetOobCode)
      .then((resolvedEmail) => {
        if (!cancelled) {
          setResetEmailDisplay(resolvedEmail);
        }
      })
      .catch(() => {
        // Keep form visible so user sees clear message when submitting or reloading;
        // surface hint only if not already handled
        if (!cancelled) {
          setResetEmailDisplay(null);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setResetValidatingCode(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [initialResetOobCode]);

  // Detect pending email verification from onAuthStateChanged
  useEffect(() => {
    if (!pendingVerificationContext) return;
    setClaimContext(pendingVerificationContext);
    setMode('verify-email');
  }, [pendingVerificationContext]);

  if (!isOpen) return null;

  const resetAllErrors = () => {
    setLoginError(null);
    setRegisterErrors([]);
    setForgotError(null);
    setForgotSuccess(null);
    setResetError(null);
    setClaimError(null);
    setVerifyError(null);
    setVerifyMessage(null);
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);

    const pwCheck = validateLoginPassword(loginPassword);
    if (!pwCheck.valid) {
      setLoginError(pwCheck.error || 'Bitte gib dein Passwort ein.');
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await signInWithNameOrEmail(loginIdentifier, loginPassword);
      if (result.status === 'signed-in') {
        setLoginPassword('');
        onLogin(result.profile);
        onClose();
        return;
      }

      if (result.status === 'needs-password-setup') {
        setClaimContext({
          profileId: result.profileId,
          email: result.email,
          name: result.name,
        });
        setClaimPassword('');
        setClaimConfirmPassword('');
        setClaimError(null);
        setMode('claim-passwordless');
        return;
      }

      if (result.status === 'needs-email-verification') {
        setClaimContext({
          profileId: result.profileId,
          email: result.email,
          name: result.name,
        });
        setVerifyError(null);
        setVerifyMessage(
          `Für ${result.email} wurde bereits ein Konto erstellt. Bitte bestätige zuerst den Link in deiner E-Mail.`
        );
        setMode('verify-email');
      }
    } catch (err) {
      setLoginError(
        err instanceof Error ? err.message : 'Anmeldung fehlgeschlagen.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const errors: string[] = [];

    const candidate: Partial<UserProfile> = {
      name,
      email,
      mobile,
      secondaryMobile: secondaryMobile.trim() || undefined,
      clubId,
      positionInClub,
    };

    const profileVal = validateProfile(candidate);
    if (!profileVal.valid) {
      errors.push(...profileVal.errors);
    }

    const pwVal = validateNewPassword(password, confirmPassword);
    if (!pwVal.valid && pwVal.error) {
      errors.push(pwVal.error);
    }

    if (!consentTerms) {
      errors.push(
        'Du musst dem Impressum und der Datenschutzerklärung zustimmen, um dich zu registrieren.'
      );
    }

    if (errors.length > 0) {
      setRegisterErrors(errors);
      return;
    }

    setRegisterErrors([]);
    setIsSubmitting(true);

    try {
      const initials = name
        .trim()
        .split(/\s+/)
        .map((p) => p[0])
        .join('')
        .toUpperCase()
        .slice(0, 2);

      const { user: createdUser, loginNameConflict } = await registerMemberWithAuth({
        profile: {
          name: name.trim(),
          email: email.trim().toLowerCase(),
          mobile: mobile.trim(),
          secondaryMobile: secondaryMobile.trim() || undefined,
          clubId,
          positionInClub: positionInClub.trim(),
          avatar: initials || 'NB',
          joinedDate: new Date().toISOString().split('T')[0],
          hasAcceptedTerms: true,
          termsAcceptedDate: new Date().toISOString(),
        },
        password,
      });

      setPassword('');
      setConfirmPassword('');
      setRegisterLoginNameNotice(loginNameConflict ? DUPLICATE_LOGIN_NAME_MESSAGE : null);
      setRegisterSuccess(true);
      onRegister(createdUser, { duplicateLoginName: loginNameConflict });
      setTimeout(() => {
        onClose();
      }, 600);
    } catch (err) {
      setRegisterErrors([
        err instanceof Error ? err.message : 'Registrierung fehlgeschlagen.',
      ]);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleForgotRequestSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setForgotError(null);
    setForgotSuccess(null);
    setIsSubmitting(true);

    try {
      const targetEmail = await requestPasswordReset(forgotIdentifier);
      setForgotSuccess(
        `Wir haben einen Link zum Zurücksetzen deines Passworts an ${targetEmail} gesendet. Lege dein neues Passwort auf der Seite aus der E-Mail fest und melde dich danach hier in der App ganz normal damit an.`
      );
    } catch (err) {
      setForgotError(
        err instanceof Error
          ? err.message
          : 'Passwort-Link konnte nicht versendet werden.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleConfirmResetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setResetError(null);
    setResetSuccess(null);

    const pwVal = validateNewPassword(resetNewPassword, resetConfirmPassword);
    if (!pwVal.valid) {
      setResetError(pwVal.error || 'Ungültiges Passwort.');
      return;
    }

    setIsSubmitting(true);
    try {
      await confirmPasswordResetWithSuffix(
        resetOobCode,
        resetNewPassword,
        resetConfirmPassword
      );
      setResetNewPassword('');
      setResetConfirmPassword('');
      setResetSuccess(
        'Dein neues Passwort wurde gespeichert. Du kannst dich jetzt direkt damit anmelden.'
      );
      onClearResetParams?.();
    } catch (err) {
      setResetError(
        err instanceof Error
          ? err.message
          : 'Das neue Passwort konnte nicht gespeichert werden.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleClaimPasswordlessSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!claimContext) return;
    setClaimError(null);

    const pwVal = validateNewPassword(claimPassword, claimConfirmPassword);
    if (!pwVal.valid) {
      setClaimError(pwVal.error || 'Bitte ein gültiges Passwort wählen.');
      return;
    }

    setIsSubmitting(true);
    try {
      await claimPasswordlessProfile({
        profileId: claimContext.profileId,
        email: claimContext.email,
        newPassword: claimPassword,
        confirmPassword: claimConfirmPassword,
      });
      setClaimPassword('');
      setClaimConfirmPassword('');
      setVerifyError(null);
      setVerifyMessage(
        `Bestätigungs-E-Mail an ${claimContext.email} gesendet. Bitte klicke auf den Link in deinem Postfach und bestätige anschließend hier.`
      );
      setMode('verify-email');
    } catch (err) {
      setClaimError(
        err instanceof Error
          ? err.message
          : 'Das Passwort konnte nicht festgelegt werden.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCheckEmailVerified = async () => {
    if (!claimContext) return;
    setVerifyError(null);
    setVerifyMessage(null);
    setIsSubmitting(true);
    try {
      const check = await checkVerificationAndLinkProfile(claimContext.profileId);
      if (!check.verified || !check.profile) {
        setVerifyError(
          'Deine E-Mail-Adresse wurde noch nicht als bestätigt erkannt. Bitte öffne zuerst den Bestätigungs-Link in deinem Postfach.'
        );
        return;
      }
      onClearVerificationContext?.();
      onLogin(check.profile);
      onClose();
    } catch (err) {
      setVerifyError(
        err instanceof Error
          ? err.message
          : 'Überprüfung fehlgeschlagen.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResendVerification = async () => {
    setVerifyError(null);
    setIsSubmitting(true);
    try {
      await resendVerificationEmailForCurrentUser();
      setVerifyMessage('Bestätigungs-E-Mail wurde erneut versendet.');
    } catch (err) {
      setVerifyError(
        err instanceof Error
          ? err.message
          : 'E-Mail konnte nicht erneut gesendet werden.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCancelVerificationToLogin = async () => {
    await signOutFirebaseUser().catch(() => {});
    onClearVerificationContext?.();
    setClaimContext(null);
    resetAllErrors();
    setMode('login');
  };

  const contentCard = (
    <div
      className={`bg-white dark:bg-slate-900 rounded-2xl shadow-xl border border-slate-200 dark:border-slate-800 w-full max-w-lg flex flex-col overflow-hidden text-slate-900 dark:text-slate-100 transition-colors ${isLandingPage ? 'my-auto' : 'max-h-[92vh]'}`}
    >
      {/* Header with Mode toggle */}
      <div className="px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-slate-50/80 dark:bg-slate-950/60 shrink-0">
        <div className="flex items-center gap-1.5 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-xl">
          <button
            type="button"
            onClick={() => {
              resetAllErrors();
              setMode('login');
            }}
            className={`px-4 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
              mode === 'login'
                ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-2xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <LogIn className="w-3.5 h-3.5 text-red-700 dark:text-red-400" />
            <span>Anmelden</span>
          </button>

          <button
            type="button"
            onClick={() => {
              resetAllErrors();
              setMode('register');
            }}
            className={`px-4 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
              mode === 'register'
                ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-2xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <UserPlus className="w-3.5 h-3.5 text-red-700 dark:text-red-400" />
            <span>Registrieren</span>
          </button>
        </div>

        {!isLandingPage && (
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            aria-label="Schließen"
          >
            <X className="w-5 h-5" />
          </button>
        )}
      </div>

      {/* Modal / Card Body */}
      <div className="p-6 sm:p-7 overflow-y-auto space-y-5">
        {mode === 'reset-confirm' ? (
          /* Step 3: Custom In-App Password Reset Confirmation Form */
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => {
                  onClearResetParams?.();
                  resetAllErrors();
                  setMode('login');
                }}
                className="inline-flex items-center gap-1.5 text-xs font-bold text-red-700 hover:text-red-900 cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Zurück zum Login</span>
              </button>
              <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                Neues Passwort
              </span>
            </div>

            <div>
              <h3 className="text-lg font-bold text-slate-900 dark:text-white leading-snug flex items-center gap-2">
                <KeyRound className="w-5 h-5 text-red-700 shrink-0" />
                <span>Neues Passwort festlegen</span>
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                {resetValidatingCode
                  ? 'Prüfe Zurücksetzen-Link...'
                  : resetEmailDisplay
                    ? `Vergib jetzt ein neues Passwort für ${resetEmailDisplay}.`
                    : 'Bitte vergib jetzt dein neues Passwort (mindestens 6 Zeichen).'}
              </p>
            </div>

            {resetError && (
              <div className="p-3 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900/60 text-rose-800 dark:text-rose-300 rounded-xl text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>{resetError}</span>
              </div>
            )}

            {resetSuccess ? (
              <div className="space-y-3">
                <div className="p-3.5 bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-xl text-xs flex items-center gap-2 font-medium">
                  <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>{resetSuccess}</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    resetAllErrors();
                    setMode('login');
                  }}
                  className="w-full py-2.5 px-4 text-xs font-bold text-white bg-red-700 hover:bg-red-800 rounded-lg shadow-xs transition-colors flex items-center justify-center gap-2 cursor-pointer"
                >
                  <LogIn className="w-4 h-4" />
                  <span>Jetzt zum Login</span>
                </button>
              </div>
            ) : (
              <form onSubmit={handleConfirmResetSubmit} noValidate className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                    Neues Passwort *
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="password"
                      required
                      minLength={MIN_NEW_PASSWORD_LENGTH}
                      placeholder={`Mindestens ${MIN_NEW_PASSWORD_LENGTH} Zeichen`}
                      value={resetNewPassword}
                      onChange={(e) => setResetNewPassword(e.target.value)}
                      style={{ fontSize: '16px' }}
                      className="w-full text-base sm:text-sm pl-9 pr-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-red-500/20 focus:border-red-600"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                    Neues Passwort wiederholen *
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="password"
                      required
                      minLength={MIN_NEW_PASSWORD_LENGTH}
                      placeholder="Neues Passwort bestätigen"
                      value={resetConfirmPassword}
                      onChange={(e) => setResetConfirmPassword(e.target.value)}
                      style={{ fontSize: '16px' }}
                      className="w-full text-base sm:text-sm pl-9 pr-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-red-500/20 focus:border-red-600"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full py-2.5 px-4 text-xs font-bold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 rounded-lg shadow-xs transition-colors flex items-center justify-center gap-2 cursor-pointer mt-2"
                >
                  <Check className="w-4 h-4" />
                  <span>{isSubmitting ? 'Speichere...' : 'Neues Passwort speichern'}</span>
                </button>
              </form>
            )}
          </div>
        ) : mode === 'claim-passwordless' && claimContext ? (
          /* Transition 2b: Legacy profile without stored password */
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={handleCancelVerificationToLogin}
                className="inline-flex items-center gap-1.5 text-xs font-bold text-red-700 hover:text-red-900 cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Zurück zum Login</span>
              </button>
              <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                Konto aktivieren
              </span>
            </div>

            <div>
              <h3 className="text-lg font-bold text-slate-900 dark:text-white leading-snug flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-red-700 shrink-0" />
                <span>Passwort festlegen & E-Mail bestätigen</span>
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                Für das Profil <strong>{claimContext.name}</strong> ({claimContext.email}) war noch kein Passwort hinterlegt. Vergib ein neues Passwort und bestätige deine E-Mail-Adresse über den zugesandten Link.
              </p>
            </div>

            {claimError && (
              <div className="p-3 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900/60 text-rose-800 dark:text-rose-300 rounded-xl text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>{claimError}</span>
              </div>
            )}

            <form onSubmit={handleClaimPasswordlessSubmit} noValidate className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                  Neues Passwort (mind. {MIN_NEW_PASSWORD_LENGTH} Zeichen) *
                </label>
                <input
                  type="password"
                  required
                  minLength={MIN_NEW_PASSWORD_LENGTH}
                  placeholder={`Mindestens ${MIN_NEW_PASSWORD_LENGTH} Zeichen`}
                  value={claimPassword}
                  onChange={(e) => setClaimPassword(e.target.value)}
                  style={{ fontSize: '16px' }}
                  className="w-full text-base sm:text-sm px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-red-500/20 focus:border-red-600"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                  Neues Passwort wiederholen *
                </label>
                <input
                  type="password"
                  required
                  minLength={MIN_NEW_PASSWORD_LENGTH}
                  placeholder="Passwort bestätigen"
                  value={claimConfirmPassword}
                  onChange={(e) => setClaimConfirmPassword(e.target.value)}
                  style={{ fontSize: '16px' }}
                  className="w-full text-base sm:text-sm px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-red-500/20 focus:border-red-600"
                />
              </div>

              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full py-2.5 px-4 text-xs font-bold text-white bg-red-700 hover:bg-red-800 disabled:opacity-60 rounded-lg shadow-xs transition-colors flex items-center justify-center gap-2 cursor-pointer"
              >
                <ShieldCheck className="w-4 h-4" />
                <span>{isSubmitting ? 'Sende Bestätigung...' : 'Passwort festlegen & Bestätigungsmail senden'}</span>
              </button>
            </form>
          </div>
        ) : mode === 'verify-email' && claimContext ? (
          /* Transition 2b Step 2: Email Verification Wait Screen */
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={handleCancelVerificationToLogin}
                className="inline-flex items-center gap-1.5 text-xs font-bold text-red-700 hover:text-red-900 cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Abbrechen & abmelden</span>
              </button>
              <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                E-Mail bestätigen
              </span>
            </div>

            <div className="p-4 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 rounded-xl space-y-2">
              <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Mail className="w-5 h-5 text-amber-700 shrink-0" />
                <span>Bestätigungs-E-Mail prüfen</span>
              </h3>
              <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                Wir haben eine Bestätigungsmail an <strong>{claimContext.email}</strong> gesendet. Erst nach bestätigter E-Mail-Adresse wird dein Konto mit dem Profil von <strong>{claimContext.name}</strong> verknüpft.
              </p>
            </div>

            {verifyError && (
              <div className="p-3 bg-rose-50 border border-rose-200 text-rose-800 rounded-xl text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>{verifyError}</span>
              </div>
            )}

            {verifyMessage && (
              <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl text-xs flex items-center gap-2">
                <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>{verifyMessage}</span>
              </div>
            )}

            <div className="space-y-2">
              <button
                type="button"
                disabled={isSubmitting}
                onClick={handleCheckEmailVerified}
                className="w-full py-2.5 px-4 text-xs font-bold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 rounded-lg shadow-xs transition-colors flex items-center justify-center gap-2 cursor-pointer"
              >
                <Check className="w-4 h-4" />
                <span>{isSubmitting ? 'Prüfe Bestätigung...' : 'Ich habe meine E-Mail bestätigt'}</span>
              </button>

              <button
                type="button"
                disabled={isSubmitting}
                onClick={handleResendVerification}
                className="w-full py-2 px-4 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors flex items-center justify-center gap-2 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Bestätigungsmail erneut senden</span>
              </button>
            </div>
          </div>
        ) : mode === 'forgot' ? (
          /* Forgot Password Mode (Firebase sendPasswordResetEmail) */
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => {
                  resetAllErrors();
                  setMode('login');
                }}
                className="inline-flex items-center gap-1.5 text-xs font-bold text-red-700 hover:text-red-900 cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Zurück zum Login</span>
              </button>
              <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                Passwort-Rücksetzung
              </span>
            </div>

            <div>
              <h3 className="text-lg font-bold text-slate-900 dark:text-white leading-snug flex items-center gap-2">
                <KeyRound className="w-5 h-5 text-red-700 shrink-0" />
                <span>Passwort per E-Mail zurücksetzen</span>
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                Gib deine registrierte E-Mail-Adresse (oder deinen Namen) ein. Wir senden dir eine E-Mail mit einem Link: Lege dein neues Passwort auf der Seite aus der E-Mail fest und melde dich danach in der App ganz normal damit an.
              </p>
            </div>

            {forgotError && (
              <div className="p-3 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900/60 text-rose-800 dark:text-rose-300 rounded-xl text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>{forgotError}</span>
              </div>
            )}

            {forgotSuccess && (
              <div className="p-3.5 bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-xl text-xs space-y-1">
                <div className="flex items-center gap-2 font-bold text-emerald-800">
                  <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>E-Mail zum Zurücksetzen versendet</span>
                </div>
                <p className="text-[11px] text-emerald-700 leading-relaxed">
                  {forgotSuccess}
                </p>
              </div>
            )}

            <form onSubmit={handleForgotRequestSubmit} noValidate className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                  Deine registrierte E-Mail-Adresse (oder Name) *
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    placeholder="name@karneval-bruchsal.de"
                    value={forgotIdentifier}
                    onChange={(e) => setForgotIdentifier(e.target.value)}
                    style={{ fontSize: '16px' }}
                    className="w-full text-base sm:text-sm pl-9 pr-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-red-500/20 focus:border-red-600"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full py-2.5 px-4 text-xs font-bold text-white bg-red-700 hover:bg-red-800 disabled:opacity-60 rounded-lg shadow-xs transition-colors flex items-center justify-center gap-2 cursor-pointer"
              >
                <KeyRound className="w-4 h-4" />
                <span>{isSubmitting ? 'Sende E-Mail...' : 'Link zum Zurücksetzen senden'}</span>
              </button>
            </form>
          </div>
        ) : mode === 'login' ? (
          /* Login Mode */
          <form onSubmit={handleLoginSubmit} noValidate className="space-y-4">
            <div>
              <h3 className="text-lg font-bold text-slate-900 dark:text-white leading-snug">
                Mitglieds-Login
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Melde dich mit deiner E-Mail-Adresse (oder deinem Namen) und deinem Passwort an.
              </p>
            </div>

            {loginError && (
              <div className="p-3 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900/60 text-rose-800 dark:text-rose-300 rounded-xl text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                <span>{loginError}</span>
              </div>
            )}

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                  E-Mail-Adresse oder Name
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    placeholder="z.B. name@karneval-bruchsal.de"
                    value={loginIdentifier}
                    onChange={(e) => setLoginIdentifier(e.target.value)}
                    style={{ fontSize: '16px' }}
                    className="w-full text-base sm:text-sm pl-9 pr-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-red-500/20 focus:border-red-600"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                    Passwort
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      resetAllErrors();
                      setForgotIdentifier(loginIdentifier);
                      setMode('forgot');
                    }}
                    className="text-[11px] font-semibold text-red-700 dark:text-red-400 hover:text-red-900 dark:hover:text-red-300 hover:underline cursor-pointer flex items-center gap-1"
                  >
                    <KeyRound className="w-3 h-3 text-red-600 dark:text-red-400" />
                    <span>Passwort vergessen?</span>
                  </button>
                </div>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="password"
                    required
                    placeholder="Passwort eingeben"
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                    style={{ fontSize: '16px' }}
                    className="w-full text-base sm:text-sm pl-9 pr-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-red-500/20 focus:border-red-600"
                  />
                </div>
              </div>
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full py-2.5 px-4 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 disabled:opacity-60 rounded-lg shadow-xs transition-colors flex items-center justify-center gap-1.5 cursor-pointer mt-2"
            >
              <LogIn className="w-4 h-4" />
              <span>{isSubmitting ? 'Prüfe Anmeldung...' : 'Jetzt anmelden'}</span>
            </button>

            <div className="text-center pt-3 border-t border-slate-100 dark:border-slate-800 mt-4 space-y-2">
              <button
                type="button"
                onClick={() => {
                  resetAllErrors();
                  setMode('register');
                }}
                className="text-xs text-red-700 dark:text-red-400 hover:underline font-semibold cursor-pointer block w-full text-center"
              >
                Noch kein Konto? Hier als neues Mitglied registrieren
              </button>
            </div>
          </form>
        ) : (
          /* Register Mode */
          <form onSubmit={handleRegisterSubmit} noValidate className="space-y-4">
            <div>
              <h3 className="text-lg font-bold text-slate-900 dark:text-white leading-snug">
                Neues Mitgliedskonto registrieren
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Pflichtfelder gemäß Vereinssatzung des Narrenkreis Bruchsal.
              </p>
            </div>

            {registerSuccess ? (
              <div className="space-y-3">
                <div className="p-4 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl text-xs flex items-center gap-2">
                  <Check className="w-5 h-5 text-emerald-600 shrink-0" />
                  <span>Konto erfolgreich erstellt! Du wirst angemeldet...</span>
                </div>
                {registerLoginNameNotice && (
                  <div className="p-3.5 bg-amber-50 border border-amber-200 text-amber-900 rounded-xl text-xs flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                    <span>{registerLoginNameNotice}</span>
                  </div>
                )}
              </div>
            ) : (
              <>
                {registerErrors.length > 0 && (
                  <div className="p-3.5 bg-rose-50 border border-rose-200 rounded-xl space-y-1">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-rose-800">
                      <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                      <span>Bitte korrigiere folgende Angaben:</span>
                    </div>
                    <ul className="list-disc list-inside text-[11px] text-rose-700 space-y-0.5 pl-1">
                      {registerErrors.map((err, i) => (
                        <li key={i}>{err}</li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                      Vollständiger Name *
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="Vorname Nachname"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      style={{ fontSize: '16px' }}
                      className="w-full text-base sm:text-sm px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-red-500/20 focus:border-red-600"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                      E-Mail-Adresse *
                    </label>
                    <input
                      type="email"
                      required
                      placeholder="name@karneval-bruchsal.de"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      style={{ fontSize: '16px' }}
                      className="w-full text-base sm:text-sm px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-red-500/20 focus:border-red-600"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                      Handynummer (Mobiltelefon) *
                    </label>
                    <div className="relative">
                      <Smartphone className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="tel"
                        required
                        placeholder="+49 171 1234567"
                        value={mobile}
                        onChange={(e) => setMobile(e.target.value)}
                        style={{ fontSize: '16px' }}
                        className="w-full text-base sm:text-sm pl-9 pr-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-red-500/20 focus:border-red-600"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                      Zweite Handynummer (Weiteres Mobiltelefon, optional)
                    </label>
                    <div className="relative">
                      <Smartphone className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="tel"
                        placeholder="z.B. +49 176 1234567 (optional)"
                        value={secondaryMobile}
                        onChange={(e) => setSecondaryMobile(e.target.value)}
                        style={{ fontSize: '16px' }}
                        className="w-full text-base sm:text-sm pl-9 pr-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-red-500/20 focus:border-red-600"
                      />
                    </div>
                  </div>

                  <ClubSelector
                    selectedClubId={clubId}
                    clubs={clubs}
                    onChange={setClubId}
                    label="Auswahl vom Verein (per Dropdown / Suche)"
                    helperText="Tippe auf den Verein, um aus allen Mitgliedsvereinen bequem per Suchfeld oder Liste auszuwählen."
                  />

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                      Position in dem Verein *
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="z.B. Zunftmeister, Elferrat, Garde, Aktives Mitglied..."
                      value={positionInClub}
                      onChange={(e) => setPositionInClub(e.target.value)}
                      style={{ fontSize: '16px' }}
                      className="w-full text-base sm:text-sm px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-red-500/20 focus:border-red-600"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                        Passwort (mind. {MIN_NEW_PASSWORD_LENGTH} Zeichen) *
                      </label>
                      <input
                        type="password"
                        required
                        minLength={MIN_NEW_PASSWORD_LENGTH}
                        placeholder={`Mind. ${MIN_NEW_PASSWORD_LENGTH} Zeichen`}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        style={{ fontSize: '16px' }}
                        className="w-full text-base sm:text-sm px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-red-500/20 focus:border-red-600"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                        Passwort wiederholen *
                      </label>
                      <input
                        type="password"
                        required
                        minLength={MIN_NEW_PASSWORD_LENGTH}
                        placeholder="Passwort bestätigen"
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        style={{ fontSize: '16px' }}
                        className="w-full text-base sm:text-sm px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-red-500/20 focus:border-red-600"
                      />
                    </div>
                  </div>

                  <div className="p-3.5 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-xl space-y-2">
                    <label className="flex items-start gap-2.5 cursor-pointer">
                      <input
                        type="checkbox"
                        required
                        checked={consentTerms}
                        onChange={(e) => setConsentTerms(e.target.checked)}
                        className="mt-0.5 rounded text-red-600 focus:ring-red-500 w-4 h-4 cursor-pointer"
                      />
                      <span className="text-xs text-slate-700 dark:text-slate-300 leading-snug">
                        Ich habe das{' '}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.preventDefault();
                            onOpenLegal('impressum');
                          }}
                          className="text-red-700 dark:text-red-400 underline font-semibold hover:text-red-900 inline"
                        >
                          Impressum
                        </button>{' '}
                        und die{' '}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.preventDefault();
                            onOpenLegal('datenschutz');
                          }}
                          className="text-red-700 dark:text-red-400 underline font-semibold hover:text-red-900 inline"
                        >
                          Datenschutzerklärung
                        </button>{' '}
                        gelesen und stimme diesen verbindlich zu. *
                      </span>
                    </label>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full py-2.5 px-4 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 disabled:opacity-60 rounded-lg shadow-xs transition-colors flex items-center justify-center gap-1.5 cursor-pointer mt-3"
                >
                  <UserPlus className="w-4 h-4" />
                  <span>{isSubmitting ? 'Konto wird angelegt...' : 'Mitgliedskonto verbindlich anlegen'}</span>
                </button>

                <div className="text-center pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      resetAllErrors();
                      setMode('login');
                    }}
                    className="text-xs text-slate-500 hover:text-slate-800 font-medium cursor-pointer"
                  >
                    Bereits registriert? Hier anmelden
                  </button>
                </div>
              </>
            )}
          </form>
        )}
      </div>
    </div>
  );

  if (isLandingPage) {
    return contentCard;
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-200">
      {contentCard}
    </div>
  );
};
