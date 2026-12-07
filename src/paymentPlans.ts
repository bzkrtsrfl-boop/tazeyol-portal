export type AmountStep = { fromDate: string; amount: number };

export type PlanScheduleRow = { dueDate: string; amount: number };

function pad2(n: number) {
  return String(n).padStart(2, '0');
}

export function addMonthsYm(ym: string, add: number) {
  const [y, m] = String(ym || '').split('-').map(Number);
  if (!y || !m) return '';
  const dt = new Date(y, m - 1 + add, 1);
  return `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}`;
}

export function dueOnMonth(ym: string, day: number) {
  const [y, m] = String(ym || '').split('-').map(Number);
  if (!y || !m) return '';
  const last = new Date(y, m, 0).getDate();
  const d = Math.min(Math.max(1, day || 1), last);
  return `${ym}-${pad2(d)}`;
}

/** Vade gününde yürürlükteki tutar: o tarihe kadar yazılmış son basamak. */
export function amountOnDate(dueDate: string, steps: AmountStep[]) {
  const sorted = [...(steps || [])]
    .filter(s => s.fromDate && Number(s.amount) > 0)
    .sort((a, b) => a.fromDate.localeCompare(b.fromDate));
  let amt = 0;
  for (const s of sorted) {
    if (s.fromDate <= dueDate) amt = Number(s.amount);
  }
  return Math.round(amt * 100) / 100;
}

export type AmountBand = { months: number; amount: number };

/** Sıra sıra dilim: 1 ay 250 bin, sonra 8 ay 300 bin, sonra 2 ay 175 bin. */
export function bandsToSteps(firstDue: string, bands: AmountBand[]) {
  const m = String(firstDue || '').match(/^(\d{4}-\d{2})-(\d{2})/);
  if (!m) return { steps: [] as AmountStep[], count: 0 };
  const day = Number(m[2]);
  let cursor = 0;
  const steps: AmountStep[] = [];
  for (const band of bands || []) {
    const months = Math.floor(Number(band.months) || 0);
    const amount = Math.round((Number(band.amount) || 0) * 100) / 100;
    if (months < 1 || amount <= 0) continue;
    const fromDate = dueOnMonth(addMonthsYm(m[1], cursor), day);
    if (fromDate) steps.push({ fromDate, amount });
    cursor += months;
  }
  return { steps, count: cursor };
}

/** Kayıtlı vadeleri yeniden dilime çevirir. Aynı tutar yan yana duruyorsa bir satır olur. */
export function stepsToBands(firstDue: string, count: number, steps: AmountStep[]): AmountBand[] {
  const schedule = buildPlanSchedule(firstDue, count, steps);
  const bands: AmountBand[] = [];
  for (const row of schedule) {
    const last = bands[bands.length - 1];
    if (last && Math.abs(last.amount - row.amount) < 0.009) last.months += 1;
    else bands.push({ months: 1, amount: row.amount });
  }
  return bands;
}

/** İlk vadeden bu tarihe kadar kaç taksit var. Tarih ilk vadeden önceyse 0. */
export function monthsFromFirstDue(firstDue: string, date: string) {
  const a = String(firstDue || '').slice(0, 7);
  const b = String(date || '').slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(a) || !/^\d{4}-\d{2}$/.test(b) || b < a) return 0;
  const [y1, m1] = a.split('-').map(Number);
  const [y2, m2] = b.split('-').map(Number);
  return (y2 - y1) * 12 + (m2 - m1) + 1;
}

/** Kaç ay kutusu kısa kalsa da son dilimin tarihi plandan düşmez. */
export function coveredMonthCount(firstDue: string, typedCount: number, steps: AmountStep[]) {
  let span = 0;
  for (const step of steps || []) span = Math.max(span, monthsFromFirstDue(firstDue, step.fromDate));
  const typed = Math.floor(Number(typedCount) || 0);
  return Math.max(1, Math.min(120, Math.max(typed, span)));
}

export type PlanBand = { fromDate: string; amount: number; months: number };

/** Her satır kendi gününden başlar ve kendi taksit sayısı kadar sürer. Aynı güne denk gelirse alttaki satır kalır. */
export function scheduleFromBands(bands: PlanBand[]): PlanScheduleRow[] {
  const byDate = new Map<string, number>();
  let left = 120;
  for (const band of bands || []) {
    const m = String(band.fromDate || '').match(/^(\d{4}-\d{2})-(\d{2})/);
    const months = Math.floor(Number(band.months) || 0);
    const amount = Math.round((Number(band.amount) || 0) * 100) / 100;
    if (!m || months < 1 || amount <= 0 || left < 1) continue;
    const day = Number(m[2]);
    const n = Math.min(months, left);
    for (let i = 0; i < n; i++) {
      const due = dueOnMonth(addMonthsYm(m[1], i), day);
      if (due) byDate.set(due, amount);
    }
    left -= n;
  }
  return [...byDate.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([dueDate, amount]) => ({ dueDate, amount }));
}

/** Yan yana aynı tutarlı aylar tek satır olur. Gün veya ara boşluk satırı böler. */
export function bandsFromSchedule(rows: PlanScheduleRow[]): PlanBand[] {
  const sorted = [...(rows || [])]
    .filter(r => r.dueDate && r.amount > 0)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const bands: PlanBand[] = [];
  for (const row of sorted) {
    const last = bands[bands.length - 1];
    const prev = last ? String(last.fromDate).match(/^(\d{4}-\d{2})-(\d{2})/) : null;
    const expected = prev ? dueOnMonth(addMonthsYm(prev[1], last.months), Number(prev[2])) : '';
    if (last && expected === row.dueDate && Math.abs(last.amount - row.amount) < 0.009) {
      last.months += 1;
      continue;
    }
    bands.push({ fromDate: row.dueDate, amount: row.amount, months: 1 });
  }
  return bands;
}

/** Kayıt her ayı ayrı satır tutuyorsa onları okur. Eski planda yalnız tutar değişim tarihleri varsa takvimi oradan kurar. */
export function scheduleFromStored(firstDue: string, count: number, steps: AmountStep[]): PlanScheduleRow[] {
  const clean = (steps || []).filter(s => s.fromDate && s.amount > 0);
  const n = Math.floor(Number(count) || 0);
  if (clean.length > 0 && clean.length === n) {
    const byDate = new Map<string, number>();
    clean.forEach(s => byDate.set(s.fromDate, s.amount));
    return [...byDate.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([dueDate, amount]) => ({ dueDate, amount }));
  }
  return buildPlanSchedule(firstDue, n, clean);
}

export function bandsFromStored(firstDue: string, count: number, steps: AmountStep[]): PlanBand[] {
  const bands = bandsFromSchedule(scheduleFromStored(firstDue, count, steps));
  if (bands.length) return bands;
  return [{ fromDate: firstDue, amount: 0, months: Math.max(1, Math.floor(Number(count) || 1)) }];
}

/** İlk vadenin günü her ay tekrar eder. Tutar, basamaklara göre ayın vadesinde belirlenir. */
export function buildPlanSchedule(firstDue: string, count: number, steps: AmountStep[]): PlanScheduleRow[] {
  const m = String(firstDue || '').match(/^(\d{4}-\d{2})-(\d{2})/);
  if (!m) return [];
  const day = Number(m[2]);
  const n = Math.max(1, Math.min(120, Math.floor(Number(count) || 0)));
  const rows: PlanScheduleRow[] = [];
  for (let i = 0; i < n; i++) {
    const ym = addMonthsYm(m[1], i);
    const dueDate = dueOnMonth(ym, day);
    const amount = amountOnDate(dueDate, steps);
    if (dueDate && amount > 0) rows.push({ dueDate, amount });
  }
  return rows;
}

export function isDueThisMonthOrEarlier(dueDate: string, today: string) {
  const dueYm = String(dueDate || '').slice(0, 7);
  const nowYm = String(today || '').slice(0, 7);
  return !!dueYm && !!nowYm && dueYm <= nowYm;
}
