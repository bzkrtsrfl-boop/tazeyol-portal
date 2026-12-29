import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Calendar, FileSpreadsheet, FileText, Lock, Unlock } from 'lucide-react';
import { jsPDF } from 'jspdf';
import html2canvas from 'html2canvas';
import { formatMoneyAmountTR, moneyInputValue, roundMoney } from './money';
import { yearMonthTrLabel } from './disAlim';
import { writeExcelAoa, excelKeepNumber } from './excelOut';
import { SortTh, sortByColumn, type ColumnSort } from './columnSort';
import { rentalPlateKey } from './rentalMath';
import {
  addFixedCost,
  addRentPeriod,
  addSpecialPlate,
  buildSpecialPlateDraft,
  expenseMonthAfter,
  findSpecialPlateReport,
  fixedCostsForPlate,
  freezeSpecialPlateReport,
  invoiceLockConflict,
  invoicesForReportMasraf,
  leftoverInvoiceIdsForReport,
  loadSpecialPlateSettings,
  lockedUsedInvoiceIds,
  previousYearMonth,
  masrafCategoryLabel,
  monthOverrideKey,
  rentalSnapForPlateMonth,
  removeFixedCost,
  removeRentPeriod,
  rentPeriodForMonth,
  reportsForPlate,
  saveSpecialPlateSettings,
  setMonthOverride,
  SPECIAL_PLATE_REPORTS_MISSING,
  specialPlatePdfFileName,
  specialPlatePdfMarkup,
  type SpecialPlateDraft,
  type SpecialPlateFrozenReport,
  type SpecialPlateReportRow,
  type SpecialPlateSavedLine,
  type SpecialPlateSettings
} from './specialPlateReport';
import PortalInput from './PortalInput';

type DriverCost = { name: string; base: number; bonus: number; sgk: number };

type Props = {
  rentalSettlements: any[];
  invoices: any[];
  vehicles: any[];
  fleetVehicles: any[];
  employees: any[];
  canEdit: boolean;
  defaultSgk: number;
  cleanNumber: (v: any) => number;
  formatDateTR: (d: any) => string;
  namesMatch: (a: string, b: string) => boolean;
  driverPayForMonth: (emp: any, ym: string) => { base: number; bonus: number };
  employmentFactor: (hire: any, ym: string) => number;
  savedReports: SpecialPlateReportRow[];
  reportsTableMissing: boolean;
  reportsReady: boolean;
  onLockReport: (payload: {
    plate: string;
    yearMonth: string;
    kalan: number;
    report: SpecialPlateFrozenReport;
  }) => Promise<void>;
  onUnlockReport: (id: string) => Promise<void>;
};

function money(n: number) {
  return formatMoneyAmountTR(n);
}

function currentYm() {
  const d = new Date();
  const m = d.getMonth() + 1;
  return `${d.getFullYear()}-${m < 10 ? '0' + m : m}`;
}

async function htmlNodeToPdfBlob(html: string) {
  const wrap = document.createElement('div');
  wrap.style.cssText = 'position:fixed;left:-14000px;top:0;z-index:-1;';
  wrap.innerHTML = html;
  document.body.appendChild(wrap);
  const node = wrap.firstElementChild as HTMLElement;
  await Promise.all(Array.from(wrap.querySelectorAll('img')).map((img) => (img as HTMLImageElement).decode().catch(() => null)));
  const canvas = await html2canvas(node, { scale: 2, backgroundColor: '#ffffff', useCORS: true, windowWidth: node.scrollWidth, windowHeight: node.scrollHeight });
  wrap.remove();
  const pageW = 210;
  const pageH = 297;
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
  let imgW = pageW;
  let imgH = (canvas.height * pageW) / canvas.width;
  let x = 0;
  let y = 0;
  if (imgH > pageH) {
    imgW = (pageW * pageH) / imgH;
    imgH = pageH;
    x = (pageW - imgW) / 2;
  }
  const img = canvas.toDataURL('image/jpeg', 0.92);
  doc.addImage(img, 'JPEG', x, y, imgW, imgH);
  return doc.output('blob');
}

function downloadBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function findVehicle(vehicles: any[], fleet: any[], plate: string) {
  const key = rentalPlateKey(plate);
  const a = (vehicles || []).find((v: any) => rentalPlateKey(v.plate_number || v.plate) === key);
  if (a) return a;
  return (fleet || []).find((v: any) => rentalPlateKey(v.plate) === key) || null;
}

export default function SpecialPlateReportPage({
  rentalSettlements,
  invoices,
  vehicles,
  fleetVehicles,
  employees,
  canEdit,
  defaultSgk,
  cleanNumber,
  formatDateTR,
  namesMatch,
  driverPayForMonth,
  employmentFactor,
  savedReports,
  reportsTableMissing,
  reportsReady,
  onLockReport,
  onUnlockReport
}: Props) {
  const [settings, setSettings] = useState<SpecialPlateSettings>(() => loadSpecialPlateSettings());
  const [ym, setYm] = useState(currentYm);
  const [plate, setPlate] = useState(settings.plates[0] || '34 DAD 739');
  const [rentText, setRentText] = useState('');
  const [fuelUnitText, setFuelUnitText] = useState('');
  const [fuelRateText, setFuelRateText] = useState('');
  const [mazotText, setMazotText] = useState('');
  const [hgsText, setHgsText] = useState('');
  const [filoText, setFiloText] = useState('');
  const [visitText, setVisitText] = useState('');
  const [maasText, setMaasText] = useState('');
  const [primText, setPrimText] = useState('');
  const [sskText, setSskText] = useState('');
  const [lineAmt, setLineAmt] = useState<Record<string, string>>({});
  const [dropped, setDropped] = useState<string[]>([]);
  const [shown, setShown] = useState<SpecialPlateDraft | null>(null);
  const [shownLines, setShownLines] = useState<SpecialPlateSavedLine[]>([]);
  const [masrafSort, setMasrafSort] = useState<ColumnSort>({ field: 'date', dir: 'desc' });
  const [pdfBusy, setPdfBusy] = useState(false);
  const [lockBusy, setLockBusy] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const overrideRef = useRef<any>(null);
  const [newPlate, setNewPlate] = useState('');
  const [periodFrom, setPeriodFrom] = useState('');
  const [periodTo, setPeriodTo] = useState('');
  const [periodAmt, setPeriodAmt] = useState('');
  const [fixedLabel, setFixedLabel] = useState('');
  const [fixedAmt, setFixedAmt] = useState('');

  const persist = (next: SpecialPlateSettings) => {
    setSettings(next);
    saveSpecialPlateSettings(next);
  };

  const snap = useMemo(
    () => rentalSnapForPlateMonth(rentalSettlements, plate, ym),
    [rentalSettlements, plate, ym]
  );
  const period = useMemo(() => rentPeriodForMonth(settings, plate, ym), [settings, plate, ym]);
  const fixed = useMemo(() => fixedCostsForPlate(settings, plate), [settings, plate]);
  const expenseYm = expenseMonthAfter(ym);
  const savedRow = useMemo(
    () => findSpecialPlateReport(savedReports, plate, ym),
    [savedReports, plate, ym]
  );
  const viewingLocked = !!(historyOpen && savedRow?.locked);
  const usedInvoiceIds = useMemo(
    () => lockedUsedInvoiceIds(savedReports, { plate, yearMonth: ym }),
    [savedReports, plate, ym]
  );
  const previousLocked = useMemo(
    () => !!findSpecialPlateReport(savedReports, plate, previousYearMonth(ym))?.locked,
    [savedReports, plate, ym]
  );
  const liveExpenses = useMemo(
    () => invoicesForReportMasraf(
      invoices,
      plate,
      ym,
      cleanNumber,
      [...(vehicles || []), ...(fleetVehicles || [])],
      usedInvoiceIds,
      previousLocked
    ),
    [invoices, plate, ym, cleanNumber, vehicles, fleetVehicles, usedInvoiceIds, previousLocked]
  );
  const expenses = viewingLocked && savedRow
    ? (savedRow.report.expenseLines || [])
    : liveExpenses;
  const plateReports = useMemo(() => reportsForPlate(savedReports, plate), [savedReports, plate]);
  const leftoverIds = useMemo(
    () => new Set(leftoverInvoiceIdsForReport(invoices, plate, ym, usedInvoiceIds, previousLocked)),
    [invoices, plate, ym, usedInvoiceIds, previousLocked]
  );

  const driverCost: DriverCost = useMemo(() => {
    const veh = findVehicle(vehicles, fleetVehicles, plate);
    const driverName = String(veh?.driver_name || '');
    const emp = driverName
      ? (employees || []).find((e: any) => namesMatch(e.full_name, driverName))
      : null;
    if (!emp) return { name: driverName, base: 0, bonus: 0, sgk: 0 };
    const pay = driverPayForMonth(emp, ym);
    const factor = employmentFactor(emp.hire_date, ym);
    const fullSgk =
      emp.employer_sgk === null || emp.employer_sgk === undefined || emp.employer_sgk === ''
        ? defaultSgk
        : cleanNumber(emp.employer_sgk);
    return {
      name: String(emp.full_name || driverName),
      base: pay.base,
      bonus: pay.bonus,
      sgk: roundMoney(fullSgk * (Number(factor) || 0))
    };
  }, [vehicles, fleetVehicles, employees, plate, ym, namesMatch, driverPayForMonth, employmentFactor, defaultSgk, cleanNumber]);

  useEffect(() => {
    const row = findSpecialPlateReport(savedReports, plate, ym);
    if (row?.locked) {
      setHistoryOpen(true);
      setShown(row.report.draft);
      setShownLines(row.report.lines || []);
      const ov = row.report.override || {};
      const d = row.report.draft;
      setRentText(moneyInputValue(ov.rent != null ? ov.rent : d.rent));
      setFuelUnitText(moneyInputValue(ov.fuelUnit != null ? ov.fuelUnit : d.fuelUnit));
      setFuelRateText((ov.fuelRate != null ? ov.fuelRate : d.fuelRate) === 0 ? '' : String(ov.fuelRate != null ? ov.fuelRate : d.fuelRate));
      setMazotText(moneyInputValue(ov.mazot != null ? ov.mazot : d.mazot));
      setHgsText(moneyInputValue(ov.hgs != null ? ov.hgs : d.hgs));
      setFiloText(moneyInputValue(ov.extraWork != null ? ov.extraWork : d.filoKira));
      setVisitText(moneyInputValue(ov.visit != null ? ov.visit : d.visit));
      setMaasText(moneyInputValue(ov.maas != null ? ov.maas : d.maas));
      setPrimText(moneyInputValue(ov.bonus != null ? ov.bonus : d.prim));
      setSskText(moneyInputValue(ov.ssk != null ? ov.ssk : d.ssk));
      setDropped(ov.droppedExpenseIds || []);
      return;
    }
    setHistoryOpen(false);
    const stored = loadSpecialPlateSettings();
    const ov = (row?.report.override && Object.keys(row.report.override).length)
      ? row.report.override
      : (stored.monthOverrides[monthOverrideKey(plate, ym)] || {});
    const periodRow = rentPeriodForMonth(stored, plate, ym);
    const rent = ov.rent != null ? ov.rent : (periodRow?.amount ?? snap.rentSystem);
    const unit = ov.fuelUnit != null ? ov.fuelUnit : snap.fuelUnit;
    const rate = ov.fuelRate != null ? ov.fuelRate : snap.fuelRate;
    setRentText(moneyInputValue(rent));
    setFuelUnitText(moneyInputValue(unit));
    setFuelRateText(rate === 0 ? '' : String(rate));
    setMazotText(moneyInputValue(ov.mazot != null ? ov.mazot : snap.fuelCharge));
    setHgsText(moneyInputValue(ov.hgs != null ? ov.hgs : snap.hgs));
    setFiloText(moneyInputValue(ov.extraWork != null ? ov.extraWork : snap.extraWork));
    setVisitText(moneyInputValue(ov.visit != null ? ov.visit : snap.visit));
    setMaasText(moneyInputValue(ov.maas != null ? ov.maas : driverCost.base));
    setPrimText(moneyInputValue(ov.bonus != null ? ov.bonus : driverCost.bonus));
    setSskText(moneyInputValue(ov.ssk != null ? ov.ssk : driverCost.sgk));
    setDropped(ov.droppedExpenseIds || []);
    if (row && !row.locked) {
      setShown(row.report.draft);
      setShownLines(row.report.lines || []);
    } else {
      setShown(null);
      setShownLines([]);
    }
  }, [plate, ym, snap.found, snap.km, snap.rentSystem, snap.fuelUnit, snap.fuelCharge, snap.hgs, snap.extraWork, snap.visit, driverCost.base, driverCost.bonus, driverCost.sgk, savedReports]);

  const expenseSig = expenses.map(e => `${e.id}:${e.amount}`).join('|');
  useEffect(() => {
    const row = findSpecialPlateReport(savedReports, plate, ym);
    const ov = row?.locked
      ? (row.report.override || {})
      : ((row?.report.override && Object.keys(row.report.override).length)
        ? row.report.override
        : (loadSpecialPlateSettings().monthOverrides[monthOverrideKey(plate, ym)] || {}));
    const next: Record<string, string> = {};
    expenses.forEach((e) => {
      const amt = ov.expenseAmounts && ov.expenseAmounts[e.id] != null ? ov.expenseAmounts[e.id] : e.amount;
      next[e.id] = moneyInputValue(amt);
    });
    setLineAmt(next);
  }, [plate, ym, expenseSig, savedReports]);

  const expenseAmounts: Record<string, number> = {};
  expenses.forEach((e) => {
    if (lineAmt[e.id] != null && lineAmt[e.id] !== '') expenseAmounts[e.id] = cleanNumber(lineAmt[e.id]);
  });

  const override = {
    rent: cleanNumber(rentText),
    fuelUnit: cleanNumber(fuelUnitText),
    fuelRate: cleanNumber(fuelRateText),
    mazot: cleanNumber(mazotText),
    hgs: cleanNumber(hgsText),
    extraWork: cleanNumber(filoText),
    visit: cleanNumber(visitText),
    maas: cleanNumber(maasText),
    bonus: cleanNumber(primText),
    ssk: cleanNumber(sskText),
    expenseAmounts,
    droppedExpenseIds: dropped
  };

  const draft = useMemo(
    () => buildSpecialPlateDraft({
      snap,
      periodRent: period?.amount ?? null,
      override,
      maas: driverCost.base,
      prim: driverCost.bonus,
      ssk: driverCost.sgk,
      expenses,
      fixedCosts: fixed
    }),
    [snap, period, rentText, fuelUnitText, fuelRateText, mazotText, hgsText, filoText, visitText, maasText, primText, sskText, lineAmt, dropped, driverCost, expenses, fixed, cleanNumber]
  );

  const masrafLines = expenses.filter(e => !dropped.includes(e.id));
  overrideRef.current = override;

  const captureReport = (ov = overrideRef.current || override) => {
    const nextDraft = buildSpecialPlateDraft({
      snap,
      periodRent: period?.amount ?? null,
      override: ov,
      maas: driverCost.base,
      prim: driverCost.bonus,
      ssk: driverCost.sgk,
      expenses,
      fixedCosts: fixed
    });
    const lines: SpecialPlateSavedLine[] = expenses
      .filter(e => !(ov.droppedExpenseIds || []).includes(e.id))
      .map(e => ({
        id: e.id,
        date: formatDateTR(e.date),
        sortDate: e.sortKey || e.date,
        kind: masrafCategoryLabel(e.category),
        title: e.leftover || leftoverIds.has(e.id) ? `${e.title} · açıkta kalan` : e.title,
        amount: ov.expenseAmounts && ov.expenseAmounts[e.id] != null ? ov.expenseAmounts[e.id] : e.amount
      }));
    fixed.forEach(c => lines.push({ id: c.id, date: yearMonthTrLabel(ym), sortDate: ym, kind: 'Elle ek', title: c.label, amount: c.amount }));
    if (canEdit) {
      const next = setMonthOverride(settings, plate, ym, ov);
      saveSpecialPlateSettings(next);
      setSettings(next);
    }
    setShown(nextDraft);
    setShownLines(lines);
  };

  const buildReport = () => {
    if (viewingLocked) return;
    requestAnimationFrame(() => captureReport(overrideRef.current || override));
  };

  const lockReport = async () => {
    if (!canEdit || viewingLocked || reportsTableMissing) return;
    const ov = overrideRef.current || override;
    captureReport(ov);
    const nextDraft = buildSpecialPlateDraft({
      snap,
      periodRent: period?.amount ?? null,
      override: ov,
      maas: driverCost.base,
      prim: driverCost.bonus,
      ssk: driverCost.sgk,
      expenses,
      fixedCosts: fixed
    });
    const lines: SpecialPlateSavedLine[] = expenses
      .filter(e => !(ov.droppedExpenseIds || []).includes(e.id))
      .map(e => ({
        id: e.id,
        date: formatDateTR(e.date),
        sortDate: e.sortKey || e.date,
        kind: masrafCategoryLabel(e.category),
        title: e.leftover || leftoverIds.has(e.id) ? `${e.title} · açıkta kalan` : e.title,
        amount: ov.expenseAmounts && ov.expenseAmounts[e.id] != null ? ov.expenseAmounts[e.id] : e.amount
      }));
    fixed.forEach(c => lines.push({ id: c.id, date: yearMonthTrLabel(ym), sortDate: ym, kind: 'Elle ek', title: c.label, amount: c.amount }));
    const frozen = freezeSpecialPlateReport({
      plate,
      yearMonth: ym,
      driver: driverCost.name,
      draft: nextDraft,
      override: ov,
      expenses,
      dropped: ov.droppedExpenseIds || [],
      lines,
      leftoverInvoiceIds: leftoverInvoiceIdsForReport(invoices, plate, ym, usedInvoiceIds, previousLocked)
    });
    const conflict = invoiceLockConflict(frozen.usedInvoiceIds, savedReports, plate, ym);
    if (conflict) {
      alert('Bu fatura başka bir kilitli raporda duruyor. Aynı fatura iki kilitli rapora yazılmaz.');
      return;
    }
    setLockBusy(true);
    try {
      await onLockReport({ plate, yearMonth: ym, kalan: nextDraft.kalan, report: frozen });
      setHistoryOpen(true);
      setShown(nextDraft);
      setShownLines(lines);
    } catch (err: any) {
      alert(err?.message || 'Rapor kilitlenemedi.');
    } finally {
      setLockBusy(false);
    }
  };

  const unlockReport = async () => {
    if (!canEdit || !savedRow?.locked) return;
    if (!window.confirm(`${plate} · ${yearMonthTrLabel(ym)}\nKilit açılacak. Düzeltip yeniden set edebilirsiniz.`)) return;
    setLockBusy(true);
    try {
      await onUnlockReport(savedRow.id);
      setHistoryOpen(false);
    } catch (err: any) {
      alert(err?.message || 'Kilit açılamadı.');
    } finally {
      setLockBusy(false);
    }
  };

  const resetReportView = () => {
    setHistoryOpen(false);
    setShown(null);
    setShownLines([]);
  };

  const changeMonth = (next: string) => {
    resetReportView();
    setYm(next);
  };

  const changePlate = (next: string) => {
    resetReportView();
    setPlate(next);
  };

  const openSavedReport = (row: SpecialPlateReportRow) => {
    setPlate(row.plate);
    setYm(row.year_month);
    setHistoryOpen(!!row.locked);
    setShown(row.report.draft);
    setShownLines(row.report.lines || []);
  };

  const view = viewingLocked && savedRow ? savedRow.report.draft : (shown || draft);
  const displayDriver = viewingLocked && savedRow ? savedRow.report.driver : driverCost.name;
  const formLocked = viewingLocked || !canEdit;

  const exportPack = () => {
    if (viewingLocked && savedRow) {
      return { draft: savedRow.report.draft, lines: savedRow.report.lines || [], driver: savedRow.report.driver };
    }
    const pack = shown || draft;
    const lines = shownLines.length ? shownLines : masrafLines.map(e => ({
      id: e.id,
      date: formatDateTR(e.date),
      sortDate: e.sortKey || e.date,
      kind: masrafCategoryLabel(e.category),
      title: e.title,
      amount: expenseAmounts[e.id] != null ? expenseAmounts[e.id] : e.amount
    }));
    return { draft: pack, lines, driver: driverCost.name };
  };

  const exportExcel = () => {
    const pack = exportPack();
    const d = pack.draft;
    writeExcelAoa([
      ['Tazeyol ERP — Özel plaka rapor'],
      [plate, yearMonthTrLabel(ym)],
      [],
      ['GELİR'],
      ['Filo Sefer', excelKeepNumber(d.filoKira)],
      ['Yemek kira', excelKeepNumber(d.yemekKira)],
      ['Yakıt KDV’siz yemek', excelKeepNumber(d.fuelIncome)],
      ['Uğrama', excelKeepNumber(d.visit)],
      ['Toplam KDV’siz', excelKeepNumber(d.gelirNet)],
      ['KDV’li fatura', excelKeepNumber(d.gelirKdvli)],
      [],
      ['Mesafe yemek (km)', excelKeepNumber(d.km)],
      ['Yakıt %', excelKeepNumber(d.fuelRate)],
      ['Yakıt lt', excelKeepNumber(d.fuelLt)],
      ['KDV’siz birim', excelKeepNumber(d.fuelUnit)],
      ['KDV’li birim', excelKeepNumber(d.kdvFuelUnit)],
      [],
      ['GİDER'],
      ['Maaş', excelKeepNumber(d.maas)],
      ['Ek prim', excelKeepNumber(d.prim)],
      ['SSK', excelKeepNumber(d.ssk)],
      ['Mazot', excelKeepNumber(d.mazot)],
      ['Araç masraf', excelKeepNumber(d.masraf)],
      ['Sabit', excelKeepNumber(d.sabit)],
      ['HGS', excelKeepNumber(d.hgs)],
      ['Filo işletme payı', excelKeepNumber(d.isletmePayi)],
      ['Toplam gider', excelKeepNumber(d.giderToplam)],
      ['Kalan', excelKeepNumber(d.kalan)],
      [],
      ['Gider kalemleri'],
      ['Tarih', 'Tür', 'Açıklama', 'Tutar'],
      ...pack.lines.map(e => [e.date, e.kind, e.title, excelKeepNumber(e.amount)])
    ], `Ozel_Plaka_${rentalPlateKey(plate)}_${ym}.xlsx`, 'Karne');
  };

  const exportPdf = async () => {
    const pack = exportPack();
    setPdfBusy(true);
    try {
      const blob = await htmlNodeToPdfBlob(specialPlatePdfMarkup({
        plate,
        monthLabel: yearMonthTrLabel(ym),
        driver: pack.driver,
        draft: pack.draft,
        lines: pack.lines
      }));
      downloadBlob(blob, specialPlatePdfFileName(plate, ym));
    } catch (err: any) {
      alert('PDF hazırlanamadı: ' + (err.message || ''));
    } finally {
      setPdfBusy(false);
    }
  };

  const Row = ({ label, value, hint }: { label: string; value: number; hint?: string }) => (
    <div className="flex justify-between gap-3 py-1.5 text-sm border-b border-slate-100">
      <span className="text-slate-600">
        {label}
        {hint ? <span className="block text-[10px] text-slate-400 font-normal">{hint}</span> : null}
      </span>
      <span className="font-bold tabular-nums text-slate-900">{money(value)} ₺</span>
    </div>
  );

  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 space-y-6">
      {reportsTableMissing && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950">
          {SPECIAL_PLATE_REPORTS_MISSING} Kilit ve geçmiş rapor bu dosya çalışmadan kaydedilmez.
        </div>
      )}
      {!reportsReady && !reportsTableMissing && (
        <p className="text-xs text-slate-400">Kayıtlı raporlar yükleniyor…</p>
      )}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center pb-5 border-b border-slate-100 gap-4">
        <div>
          <h3 className="font-bold text-lg text-slate-900">Özel plaka rapor</h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Kasa yok. Yakıt kesinti, HGS, şoför ve SSK kiralık/personel satırından; bakım–ceza–sigorta bir sonraki aydan.
            Rapor öncesi tüm tutarlar düzeltilebilir. Set edilen rapor kilitlenir ve aynı rakamlarla açılır. Saha bu sayfayı görmez.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2 px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700">
            <Calendar className="w-4 h-4 text-[#009fe3]" />
            <span>Ay</span>
            <input type="month" value={ym} onChange={e => changeMonth(e.target.value)} className="bg-transparent outline-none font-bold" />
          </label>
          <select
            value={plate}
            onChange={e => changePlate(e.target.value)}
            className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold font-mono"
          >
            {settings.plates.map(p => <option key={p} value={p}>{p}</option>)}
          </select>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 p-4 space-y-2">
        <p className="text-xs font-bold uppercase text-slate-500">Kayıtlı raporlar · {plate}</p>
        {plateReports.length === 0 && (
          <p className="text-xs text-slate-400">Bu plaka için henüz set edilmiş rapor yok. Ayı kontrol edip Set et ve kilitle deyin.</p>
        )}
        <div className="divide-y divide-slate-100">
          {plateReports.map((row) => (
            <button
              key={row.id || `${row.plate_key}-${row.year_month}`}
              type="button"
              onClick={() => openSavedReport(row)}
              className={`w-full flex items-center justify-between gap-3 py-2 text-left text-xs ${
                row.year_month === ym ? 'text-slate-900' : 'text-slate-600'
              }`}
            >
              <span className="font-bold">{yearMonthTrLabel(row.year_month)}</span>
              <span className="tabular-nums font-semibold">{money(row.kalan)} ₺</span>
              <span className="inline-flex items-center gap-1 font-semibold">
                {row.locked ? <Lock className="w-3.5 h-3.5 text-emerald-700" /> : <Unlock className="w-3.5 h-3.5 text-amber-700" />}
                {row.locked ? 'Kilitli' : 'Açık'}
              </span>
            </button>
          ))}
        </div>
      </div>

      {viewingLocked && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-950 flex flex-wrap items-center justify-between gap-2">
          <span>Bu rapor kilitli. Gelir, gider, kalan ve masraf satırları kayıt anındaki rakamlardır.</span>
          <div className="flex flex-wrap items-center gap-2">
            {canEdit && (
              <button
                type="button"
                disabled={lockBusy}
                onClick={() => void unlockReport()}
                className="px-3 py-1.5 rounded-lg border border-emerald-300 bg-white text-xs font-bold disabled:opacity-60"
              >
                Kilidi aç
              </button>
            )}
            <button
              type="button"
              disabled={pdfBusy}
              onClick={() => void exportPdf()}
              className="px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-bold disabled:opacity-60"
            >
              {pdfBusy ? 'PDF hazırlanıyor…' : 'PDF’e aktar'}
            </button>
          </div>
        </div>
      )}

      <div className="grid lg:grid-cols-2 gap-4">
        <div className="rounded-xl border border-slate-200 p-4 space-y-3">
          <p className="text-xs font-bold uppercase text-slate-500">Kiralıktan gelen</p>
          {!snap.found && <p className="text-xs text-amber-700">Bu ay kiralık tablosunda bu plaka yok. Km ve yakıt 0 kalır; kira dönemden veya elle girilir.</p>}
          <div className="grid grid-cols-2 gap-2 text-xs">
            <div className="bg-slate-50 rounded-lg p-2">Km <b className="block text-sm tabular-nums">{money(snap.km)}</b></div>
            <div className="bg-slate-50 rounded-lg p-2">Yakıt kesinti <b className="block text-sm tabular-nums">{money(snap.fuelCharge)} ₺</b></div>
            <div className="bg-slate-50 rounded-lg p-2">Filo Sefer <b className="block text-sm tabular-nums">{money(snap.extraWork)} ₺</b></div>
            <div className="bg-slate-50 rounded-lg p-2">HGS <b className="block text-sm tabular-nums">{money(snap.hgs)} ₺</b></div>
            <div className="bg-slate-50 rounded-lg p-2">Uğrama <b className="block text-sm tabular-nums">{money(snap.visit)} ₺</b></div>
            <div className="bg-slate-50 rounded-lg p-2">Dönem kira <b className="block text-sm tabular-nums">{period ? `${money(period.amount)} ₺` : 'yok'}</b></div>
          </div>
          <p className="text-[11px] text-slate-400">
            Şoför: {displayDriver || 'künyede yok'} · maaş {money(viewingLocked ? view.maas : driverCost.base)} ₺ · prim {money(viewingLocked ? view.prim : driverCost.bonus)} ₺ · SSK {money(viewingLocked ? view.ssk : driverCost.sgk)} ₺
          </p>
        </div>

        <div className="rounded-xl border border-amber-200 bg-amber-50/40 p-4 space-y-3">
          <p className="text-xs font-bold uppercase text-amber-800">{viewingLocked ? 'Kilitli rapor tutarları' : 'Rapor öncesi düzeltme'}</p>
          <label className="block text-xs font-semibold text-slate-700">
            Yemek kira
            <PortalInput
              value={rentText}
              onChange={e => setRentText(e.target.value)}
              commit="live"
              disabled={formLocked}
              className="mt-1 w-full px-3 py-2 border rounded-lg bg-white font-mono text-sm"
            />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="block text-xs font-semibold text-slate-700">
              Yakıt birim (KDV’siz)
              <PortalInput
                value={fuelUnitText}
                onChange={e => setFuelUnitText(e.target.value)}
                commit="live"
                disabled={formLocked}
              className="mt-1 w-full px-3 py-2 border rounded-lg bg-white font-mono text-sm"
              />
            </label>
            <label className="block text-xs font-semibold text-slate-700">
              Yakıt % (öz mal, elle)
              <PortalInput
                value={fuelRateText}
                onChange={e => setFuelRateText(e.target.value)}
                commit="live"
                disabled={formLocked}
              className="mt-1 w-full px-3 py-2 border rounded-lg bg-white font-mono text-sm"
              />
            </label>
            <div className="col-span-2 rounded-lg bg-white border border-amber-200 px-3 py-2 text-xs text-slate-600">
              Yakıt KDV’siz yemek
              <b className="block text-sm tabular-nums text-slate-900">{money((viewingLocked ? view : draft).fuelIncome)} ₺</b>
              <span className="text-[10px] text-slate-400">
                {money((viewingLocked ? view : draft).km)} km × %{(viewingLocked ? view : draft).fuelRate || 0} × {money((viewingLocked ? view : draft).fuelUnit)} (oran veya birim değişince yeniden hesaplanır)
              </span>
            </div>
            <label className="block text-xs font-semibold text-slate-700">
              Mazot (yakıt kesinti)
              <PortalInput
                value={mazotText}
                onChange={e => setMazotText(e.target.value)}
                commit="live"
                disabled={formLocked}
              className="mt-1 w-full px-3 py-2 border rounded-lg bg-white font-mono text-sm"
              />
            </label>
            <label className="block text-xs font-semibold text-slate-700">
              HGS
              <PortalInput
                value={hgsText}
                onChange={e => setHgsText(e.target.value)}
                commit="live"
                disabled={formLocked}
              className="mt-1 w-full px-3 py-2 border rounded-lg bg-white font-mono text-sm"
              />
            </label>
            <label className="block text-xs font-semibold text-slate-700">
              Filo Sefer
              <PortalInput
                value={filoText}
                onChange={e => setFiloText(e.target.value)}
                commit="live"
                disabled={formLocked}
              className="mt-1 w-full px-3 py-2 border rounded-lg bg-white font-mono text-sm"
              />
            </label>
            <label className="block text-xs font-semibold text-slate-700">
              Uğrama
              <PortalInput
                value={visitText}
                onChange={e => setVisitText(e.target.value)}
                commit="live"
                disabled={formLocked}
              className="mt-1 w-full px-3 py-2 border rounded-lg bg-white font-mono text-sm"
              />
            </label>
            <label className="block text-xs font-semibold text-slate-700">
              Maaş
              <PortalInput
                value={maasText}
                onChange={e => setMaasText(e.target.value)}
                commit="live"
                disabled={formLocked}
              className="mt-1 w-full px-3 py-2 border rounded-lg bg-white font-mono text-sm"
              />
            </label>
            <label className="block text-xs font-semibold text-slate-700">
              Ek prim
              <PortalInput
                value={primText}
                onChange={e => setPrimText(e.target.value)}
                commit="live"
                disabled={formLocked}
              className="mt-1 w-full px-3 py-2 border rounded-lg bg-white font-mono text-sm"
              />
            </label>
            <label className="block text-xs font-semibold text-slate-700">
              SSK
              <PortalInput
                value={sskText}
                onChange={e => setSskText(e.target.value)}
                commit="live"
                disabled={formLocked}
              className="mt-1 w-full px-3 py-2 border rounded-lg bg-white font-mono text-sm"
              />
            </label>
          </div>
          {!viewingLocked && (
            <button
              type="button"
              onClick={buildReport}
              className="w-full px-3 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold"
            >
              {shown ? 'Raporu güncelle' : 'Raporu oluştur'}
            </button>
          )}
          {canEdit && !viewingLocked && (
            <button
              type="button"
              disabled={lockBusy || reportsTableMissing}
              onClick={() => void lockReport()}
              className="w-full px-3 py-2 rounded-xl bg-emerald-700 text-white text-xs font-bold disabled:opacity-60"
            >
              {lockBusy ? 'Kilitleniyor…' : 'Set et ve kilitle'}
            </button>
          )}
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 p-4 space-y-2">
        <p className="text-xs font-bold uppercase text-slate-500">
          Araç masraf · {yearMonthTrLabel(ym)} / {yearMonthTrLabel(expenseYm)}
        </p>
        <p className="text-[11px] text-slate-400">
          Gelir bu ayın kiralık satırı. Bakım, lastik ve ceza sonraki aydan, fatura tarihine göre. Ödenmiş kasko, trafik sigortası, MTV ve muayene rapor ayı veya sonraki aydaysa alt listede durur.
          Önceki kilitli rapora girmemiş açıkta kalan faturalar da bu listeye eklenir.
        </p>
        {expenses.length === 0 && (
          <p className="text-xs text-slate-400">Bu ayda plakalı bakım/ceza/sigorta faturası yok.</p>
        )}
        {expenses.map(e => (
          <div key={e.id} className={`grid grid-cols-[7rem_7rem_1fr_8rem_auto] gap-2 items-center text-xs ${dropped.includes(e.id) ? 'opacity-40' : ''}`}>
            <span className="tabular-nums text-slate-500">{formatDateTR(e.date)}</span>
            <span className="text-slate-600">{masrafCategoryLabel(e.category)}</span>
            <span className="truncate" title={e.title}>
              {e.title}
              {(e.leftover || leftoverIds.has(e.id)) ? <span className="ml-1 text-[10px] font-bold text-amber-700">açıkta kalan</span> : null}
            </span>
            <PortalInput
              value={lineAmt[e.id] ?? moneyInputValue(e.amount)}
              onChange={ev => setLineAmt(prev => ({ ...prev, [e.id]: ev.target.value }))}
              commit="live"
              className="px-2 py-1 border rounded-lg bg-white font-mono"
              disabled={formLocked || dropped.includes(e.id)}
            />
            {formLocked ? (
              <span className="text-slate-400 whitespace-nowrap">{dropped.includes(e.id) ? 'Çıkarıldı' : ''}</span>
            ) : (
            <button
              type="button"
              className="text-rose-600 font-semibold whitespace-nowrap"
              onClick={() => setDropped(prev => prev.includes(e.id) ? prev.filter(id => id !== e.id) : [...prev, e.id])}
            >
              {dropped.includes(e.id) ? 'Geri al' : 'Çıkar'}
            </button>
            )}
          </div>
        ))}
      </div>

      {canEdit && !viewingLocked && (
        <div className="grid lg:grid-cols-2 gap-4 text-xs">
          <div className="rounded-xl border border-slate-200 p-4 space-y-2">
            <p className="font-bold text-slate-700">6 aylık yemek kira</p>
            {settings.rentPeriods.filter(p => rentalPlateKey(p.plate) === rentalPlateKey(plate)).map(p => (
              <div key={p.id} className="flex justify-between items-center gap-2 py-1 border-b border-slate-100">
                <span>{p.fromYm} → {p.toYm} · {money(p.amount)} ₺</span>
                <button type="button" className="text-rose-600 font-semibold" onClick={() => persist(removeRentPeriod(settings, p.id))}>Sil</button>
              </div>
            ))}
            <div className="grid grid-cols-3 gap-1 pt-1">
              <input type="month" value={periodFrom} onChange={e => setPeriodFrom(e.target.value)} className="border rounded-lg px-2 py-1" />
              <input type="month" value={periodTo} onChange={e => setPeriodTo(e.target.value)} className="border rounded-lg px-2 py-1" />
              <PortalInput value={periodAmt} onChange={e => setPeriodAmt(e.target.value)} placeholder="Tutar" className="border rounded-lg px-2 py-1" />
            </div>
            <button
              type="button"
              className="text-[#009fe3] font-bold"
              onClick={() => {
                const amt = cleanNumber(periodAmt);
                if (!periodFrom || !periodTo || amt <= 0) return;
                persist(addRentPeriod(settings, { plate, fromYm: periodFrom, toYm: periodTo, amount: amt }));
                setPeriodAmt('');
              }}
            >
              Dönem ekle
            </button>
            <div className="pt-2 border-t border-slate-100">
              <p className="font-bold text-slate-700 mb-1">Özel plaka listesi</p>
              <div className="flex gap-2">
                <PortalInput value={newPlate} onChange={e => setNewPlate(e.target.value)} placeholder="34 XXX 000" className="border rounded-lg px-2 py-1 flex-1 font-mono" />
                <button
                  type="button"
                  className="text-[#009fe3] font-bold"
                  onClick={() => {
                    persist(addSpecialPlate(settings, newPlate));
                    if (newPlate.trim()) changePlate(newPlate.trim().toUpperCase());
                    setNewPlate('');
                  }}
                >
                  Ekle
                </button>
              </div>
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 p-4 space-y-2">
            <p className="font-bold text-slate-700">Elle ek masraf (opsiyonel)</p>
            {fixed.map(c => (
              <div key={c.id} className="flex justify-between items-center gap-2 py-1 border-b border-slate-100">
                <span>{c.label} · {money(c.amount)} ₺</span>
                <button type="button" className="text-rose-600 font-semibold" onClick={() => persist(removeFixedCost(settings, c.id))}>Sil</button>
              </div>
            ))}
            <div className="grid grid-cols-2 gap-1 pt-1">
              <PortalInput value={fixedLabel} onChange={e => setFixedLabel(e.target.value)} placeholder="Kalem adı" className="border rounded-lg px-2 py-1" />
              <PortalInput value={fixedAmt} onChange={e => setFixedAmt(e.target.value)} placeholder="Aylık tutar" className="border rounded-lg px-2 py-1" />
            </div>
            <button
              type="button"
              className="text-[#009fe3] font-bold"
              onClick={() => {
                const amt = cleanNumber(fixedAmt);
                if (!fixedLabel.trim() || amt <= 0) return;
                persist(addFixedCost(settings, { plate, label: fixedLabel.trim(), amount: amt }));
                setFixedLabel('');
                setFixedAmt('');
              }}
            >
              Sabit ekle
            </button>
          </div>
        </div>
      )}

      {(shown || viewingLocked) && (
        <div className="space-y-4">
          <div className="flex justify-between items-center gap-2 flex-wrap">
            <h4 className="font-black text-slate-900 font-mono text-lg">{plate} · {yearMonthTrLabel(ym)}</h4>
            <div className="flex gap-2">
              <button type="button" onClick={exportExcel} className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold flex items-center gap-1.5">
                <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" /> Excel
              </button>
              <button
                type="button"
                disabled={pdfBusy}
                onClick={exportPdf}
                className="px-3 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-60"
              >
                <FileText className="w-3.5 h-3.5" />
                {pdfBusy ? 'PDF hazırlanıyor…' : 'PDF'}
              </button>
            </div>
          </div>
          <div className="grid md:grid-cols-2 gap-4">
            <div className="rounded-xl border border-emerald-200 overflow-hidden">
              <div className="bg-emerald-600 text-white text-xs font-bold px-3 py-2">GELİR</div>
              <div className="p-3">
                <Row label="Filo Sefer" value={view.filoKira} hint="Kiralık ek iş, düzeltilebilir" />
                <Row label="Yemek kira" value={view.yemekKira} hint={view.rentSource === 'donem' ? '6 aylık dönem' : view.rentSource === 'elle' ? 'Elle düzeltildi' : 'Kiralık satır'} />
                <Row label="Yakıt KDV’siz yemek" value={view.fuelIncome} hint={`${money(view.km)} km × %${view.fuelRate} × ${money(view.fuelUnit)}`} />
                <Row label="Uğrama" value={view.visit} />
                <Row label="Toplam KDV’siz" value={view.gelirNet} />
                <Row label="KDV’li fatura" value={view.gelirKdvli} hint="%20" />
              </div>
            </div>
            <div className="rounded-xl border border-rose-200 overflow-hidden">
              <div className="bg-rose-600 text-white text-xs font-bold px-3 py-2">GİDER</div>
              <div className="p-3">
                <Row label="Maaş" value={view.maas} hint={displayDriver || undefined} />
                <Row label="Ek prim" value={view.prim} />
                <Row label="SSK" value={view.ssk} />
                <Row label="Mazot" value={view.mazot} hint="Kiralık yakıt kesinti" />
                <Row label="Araç masraf" value={view.masraf} hint={yearMonthTrLabel(expenseYm)} />
                {view.sabit > 0.009 ? <Row label="Elle ek" value={view.sabit} /> : null}
                <Row label="HGS" value={view.hgs} hint="Kiralık satır" />
                <Row label="Filo işletme payı" value={view.isletmePayi} hint="Filo Sefer × yakıt %" />
                <Row label="Toplam gider" value={view.giderToplam} />
              </div>
            </div>
          </div>
          <div className={`rounded-xl px-4 py-3 font-black text-lg ${view.kalan >= 0 ? 'bg-cyan-50 text-cyan-900 border border-cyan-200' : 'bg-rose-50 text-rose-900 border border-rose-200'}`}>
            Kalan {money(view.kalan)} ₺
          </div>

          <div className="overflow-x-auto">
            <p className="text-xs font-bold uppercase text-slate-500 mb-2">Araç masraf · {yearMonthTrLabel(ym)} / {yearMonthTrLabel(expenseYm)}</p>
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-slate-50 text-slate-600 font-bold uppercase border-b border-slate-200">
                <tr>
                  <SortTh className="py-2 px-3" label="Tarih" field="date" sort={masrafSort} onSort={setMasrafSort} firstDir="desc" />
                  <SortTh className="py-2 px-3" label="Tür" field="kind" sort={masrafSort} onSort={setMasrafSort} />
                  <SortTh className="py-2 px-3" label="Açıklama" field="title" sort={masrafSort} onSort={setMasrafSort} />
                  <SortTh className="py-2 px-3" label="Tutar" field="amount" sort={masrafSort} onSort={setMasrafSort} align="right" firstDir="desc" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {sortByColumn(shownLines, masrafSort, {
                  date: (e) => e.sortDate,
                  kind: (e) => e.kind,
                  title: (e) => e.title,
                  amount: (e) => e.amount
                }).map((e, i) => (
                  <tr key={`${e.title}-${i}`}>
                    <td className="py-2 px-3 whitespace-nowrap">{e.date}</td>
                    <td className="py-2 px-3">{e.kind}</td>
                    <td className="py-2 px-3">{e.title}</td>
                    <td className="py-2 px-3 text-right font-bold tabular-nums">{money(e.amount)} ₺</td>
                  </tr>
                ))}
                {!shownLines.length && (
                  <tr><td colSpan={4} className="py-6 text-center text-slate-400">{yearMonthTrLabel(expenseYm)} içinde plakalı bakım/ceza/sigorta yok.</td></tr>
                )}
              </tbody>
            </table>
            <p className="text-[11px] text-slate-400 mt-2">Mazot ve HGS kiralık satırdandır. Künye ÷ 12 yok.</p>
          </div>
        </div>
      )}
    </div>
  );
}
