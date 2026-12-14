import React, { useEffect, useMemo, useState } from 'react';
import { Camera, ChevronDown, Plus, Trash2, X } from 'lucide-react';
import { supabase } from './supabase';
import PortalInput from './PortalInput';
import { contractorKeysLooselyMatch, contractorRecordsMatch, extractContractorName } from './contractorIdentity';
import {
  expectedHakedisForName,
  grossFromNet,
  matchExpectedLines,
  missingInvoiceGaps,
  netFromGross,
  normalizeInvoiceKey,
  rememberedSendKind,
  sourceFollowsPlate,
  tripOwnerCutoffYm
} from './incomingHakedis';
import { formatMoneyAmountTR, formatMoneyTR, roundMoney } from './money';
import { SortTh, sortByColumn, type ColumnSort } from './columnSort';
import { bookDateSortKey } from './listOrder';
import { matchScanCard, scanIncomingFile } from './incomingScan';
import { previousYearMonth } from './disAlim';

const LAST_DATE_KEY = 'tazeyol_incoming_last_date';

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

function prevYearMonth() {
  const d = new Date();
  d.setDate(1);
  d.setMonth(d.getMonth() - 1);
  const m = d.getMonth() + 1;
  return `${d.getFullYear()}-${m < 10 ? '0' + m : m}`;
}

function ymLabel(ym: string) {
  const months = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
  const [y, m] = String(ym || '').split('-').map(Number);
  if (!y || !m) return ym || '';
  return `${months[m - 1]} ${y}`;
}

function monthLastDay(ym: string) {
  const [y, m] = String(ym || '').split('-').map(Number);
  if (!y || !m) return '';
  const last = new Date(y, m, 0).getDate();
  const pad = (n: number) => (n < 10 ? '0' + n : String(n));
  return `${y}-${pad(m)}-${pad(last)}`;
}

/** Fatura tarihi, üstte seçilen mutabakat ayının içinde olmalı. Kasım için en geç 30 Kasım. */
function invoiceMonthFit(issueDate: string, ym: string): 'ok' | 'late' | 'early' | 'missing' {
  const d = String(issueDate || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || !/^\d{4}-\d{2}$/.test(ym)) return 'missing';
  const invYm = d.slice(0, 7);
  if (invYm === ym) return 'ok';
  return invYm > ym ? 'late' : 'early';
}

function invoiceDateFitText(fit: ReturnType<typeof invoiceMonthFit>, issueDate: string, ym: string) {
  const end = monthLastDay(ym);
  const endTr = end ? `${end.slice(8, 10)}.${end.slice(5, 7)}.${end.slice(0, 4)}` : '';
  const got = /^\d{4}-\d{2}-\d{2}$/.test(String(issueDate || '').slice(0, 10))
    ? `${issueDate.slice(8, 10)}.${issueDate.slice(5, 7)}.${issueDate.slice(0, 4)}`
    : '';
  if (fit === 'ok') return `Tarih ${ymLabel(ym)} mutabakatına uygun.`;
  if (fit === 'late') return `Fatura tarihi ${got}. ${ymLabel(ym)} mutabakatı en geç ${endTr} olabilir. Listeye alınmaz.`;
  if (fit === 'early') return `Fatura tarihi ${got}, ${ymLabel(ym)} mutabakat ayında değil. Listeye alınmaz.`;
  return `Fatura tarihi okunamadı. ${ymLabel(ym)} içinde bir tarih olmadan listeye alınmaz.`;
}

function lastDate(): string {
  try {
    const s = sessionStorage.getItem(LAST_DATE_KEY);
    if (s && /^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  } catch {
    /* ignore */
  }
  return todayIso();
}

function rememberDate(d: string) {
  try {
    if (d) sessionStorage.setItem(LAST_DATE_KEY, d);
  } catch {
    /* ignore */
  }
}

type Props = {
  rows: any[];
  subcontractors: any[];
  invoices: any[];
  rentals: any[];
  trips: any[];
  plates: any[];
  plateRentals?: any[];
  fleetVehicles?: any[];
  visitUnits?: Record<string, number>;
  canEdit: boolean;
  cleanNumber: (v: any) => number;
  onReload: () => Promise<void> | void;
};

export default function GelenFaturalarPage({
  rows,
  subcontractors,
  invoices,
  rentals,
  trips,
  plates,
  plateRentals = [],
  fleetVehicles = [],
  visitUnits,
  canEdit,
  cleanNumber,
  onReload
}: Props) {
  const [ym, setYm] = useState(prevYearMonth);
  const [busy, setBusy] = useState(false);
  const [scanBusy, setScanBusy] = useState(false);
  const [scanNote, setScanNote] = useState('');
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<ColumnSort>({ field: 'date', dir: 'desc' });
  const [pickerOpen, setPickerOpen] = useState(false);
  const [openGap, setOpenGap] = useState<string | null>(null);
  const [newCardOpen, setNewCardOpen] = useState(false);
  const [form, setForm] = useState({
    contractorId: '',
    contractorName: '',
    taxNo: '',
    invoiceNo: '',
    issueDate: '',
    netAmount: '',
    sendKind: 'E-ARŞİV',
    cardIban: '',
    cardPhone: ''
  });

  const partyPassive = (name: string) =>
    (subcontractors || []).some((s: any) => s.is_active === false && (
      contractorRecordsMatch(String(name || ''), String(s.name || '')) ||
      contractorRecordsMatch(String(name || ''), String(s.company_name || ''))
    ));

  const cards = useMemo(
    () => [...(subcontractors || [])]
      .filter((s: any) => s.is_active !== false)
      .sort((a, b) =>
        String(a.name || a.company_name || '').localeCompare(String(b.name || b.company_name || ''), 'tr')
      ),
    [subcontractors]
  );

  const pending = useMemo(
    () => (rows || []).filter((r: any) => r.status !== 'posted' && String(r.year_month || '').slice(0, 7) === ym && !partyPassive(r.contractor_name)),
    [rows, ym, subcontractors]
  );
  const posted = useMemo(
    () => (rows || []).filter((r: any) => r.status === 'posted' && String(r.year_month || '').slice(0, 7) === ym),
    [rows, ym]
  );

  const nameOf = (c: any) => String(c?.name || c?.company_name || '').trim();

  const selectedCard = cards.find((c: any) => String(c.id) === form.contractorId) || null;
  const displayName = selectedCard ? nameOf(selectedCard) : form.contractorName.trim();

  const expectedNames = useMemo(() => {
    const n = [displayName, selectedCard?.name, selectedCard?.company_name]
      .map((s: any) => String(s || '').trim())
      .filter(Boolean);
    return [...new Set(n)];
  }, [displayName, selectedCard]);

  const previousInvoicesOpen = useMemo(() => {
    const prev = tripOwnerCutoffYm();
    const report = missingInvoiceGaps(prev, rentals, trips, plates, plateRentals, rows, fleetVehicles, visitUnits, false);
    return report.groups.length > 0;
  }, [rentals, trips, plates, plateRentals, rows, fleetVehicles, visitUnits]);

  const followPlate = sourceFollowsPlate(ym, new Date(), previousInvoicesOpen);

  const expected = useMemo(
    () => expectedHakedisForName(expectedNames, ym, rentals, trips, plates, plateRentals, fleetVehicles, visitUnits, followPlate),
    [expectedNames, ym, rentals, trips, plates, plateRentals, fleetVehicles, visitUnits, followPlate]
  );

  const filoOtherMonths = useMemo(() => {
    if (!expectedNames.length) return [];
    if (expected.lines.some(l => l.key === 'filo' || l.key.startsWith('filo:'))) return [];
    const months = [...new Set((trips || []).map((t: any) => String(t.year_month || '').slice(0, 7)))]
      .filter(m => /^\d{4}-\d{2}$/.test(m) && m !== ym)
      .sort((a, b) => b.localeCompare(a));
    const out: { ym: string; amount: number }[] = [];
    months.forEach(m => {
      const exp = expectedHakedisForName(expectedNames, m, [], trips, plates, plateRentals, fleetVehicles, visitUnits, sourceFollowsPlate(m, new Date(), previousInvoicesOpen));
      const sum = exp.lines.find(l => l.key === 'filo')?.amount || 0;
      if (sum > 0.009) out.push({ ym: m, amount: sum });
    });
    return out.slice(0, 2);
  }, [expected.lines, expectedNames, ym, trips, plates, plateRentals, fleetVehicles, visitUnits, previousInvoicesOpen]);

  const sendMemory = useMemo(
    () => rememberedSendKind(displayName, form.contractorId, selectedCard, rows, invoices),
    [displayName, form.contractorId, selectedCard, rows, invoices]
  );

  useEffect(() => {
    setForm(f => {
      if (sendMemory.locked) {
        if (f.sendKind === 'E-FATURA') return f;
        return { ...f, sendKind: 'E-FATURA' };
      }
      if (f.sendKind === sendMemory.kind) return f;
      return { ...f, sendKind: sendMemory.kind };
    });
  }, [sendMemory.locked, sendMemory.kind, form.contractorId, displayName]);

  const net = cleanNumber(form.netAmount);
  const gross = grossFromNet(net);
  const expectedHits = matchExpectedLines(gross, expected);
  const expectedOk = expectedHits.length > 0;
  const dateFit = invoiceMonthFit(form.issueDate, ym);

  const similarCards = useMemo(() => {
    const n = form.contractorName.trim();
    if (!newCardOpen || n.length < 4) return [];
    return cards.filter((c: any) => contractorKeysLooselyMatch(n, nameOf(c))).slice(0, 5);
  }, [newCardOpen, form.contractorName, cards]);

  const applyScan = (file: File) => {
    if (!canEdit || !file) return;
    setScanBusy(true);
    setScanNote('Dosya okunuyor… ilk seferde dil paketi inebilir.');
    void (async () => {
      try {
        const draft = await scanIncomingFile(file);
        const card = matchScanCard(cards, draft);
        const selected = cards.find((c: any) => String(c.id) === form.contractorId) || null;
        const keep = selected || card;
        const mem = rememberedSendKind(
          keep ? nameOf(keep) : draft.contractorName,
          keep ? String(keep.id) : '',
          keep,
          rows,
          invoices
        );
        const cardTax = String(keep?.tax_no || '').replace(/\D/g, '');
        const scannedTax = String(draft.taxNo || '').replace(/\D/g, '');
        const taxKept = !!(keep && cardTax && scannedTax && scannedTax !== cardTax);
        setForm(f => ({
          ...f,
          contractorId: keep ? String(keep.id) : '',
          contractorName: keep ? nameOf(keep) : (draft.contractorName || f.contractorName),
          taxNo: cardTax || scannedTax || f.taxNo,
          invoiceNo: draft.invoiceNo || f.invoiceNo,
          issueDate: draft.issueDate || '',
          netAmount: draft.netAmount || f.netAmount,
          sendKind: mem.locked ? 'E-FATURA' : (draft.sendKind || mem.kind)
        }));
        if (keep) setNewCardOpen(false);
        else if (draft.contractorName) setNewCardOpen(true);
        const who = keep
          ? [keep.name, keep.company_name].map((s: any) => String(s || '').trim()).filter(Boolean)
          : (draft.contractorName || '');
        const exp = expectedHakedisForName(who, ym, rentals, trips, plates, plateRentals, fleetVehicles, visitUnits, followPlate);
        const scannedGross = grossFromNet(cleanNumber(draft.netAmount));
        const hits = matchExpectedLines(scannedGross, exp);
        let matchNote = '';
        if (who && scannedGross > 0.009 && exp.lines.length) {
          matchNote = hits.length
            ? ` Tutar denk: ${hits.map(h => `${h.label} ${formatMoneyTR(h.amount)}`).join(', ')}.`
            : ` Uyarı: ödenecek ${formatMoneyTR(scannedGross)} beklenenlerin hiçbirine denk değil (${exp.lines.map(l => `${l.label} ${formatMoneyTR(l.amount)}`).join(', ')}).`;
        }
        const dateFit = invoiceMonthFit(draft.issueDate, ym);
        const dateNote = ' ' + invoiceDateFitText(dateFit, draft.issueDate, ym);
        const approved = dateFit === 'ok' && (!exp.lines.length || hits.length > 0);
        const approveNote = approved ? ' Onay: listeye alınabilir.' : '';
        const taxNote = taxKept
          ? ' Dosyada başka vergi no okundu (alıcı veya TCKN). Seçili kartın numarası durdu.'
          : '';
        setScanNote(draft.note + (keep ? ` Kart: ${nameOf(keep)}.` : ' Kart eşleşmedi; listeden seçin veya yeni kart açın.') + taxNote + matchNote + dateNote + approveNote);
      } catch (err: any) {
        setScanNote('Okuma hatası: ' + (err?.message || 'dosyayı tekrar deneyin'));
      } finally {
        setScanBusy(false);
      }
    })();
  };

  const pickCard = (c: any) => {
    setNewCardOpen(false);
    const mem = rememberedSendKind(nameOf(c), String(c.id), c, rows, invoices);
    setForm(f => ({
      ...f,
      contractorId: String(c.id),
      contractorName: nameOf(c),
      taxNo: String(c.tax_no || ''),
      sendKind: mem.kind
    }));
  };

  const applyExpectedLine = (line: { key: string; amount: number }) => {
    const netAmt = netFromGross(line.amount);
    if (netAmt <= 0) return;
    setForm(f => ({ ...f, netAmount: formatMoneyAmountTR(netAmt) }));
  };

  const pickerCards = useMemo(() => {
    const t = form.contractorName.trim().toLocaleLowerCase('tr-TR');
    if (!t || selectedCard) return cards.slice(0, 80);
    return cards.filter((c: any) =>
      `${nameOf(c)} ${c.tax_no || ''}`.toLocaleLowerCase('tr-TR').includes(t)
    ).slice(0, 80);
  }, [cards, form.contractorName, selectedCard]);

  const invoiceSerialKey = (raw: string) => {
    const s = String(raw || '');
    const head = s.split(/\s[-–—]\s/)[0];
    const m = head.match(/[A-Za-z]{2,5}\d{8,}/);
    return normalizeInvoiceKey(m ? m[0] : head);
  };

  const duplicateInvoice = (invoiceNo: string, exceptId?: string) => {
    const key = invoiceSerialKey(invoiceNo);
    if (key.length < 10) return '';
    const who = displayName;
    const sameWho = (other: string) => !who || contractorRecordsMatch(who, other);
    const inDraft = (rows || []).find((r: any) =>
      r.status !== 'posted' &&
      String(r.id) !== String(exceptId || '') &&
      invoiceSerialKey(r.invoice_no) === key &&
      sameWho(String(r.contractor_name || ''))
    );
    if (inDraft) return `Bu fatura no bekleyen listede var (${inDraft.contractor_name}).`;
    const inBooks = (invoices || []).find((i: any) => {
      if (i.category !== 'subcontractor_invoice') return false;
      if (invoiceSerialKey(i.invoice_no) !== key) return false;
      const invWho = extractContractorName(String(i.invoice_no || '')) || String(i.supplier_name || '');
      return sameWho(invWho);
    });
    if (inBooks) {
      const d = String(inBooks.issue_date || '').slice(0, 10);
      return `Hakediş Faturaları’nda bu kişide var: ${inBooks.invoice_no}${d ? ` · ${d}` : ''}.`;
    }
    return '';
  };

  const saveCardIfNeeded = async () => {
    if (form.contractorId && selectedCard) {
      return { id: selectedCard.id, name: nameOf(selectedCard), tax_no: selectedCard.tax_no || form.taxNo };
    }
    const name = form.contractorName.trim();
    if (!name) {
      alert('Alt yüklenici seçin veya yeni kart açın.');
      return null;
    }
    const hit = cards.find((c: any) => contractorRecordsMatch(name, nameOf(c)));
    if (hit) return { id: hit.id, name: nameOf(hit), tax_no: hit.tax_no || form.taxNo };
    if (!newCardOpen) {
      alert('Listede yok. “Yeni kart” ile kaydedin.');
      return null;
    }
    if (similarCards.length && !window.confirm(`${similarCards.map(c => nameOf(c)).join(', ')} kartına benziyor. Yine de yeni kart açılsın mı?`)) {
      return null;
    }
    const payload: any = {
      name,
      tax_no: form.taxNo.trim() || null,
      phone: form.cardPhone.trim() || null,
      iban: (form.cardIban || '').replace(/\s+/g, '').toUpperCase() || null
    };
    const { data, error } = await supabase.from('subcontractors').insert([payload]).select('id, name, tax_no').single();
    if (error) {
      alert('Kart yazılamadı: ' + error.message);
      return null;
    }
    return { id: data.id, name: data.name, tax_no: data.tax_no };
  };

  const saveRow = async () => {
    if (!canEdit) return;
    const invNo = form.invoiceNo.trim();
    if (!invNo) {
      alert('Fatura no yazın.');
      return;
    }
    if (net <= 0) {
      alert('KDV’siz tutar yazın.');
      return;
    }
    const dateFit = invoiceMonthFit(form.issueDate, ym);
    if (dateFit !== 'ok') {
      alert(invoiceDateFitText(dateFit, form.issueDate, ym));
      return;
    }
    const dup = duplicateInvoice(invNo);
    if (dup && !window.confirm(`${dup} Yine de eklensin mi?`)) return;
    setBusy(true);
    try {
      const card = await saveCardIfNeeded();
      if (!card) return;
      const issueDate = form.issueDate || todayIso();
      const payload: any = {
        year_month: ym,
        contractor_id: card.id != null && card.id !== '' ? String(card.id) : null,
        contractor_name: card.name,
        tax_no: card.tax_no || form.taxNo || null,
        invoice_no: invNo,
        issue_date: issueDate,
        net_amount: roundMoney(net),
        gross_amount: gross,
        send_kind: form.sendKind,
        status: 'pending'
      };
      let { error } = await supabase.from('incoming_hakedis').insert([payload]);
      if (error && /uuid|invalid input syntax/i.test(error.message || '')) {
        const retry = await supabase.from('incoming_hakedis').insert([{ ...payload, contractor_id: null }]);
        error = retry.error;
      }
      if (error) {
        if (/incoming_hakedis|schema cache|does not exist/i.test(error.message || '')) {
          alert('Tablo yok. Supabase SQL Editor’da setup_incoming_invoices.sql dosyasını bir kez Run deyin.');
          return;
        }
        throw error;
      }
      if (form.sendKind === 'E-FATURA' && card.id) {
        const up = await supabase.from('subcontractors').update({ send_kind: 'E-FATURA' }).eq('id', card.id);
        if (up.error && /send_kind|schema cache|could not find/i.test(up.error.message || '')) {
          /* kolon yoksa satır yine durur; SQL bir kez Run */
        }
      }
      rememberDate(issueDate);
      setForm(f => ({
        ...f,
        contractorId: String(card.id),
        contractorName: card.name,
        taxNo: String(card.tax_no || ''),
        invoiceNo: '',
        netAmount: '',
        issueDate,
        cardIban: '',
        cardPhone: ''
      }));
      setNewCardOpen(false);
      await onReload();
    } catch (err: any) {
      alert('Kayıt yazılamadı: ' + (err.message || err));
    } finally {
      setBusy(false);
    }
  };

  const removeRow = async (id: string) => {
    if (!canEdit) return;
    if (!window.confirm('Bu bekleyen satır silinsin mi? Hakedişe işlenmemiş.')) return;
    const { error } = await supabase.from('incoming_hakedis').delete().eq('id', id);
    if (error) alert(error.message);
    else await onReload();
  };

  const processMonth = async () => {
    if (!canEdit) return;
    if (!pending.length) {
      alert('Bu ayda işlenecek bekleyen fatura yok.');
      return;
    }
    const prevYm = previousYearMonth(ym);
    const prevOpen = (invoices || []).filter((i: any) => {
      if (i.category !== 'subcontractor_invoice') return false;
      if (String(i.issue_date || '').slice(0, 7) !== prevYm) return false;
      if (String(i.status) === 'paid') return false;
      const t1Open = String(i.term1_status || '') !== 'paid';
      const t2Open = String(i.term2_status || '') !== 'paid';
      return t1Open || t2Open;
    });
    if (prevOpen.length) {
      alert(
        `${ymLabel(prevYm)} henüz kapanmamış.\nAçık hakediş: ${prevOpen.length} fatura.\n\nÖnce o ayın ödemesini bitirin. Bu liste işleme alınmaz.`
      );
      return;
    }
    const sum = pending.reduce((s: number, r: any) => s + Number(r.gross_amount || 0), 0);
    if (!window.confirm(
      `${ymLabel(prevYm)} kapalı.\n\n${ymLabel(ym)} listesini işleme alıyorum:\n${pending.length} fatura · ${formatMoneyTR(sum)}\nHakedişe 1 nci / 2 nci borç yazılır, banka talimatına düşer.\n\nOnaylıyor musunuz? İptal derseniz yazılmaz.`
    )) return;
    setBusy(true);
    try {
      const existing = new Set(
        (invoices || [])
          .filter((i: any) => i.category === 'subcontractor_invoice')
          .map((i: any) => normalizeInvoiceKey(String(i.invoice_no || '')))
      );
      let added = 0;
      let skipped = 0;
      for (const r of pending) {
        const name = String(r.contractor_name || '').trim();
        const invNo = String(r.invoice_no || '').trim();
        const fullTitle = `${invNo} - ${name}`.trim();
        const tot = roundMoney(r.gross_amount);
        if (!invNo || !name || tot <= 0) continue;
        const normKey = normalizeInvoiceKey(fullTitle);
        if (existing.has(normKey) || existing.has(normalizeInvoiceKey(invNo))) {
          skipped++;
          await supabase.from('incoming_hakedis').update({ status: 'posted' }).eq('id', r.id);
          continue;
        }
        const issue = String(r.issue_date || '').slice(0, 10) || `${ym}-01`;
        const y = Number(issue.slice(0, 4));
        const m = Number(issue.slice(5, 7));
        const last = (yy: number, mm: number) => {
          const day = new Date(yy, mm, 0).getDate();
          const p = (n: number) => (n < 10 ? '0' + n : String(n));
          return `${yy}-${p(mm)}-${p(day)}`;
        };
        const n1m = m === 12 ? 1 : m + 1;
        const n1y = m === 12 ? y + 1 : y;
        const n2m = n1m === 12 ? 1 : n1m + 1;
        const n2y = n1m === 12 ? n1y + 1 : n1y;
        const term1 = issue.startsWith('2026-09') ? '2026-10-26' : last(n1y, n1m);
        const term2 = issue.startsWith('2026-09') ? '2026-11-05' : `${n2y}-${n2m < 10 ? '0' + n2m : n2m}-05`;
        const t1 = roundMoney(tot / 2);
        const t2 = roundMoney(tot - t1);
        const { data, error } = await supabase.from('invoices').insert([{
          invoice_no: fullTitle,
          direction: 'incoming',
          category: 'subcontractor_invoice',
          total_amount: tot,
          issue_date: issue,
          due_date: term1,
          term1_due_date: term1,
          term1_amount: t1,
          term1_status: 'unpaid',
          term2_due_date: term2,
          term2_amount: t2,
          term2_status: 'unpaid',
          status: 'unpaid'
        }]).select('id').single();
        if (error) throw error;
        existing.add(normKey);
        await supabase.from('incoming_hakedis').update({
          status: 'posted',
          posted_invoice_id: data?.id || null
        }).eq('id', r.id);
        added++;
      }
      alert(`İşlendi.\n• ${added} fatura hakedişe yazıldı.\n• ${skipped} zaten vardı, atlandı.`);
      await onReload();
    } catch (err: any) {
      alert('İşleme alınamadı: ' + (err.message || err));
    } finally {
      setBusy(false);
    }
  };

  const pendingSum = pending.reduce((s: number, r: any) => s + Number(r.gross_amount || 0), 0);
  const invoiceGapReport = useMemo(
    () => missingInvoiceGaps(ym, rentals, trips, plates, plateRentals, rows, fleetVehicles, visitUnits, followPlate),
    [ym, rentals, trips, plates, plateRentals, rows, fleetVehicles, visitUnits, followPlate]
  );
  const invoiceGaps = useMemo(
    () => invoiceGapReport.groups.map(g => ({
      ...g,
      rows: g.rows.filter(r => !partyPassive(r.name))
    })),
    [invoiceGapReport, subcontractors]
  );

  const pendingView = useMemo(() => {
    const t = q.trim().toLocaleLowerCase('tr-TR');
    const filtered = t
      ? pending.filter((r: any) => `${r.contractor_name} ${r.invoice_no}`.toLocaleLowerCase('tr-TR').includes(t))
      : pending;
    return sortByColumn(filtered, sort, {
      name: r => String(r.contractor_name || ''),
      no: r => String(r.invoice_no || ''),
      date: r => bookDateSortKey(String(r.issue_date || '').slice(0, 10), r.created_at),
      net: r => Number(r.net_amount) || 0,
      gross: r => Number(r.gross_amount) || 0,
      send: r => String(r.send_kind || '')
    });
  }, [pending, q, sort]);

  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 space-y-5">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 pb-4 border-b border-slate-100">
        <div>
          <h3 className="font-bold text-lg text-slate-900">Gelen faturalar</h3>
          <p className="text-xs text-slate-500 mt-0.5">
            PDF / html / fotoğraftan buraya yazın. Kayıt henüz borç değildir. Önceki ay ödemesi bitince “Listeyi işleme al” deyin.
          </p>
        </div>
        <label className="flex items-center gap-2 px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700">
          <span>Ay</span>
          <input
            type="month"
            value={ym}
            onChange={e => setYm(e.target.value)}
            className="bg-transparent outline-none font-bold"
          />
        </label>
      </div>

      {canEdit && (
        <div className="rounded-xl border border-slate-200 p-4 space-y-3 bg-slate-50/60">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-[10px] font-bold uppercase tracking-wide text-slate-400">{ymLabel(ym)} · yeni satır</div>
            <div className="flex items-center gap-2">
              <label className={`cursor-pointer text-xs font-bold px-3 py-1.5 rounded-lg border flex items-center gap-1.5 ${scanBusy ? 'opacity-60 pointer-events-none' : 'bg-white hover:bg-slate-50 border-slate-200'}`}>
                {scanBusy ? 'Okunuyor…' : 'Dosya oku'}
                <input
                  type="file"
                  accept="image/*,.pdf,.html,.htm,application/pdf,text/html"
                  disabled={scanBusy}
                  className="hidden"
                  onChange={e => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (f) applyScan(f);
                  }}
                />
              </label>
              <label className={`cursor-pointer text-xs font-bold px-3 py-1.5 rounded-lg border flex items-center gap-1.5 ${scanBusy ? 'opacity-60 pointer-events-none' : 'bg-white hover:bg-slate-50 border-slate-200'}`}>
                <Camera className="w-4 h-4 text-[#009fe3]" />
                Kamera
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  disabled={scanBusy}
                  className="hidden"
                  onChange={e => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (f) applyScan(f);
                  }}
                />
              </label>
            </div>
          </div>
          {scanNote ? <p className="text-[11px] text-slate-600 bg-white border border-slate-200 rounded-lg px-3 py-2">{scanNote}</p> : null}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <label className="font-semibold sm:col-span-2 lg:col-span-4 relative">
              Alt yüklenici
              <div className="mt-1 flex gap-1">
                <input
                  value={form.contractorName}
                  onFocus={e => {
                    e.target.select();
                    setPickerOpen(true);
                  }}
                  onChange={e => {
                    const v = e.target.value;
                    const hit = cards.find((c: any) => nameOf(c) === v);
                    setPickerOpen(true);
                    setForm(f => ({
                      ...f,
                      contractorName: v,
                      contractorId: hit ? String(hit.id) : '',
                      taxNo: hit ? String(hit.tax_no || '') : ''
                    }));
                  }}
                  onBlur={() => setTimeout(() => setPickerOpen(false), 180)}
                  className="w-full px-2 py-1.5 border rounded-lg bg-white"
                  placeholder="Yazın veya listeden seçin"
                  autoComplete="off"
                />
                {form.contractorName ? (
                  <button
                    type="button"
                    title="Seçimi temizle"
                    onMouseDown={e => e.preventDefault()}
                    onClick={() => {
                      setPickerOpen(true);
                      setForm(f => ({ ...f, contractorId: '', contractorName: '', taxNo: '' }));
                    }}
                    className="px-2 rounded-lg border bg-white text-slate-500 hover:text-slate-800"
                  >
                    <X className="w-4 h-4" />
                  </button>
                ) : null}
              </div>
              {pickerOpen && (
                <div className="absolute z-20 left-0 right-0 top-full mt-1 max-h-52 overflow-auto rounded-lg border border-slate-200 bg-white shadow-lg">
                  {pickerCards.length === 0 ? (
                    <div className="px-3 py-2 text-[11px] text-slate-400">Eşleşen kart yok. Yeni kart açın.</div>
                  ) : pickerCards.map((c: any) => (
                    <button
                      key={c.id}
                      type="button"
                      onMouseDown={e => e.preventDefault()}
                      onClick={() => {
                        pickCard(c);
                        setPickerOpen(false);
                      }}
                      className={`w-full text-left px-3 py-1.5 hover:bg-blue-50 ${String(c.id) === form.contractorId ? 'bg-blue-50 font-bold' : ''}`}
                    >
                      {nameOf(c)}
                      {rememberedSendKind(nameOf(c), String(c.id), c, rows, invoices).locked ? (
                        <span className="ml-2 text-[10px] font-bold text-emerald-700">e-fatura</span>
                      ) : (
                        <span className="ml-2 text-[10px] text-slate-400">e-arşiv</span>
                      )}
                      {c.tax_no ? <span className="ml-2 text-[10px] text-slate-400 font-mono font-normal">{c.tax_no}</span> : null}
                    </button>
                  ))}
                </div>
              )}
            </label>
          </div>

          {displayName ? (
            <div className={`text-[11px] rounded-lg px-3 py-2 ${
              expected.lines.length
                ? (net > 0 ? (expectedOk ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-900') : 'bg-sky-50 text-sky-950')
                : 'bg-white text-slate-500 border border-slate-200'
            }`}>
              {expected.lines.length ? (
                <div className="space-y-1">
                  <div className="font-bold">Beklenen {ymLabel(ym)} — ayrı fatura veya hepsi tek faturada. Satıra basınca tutar yazılır.</div>
                  {expected.lines.some(l => l.key === 'filo' || l.key.startsWith('filo:')) ? (
                    <div>Filoda bu ay girilen toplam. Yakıt ayrıdır. Faturanın ödenecek tutarı bu rakama bakılır.</div>
                  ) : null}
                  {expected.lines.map(l => {
                    const hit = expectedHits.some(h => h.key === l.key);
                    return (
                      <button
                        key={l.key}
                        type="button"
                        onClick={() => applyExpectedLine(l)}
                        className={`w-full text-left rounded-md px-2 py-1 hover:bg-white/70 ${hit ? 'font-bold' : ''}`}
                      >
                        {l.label}: {formatMoneyTR(l.amount)}
                        {hit ? ' — bu faturaya denk' : ''}
                      </button>
                    );
                  })}
                  {net > 0 && expectedOk ? (
                    <div>
                      {expectedHits.some(h => h.key === 'toplam')
                        ? 'Fatura tüm işlerin toplamına denk (tek fatura).'
                        : `Fatura ${expectedHits.map(h => h.label).join(', ')} tutarına denk.`}
                    </div>
                  ) : null}
                  {net > 0 && !expectedOk ? (
                    <div>Uyarı: ödenecek {formatMoneyTR(gross)} bunlardan hiçbirine denk değil. Yine de kaydedebilirsiniz.</div>
                  ) : null}
                </div>
              ) : (
                <>
                  Bu ay bu kişi için kiralık mutabakatı veya filo toplamı yok. Tutarı faturadan yazın.
                  {filoOtherMonths.length > 0 && (
                    <span className="block mt-1 text-amber-800">
                      Filo toplamı başka ayda: {filoOtherMonths.map(m => `${ymLabel(m.ym)} ${formatMoneyTR(m.amount)}`).join(' · ')}.
                      Kontrol, üstte seçili aya bakar.
                    </span>
                  )}
                </>
              )}
            </div>
          ) : null}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <label className="font-semibold">
              Fatura no
              <PortalInput
                value={form.invoiceNo}
                onChange={e => setForm(f => ({ ...f, invoiceNo: e.target.value }))}
                className="mt-1 w-full px-2 py-1.5 border rounded-lg font-mono bg-white"
                placeholder="GIB2026…"
              />
            </label>
            <label className="font-semibold">
              Tarih
              <input
                type="date"
                value={form.issueDate}
                onChange={e => setForm(f => ({ ...f, issueDate: e.target.value }))}
                className={`mt-1 w-full px-2 py-1.5 border rounded-lg bg-white ${dateFit === 'ok' ? 'border-emerald-400' : 'border-rose-400'}`}
              />
              {(form.issueDate || form.invoiceNo.trim() || net > 0) && (
                <span className={`mt-1 block text-[10px] font-normal ${dateFit === 'ok' ? 'text-emerald-700' : 'text-rose-700'}`}>
                  {invoiceDateFitText(dateFit, form.issueDate, ym)}
                </span>
              )}
            </label>
            <label className="font-semibold">
              KDV’siz tutar
              <PortalInput
                value={form.netAmount}
                onChange={e => setForm(f => ({ ...f, netAmount: e.target.value }))}
                className="mt-1 w-full px-2 py-1.5 border rounded-lg font-bold bg-white"
                inputMode="decimal"
                placeholder="0,00"
              />
            </label>
            <label className="font-semibold">
              Ödenecek (KDV’li)
              <div className="mt-1 w-full px-2 py-1.5 border rounded-lg bg-slate-100 font-black tabular-nums">
                {net > 0 ? formatMoneyTR(gross) : '—'}
              </div>
            </label>
            <div className="font-semibold">
              Gönderim
              <div className="mt-1 grid grid-cols-2 gap-1">
                <button
                  type="button"
                  disabled={sendMemory.locked}
                  title={sendMemory.locked ? 'Bu kişi e-fatura; e-arşive dönülmez' : 'E-arşiv'}
                  onClick={() => { if (!sendMemory.locked) setForm(f => ({ ...f, sendKind: 'E-ARŞİV' })); }}
                  className={`px-2 py-1.5 rounded-lg border text-[11px] font-bold ${form.sendKind === 'E-ARŞİV' && !sendMemory.locked ? 'bg-slate-800 text-white border-slate-800' : 'bg-white text-slate-600'} ${sendMemory.locked ? 'opacity-40 cursor-not-allowed' : ''}`}
                >
                  E-arşiv
                </button>
                <button
                  type="button"
                  onClick={() => setForm(f => ({ ...f, sendKind: 'E-FATURA' }))}
                  className={`px-2 py-1.5 rounded-lg border text-[11px] font-bold ${form.sendKind === 'E-FATURA' ? 'bg-emerald-700 text-white border-emerald-700' : 'bg-white text-slate-600'}`}
                >
                  E-fatura
                </button>
              </div>
              <p className="text-[10px] text-slate-400 mt-1 font-normal">
                {sendMemory.locked
                  ? 'Geçmişi e-fatura. E-arşive çevrilemez.'
                  : 'E-arşiv varsayılan. E-faturaya geçince bir daha e-arşiv olmaz.'}
              </p>
            </div>
            <label className="font-semibold">
              Vergi no
              <PortalInput
                value={form.taxNo}
                onChange={e => setForm(f => ({ ...f, taxNo: e.target.value }))}
                className="mt-1 w-full px-2 py-1.5 border rounded-lg font-mono bg-white"
                disabled={!!selectedCard}
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setNewCardOpen(o => !o)}
              className="text-xs font-semibold text-[#009fe3]"
            >
              {newCardOpen ? 'Kart formunu kapat' : 'Listede yok · yeni kart'}
            </button>
            <div className="flex-1" />
            <button
              type="button"
              disabled={busy || ((form.issueDate || form.invoiceNo.trim() || net > 0) && dateFit !== 'ok')}
              onClick={saveRow}
              className="px-4 py-2 rounded-xl bg-[#009fe3] hover:bg-[#0087c2] text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-60"
            >
              <Plus className="w-4 h-4" /> Listeye ekle
            </button>
          </div>

          {newCardOpen && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs bg-white border border-dashed border-slate-300 rounded-xl p-3">
              <label className="font-semibold">Unvan
                <PortalInput value={form.contractorName} onChange={e => setForm(f => ({ ...f, contractorName: e.target.value, contractorId: '' }))} className="mt-1 w-full px-2 py-1.5 border rounded-lg" />
              </label>
              <label className="font-semibold">Vergi no
                <PortalInput value={form.taxNo} onChange={e => setForm(f => ({ ...f, taxNo: e.target.value }))} className="mt-1 w-full px-2 py-1.5 border rounded-lg font-mono" />
              </label>
              <label className="font-semibold">IBAN (isteğe bağlı)
                <PortalInput value={form.cardIban} onChange={e => setForm(f => ({ ...f, cardIban: e.target.value }))} className="mt-1 w-full px-2 py-1.5 border rounded-lg font-mono" />
              </label>
              {similarCards.length > 0 && (
                <div className="sm:col-span-3 text-[11px] text-amber-800 bg-amber-50 rounded-lg px-2 py-1.5">
                  Benzer kart: {similarCards.map((c: any) => (
                    <button key={c.id} type="button" className="underline font-semibold mr-2" onClick={() => pickCard(c)}>{nameOf(c)}</button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
        {([
          { id: 'filo', label: 'Filo' },
          { id: 'magazalar', label: 'Mağazalar' },
          { id: 'dogu_marmara_yemek', label: 'Doğu' },
          { id: 'bati_marmara_yemek', label: 'Batı' }
        ] as const).map(box => {
          const rowsOf = invoiceGaps.find(g => g.id === box.id)?.rows || [];
          const open = openGap === box.id;
          return (
            <button
              key={box.id}
              type="button"
              onClick={() => setOpenGap(open ? null : box.id)}
              className={`text-left rounded-xl border px-3 py-2 ${open ? 'border-amber-400 bg-amber-50' : 'border-slate-200 bg-white hover:bg-slate-50'}`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-800">{box.label}</span>
                <ChevronDown className={`w-4 h-4 text-slate-400 transition ${open ? 'rotate-180' : ''}`} />
              </div>
              <div className="mt-1 text-[11px] text-slate-500">Eksik fatura</div>
              <div className={`text-lg font-black tabular-nums ${rowsOf.length ? 'text-amber-700' : 'text-emerald-700'}`}>{rowsOf.length}</div>
            </button>
          );
        })}
      </div>
      {openGap && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/80 px-3 py-2 space-y-1">
          {(invoiceGaps.find(g => g.id === openGap)?.rows || []).length === 0 ? (
            <p className="text-xs text-emerald-800">Bu grupta eksik fatura yok.</p>
          ) : (invoiceGaps.find(g => g.id === openGap)?.rows || []).map(r => (
            <div key={`${openGap}-${r.name}`} className="flex flex-wrap items-baseline gap-x-2 text-xs text-slate-800">
              <span className="font-semibold">{r.name}</span>
              <span className="tabular-nums text-slate-600">{formatMoneyTR(r.amount)}</span>
              <span className="text-amber-900">{r.note}</span>
            </div>
          ))}
        </div>
      )}

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="text-sm font-semibold text-slate-800">
          Bekleyen · {pending.length} fatura · {formatMoneyTR(pendingSum)}
        </div>
        {canEdit && (
          <button
            type="button"
            disabled={busy || !pending.length}
            onClick={processMonth}
            className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold disabled:opacity-50"
          >
            Listeyi işleme al
          </button>
        )}
      </div>

      <div className="relative w-full sm:w-72">
        <PortalInput
          commit="live"
          value={q}
          onChange={e => setQ(e.target.value)}
          placeholder="Ada göre süz"
          className="w-full text-xs px-3 py-2 border border-slate-200 rounded-lg"
        />
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 text-slate-500 font-bold uppercase">
            <tr>
              <SortTh label="Unvan" field="name" sort={sort} onSort={setSort} />
              <SortTh label="Fatura no" field="no" sort={sort} onSort={setSort} />
              <SortTh label="Tarih" field="date" sort={sort} onSort={setSort} firstDir="desc" />
              <SortTh label="KDV’siz" field="net" sort={sort} onSort={setSort} align="right" firstDir="desc" />
              <SortTh label="Ödenecek" field="gross" sort={sort} onSort={setSort} align="right" firstDir="desc" />
              <SortTh label="Gönderim" field="send" sort={sort} onSort={setSort} />
              {canEdit ? <th className="py-2 px-3" /> : null}
            </tr>
          </thead>
          <tbody className="divide-y">
            {pendingView.map((r: any) => (
              <tr key={r.id} className="hover:bg-slate-50">
                <td className="py-2 px-3 font-semibold">{r.contractor_name}</td>
                <td className="py-2 px-3 font-mono">{r.invoice_no}</td>
                <td className="py-2 px-3">{String(r.issue_date || '').slice(0, 10)}</td>
                <td className="py-2 px-3 text-right tabular-nums">{formatMoneyTR(r.net_amount)}</td>
                <td className="py-2 px-3 text-right tabular-nums font-bold">{formatMoneyTR(r.gross_amount)}</td>
                <td className="py-2 px-3">{r.send_kind}</td>
                {canEdit ? (
                  <td className="py-2 px-3 text-right">
                    <button type="button" onClick={() => removeRow(r.id)} className="text-rose-600" title="Sil">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </td>
                ) : null}
              </tr>
            ))}
            {pending.length === 0 && (
              <tr><td colSpan={7} className="py-8 text-center text-slate-400">Bu ayda bekleyen fatura yok.</td></tr>
            )}
          </tbody>
        </table>
      </div>

      {posted.length > 0 && (
        <p className="text-[11px] text-slate-400">Bu ay işlenmiş: {posted.length} fatura. Hakediş Faturaları ve banka listesinde görünür.</p>
      )}
    </div>
  );
}
