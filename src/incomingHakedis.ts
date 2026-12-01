import { contractorRecordsMatch, extractContractorName } from './contractorIdentity';
import { rentalPlateKey, rentalSettlementTotals } from './rentalMath';
import { roundMoney } from './money';

export const KDV_GROSS_FACTOR = 1.16;

export function grossFromNet(net: number) {
  return roundMoney((Number(net) || 0) * KDV_GROSS_FACTOR);
}

export type ExpectedHakedis = { rental: number; filo: number; total: number };

export function expectedHakedisForName(
  name: string,
  yearMonth: string,
  rentals: any[],
  trips: any[],
  plates: any[]
): ExpectedHakedis {
  const who = String(name || '').trim();
  const ym = String(yearMonth || '').slice(0, 7);
  if (!who || !ym) return { rental: 0, filo: 0, total: 0 };

  let rental = 0;
  (rentals || []).forEach((r: any) => {
    if (String(r.year_month || '').slice(0, 7) !== ym) return;
    if (String(r.status || '') !== 'approved') return;
    if (!contractorRecordsMatch(who, String(r.contractor_name || ''))) return;
    rental += rentalSettlementTotals(r).payable || 0;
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
    if (!contractorRecordsMatch(who, c)) return;
    filo += Number(t.total_amount) || 0;
  });

  rental = roundMoney(rental);
  filo = roundMoney(filo);
  return { rental, filo, total: roundMoney(rental + filo) };
}

export function amountMatchesExpected(gross: number, exp: ExpectedHakedis) {
  if (exp.total < 0.009) return true;
  const close = (a: number, b: number) => {
    if (b < 0.009) return false;
    return Math.abs(a - b) <= Math.max(1, b * 0.01);
  };
  return close(gross, exp.total) || close(gross, exp.rental) || close(gross, exp.filo);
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
