import {
  rentalFuelIncome,
  rentalMonthlyRent,
  rentalPlateKey,
  rentalVisitMoney
} from './rentalMath';
import { formatMoneyTR, formatNumTR, roundMoney } from './money';
import { COMPANY_IDENTITY, pdfBrandHeaderHtml } from './companyIdentity';
import { inferVehicleChargeKind } from './vehicleCharge';
import { bookDateSortKey } from './listOrder';

export const SPECIAL_PLATE_KDV = 0.2;
const STORAGE_KEY = 'tazeyol.specialPlateReport.v1';

const SKIP_EXPENSE = new Set([
  'freight_sales',
  'customer_collection',
  'customer_advance',
  'cash_deposit',
  'subcontractor_invoice',
  'subcontractor_paid_outflow',
  'opening_balance',
  'salary_payroll',
  'credit_card_payment'
]);

export type SpecialRentPeriod = {
  id: string;
  plate: string;
  fromYm: string;
  toYm: string;
  amount: number;
};

export type SpecialFixedCost = {
  id: string;
  plate: string;
  label: string;
  amount: number;
};

export type SpecialMonthOverride = {
  rent?: number;
  fuelUnit?: number;
  fuelRate?: number;
  mazot?: number;
  hgs?: number;
  extraWork?: number;
  visit?: number;
  maas?: number;
  bonus?: number;
  ssk?: number;
  expenseAmounts?: Record<string, number>;
  droppedExpenseIds?: string[];
};

export type SpecialPlateSettings = {
  plates: string[];
  rentPeriods: SpecialRentPeriod[];
  fixedCosts: SpecialFixedCost[];
  monthOverrides: Record<string, SpecialMonthOverride>;
};

export type SpecialRentalSnap = {
  found: boolean;
  groupLabel: string;
  km: number;
  fuelRate: number;
  fuelUnit: number;
  fuelLt: number;
  fuelIncome: number;
  rentSystem: number;
  visit: number;
  extraWork: number;
  hgs: number;
  fuelCharge: number;
  workDays: number;
  stopCount: number;
};

export type SpecialExpenseLine = {
  id: string;
  date: string;
  sortKey?: string;
  category: string;
  title: string;
  amount: number;
  kind: 'mazot' | 'hgs' | 'masraf';
  leftover?: boolean;
};

function newId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function specialPlateKey(p: string) {
  return rentalPlateKey(p);
}

/** Gelir rapor ayının kiralığı. Bakım ve ceza bir sonraki aydan: Ekim geliri, Kasım masrafı. */
export function expenseMonthAfter(ym: string) {
  const [y, m] = String(ym || '').split('-').map(Number);
  if (!y || !m) return '';
  const d = new Date(y, m, 1);
  const mm = d.getMonth() + 1;
  return `${d.getFullYear()}-${mm < 10 ? '0' + mm : mm}`;
}

export function previousYearMonth(ym: string) {
  const [y, m] = String(ym || '').split('-').map(Number);
  if (!y || !m) return '';
  const d = new Date(y, m - 2, 1);
  const mm = d.getMonth() + 1;
  return `${d.getFullYear()}-${mm < 10 ? '0' + mm : mm}`;
}

export function monthOverrideKey(plate: string, ym: string) {
  return `${specialPlateKey(plate)}|${String(ym || '').slice(0, 7)}`;
}

function defaultSettings(): SpecialPlateSettings {
  return {
    plates: ['34 DAD 739'],
    rentPeriods: [
      { id: 'seed-1', plate: '34 DAD 739', fromYm: '2026-04', toYm: '2026-09', amount: 105670 },
      { id: 'seed-2', plate: '34 DAD 739', fromYm: '2026-10', toYm: '2027-03', amount: 105670 }
    ],
    fixedCosts: [],
    monthOverrides: {}
  };
}

export function loadSpecialPlateSettings(): SpecialPlateSettings {
  const base = defaultSettings();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw);
    const plates = Array.isArray(parsed?.plates)
      ? parsed.plates.map((p: any) => String(p || '').trim()).filter(Boolean)
      : [];
    return {
      plates: plates.length ? [...new Set(plates)] : base.plates,
      rentPeriods: Array.isArray(parsed?.rentPeriods) ? parsed.rentPeriods : base.rentPeriods,
      fixedCosts: Array.isArray(parsed?.fixedCosts) ? parsed.fixedCosts : [],
      monthOverrides: parsed?.monthOverrides && typeof parsed.monthOverrides === 'object' ? parsed.monthOverrides : {}
    };
  } catch {
    return base;
  }
}

export function saveSpecialPlateSettings(next: SpecialPlateSettings) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
}

export function rentPeriodForMonth(settings: SpecialPlateSettings, plate: string, ym: string) {
  const key = specialPlateKey(plate);
  const month = String(ym || '').slice(0, 7);
  return (settings.rentPeriods || []).find((p) => {
    if (specialPlateKey(p.plate) !== key) return false;
    const from = String(p.fromYm || '').slice(0, 7);
    const to = String(p.toYm || '').slice(0, 7);
    return !!from && !!to && month >= from && month <= to;
  }) || null;
}

export function fixedCostsForPlate(settings: SpecialPlateSettings, plate: string) {
  const key = specialPlateKey(plate);
  return (settings.fixedCosts || []).filter((c) => specialPlateKey(c.plate) === key);
}

export function rentalSnapForPlateMonth(rows: any[], plate: string, ym: string): SpecialRentalSnap {
  const key = specialPlateKey(plate);
  const month = String(ym || '').slice(0, 7);
  const match = (rows || []).filter((r: any) =>
    specialPlateKey(r.plate) === key && String(r.year_month || '').slice(0, 7) === month
  );
  const empty: SpecialRentalSnap = {
    found: false,
    groupLabel: '',
    km: 0,
    fuelRate: 12,
    fuelUnit: 0,
    fuelLt: 0,
    fuelIncome: 0,
    rentSystem: 0,
    visit: 0,
    extraWork: 0,
    hgs: 0,
    fuelCharge: 0,
    workDays: 0,
    stopCount: 0
  };
  if (!match.length) return empty;
  const kmLead = [...match].sort((a, b) => (Number(b.total_km) || 0) - (Number(a.total_km) || 0))[0];
  const km = roundMoney(match.reduce((s, r) => s + (Number(r.total_km) || 0), 0));
  const fuelRate = Number(kmLead?.fuel_rate) || 12;
  const fuelUnit = Number(kmLead?.fuel_unit_price) || 0;
  const fuelLt = roundMoney(km * fuelRate / 100);
  return {
    found: true,
    groupLabel: String(kmLead?.notes || kmLead?.region || kmLead?.work_group || ''),
    km,
    fuelRate,
    fuelUnit,
    fuelLt,
    fuelIncome: rentalFuelIncome(km, fuelRate, fuelUnit),
    rentSystem: roundMoney(match.reduce((s, r) => s + rentalMonthlyRent(r), 0)),
    visit: roundMoney(match.reduce((s, r) => s + rentalVisitMoney(r), 0)),
    extraWork: roundMoney(match.reduce((s, r) => s + (Number(r.extra_work) || 0), 0)),
    hgs: roundMoney(match.reduce((s, r) => s + (Number(r.hgs) || 0), 0)),
    fuelCharge: roundMoney(match.reduce((s, r) => s + (Number(r.fuel_charge) || 0), 0)),
    workDays: roundMoney(match.reduce((s, r) => s + (Number(r.work_days) || 0), 0)),
    stopCount: roundMoney(match.reduce((s, r) => s + (Number(r.stop_count) || 0), 0))
  };
}

const POLICY_KINDS = new Set(['kasko', 'sigorta', 'mtv', 'muayene']);

function isPaidExpense(inv: any) {
  return String(inv?.status || '') === 'paid' || !!inv?.paid_source;
}

function plateOnExpense(inv: any, key: string) {
  const hay = `${inv?.invoice_no || ''} ${inv?.description || ''}`.replace(/\s+/g, '').toUpperCase();
  return hay.includes(key);
}

function policyLineTitle(kind: string, veh: any, fallback: string) {
  if (kind === 'sigorta') return String(veh?.insurance_company || '').trim() || 'Trafik sigortası';
  if (kind === 'kasko') return String(veh?.kasko_company || '').trim() || 'Kasko';
  if (kind === 'muayene') return 'Muayene';
  if (kind === 'mtv') return 'MTV';
  return fallback;
}

/** Ceza ve poliçe vade/ödeme günü. Bakım ve lastik fatura tarihi; ödeme günü ayı değiştirmez. */
export function expenseBookDate(inv: any) {
  const kind = classifyPlateMasraf(inv);
  const raw = (kind === 'traffic_fines' || POLICY_KINDS.has(kind))
    ? (inv?.due_date || inv?.issue_date || inv?.created_at)
    : (inv?.issue_date || inv?.due_date || inv?.created_at);
  return calendarDayFromValue(raw);
}

function calendarDayFromValue(d: any) {
  if (!d) return '';
  const s = String(d).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const head = s.split('T')[0];
  if (/^\d{4}-\d{2}-\d{2}$/.test(head) && s.length <= 10) return head;
  const dt = new Date(s);
  if (Number.isNaN(dt.getTime())) return /^\d{4}-\d{2}-\d{2}$/.test(head) ? head : '';
  const y = dt.getFullYear();
  const m = dt.getMonth() + 1;
  const day = dt.getDate();
  return `${y}-${m < 10 ? '0' + m : m}-${day < 10 ? '0' + day : day}`;
}

export function invoicesForPlateMonth(invoices: any[], plate: string, ym: string, cleanNumber: (v: any) => number): SpecialExpenseLine[] {
  const key = specialPlateKey(plate);
  const month = String(ym || '').slice(0, 7);
  if (key.length < 5 || !month) return [];
  return (invoices || [])
    .filter((inv: any) => {
      if (SKIP_EXPENSE.has(String(inv.category || ''))) return false;
      if (String(inv.direction || '') === 'outgoing') return false;
      const cat = String(inv.category || '');
      if (cat === 'general_fuel' || cat === 'fuel' || cat === 'hgs') return false;
      const d = expenseBookDate(inv).slice(0, 7);
      if (d !== month) return false;
      const hay = `${inv.invoice_no || ''} ${inv.description || ''}`.replace(/\s+/g, '').toUpperCase();
      return hay.includes(key);
    })
    .map((inv: any) => {
      const book = expenseBookDate(inv);
      return {
        id: String(inv.id || `${inv.invoice_no}-${book}`),
        date: book.slice(0, 10),
        sortKey: bookDateSortKey(book.slice(0, 10), inv.created_at),
        category: classifyPlateMasraf(inv),
        title: String(inv.invoice_no || inv.description || 'Gider').trim(),
        amount: cleanNumber(inv.total_amount),
        kind: 'masraf' as const
      };
    })
    .sort((a, b) => String(b.sortKey || b.date).localeCompare(String(a.sortKey || a.date)));
}

export function classifyPlateMasraf(inv: any) {
  const hay = `${inv?.invoice_no || ''} ${inv?.description || ''} ${inv?.category || ''}`;
  const t = hay.toLocaleLowerCase('tr-TR');
  if (t.includes('mtv') || t.includes('motorlu tasit') || t.includes('motorlu taşıt')) return 'mtv';
  const charge = inferVehicleChargeKind(inv);
  if (charge === 'kasko') return 'kasko';
  if (charge === 'muayene') return 'muayene';
  if (charge === 'sigorta') return 'sigorta';
  const cat = String(inv?.category || '');
  if (cat === 'traffic_fines') return 'traffic_fines';
  if (cat === 'taxes_sgk') return 'mtv';
  if (cat === 'maintenance' || cat === 'tires') return 'maintenance';
  if (cat === 'insurance_inspection') return 'sigorta';
  return cat || 'masraf';
}

function vehiclePlateOf(v: any) {
  return specialPlateKey(v?.plate_number || v?.plate);
}

/** Künyede o ay başlayan/ödenen poliçe ve yasal kalemler (faturası yoksa). */
export function kunyeMasrafForMonth(
  vehicles: any[],
  plate: string,
  ym: string,
  cleanNumber: (v: any) => number
): SpecialExpenseLine[] {
  const key = specialPlateKey(plate);
  const v = (vehicles || []).find((row: any) => vehiclePlateOf(row) === key);
  if (!v) return [];
  const lines: SpecialExpenseLine[] = [];
  const push = (id: string, dateVal: any, category: string, title: string, amount: number) => {
    const date = calendarDayFromValue(dateVal);
    if (!date || date.slice(0, 7) !== ym) return;
    if (!(amount > 0.009)) return;
    lines.push({ id, date, category, title, amount: roundMoney(amount), kind: 'masraf' });
  };
  push(`kunye-sigorta-${ym}`, v.insurance_start_date, 'sigorta', policyLineTitle('sigorta', v, 'Trafik sigortası'), cleanNumber(v.insurance_cost));
  push(`kunye-kasko-${ym}`, v.kasko_start_date, 'kasko', policyLineTitle('kasko', v, 'Kasko'), cleanNumber(v.kasko_cost));
  push(`kunye-muayene-${ym}`, v.next_inspection_date, 'muayene', 'Muayene', cleanNumber(v.inspection_cost));
  const mo = Number(String(ym).slice(5, 7));
  if ((mo === 1 || mo === 7) && cleanNumber(v.last_mtv_cost) > 0.009) {
    lines.push({
      id: `kunye-mtv-${ym}`,
      date: `${ym}-01`,
      category: 'mtv',
      title: 'MTV',
      amount: roundMoney(cleanNumber(v.last_mtv_cost)),
      kind: 'masraf'
    });
  }
  return lines;
}

function plateExpenseCandidate(inv: any, key: string) {
  if (SKIP_EXPENSE.has(String(inv?.category || ''))) return false;
  if (String(inv?.direction || '') === 'outgoing') return false;
  const rawCat = String(inv?.category || '');
  if (rawCat === 'general_fuel' || rawCat === 'fuel' || rawCat === 'hgs') return false;
  return plateOnExpense(inv, key);
}

export function invoiceIdOf(inv: any, book = '') {
  const fallbackBook = book || expenseBookDate(inv);
  return String(inv?.id || `${inv?.invoice_no}-${fallbackBook}`);
}

export function isKunyeExpenseId(id: string) {
  return String(id || '').startsWith('kunye-');
}

function expenseLineFromInvoice(
  inv: any,
  kind: string,
  book: string,
  veh: any,
  cleanNumber: (v: any) => number
): SpecialExpenseLine {
  const fallback = String(inv.invoice_no || inv.description || 'Gider').trim();
  return {
    id: invoiceIdOf(inv, book),
    date: book.slice(0, 10),
    sortKey: bookDateSortKey(book.slice(0, 10), inv.created_at),
    category: kind,
    title: POLICY_KINDS.has(kind) ? policyLineTitle(kind, veh, fallback) : fallback,
    amount: cleanNumber(inv.total_amount),
    kind: 'masraf'
  };
}

function invoiceFitsReportWindow(kind: string, ym: string, reportMonth: string, expenseYm: string, inv: any) {
  const months = new Set([reportMonth, expenseYm].filter(Boolean));
  if (!months.has(ym)) return false;
  if (POLICY_KINDS.has(kind)) return isPaidExpense(inv);
  return ym === expenseYm;
}

/**
 * Açıkta kalan fatura.
 * Bir önceki ayın olağan penceresindeki fatura, o ay kilitlenmeden sonraki rapora yazılmaz.
 * Önceki ay kilitlendiyse ve fatura o kilide girmediyse sonraki raporda açıkta kalan olur.
 * Daha eski, hiç kilitlenmemiş faturalar da sonraki rapora eklenir.
 */
function invoiceIsLeftoverMasraf(
  kind: string,
  ym: string,
  reportMonth: string,
  expenseYm: string,
  inv: any,
  previousReportLocked: boolean
) {
  if (!ym || !reportMonth || !expenseYm) return false;
  if (ym > expenseYm) return false;
  if (POLICY_KINDS.has(kind) && !isPaidExpense(inv)) return false;
  if (invoiceFitsReportWindow(kind, ym, reportMonth, expenseYm, inv)) return false;
  const prevMonth = previousYearMonth(reportMonth);
  if (prevMonth && invoiceFitsReportWindow(kind, ym, prevMonth, reportMonth, inv)) {
    return previousReportLocked;
  }
  return ym < reportMonth;
}

export function invoicesForReportMasraf(
  invoices: any[],
  plate: string,
  reportYm: string,
  cleanNumber: (v: any) => number,
  vehicles: any[] = [],
  usedInvoiceIds: Iterable<string> = [],
  previousReportLocked = false
) {
  const reportMonth = String(reportYm || '').slice(0, 7);
  const expenseYm = expenseMonthAfter(reportYm);
  const key = specialPlateKey(plate);
  const veh = (vehicles || []).find((row: any) => vehiclePlateOf(row) === key);
  const used = new Set([...usedInvoiceIds].map((id) => String(id || '')).filter(Boolean));
  const fromInv: SpecialExpenseLine[] = [];
  const seen = new Set<string>();
  (invoices || []).forEach((inv: any) => {
    if (!plateExpenseCandidate(inv, key)) return;
    const kind = classifyPlateMasraf(inv);
    const book = expenseBookDate(inv);
    const ym = book.slice(0, 7);
    if (!invoiceFitsReportWindow(kind, ym, reportMonth, expenseYm, inv)) return;
    const id = invoiceIdOf(inv, book);
    if (used.has(id) || seen.has(id)) return;
    seen.add(id);
    fromInv.push(expenseLineFromInvoice(inv, kind, book, veh, cleanNumber));
  });
  const havePolicy = new Set(fromInv.filter(e => POLICY_KINDS.has(e.category)).map(e => e.category));
  (invoices || []).forEach((inv: any) => {
    if (!plateExpenseCandidate(inv, key)) return;
    const kind = classifyPlateMasraf(inv);
    const book = expenseBookDate(inv);
    const ym = book.slice(0, 7);
    if (!invoiceIsLeftoverMasraf(kind, ym, reportMonth, expenseYm, inv, previousReportLocked)) return;
    const id = invoiceIdOf(inv, book);
    if (used.has(id) || seen.has(id)) return;
    seen.add(id);
    fromInv.push({ ...expenseLineFromInvoice(inv, kind, book, veh, cleanNumber), leftover: true });
  });
  const extra = [...kunyeMasrafForMonth(vehicles, plate, reportMonth, cleanNumber), ...kunyeMasrafForMonth(vehicles, plate, expenseYm, cleanNumber)]
    .filter(k => !havePolicy.has(k.category));
  const extraSeen = new Set<string>();
  const extraUnique = extra.filter((k) => {
    if (extraSeen.has(k.id)) return false;
    extraSeen.add(k.id);
    return true;
  });
  return [...fromInv, ...extraUnique].sort((a, b) => String(b.sortKey || b.date).localeCompare(String(a.sortKey || a.date)));
}

export function expenseKindLabel(kind: SpecialExpenseLine['kind']) {
  if (kind === 'mazot') return 'Mazot';
  if (kind === 'hgs') return 'HGS';
  return 'Araç masraf';
}

export function masrafCategoryLabel(cat: string) {
  if (cat === 'mtv') return 'MTV';
  if (cat === 'kasko') return 'Kasko';
  if (cat === 'sigorta') return 'Trafik sigortası';
  if (cat === 'muayene') return 'Muayene';
  if (cat === 'maintenance' || cat === 'tires') return 'Bakım';
  if (cat === 'traffic_fines') return 'Ceza';
  if (cat === 'insurance_inspection') return 'Trafik sigortası';
  if (cat === 'taxes_sgk') return 'MTV';
  return 'Araç masraf';
}

export type SpecialPlateDraft = {
  rent: number;
  rentSource: 'donem' | 'kiralik' | 'elle';
  fuelRate: number;
  fuelUnit: number;
  km: number;
  fuelLt: number;
  fuelIncome: number;
  kdvFuelUnit: number;
  filoKira: number;
  visit: number;
  yemekKira: number;
  gelirNet: number;
  gelirKdvli: number;
  maas: number;
  prim: number;
  maasToplam: number;
  ssk: number;
  mazot: number;
  hgs: number;
  masraf: number;
  sabit: number;
  isletmePayi: number;
  giderToplam: number;
  kalan: number;
};

export function buildSpecialPlateDraft(opts: {
  snap: SpecialRentalSnap;
  periodRent: number | null;
  override: SpecialMonthOverride;
  maas: number;
  prim: number;
  ssk: number;
  expenses: SpecialExpenseLine[];
  fixedCosts: SpecialFixedCost[];
}): SpecialPlateDraft {
  const rentFromPeriod = opts.periodRent != null && opts.periodRent > 0 ? opts.periodRent : null;
  let rentSource: SpecialPlateDraft['rentSource'] = rentFromPeriod != null ? 'donem' : 'kiralik';
  let rent = rentFromPeriod != null ? rentFromPeriod : opts.snap.rentSystem;
  if (opts.override.rent != null && Number.isFinite(opts.override.rent)) {
    rent = roundMoney(opts.override.rent);
    rentSource = 'elle';
  }
  const fuelRate = opts.override.fuelRate != null && Number.isFinite(opts.override.fuelRate)
    ? Number(opts.override.fuelRate)
    : opts.snap.fuelRate;
  const fuelUnit = opts.override.fuelUnit != null && Number.isFinite(opts.override.fuelUnit)
    ? Number(opts.override.fuelUnit)
    : opts.snap.fuelUnit;
  const km = opts.snap.km;
  const fuelLt = roundMoney(km * (Number(fuelRate) || 0) / 100);
  const fuelIncome = rentalFuelIncome(km, fuelRate, fuelUnit);
  const filoKira = opts.override.extraWork != null && Number.isFinite(opts.override.extraWork)
    ? roundMoney(opts.override.extraWork)
    : opts.snap.extraWork;
  const visit = opts.override.visit != null && Number.isFinite(opts.override.visit)
    ? roundMoney(opts.override.visit)
    : opts.snap.visit;
  const gelirNet = roundMoney(filoKira + fuelIncome + visit + rent);
  const gelirKdvli = roundMoney(gelirNet * (1 + SPECIAL_PLATE_KDV));
  const mazot = opts.override.mazot != null && Number.isFinite(opts.override.mazot)
    ? roundMoney(opts.override.mazot)
    : roundMoney(opts.snap.fuelCharge);
  const hgs = opts.override.hgs != null && Number.isFinite(opts.override.hgs)
    ? roundMoney(opts.override.hgs)
    : roundMoney(opts.snap.hgs);
  const dropped = new Set(opts.override.droppedExpenseIds || []);
  const amounts = opts.override.expenseAmounts || {};
  const masraf = roundMoney(
    opts.expenses
      .filter(e => e.kind === 'masraf' && !dropped.has(e.id))
      .reduce((s, e) => s + (amounts[e.id] != null ? Number(amounts[e.id]) : e.amount), 0)
  );
  const sabit = roundMoney(opts.fixedCosts.reduce((s, c) => s + (Number(c.amount) || 0), 0));
  const isletmePayi = roundMoney(filoKira * (Number(fuelRate) || 0) / 100);
  const maas = opts.override.maas != null && Number.isFinite(opts.override.maas)
    ? roundMoney(opts.override.maas)
    : roundMoney(opts.maas);
  const prim = opts.override.bonus != null && Number.isFinite(opts.override.bonus)
    ? roundMoney(opts.override.bonus)
    : roundMoney(opts.prim);
  const maasToplam = roundMoney(maas + prim);
  const ssk = opts.override.ssk != null && Number.isFinite(opts.override.ssk)
    ? roundMoney(opts.override.ssk)
    : roundMoney(opts.ssk);
  const giderToplam = roundMoney(maasToplam + ssk + mazot + masraf + sabit + hgs + isletmePayi);
  return {
    rent: roundMoney(rent),
    rentSource,
    fuelRate: Number(fuelRate) || 0,
    fuelUnit: roundMoney(fuelUnit),
    km,
    fuelLt,
    fuelIncome,
    kdvFuelUnit: roundMoney((Number(fuelUnit) || 0) * (1 + SPECIAL_PLATE_KDV)),
    filoKira,
    visit,
    yemekKira: roundMoney(rent),
    gelirNet,
    gelirKdvli,
    maas,
    prim,
    maasToplam,
    ssk,
    mazot,
    hgs,
    masraf,
    sabit,
    isletmePayi,
    giderToplam,
    kalan: roundMoney(gelirKdvli - giderToplam)
  };
}

export function addSpecialPlate(settings: SpecialPlateSettings, plate: string): SpecialPlateSettings {
  const p = String(plate || '').trim();
  if (!p) return settings;
  if (settings.plates.some(x => specialPlateKey(x) === specialPlateKey(p))) return settings;
  return { ...settings, plates: [...settings.plates, p] };
}

export function addRentPeriod(settings: SpecialPlateSettings, row: Omit<SpecialRentPeriod, 'id'>): SpecialPlateSettings {
  return {
    ...settings,
    rentPeriods: [...settings.rentPeriods, { ...row, id: newId(), amount: roundMoney(row.amount) }]
  };
}

export function removeRentPeriod(settings: SpecialPlateSettings, id: string): SpecialPlateSettings {
  return { ...settings, rentPeriods: settings.rentPeriods.filter(p => p.id !== id) };
}

export function addFixedCost(settings: SpecialPlateSettings, row: Omit<SpecialFixedCost, 'id'>): SpecialPlateSettings {
  return {
    ...settings,
    fixedCosts: [...settings.fixedCosts, { ...row, id: newId(), amount: roundMoney(row.amount) }]
  };
}

export function removeFixedCost(settings: SpecialPlateSettings, id: string): SpecialPlateSettings {
  return { ...settings, fixedCosts: settings.fixedCosts.filter(c => c.id !== id) };
}

export function setMonthOverride(
  settings: SpecialPlateSettings,
  plate: string,
  ym: string,
  patch: SpecialMonthOverride
): SpecialPlateSettings {
  const key = monthOverrideKey(plate, ym);
  return {
    ...settings,
    monthOverrides: { ...settings.monthOverrides, [key]: { ...(settings.monthOverrides[key] || {}), ...patch } }
  };
}

function escHtml(s: any) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export type SpecialPlateSavedLine = {
  id: string;
  date: string;
  sortDate: string;
  kind: string;
  title: string;
  amount: number;
};

export type SpecialPlateFrozenReport = {
  plate: string;
  yearMonth: string;
  driver: string;
  draft: SpecialPlateDraft;
  override: SpecialMonthOverride;
  lines: SpecialPlateSavedLine[];
  expenseLines: SpecialExpenseLine[];
  usedInvoiceIds: string[];
  leftoverInvoiceIds: string[];
  savedAt: string;
};

export type SpecialPlateReportRow = {
  id: string;
  plate: string;
  plate_key: string;
  year_month: string;
  locked: boolean;
  kalan: number;
  report: SpecialPlateFrozenReport;
  created_at?: string;
  updated_at?: string;
  locked_at?: string | null;
};

export const SPECIAL_PLATE_REPORTS_MISSING =
  'Özel plaka rapor tablosu yok. supabase/setup_special_plate_reports.sql dosyasını SQL Editor’da bir kez Run edin.';

export function specialPlateReportsTableMissing(err: any) {
  const msg = String(err?.message || err || '');
  return /special_plate_reports|schema cache|does not exist|Could not find the table/i.test(msg);
}

function asSavedLine(raw: any): SpecialPlateSavedLine | null {
  if (!raw || typeof raw !== 'object') return null;
  return {
    id: String(raw.id || ''),
    date: String(raw.date || ''),
    sortDate: String(raw.sortDate || raw.sortKey || raw.date || ''),
    kind: String(raw.kind || ''),
    title: String(raw.title || ''),
    amount: Number(raw.amount) || 0
  };
}

function asExpenseLine(raw: any): SpecialExpenseLine | null {
  if (!raw || typeof raw !== 'object') return null;
  const kind = raw.kind === 'mazot' || raw.kind === 'hgs' ? raw.kind : 'masraf';
  return {
    id: String(raw.id || ''),
    date: String(raw.date || ''),
    sortKey: raw.sortKey ? String(raw.sortKey) : undefined,
    category: String(raw.category || 'masraf'),
    title: String(raw.title || ''),
    amount: Number(raw.amount) || 0,
    kind,
    leftover: raw.leftover === true
  };
}

export function parseSpecialPlateReportRow(row: any): SpecialPlateReportRow | null {
  if (!row || typeof row !== 'object') return null;
  const plate = String(row.plate || '').trim();
  const yearMonth = String(row.year_month || '').slice(0, 7);
  if (!plate || !/^\d{4}-\d{2}$/.test(yearMonth)) return null;
  const raw = row.report && typeof row.report === 'object' ? row.report : {};
  const draft = raw.draft && typeof raw.draft === 'object' ? raw.draft as SpecialPlateDraft : null;
  if (!draft) return null;
  const lines = Array.isArray(raw.lines) ? raw.lines.map(asSavedLine).filter(Boolean) as SpecialPlateSavedLine[] : [];
  const expenseLines = Array.isArray(raw.expenseLines)
    ? raw.expenseLines.map(asExpenseLine).filter(Boolean) as SpecialExpenseLine[]
    : [];
  const usedInvoiceIds = Array.isArray(raw.usedInvoiceIds)
    ? raw.usedInvoiceIds.map((id: any) => String(id || '')).filter(Boolean)
    : [];
  const leftoverInvoiceIds = Array.isArray(raw.leftoverInvoiceIds)
    ? raw.leftoverInvoiceIds.map((id: any) => String(id || '')).filter(Boolean)
    : [];
  return {
    id: String(row.id || ''),
    plate,
    plate_key: String(row.plate_key || specialPlateKey(plate)),
    year_month: yearMonth,
    locked: row.locked === true,
    kalan: Number(row.kalan ?? draft.kalan) || 0,
    report: {
      plate: String(raw.plate || plate),
      yearMonth: String(raw.yearMonth || yearMonth).slice(0, 7),
      driver: String(raw.driver || ''),
      draft,
      override: raw.override && typeof raw.override === 'object' ? raw.override : {},
      lines,
      expenseLines,
      usedInvoiceIds,
      leftoverInvoiceIds,
      savedAt: String(raw.savedAt || row.updated_at || row.created_at || '')
    },
    created_at: row.created_at ? String(row.created_at) : undefined,
    updated_at: row.updated_at ? String(row.updated_at) : undefined,
    locked_at: row.locked_at ? String(row.locked_at) : null
  };
}

export function reportRowKey(plate: string, ym: string) {
  return `${specialPlateKey(plate)}|${String(ym || '').slice(0, 7)}`;
}

export function findSpecialPlateReport(
  rows: SpecialPlateReportRow[],
  plate: string,
  ym: string
) {
  const key = reportRowKey(plate, ym);
  return (rows || []).find((r) => reportRowKey(r.plate, r.year_month) === key) || null;
}

export function reportsForPlate(rows: SpecialPlateReportRow[], plate: string) {
  const key = specialPlateKey(plate);
  return (rows || [])
    .filter((r) => specialPlateKey(r.plate) === key)
    .sort((a, b) => String(b.year_month).localeCompare(String(a.year_month)));
}

export function lockedUsedInvoiceIds(
  rows: SpecialPlateReportRow[],
  except?: { plate: string; yearMonth: string }
) {
  const skip = except ? reportRowKey(except.plate, except.yearMonth) : '';
  const ids = new Set<string>();
  (rows || []).forEach((row) => {
    if (!row.locked) return;
    if (skip && reportRowKey(row.plate, row.year_month) === skip) return;
    (row.report?.usedInvoiceIds || []).forEach((id) => {
      if (id) ids.add(String(id));
    });
  });
  return ids;
}

export function usedInvoiceIdsFromExpenses(expenses: SpecialExpenseLine[], dropped: string[] = []) {
  const drop = new Set(dropped || []);
  return (expenses || [])
    .filter((e) => e.kind === 'masraf' && !drop.has(e.id) && !isKunyeExpenseId(e.id))
    .map((e) => e.id)
    .filter(Boolean);
}

export function leftoverInvoiceIdsForReport(
  invoices: any[],
  plate: string,
  reportYm: string,
  usedInvoiceIds: Iterable<string> = [],
  previousReportLocked = false
) {
  const reportMonth = String(reportYm || '').slice(0, 7);
  const expenseYm = expenseMonthAfter(reportYm);
  const key = specialPlateKey(plate);
  const used = new Set([...usedInvoiceIds].map((id) => String(id || '')).filter(Boolean));
  const ids: string[] = [];
  (invoices || []).forEach((inv: any) => {
    if (!plateExpenseCandidate(inv, key)) return;
    const kind = classifyPlateMasraf(inv);
    const book = expenseBookDate(inv);
    const ym = book.slice(0, 7);
    if (!invoiceIsLeftoverMasraf(kind, ym, reportMonth, expenseYm, inv, previousReportLocked)) return;
    const id = invoiceIdOf(inv, book);
    if (!id || used.has(id) || ids.includes(id)) return;
    ids.push(id);
  });
  return ids;
}

export function invoiceLockConflict(
  usedInvoiceIds: string[],
  rows: SpecialPlateReportRow[],
  plate: string,
  ym: string
) {
  const taken = lockedUsedInvoiceIds(rows, { plate, yearMonth: ym });
  return (usedInvoiceIds || []).find((id) => taken.has(String(id))) || '';
}

export function freezeSpecialPlateReport(opts: {
  plate: string;
  yearMonth: string;
  driver: string;
  draft: SpecialPlateDraft;
  override: SpecialMonthOverride;
  expenses: SpecialExpenseLine[];
  dropped: string[];
  lines: SpecialPlateSavedLine[];
  leftoverInvoiceIds?: string[];
}): SpecialPlateFrozenReport {
  const usedInvoiceIds = usedInvoiceIdsFromExpenses(opts.expenses, opts.dropped);
  return {
    plate: String(opts.plate || '').trim(),
    yearMonth: String(opts.yearMonth || '').slice(0, 7),
    driver: String(opts.driver || ''),
    draft: opts.draft,
    override: opts.override || {},
    lines: opts.lines || [],
    expenseLines: opts.expenses || [],
    usedInvoiceIds,
    leftoverInvoiceIds: opts.leftoverInvoiceIds || [],
    savedAt: new Date().toISOString()
  };
}

export function specialPlatePdfFileName(plate: string, ym: string) {
  const p = specialPlateKey(plate) || 'plaka';
  const m = String(ym || '').slice(0, 7) || 'ay';
  return `${p}_ozel_plaka_${m}.pdf`;
}

export function specialPlatePdfMarkup(opts: {
  plate: string;
  monthLabel: string;
  driver: string;
  draft: SpecialPlateDraft;
  lines: { date: string; kind: string; title: string; amount: number }[];
}) {
  const co = COMPANY_IDENTITY;
  const d = opts.draft;
  const gelir: [string, string][] = [
    ['Filo Sefer', formatMoneyTR(d.filoKira)],
    ['Yemek kira', formatMoneyTR(d.yemekKira)],
    ['Yakıt KDV’siz yemek', formatMoneyTR(d.fuelIncome)],
    ['Uğrama', formatMoneyTR(d.visit)],
    ['Toplam KDV’siz', formatMoneyTR(d.gelirNet)],
    ['KDV’li fatura %20', formatMoneyTR(d.gelirKdvli)]
  ];
  const gider: [string, string][] = [
    ['Maaş', formatMoneyTR(d.maas)],
    ['Ek prim', formatMoneyTR(d.prim)],
    ['SSK', formatMoneyTR(d.ssk)],
    ['Mazot (yakıt kesinti)', formatMoneyTR(d.mazot)],
    ['Araç masraf', formatMoneyTR(d.masraf)],
    ...(d.sabit > 0.009 ? [['Elle ek', formatMoneyTR(d.sabit)] as [string, string]] : []),
    ['HGS', formatMoneyTR(d.hgs)],
    ['Filo işletme payı', formatMoneyTR(d.isletmePayi)],
    ['Toplam gider', formatMoneyTR(d.giderToplam)]
  ];
  const side = (rows: [string, string][], tone: string) => rows.map(([k, v], i) => {
    const last = i === rows.length - 1;
    return `
    <tr style="background:${last ? tone : (i % 2 === 0 ? '#ffffff' : '#f8fafc')}">
      <td style="padding:7px 12px;color:${last ? '#0f172a' : '#64748b'};font-size:11px;font-weight:${last ? '800' : '500'};border-bottom:1px solid #e2e8f0">${escHtml(k)}</td>
      <td style="padding:7px 12px;text-align:right;font-weight:800;font-size:${last ? '12px' : '11px'};color:#0f172a;border-bottom:1px solid #e2e8f0">${escHtml(v)}</td>
    </tr>`;
  }).join('');
  const masraf = (opts.lines || []).map((l, i) => `
    <tr style="background:${i % 2 === 0 ? '#ffffff' : '#f8fafc'}">
      <td style="padding:8px 10px;font-size:11px;border-bottom:1px solid #e2e8f0;white-space:nowrap;color:#475569">${escHtml(l.date)}</td>
      <td style="padding:8px 10px;font-size:11px;border-bottom:1px solid #e2e8f0;color:#0f172a;font-weight:700">${escHtml(l.kind)}</td>
      <td style="padding:8px 10px;font-size:11px;border-bottom:1px solid #e2e8f0;color:#334155">${escHtml(l.title)}</td>
      <td style="padding:8px 10px;font-size:11px;text-align:right;font-weight:800;border-bottom:1px solid #e2e8f0;white-space:nowrap">${escHtml(formatMoneyTR(l.amount))}</td>
    </tr>`).join('');
  const kpi = (label: string, value: string) => `
    <div style="flex:1;background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:8px 12px">
      <div style="font-size:8px;font-weight:800;letter-spacing:1px;color:#64748b">${escHtml(label)}</div>
      <div style="font-size:13px;font-weight:900;color:#0f172a;margin-top:2px">${escHtml(value)}</div>
    </div>`;
  return `
  <div style="width:794px;height:1123px;box-sizing:border-box;padding:22px 26px 18px;display:flex;flex-direction:column;font-family:Arial,Helvetica,sans-serif;color:#0f172a;background:#ffffff">
    ${pdfBrandHeaderHtml('ÖZEL PLAKA RAPORU', opts.monthLabel)}
    <div style="margin-top:14px;background:#0f2744;color:#fff;border-radius:12px;padding:14px 16px;display:flex;justify-content:space-between;align-items:flex-end;border-bottom:4px solid #009fe3">
      <div>
        <div style="font-size:11px;font-weight:700;letter-spacing:1px;opacity:.85">${escHtml(opts.monthLabel)}</div>
        <div style="font-size:22px;font-weight:900;letter-spacing:.4px;margin-top:2px">${escHtml(opts.plate)}</div>
      </div>
      <div style="text-align:right;font-size:12px;font-weight:700">Şoför<br/><span style="font-size:14px;font-weight:900">${escHtml(opts.driver || '—')}</span></div>
    </div>
    <div style="display:flex;gap:8px;margin-top:10px">
      ${kpi('MESAFE', `${formatNumTR(d.km, 0)} km`)}
      ${kpi('YAKIT', `${formatNumTR(d.fuelLt, 2)} lt · %${formatNumTR(d.fuelRate, 2)}`)}
      ${kpi('KDV’Lİ FATURA', formatMoneyTR(d.gelirKdvli))}
    </div>
    <div style="display:flex;gap:10px;margin-top:12px">
      <div style="flex:1;border:1px solid #a7f3d0;border-radius:12px;overflow:hidden">
        <div style="background:#059669;color:#fff;font-size:12px;font-weight:800;letter-spacing:1px;padding:8px 12px">GELİR</div>
        <table style="width:100%;border-collapse:collapse">${side(gelir, '#ecfdf5')}</table>
      </div>
      <div style="flex:1;border:1px solid #fecdd3;border-radius:12px;overflow:hidden">
        <div style="background:#e11d48;color:#fff;font-size:12px;font-weight:800;letter-spacing:1px;padding:8px 12px">GİDER</div>
        <table style="width:100%;border-collapse:collapse">${side(gider, '#fff1f2')}</table>
      </div>
    </div>
    <div style="margin-top:12px;background:#0f2744;color:#ffffff;border-radius:12px;padding:12px 16px;display:flex;justify-content:space-between;align-items:center">
      <div>
        <div style="font-size:9px;letter-spacing:2px;font-weight:800;opacity:.7">KALAN</div>
        <div style="font-size:26px;font-weight:900;margin-top:2px">${escHtml(formatMoneyTR(d.kalan))}</div>
      </div>
      <div style="text-align:right;font-size:11px;line-height:1.45;opacity:.9">
        Yakıt birim ${escHtml(formatMoneyTR(d.fuelUnit))}<br/>
        KDV’li birim ${escHtml(formatMoneyTR(d.kdvFuelUnit))}
      </div>
    </div>
    <div style="margin-top:12px;flex:1;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;display:flex;flex-direction:column">
      <div style="background:#f1f5f9;padding:8px 12px;font-size:11px;font-weight:800;letter-spacing:.6px;color:#334155">ARAÇ MASRAF KALEMLERİ</div>
      <table style="width:100%;border-collapse:collapse">
        <thead>
          <tr style="background:#ffffff">
            <th style="text-align:left;padding:7px 10px;font-size:9px;color:#64748b;letter-spacing:.6px">TARİH</th>
            <th style="text-align:left;padding:7px 10px;font-size:9px;color:#64748b;letter-spacing:.6px">TÜR</th>
            <th style="text-align:left;padding:7px 10px;font-size:9px;color:#64748b;letter-spacing:.6px">AÇIKLAMA</th>
            <th style="text-align:right;padding:7px 10px;font-size:9px;color:#64748b;letter-spacing:.6px">TUTAR</th>
          </tr>
        </thead>
        <tbody>${masraf || '<tr><td colspan="4" style="padding:16px;font-size:11px;color:#94a3b8">Bu ay plakalı masraf yok.</td></tr>'}</tbody>
      </table>
    </div>
    <div style="margin-top:10px;padding-top:8px;border-top:1px solid #e2e8f0;font-size:8px;color:#64748b;line-height:1.4;display:flex;justify-content:space-between;gap:12px">
      <div>
        <div style="font-weight:800;color:#0f2744;font-size:9px">${escHtml(co.legalName)}</div>
        ${escHtml(co.address)} · ${escHtml(co.phone)}
      </div>
      <div style="text-align:right;max-width:220px">Bilgi raporudur. Kasa, cari ve hakediş bu sayfadan yazılmaz.</div>
    </div>
  </div>`;
}
