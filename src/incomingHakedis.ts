import {
  contractorNameTokens,
  contractorRecordsMatch,
  extractContractorName,
  givenNamesMatch,
  normalizeContractorKey,
  tokenEqualsOrPrefix
} from './contractorIdentity';
import { rentalGroupMeta, rentalPlateKey, rentalRowGroup, rentalSettlementTotals, rentalVisitUnit, RENTAL_WORK_GROUPS } from './rentalMath';
import { roundMoney } from './money';

export const KDV_GROSS_FACTOR = 1.16;

export function grossFromNet(net: number) {
  return roundMoney((Number(net) || 0) * KDV_GROSS_FACTOR);
}

export function netFromGross(gross: number) {
  return roundMoney((Number(gross) || 0) / KDV_GROSS_FACTOR);
}

export type ExpectedLine = { key: string; label: string; amount: number };

export type ExpectedHakedis = { rental: number; filo: number; total: number; lines: ExpectedLine[] };

function emptyExpected(): ExpectedHakedis {
  return { rental: 0, filo: 0, total: 0, lines: [] };
}

export function amountsCloseExpected(a: number, b: number) {
  if (b < 0.009) return false;
  return Math.abs(a - b) <= Math.max(1, b * 0.01);
}

export function calendarYm(now = new Date()) {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

/** Takvimde bir önceki ay. Faturaları kesilmeden bu ay bitmiş sayılmaz. */
export function tripOwnerCutoffYm(now = new Date()) {
  const d = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/**
 * Bu ay ve sonrası plaka tanımına bakar.
 * Bir önceki ay, fatura kesimi bitmeden bitmiş sayılmaz ve yine plaka tanımına bakar.
 * Kesim bitince (eksik fatura kalmayınca) o ayın satırındaki ad durur. Daha eski ay satırda kalır.
 */
export function sourceFollowsPlate(ym: string, now = new Date(), previousMonthInvoicesOpen?: boolean) {
  const month = String(ym || '').slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(month)) return false;
  if (month >= calendarYm(now)) return true;
  if (month === tripOwnerCutoffYm(now)) return previousMonthInvoicesOpen !== false;
  return false;
}

function activeOwnerName(rows: any[] | undefined, plate: string) {
  const key = rentalPlateKey(plate);
  if (!key) return '';
  let inactive = '';
  for (const row of rows || []) {
    if (rentalPlateKey(row?.plate) !== key) continue;
    const who = String(row?.contractor_name || '').trim();
    if (!who) continue;
    if (row?.is_active === false) {
      if (!inactive) inactive = who;
      continue;
    }
    return who;
  }
  return inactive;
}

/** Açık aydaki filo kaynağı: araç künyesi. Künyede yoksa filo plaka kartı. */
export function liveFiloOwnerName(plate: string, plates?: any[] | null, fleetVehicles?: any[] | null) {
  return activeOwnerName(fleetVehicles || [], plate) || activeOwnerName(plates || [], plate);
}

export function tripOwnerPatches(
  trips: any[] | null | undefined,
  plates: any[] | null | undefined,
  fleetVehicles: any[] | null | undefined,
  previousMonthInvoicesOpen?: boolean
) {
  const patches: { id: string; contractor_name: string }[] = [];
  (trips || []).forEach((t: any) => {
    const ym = String(t?.year_month || '').slice(0, 7);
    if (!t?.id || !ym || !sourceFollowsPlate(ym, new Date(), previousMonthInvoicesOpen)) return;
    const next = liveFiloOwnerName(t.plate, plates, fleetVehicles);
    if (!next || String(t.contractor_name || '').trim() === next) return;
    patches.push({ id: String(t.id), contractor_name: next });
  });
  return patches;
}

const EXPECTED_SKIP_TOKENS = new Set([
  'kafe', 'cafe', 'restoran', 'isletme', 'isletmeciligi', 'gida', 'yemek',
  'multeci', 'limited', 'sirketi', 'otomotiv', 'insaat'
]);

function brandStems(str: string) {
  return contractorNameTokens(str).filter(t => t.length >= 4 && !EXPECTED_SKIP_TOKENS.has(t));
}

function looksLikePerson(str: string) {
  const t = contractorNameTokens(str);
  if (t.length < 2) return false;
  const raw = normalizeContractorKey(str);
  if (/limited|sirketi|ltd|sti|anonim|insaat|lojistik|nakliyat|otomotiv/.test(raw)) return false;
  return true;
}

function personNamesSame(a: string, b: string) {
  const ta = contractorNameTokens(a);
  const tb = contractorNameTokens(b);
  if (ta.length < 2 || tb.length < 2) return false;
  if (!tokenEqualsOrPrefix(ta[ta.length - 1], tb[tb.length - 1])) return false;
  const fa = ta.slice(0, -1);
  const fb = tb.slice(0, -1);
  if (fa.length !== fb.length) return false;
  const used = new Set<number>();
  return fa.every(t => {
    const ix = fb.findIndex((u, i) => !used.has(i) && givenNamesMatch(t, u));
    if (ix < 0) return false;
    used.add(ix);
    return true;
  });
}

function firstStem(str: string) {
  return brandStems(str)[0] || '';
}

/** Ad ve soyad, daha uzun unvanın içindeyse aynı kişi. "Yusuf Kaymaz" = "Yusuf Kaymaz Nakliye". */
function fullNameInside(a: string, b: string) {
  const ka = normalizeContractorKey(a);
  const kb = normalizeContractorKey(b);
  if (!ka || !kb || ka === kb) return false;
  const shortIsA = ka.length < kb.length;
  const short = shortIsA ? ka : kb;
  const long = shortIsA ? kb : ka;
  const shortName = shortIsA ? a : b;
  if (contractorNameTokens(shortName).length < 2) return false;
  return long.includes(short);
}

function uniqueBrandFamily(stem: string, universe: string[]) {
  if (!stem || stem.length < 4) return false;
  const family = (universe || []).filter(n => {
    const k = normalizeContractorKey(n);
    const st = firstStem(n);
    return k.startsWith(stem) || st === stem || (st.length >= 4 && (st.startsWith(stem) || stem.startsWith(st)));
  });
  if (family.filter(looksLikePerson).length >= 2) return false;
  const keys = [...new Set(family.map(n => normalizeContractorKey(n)).filter(Boolean))].sort((a, b) => a.length - b.length);
  if (!keys.length) return false;
  const longKeys = keys.filter(k => k.length > stem.length);
  if (longKeys.length >= 2 && !longKeys.every(k => longKeys.every(u => k === u || k.startsWith(u) || u.startsWith(k)))) {
    return false;
  }
  return keys.every(k => k === stem || k.startsWith(stem) || stem.startsWith(k));
}

/** Seçilen ad: kişi ise aynı ad+soyad. Şirket kısa adı (Exxy) başka yoksa uzun unvanla bağlanır. Soyad tek başına yetmez. */
export function expectedPartyMatch(selected: string, other: string, universe: string[] = []) {
  const a = String(selected || '').trim();
  const b = String(other || '').trim();
  if (!a || !b) return false;
  const ka = normalizeContractorKey(a);
  const kb = normalizeContractorKey(b);
  if (!ka || !kb) return false;
  if (ka === kb) return true;

  if (looksLikePerson(a) || looksLikePerson(b)) {
    if (looksLikePerson(a) && looksLikePerson(b) && personNamesSame(a, b)) return true;
    return fullNameInside(a, b);
  }

  const short = ka.length <= kb.length ? ka : kb;
  const long = ka.length <= kb.length ? kb : ka;
  if (short.length >= 4 && long.startsWith(short) && uniqueBrandFamily(short, universe.length ? universe : [a, b])) {
    return true;
  }
  const sa = firstStem(a);
  const sb = firstStem(b);
  if (sa && sb && (sa === sb || (Math.min(sa.length, sb.length) >= 4 && (sa.startsWith(sb) || sb.startsWith(sa))))) {
    return uniqueBrandFamily(sa.length <= sb.length ? sa : sb, universe.length ? universe : [a, b]);
  }
  return fullNameInside(a, b);
}

function namesOf(name: string | string[]) {
  return [...new Set((Array.isArray(name) ? name : [name]).map(s => String(s || '').trim()).filter(Boolean))];
}

function collectUniverse(rentals: any[], trips: any[], plates: any[], plateRentals: any[], extra: string[]) {
  const out: string[] = [...extra];
  const push = (v: any) => {
    const s = String(v || '').trim();
    if (s) out.push(s);
  };
  (rentals || []).forEach(r => push(r.contractor_name));
  (trips || []).forEach(t => push(t.contractor_name));
  (plates || []).forEach(p => push(p.contractor_name));
  (plateRentals || []).forEach(p => push(p.contractor_name));
  return [...new Set(out)];
}

function anyPartyMatch(whos: string[], other: string, universe: string[]) {
  return whos.some(w => expectedPartyMatch(w, other, universe));
}

function fleetMuavin(fleetVehicles: any[], plate: any) {
  const key = rentalPlateKey(plate);
  if (!key) return 0;
  for (const v of fleetVehicles || []) {
    if (rentalPlateKey(v?.plate) !== key) continue;
    const fee = Number(v?.muavin_fee) || 0;
    if (fee > 0.009) return fee;
  }
  return 0;
}

/** Fiş ile aynı ödenecek: satırdaki muavin yoksa künyedeki, uğrama birimi ayarlardaki. */
function settlementPayable(row: any, fleetVehicles: any[], visitUnits?: Record<string, number>) {
  const stored = Number(row?.muavin_fee);
  const muavin = Number.isFinite(stored) && stored > 0.009 ? stored : fleetMuavin(fleetVehicles, row?.plate);
  return rentalSettlementTotals(row, {
    visitUnit: rentalVisitUnit(rentalRowGroup(row), visitUnits),
    muavin
  }).payable || 0;
}

function rowStamp(row: any) {
  const issued = Date.parse(String(row?.fis_issued_at || '')) || 0;
  if (issued) return issued;
  return Date.parse(String(row?.updated_at || row?.created_at || '')) || 0;
}

/** Son kesilen fişin ödeneceği. Fiş kaydı yoksa satırın güncel hesabı. */
function issuedPayable(row: any, fleetVehicles: any[], visitUnits?: Record<string, number>) {
  const stamped = Number(row?.fis_payable);
  if (Number.isFinite(stamped) && stamped > 0.009) return stamped;
  return settlementPayable(row, fleetVehicles, visitUnits);
}

/** Aynı plaka ve ay: en son kesilen fiş. İlk tutar, son fiş dururken kullanılmaz. */
function preferSettlement(prev: any, row: any) {
  if (!prev) return row;
  return rowStamp(row) >= rowStamp(prev) ? row : prev;
}

export function expectedHakedisForName(
  name: string | string[],
  yearMonth: string,
  rentals: any[],
  trips: any[],
  plates: any[],
  plateRentals: any[] = [],
  fleetVehicles: any[] = [],
  visitUnits?: Record<string, number>,
  followPlate?: boolean
): ExpectedHakedis {
  const whos = namesOf(name);
  const ym = String(yearMonth || '').slice(0, 7);
  if (!whos.length || !ym) return emptyExpected();
  const live = followPlate !== undefined ? followPlate : sourceFollowsPlate(ym);
  const universe = collectUniverse(rentals, trips, plates, plateRentals, [
    ...whos,
    ...(fleetVehicles || []).map((v: any) => String(v?.contractor_name || ''))
  ]);

  const ownedPlates = new Set<string>();
  (plateRentals || []).forEach((p: any) => {
    if (!anyPartyMatch(whos, String(p.contractor_name || ''), universe)) return;
    const key = rentalPlateKey(p.plate);
    if (key) ownedPlates.add(key);
  });

  type PlateAmt = { plate: string; amount: number };
  const groupPlates = new Map<string, PlateAmt[]>();
  const latestByPlate = new Map<string, any>();
  (rentals || []).forEach((r: any) => {
    const month = String(r?.year_month || '').slice(0, 7);
    const plateKey = rentalPlateKey(r?.plate);
    if (month !== ym || !plateKey) return;
    const gid = String(rentalRowGroup(r) || 'magazalar');
    const key = `${gid}|${plateKey}`;
    latestByPlate.set(key, preferSettlement(latestByPlate.get(key), r));
  });
  (rentals || []).forEach((r: any) => {
    if (String(r.year_month || '').slice(0, 7) !== ym) return;
    const plateKey = rentalPlateKey(r.plate);
    if (plateKey) {
      const gid = String(rentalRowGroup(r) || 'magazalar');
      if (latestByPlate.get(`${gid}|${plateKey}`) !== r) return;
    }
    const payable = issuedPayable(r, fleetVehicles, visitUnits);
    if (payable < 0.009) return;
    const rowName = String(r.contractor_name || '').trim();
    const cardName = liveFiloOwnerName(r.plate, plates, fleetVehicles);
    const owner = live ? (cardName || rowName) : rowName;
    const byName = !!owner && anyPartyMatch(whos, owner, universe);
    const byOwned = !live && plateKey ? ownedPlates.has(plateKey) : false;
    if (!byName && !byOwned) return;
    const gid = String(rentalRowGroup(r) || 'magazalar');
    const list = groupPlates.get(gid) || [];
    list.push({ plate: String(r.plate || plateKey || '').trim() || 'plaka yok', amount: payable });
    groupPlates.set(gid, list);
  });

  const filoByPlate = new Map<string, number>();
  (trips || []).forEach((t: any) => {
    if (String(t.year_month || '').slice(0, 7) !== ym) return;
    const amt = Number(t.total_amount) || 0;
    if (amt < 0.009) return;
    const plateKey = rentalPlateKey(t.plate);
    const rowName = String(t.contractor_name || '').trim();
    const byOwned = plateKey ? ownedPlates.has(plateKey) : false;
    const owner = live ? (liveFiloOwnerName(t.plate, plates, fleetVehicles) || rowName) : rowName;
    const byOwner = !!owner && anyPartyMatch(whos, owner, universe);
    if (live) {
      if (!byOwner) return;
    } else if (!byOwner && !byOwned) return;
    const plate = String(t.plate || plateKey || '').trim() || 'plaka yok';
    filoByPlate.set(plate, (filoByPlate.get(plate) || 0) + amt);
  });
  const filoRows = [...filoByPlate.entries()]
    .map(([plate, amount]) => ({ plate, amount: roundMoney(amount) }))
    .filter(p => p.amount > 0.009);

  const lines: ExpectedLine[] = [];
  let rental = 0;
  let rentalGroups = 0;
  const pushGroup = (gid: string, label: string, rows: PlateAmt[]) => {
    const amt = roundMoney(rows.reduce((s, p) => s + p.amount, 0));
    if (amt < 0.009) return;
    rental += amt;
    rentalGroups += 1;
    if (rows.length === 1) {
      lines.push({ key: gid, label: `${label} · ${rows[0].plate}`, amount: amt });
      return;
    }
    lines.push({ key: gid, label, amount: amt });
    rows.forEach((p, ix) => {
      const pa = roundMoney(p.amount);
      if (pa < 0.009) return;
      lines.push({ key: `${gid}:${p.plate || ix}`, label: `${label} · ${p.plate}`, amount: pa });
    });
  };
  RENTAL_WORK_GROUPS.forEach(g => {
    const rows = groupPlates.get(g.id);
    if (rows?.length) pushGroup(g.id, g.label, rows);
  });
  groupPlates.forEach((rows, gid) => {
    if (RENTAL_WORK_GROUPS.some(g => g.id === gid)) return;
    pushGroup(gid, rentalGroupMeta(gid).label, rows);
  });
  const filo = roundMoney(filoRows.reduce((s, p) => s + p.amount, 0));
  if (filo > 0.009) {
    if (filoRows.length >= 2) {
      lines.push({ key: 'filo', label: 'Filo (tek fatura)', amount: filo });
      filoRows.forEach(p => {
        lines.push({ key: `filo:${p.plate}`, label: `Filo · ${p.plate}`, amount: p.amount });
      });
    } else {
      const only = filoRows[0];
      lines.push({ key: 'filo', label: only?.plate ? `Filo · ${only.plate}` : 'Filo', amount: filo });
    }
  }
  rental = roundMoney(rental);
  const total = roundMoney(rental + filo);
  const buckets = rentalGroups + (filo > 0.009 ? 1 : 0);
  if (buckets >= 2 && total > 0.009) {
    lines.push({ key: 'toplam', label: 'Toplam (tek fatura)', amount: total });
  }
  return { rental, filo, total, lines };
}

export type InvoiceGapRow = {
  name: string;
  amount: number;
  note: string;
};

export type InvoiceGapGroup = {
  id: string;
  label: string;
  rows: InvoiceGapRow[];
};

type GapAtom = {
  id: string;
  label: string;
  kind: 'plate' | 'group' | 'filo';
  amount: number;
  open: boolean;
};

function partyDisplayName(names: string[]) {
  return [...names].sort((a, b) => b.length - a.length)[0] || names[0] || '';
}

/** Alkan Nakliyat kendi firmamız; alt yüklenici faturası beklenmez. */
function isOwnCompanyName(name: string) {
  const k = normalizeContractorKey(name);
  return k.includes('alkan') && k.includes('nakliyat');
}

/** Seçili ay: mutabakatı olup faturası tutarla kapanmayanlar. Yakıt fatura beklemez. */
export function missingInvoiceGaps(
  yearMonth: string,
  rentals: any[],
  trips: any[],
  plates: any[],
  plateRentals: any[],
  incomingRows: any[],
  fleetVehicles: any[] = [],
  visitUnits?: Record<string, number>,
  followPlate?: boolean
): { groups: InvoiceGapGroup[]; expecting: boolean } {
  const ym = String(yearMonth || '').slice(0, 7);
  if (!ym) return { groups: [], expecting: false };
  const live = followPlate !== undefined ? followPlate : sourceFollowsPlate(ym);
  const universe = collectUniverse(rentals, trips, plates, plateRentals, (fleetVehicles || []).map((v: any) => String(v?.contractor_name || '')));

  const sourceNames: string[] = [];
  const rowAliases = new Map<string, Set<string>>();
  const rememberAlias = (liveName: string, rowName: string) => {
    if (!live || !liveName || !rowName) return;
    if (normalizeContractorKey(liveName) === normalizeContractorKey(rowName)) return;
    const key = normalizeContractorKey(liveName);
    const set = rowAliases.get(key) || new Set<string>();
    set.add(rowName);
    rowAliases.set(key, set);
  };
  (rentals || []).forEach((r: any) => {
    if (String(r.year_month || '').slice(0, 7) !== ym) return;
    if (issuedPayable(r, fleetVehicles, visitUnits) < 0.009) return;
    const rowName = String(r.contractor_name || '').trim();
    const cardName = liveFiloOwnerName(r.plate, plates, fleetVehicles);
    const n = live ? (cardName || rowName) : rowName;
    if (n && !isOwnCompanyName(n)) {
      sourceNames.push(n);
      rememberAlias(n, rowName);
    }
  });
  (trips || []).forEach((t: any) => {
    if (String(t.year_month || '').slice(0, 7) !== ym) return;
    if ((Number(t.total_amount) || 0) < 0.009) return;
    const rowName = String(t.contractor_name || '').trim();
    const cardName = liveFiloOwnerName(t.plate, plates, fleetVehicles);
    const n = live ? (cardName || rowName) : (rowName || cardName);
    if (n && !isOwnCompanyName(n)) {
      sourceNames.push(n);
      rememberAlias(n, rowName);
    }
  });

  const parties: string[][] = [];
  sourceNames.forEach(name => {
    const hit = parties.find(p => p.some(x => expectedPartyMatch(x, name, universe)));
    if (hit) {
      if (!hit.some(x => normalizeContractorKey(x) === normalizeContractorKey(name))) hit.push(name);
    } else parties.push([name]);
  });

  const invoices = (incomingRows || []).filter((r: any) => String(r.year_month || '').slice(0, 7) === ym);
  const buckets = new Map<string, InvoiceGapRow[]>();

  parties.forEach(names => {
    const invoiceNames = [...names];
    names.forEach(n => {
      const extra = rowAliases.get(normalizeContractorKey(n));
      if (!extra) return;
      extra.forEach(alias => {
        if (!invoiceNames.some(x => normalizeContractorKey(x) === normalizeContractorKey(alias))) invoiceNames.push(alias);
      });
    });
    const exp = expectedHakedisForName(names, ym, rentals, trips, plates, plateRentals, fleetVehicles, visitUnits, live);
    const atoms: GapAtom[] = [];
    const groupAmount = new Map<string, { label: string; amount: number }>();
    (exp.lines || []).forEach(line => {
      if (line.key === 'toplam') return;
      if (line.key === 'filo') {
        groupAmount.set('filo', { label: 'Filo', amount: line.amount });
        return;
      }
      if (line.key.startsWith('filo:')) {
        atoms.push({ id: 'filo', label: 'Filo', kind: 'plate', amount: line.amount, open: true });
        return;
      }
      if (line.key.includes(':')) {
        const gid = line.key.split(':')[0];
        const label = line.label.split('·')[0].trim() || rentalGroupMeta(gid).label;
        atoms.push({ id: gid, label, kind: 'plate', amount: line.amount, open: true });
        return;
      }
      groupAmount.set(line.key, { label: line.label, amount: line.amount });
    });
    groupAmount.forEach((g, gid) => {
      if (atoms.some(a => a.id === gid && a.kind === 'plate')) return;
      atoms.push({ id: gid, label: g.label, kind: 'group', amount: g.amount, open: true });
    });
    if (!atoms.length) return;

    const mine = invoices
      .filter((r: any) => anyPartyMatch(invoiceNames, String(r.contractor_name || ''), universe))
      .map((r: any) => ({ gross: Number(r.gross_amount) || 0, used: false }))
      .filter(r => r.gross > 0.009)
      .sort((a, b) => b.gross - a.gross);

    const arrived = new Map<string, number>();
    const mark = (id: string) => arrived.set(id, (arrived.get(id) || 0) + 1);
    mine.forEach(inv => {
      const open = atoms.filter(a => a.open);
      if (!open.length) return;
      const allSum = roundMoney(open.reduce((s, a) => s + a.amount, 0));
      const ids = [...new Set(open.map(a => a.id))];
      if (ids.length >= 2 && amountsCloseExpected(inv.gross, allSum)) {
        open.forEach(a => { a.open = false; });
        ids.forEach(mark);
        inv.used = true;
        return;
      }
      for (const gid of ids) {
        const inG = open.filter(a => a.id === gid);
        const sum = roundMoney(inG.reduce((s, a) => s + a.amount, 0));
        if (inG.length && amountsCloseExpected(inv.gross, sum)) {
          inG.forEach(a => { a.open = false; });
          mark(gid);
          inv.used = true;
          return;
        }
      }
      const one = open.find(a => amountsCloseExpected(inv.gross, a.amount));
      if (one) {
        one.open = false;
        mark(one.id);
        inv.used = true;
      }
    });

    const unmatched = mine.filter(i => !i.used).length;
    const name = partyDisplayName(names);
    const byId = new Map<string, GapAtom[]>();
    atoms.filter(a => a.open).forEach(a => {
      const list = byId.get(a.id) || [];
      list.push(a);
      byId.set(a.id, list);
    });
    byId.forEach((openAtoms, gid) => {
      const amount = roundMoney(openAtoms.reduce((s, a) => s + a.amount, 0));
      if (amount < 0.009) return;
      const got = arrived.get(gid) || 0;
      const openPlates = openAtoms.filter(a => a.kind === 'plate').length;
      let note = 'fatura yok';
      if (got > 0 && openPlates > 0) note = `${got} fatura geldi, ${openPlates} araç açık`;
      else if (got > 0) note = `${got} fatura geldi, kalan açık`;
      else if (unmatched > 0) note = `${unmatched} fatura geldi, tutar denk değil`;
      const list = buckets.get(gid) || [];
      list.push({ name, amount, note });
      buckets.set(gid, list);
    });
  });

  const order = [...RENTAL_WORK_GROUPS.map(g => g.id), 'filo', ...buckets.keys()];
  const seen = new Set<string>();
  const groups: InvoiceGapGroup[] = [];
  order.forEach(id => {
    if (seen.has(id) || !buckets.has(id)) return;
    seen.add(id);
    const rows = (buckets.get(id) || []).slice().sort((a, b) => a.name.localeCompare(b.name, 'tr'));
    const label = id === 'filo' ? 'Filo' : rentalGroupMeta(id).label;
    groups.push({ id, label, rows });
  });
  return { groups, expecting: parties.length > 0 };
}

export function matchExpectedLines(gross: number, exp: ExpectedHakedis): ExpectedLine[] {
  if (gross < 0.009) return [];
  return (exp.lines || []).filter(l => amountsCloseExpected(gross, l.amount));
}

export function amountMatchesExpected(gross: number, exp: ExpectedHakedis) {
  if (!(exp.lines || []).length) return true;
  if (gross < 0.009) return true;
  return matchExpectedLines(gross, exp).length > 0;
}

export function normalizeInvoiceKey(no: string) {
  return String(no || '')
    .toLocaleLowerCase('tr-TR')
    .replace(/[^a-z0-9]/g, '');
}

export type SendKind = 'E-ARŞİV' | 'E-FATURA';

export function isEFaturaKind(raw: any) {
  return /e[\s-]*fatura/i.test(String(raw || ''));
}

function invoiceNoLooksEFatura(invoiceNo: string) {
  const head = String(invoiceNo || '').split(/\s[-–—]\s/)[0].replace(/\s+/g, '').toUpperCase();
  if (!head) return false;
  if (head.startsWith('GIB')) return false;
  return /[A-Z]{2,}/.test(head);
}

export function rememberedSendKind(
  name: string,
  contractorId: string,
  card: any,
  incomingRows: any[],
  invoices: any[]
): { kind: SendKind; locked: boolean } {
  const who = String(name || '').trim();
  let seenFatura = isEFaturaKind(card?.send_kind);
  if (who) {
    (incomingRows || []).forEach((r: any) => {
      const sameId = contractorId && String(r.contractor_id || '') === String(contractorId);
      const sameName = contractorRecordsMatch(who, String(r.contractor_name || ''));
      if (!sameId && !sameName) return;
      if (isEFaturaKind(r.send_kind)) seenFatura = true;
    });
    (invoices || []).forEach((i: any) => {
      if (i.category !== 'subcontractor_invoice') return;
      const invWho = extractContractorName(String(i.invoice_no || ''));
      if (!contractorRecordsMatch(who, invWho)) return;
      if (invoiceNoLooksEFatura(String(i.invoice_no || ''))) seenFatura = true;
    });
  }
  if (seenFatura) return { kind: 'E-FATURA', locked: true };
  return { kind: 'E-ARŞİV', locked: false };
}
