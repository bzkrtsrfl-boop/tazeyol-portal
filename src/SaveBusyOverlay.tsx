import { useEffect, useState } from 'react';
import { subscribeSaveBusy } from './supabase';

function AppMark() {
  return (
    <svg viewBox="0 0 512 512" className="tazeyol-spin h-16 w-16" aria-hidden="true">
      <circle cx="256" cy="256" r="58" fill="#00a8fe" />
      <circle cx="256" cy="256" r="106" fill="none" stroke="#00a8fe" strokeWidth="26" />
      <path d="M 121 148 A 168 168 0 0 1 413 205" fill="none" stroke="#96dffe" strokeWidth="26" />
      <path d="M 99 307 A 168 168 0 0 0 391 364" fill="none" stroke="#96dffe" strokeWidth="26" />
    </svg>
  );
}

/** Kayıt bitene kadar bir kez görünür. İkinci tıklama aynı kaydı tekrar göndermesin. */
export default function SaveBusyOverlay() {
  const [busy, setBusy] = useState(false);
  const [shown, setShown] = useState(false);

  useEffect(() => subscribeSaveBusy(setBusy), []);

  useEffect(() => {
    if (busy) {
      setShown(true);
      return;
    }
    if (!shown) return;
    const t = window.setTimeout(() => setShown(false), 450);
    return () => window.clearTimeout(t);
  }, [busy, shown]);

  if (!shown) return null;

  return (
    <div
      className="fixed inset-0 z-[200] flex items-center justify-center bg-slate-900/30"
      role="status"
      aria-live="polite"
      aria-busy="true"
    >
      <div className="bg-white rounded-3xl px-8 py-6 shadow-2xl flex flex-col items-center gap-3">
        <AppMark />
        <span className="text-sm font-bold text-slate-700">Kaydediliyor…</span>
      </div>
    </div>
  );
}
