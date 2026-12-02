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
let saveBusyDepth = 0;

export function subscribeSaveBusy(fn: BusyListener) {
  saveBusyListeners.add(fn);
  fn(saveBusyDepth > 0);
  return () => {
    saveBusyListeners.delete(fn);
  };
}

function setSaveBusyDepth(next: number) {
  const was = saveBusyDepth > 0;
  saveBusyDepth = Math.max(0, next);
  const now = saveBusyDepth > 0;
  if (was !== now) saveBusyListeners.forEach(fn => fn(now));
}

function trackPromise<T>(p: Promise<T>): Promise<T> {
  setSaveBusyDepth(saveBusyDepth + 1);
  return p.finally(() => setSaveBusyDepth(saveBusyDepth - 1));
}

/** Yazma isteği then() ile başlar. İkinci then aynı isteği yeniden saymaz. */
function trackWrite(builder: any) {
  if (!builder || builder.__saveTracked || typeof builder.then !== 'function') return builder;
  const origThen = builder.then.bind(builder);
  let started = false;
  builder.then = (onFulfilled?: any, onRejected?: any) => {
    const chained = origThen(onFulfilled, onRejected);
    if (!started) {
      started = true;
      setSaveBusyDepth(saveBusyDepth + 1);
      chained.finally(() => setSaveBusyDepth(saveBusyDepth - 1));
    }
    return chained;
  };
  builder.__saveTracked = true;
  return builder;
}

const writeMethods = ['insert', 'update', 'upsert', 'delete'] as const;
const rawFrom = supabase.from.bind(supabase);
(supabase as any).from = (table: string) => {
  const query = rawFrom(table as any);
  writeMethods.forEach(method => {
    const orig = (query as any)[method].bind(query);
    (query as any)[method] = (...args: any[]) => trackWrite(orig(...args));
  });
  return query;
};

const rawRpc = supabase.rpc.bind(supabase);
(supabase as any).rpc = (...args: any[]) => trackWrite(rawRpc(...args));

const rawInvoke = supabase.functions.invoke.bind(supabase.functions);
supabase.functions.invoke = ((...args: any[]) => trackPromise(rawInvoke(...args))) as typeof supabase.functions.invoke;
