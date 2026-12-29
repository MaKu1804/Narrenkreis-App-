import { useEffect, useState } from 'react';
import { Bell } from 'lucide-react';
import { disablePush, enablePush, isPushEnabled, isPushSupported } from '../utils/pushService';

export function PushSettings() {
  const supported = isPushSupported();
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void isPushEnabled().then(setEnabled);
  }, []);

  const toggle = async () => {
    setBusy(true);
    setError(null);
    try {
      if (enabled) await disablePush();
      else await enablePush();
      setEnabled(!enabled);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Das hat nicht geklappt.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 shadow-xs space-y-4">
      <div>
        <h3 className="text-base font-bold text-slate-900 leading-snug flex items-center gap-2">
          <Bell className="w-4 h-4 text-red-700" />
          <span>Push-Nachrichten</span>
        </h3>
        <p className="text-xs text-slate-600 mt-1">
          Auf diesem Gerät bei neuen Terminen, Forumsbeiträgen und Nachrichten benachrichtigt werden. Inhalte werden nicht angezeigt.
        </p>
      </div>
      {supported ? (
        <button
          type="button"
          onClick={toggle}
          disabled={busy}
          aria-pressed={enabled}
          className="px-4 py-2.5 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 disabled:opacity-60 rounded-lg cursor-pointer"
        >
          {busy ? 'Bitte warten...' : enabled ? 'Push ausschalten' : 'Push einschalten'}
        </button>
      ) : (
        <p className="text-xs text-slate-600">
          Dieser Browser unterstützt keine Push-Nachrichten. Auf dem iPhone die App zuerst zum Home-Bildschirm hinzufügen und von dort öffnen.
        </p>
      )}
      {error && <p className="text-xs text-rose-700" aria-live="polite">{error}</p>}
    </div>
  );
}
