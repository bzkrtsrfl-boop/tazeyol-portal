import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseKey) {
  throw new Error(
    'Supabase ayarları eksik. VITE_SUPABASE_URL ve VITE_SUPABASE_ANON_KEY tanımlayın.'
  );
}

export const supabase = createClient(supabaseUrl, supabaseKey);

type BusyListener = (busy: boolean) => void;
const saveBusyListeners = new Set<BusyListener>();
let saveBusyVisible = false;
let saveBusyLatch = false;
let saveBusyTracked = 0;
let saveBusyHideTimer: ReturnType<typeof setTimeout> | null = null;

export function subscribeSaveBusy(fn: BusyListener) {
  saveBusyListeners.add(fn);
  fn(saveBusyVisible);
  return () => {
    saveBusyListeners.delete(fn);
  };
}

function emitSaveBusy(next: boolean) {
  if (saveBusyVisible === next) return;
  saveBusyVisible = next;
  saveBusyListeners.forEach(fn => fn(next));
}

function armSaveBusyHide() {
  if (saveBusyHideTimer) clearTimeout(saveBusyHideTimer);
  saveBusyHideTimer = setTimeout(() => {
    saveBusyHideTimer = null;
    if (saveBusyTracked <= 0) {
      saveBusyLatch = false;
      emitSaveBusy(false);
    }
  }, 400);
}

/** Bir kaydet birkaç yazı ve arada okuma yapar. Ekran her yazıda kapanmasın, işlem bitene kadar bir kez dursun. */
function holdSaveBusy<T>(p: Promise<T>, write: boolean): Promise<T> {
  if (!write && !saveBusyLatch) return p;
  if (write) saveBusyLatch = true;
  if (saveBusyHideTimer) {
    clearTimeout(saveBusyHideTimer);
    saveBusyHideTimer = null;
  }
  saveBusyTracked += 1;
  emitSaveBusy(true);
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    saveBusyTracked = Math.max(0, saveBusyTracked - 1);
    if (saveBusyTracked === 0) armSaveBusyHide();
  };
  return p.finally(close);
}

function thenOwner(instance: object) {
  let p = Object.getPrototypeOf(instance);
  while (p && p !== Object.prototype) {
    if (Object.prototype.hasOwnProperty.call(p, 'then')) return p;
    p = Object.getPrototypeOf(p);
  }
  return null;
}

const probe = supabase.from('_save_busy_probe').select('id');
const owner = thenOwner(probe);
if (owner && !owner.__saveThenPatched) {
  const origThen = owner.then;
  owner.then = function (this: any, onFulfilled?: any, onRejected?: any) {
    const promise = origThen.call(this, onFulfilled, onRejected);
    if (this.__saveCounted) return promise;
    this.__saveCounted = true;
    const method = String(this.method || '');
    const write = method === 'POST' || method === 'PATCH' || method === 'DELETE';
    return holdSaveBusy(promise, write);
  };
  owner.__saveThenPatched = true;
}

const rawInvoke = supabase.functions.invoke.bind(supabase.functions);
supabase.functions.invoke = ((...args: any[]) => holdSaveBusy(rawInvoke(...args), true)) as typeof supabase.functions.invoke;
