import {
  contractorNameTokens,
  contractorRecordsMatch,
  extractContractorName,
  givenNamesMatch,
  normalizeContractorKey,
  tokenEqualsOrPrefix
} from './contractorIdentity';
import { rentalGroupMeta, rentalPlateKey, rentalRowGroup, rentalSettlementTotals, RENTAL_WORK_GROUPS } from './rentalMath';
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

  if (looksLikePerson(a) && looksLikePerson(b)) return personNamesSame(a, b);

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
  return false;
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

export function expectedHakedisForName(
  name: string | string[],
  yearMonth: string,
  rentals: any[],
  trips: any[],
  plates: any[],
  plateRentals: any[] = []
): ExpectedHakedis {
  const whos = namesOf(name);
  const ym = String(yearMonth || '').slice(0, 7);
  if (!whos.length || !ym) return emptyExpected();
  const universe = collectUniverse(rentals, trips, plates, plateRentals, whos);

  const ownedPlates = new Set<string>();
  (plateRentals || []).forEach((p: any) => {
    if (!anyPartyMatch(whos, String(p.contractor_name || ''), universe)) return;
    const key = rentalPlateKey(p.plate);
    if (key) ownedPlates.add(key);
  });

  type PlateAmt = { plate: string; amount: number };
  const groupPlates = new Map<string, PlateAmt[]>();
  (rentals || []).forEach((r: any) => {
    if (String(r.year_month || '').slice(0, 7) !== ym) return;
    const payable = rentalSettlementTotals(r).payable || 0;
    if (payable < 0.009) return;
    const plateKey = rentalPlateKey(r.plate);
    const byName = anyPartyMatch(whos, String(r.contractor_name || ''), universe);
    const byPlate = plateKey ? ownedPlates.has(plateKey) : false;
    if (!byName && !byPlate) return;
    const gid = String(rentalRowGroup(r) || 'magazalar');
    const list = groupPlates.get(gid) || [];
    list.push({ plate: String(r.plate || plateKey || '').trim() || 'plaka yok', amount: payable });
    groupPlates.set(gid, list);
  });

  const plateToWho = new Map<string, string>();
  (plates || []).forEach((p: any) => {
    const key = rentalPlateKey(p.plate);
    if (key) plateToWho.set(key, String(p.contractor_name || ''));
  });

  let filo = 0;
  (trips || []).forEach((t: any) => {
    if (String(t.year_month || '').slice(0, 7) !== ym) return;
    const c = String(t.contractor_name || plateToWho.get(rentalPlateKey(t.plate)) || '');
    const plateKey = rentalPlateKey(t.plate);
    if (!anyPartyMatch(whos, c, universe) && !(plateKey && ownedPlates.has(plateKey))) return;
    filo += Number(t.total_amount) || 0;
  });

  const lines: ExpectedLine[] = [];
  let rental = 0;
  let rentalGroups = 0;
  const pushGroup = (gid: string, label: string, rows: PlateAmt[]) => {
    const amt = roundMoney(rows.reduce((s, p) => s + p.amount, 0));
    if (amt < 0.009) return;
    rental += amt;
    rentalGroups += 1;
    lines.push({ key: gid, label, amount: amt });
    if (rows.length >= 2) {
      rows.forEach((p, ix) => {
        const pa = roundMoney(p.amount);
        if (pa < 0.009) return;
        lines.push({ key: `${gid}:${p.plate || ix}`, label: `${label} · ${p.plate}`, amount: pa });
      });
    }
  };
  RENTAL_WORK_GROUPS.forEach(g => {
    const rows = groupPlates.get(g.id);
    if (rows?.length) pushGroup(g.id, g.label, rows);
  });
  groupPlates.forEach((rows, gid) => {
    if (RENTAL_WORK_GROUPS.some(g => g.id === gid)) return;
    pushGroup(gid, rentalGroupMeta(gid).label, rows);
  });
  filo = roundMoney(filo);
  if (filo > 0.009) lines.push({ key: 'filo', label: 'Filo', amount: filo });
  rental = roundMoney(rental);
  const total = roundMoney(rental + filo);
  const buckets = rentalGroups + (filo > 0.009 ? 1 : 0);
  if (buckets >= 2 && total > 0.009) {
    lines.push({ key: 'toplam', label: 'Toplam (tek fatura)', amount: total });
  }
  return { rental, filo, total, lines };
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
