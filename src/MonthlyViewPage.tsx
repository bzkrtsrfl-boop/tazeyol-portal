import React, { useMemo, useState } from 'react';
import { Calendar, ChevronRight } from 'lucide-react';
import { yearMonthTrLabel } from './disAlim';
import { formatMoneyAmountTR } from './money';
import { buildMonthlyView, type MonthlyViewLine } from './monthlyView';
import { SortTh, sortByColumn, type ColumnSort } from './columnSort';

type Props = {
  invoices: any[];
  cleanNumber: (v: any) => number;
  formatDateTR: (d: any) => string;
};

function money(n: number) {
  return formatMoneyAmountTR(n);
}

function LineTable({
  rows,
  formatDateTR,
  empty
}: {
  rows: MonthlyViewLine[];
  formatDateTR: (d: any) => string;
  empty: string;
}) {
  const [sort, setSort] = useState<ColumnSort>({ field: 'date', dir: 'desc' });
  const view = sortByColumn(rows, sort, {
    date: (l) => l.sortKey || l.date,
    title: (l) => l.title,
    amount: (l) => l.amount
  });
  const total = view.reduce((s, l) => s + l.amount, 0);
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-xs border-collapse">
        <thead className="bg-slate-50 text-slate-600 font-bold uppercase border-b border-slate-200">
          <tr>
            <SortTh className="py-2 px-3" label="Tarih" field="date" sort={sort} onSort={setSort} firstDir="desc" />
            <SortTh className="py-2 px-3" label="Açıklama" field="title" sort={sort} onSort={setSort} />
            <SortTh className="py-2 px-3" label="Tutar" field="amount" sort={sort} onSort={setSort} align="right" firstDir="desc" />
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {view.map((l, i) => (
            <tr key={String(l.id) + '-' + i}>
              <td className="py-2 px-3 whitespace-nowrap">{formatDateTR(l.date)}</td>
              <td className="py-2 px-3">
                {l.title}
                {l.bucket === 'card' ? <span className="ml-1.5 text-purple-600 font-semibold">kart</span> : null}
              </td>
              <td className="py-2 px-3 text-right font-bold tabular-nums">{money(l.amount)} ₺</td>
            </tr>
          ))}
          {!rows.length && (
            <tr>
              <td colSpan={3} className="py-6 px-3 text-center text-slate-400">{empty}</td>
            </tr>
          )}
        </tbody>
        {rows.length > 0 && (
          <tfoot>
            <tr className="border-t-2 border-slate-200 bg-slate-50">
              <td className="py-2.5 px-3" colSpan={2}>
                <span className="font-bold text-slate-800">Toplam</span>
                <span className="text-slate-400 font-normal ml-1.5">({rows.length} kayıt)</span>
              </td>
              <td className="py-2.5 px-3 text-right font-black tabular-nums text-slate-900">{money(total)} ₺</td>
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}

function FoldBlock({
  id,
  title,
  rows,
  formatDateTR,
  empty,
  open,
  onToggle
}: {
  id: string;
  title: string;
  rows: MonthlyViewLine[];
  formatDateTR: (d: any) => string;
  empty: string;
  open: boolean;
  onToggle: () => void;
}) {

  const total = rows.reduce((s, l) => s + l.amount, 0);
  return (
    <div className="rounded-xl border border-slate-200 overflow-hidden">
      <button
        type="button"
        onClick={onToggle}
        className="w-full flex items-center gap-3 px-3 py-2.5 text-left hover:bg-slate-50 transition"
      >
        <ChevronRight className={`w-4 h-4 text-[#009fe3] shrink-0 transition-transform ${open ? 'rotate-90' : ''}`} />
        <span className="flex-1 min-w-0 text-sm font-bold text-[#0f2744] truncate">{title}</span>
        <span className="text-[11px] text-[#7eb0cc] shrink-0">{rows.length} kayıt</span>
        <span className="text-sm font-black tabular-nums text-[#0f2744] shrink-0">{money(total)} ₺</span>
      </button>
      {open && (
        <div className="border-t border-slate-100">
          <LineTable rows={rows} formatDateTR={formatDateTR} empty={empty} />
        </div>
      )}
    </div>
  );
}

export default function MonthlyViewPage({ invoices, cleanNumber, formatDateTR }: Props) {
  const [ym, setYm] = useState(() => new Date().toISOString().slice(0, 7));
  const [openFolds, setOpenFolds] = useState<Record<string, boolean>>({});
  const toggleFold = (id: string) => setOpenFolds(s => ({ ...s, [id]: !s[id] }));
  const model = useMemo(() => buildMonthlyView(invoices, ym, cleanNumber), [invoices, ym, cleanNumber]);
  const girdi = Math.max(0, model.salesTotal);
  const cikti = Math.max(0, model.giderler);
  const barMax = Math.max(girdi, cikti, 1);

  const monthOptions = useMemo(() => {
    const set = new Set<string>();
    set.add(new Date().toISOString().slice(0, 7));
    (invoices || []).forEach((inv: any) => {
      const d = String(inv?.issue_date || '').slice(0, 7);
      if (/^\d{4}-\d{2}$/.test(d)) set.add(d);
    });
    const list = [...set].sort().reverse();
    if (ym && !list.includes(ym)) list.unshift(ym);
    return list.slice(0, 36);
  }, [invoices, ym]);

  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center pb-5 border-b border-slate-100 gap-4">
        <div>
          <h3 className="font-bold text-lg text-slate-900">Aylık görünüm · bitmiş ay</h3>
          <p className="text-xs text-slate-500 mt-0.5 max-w-2xl">
            Kasa değil. {model.prevLabel} satış faturaları eksi o ayın taşeron / personel / kasa-kart gideri.
            Personel: {model.prevLabel} maaş + {model.currentLabel} 1–7. Bu ayın kasası Gelir Gider menüsünde.
          </p>
        </div>
        <label className="flex items-center gap-2 text-xs font-bold text-slate-600">
          <Calendar className="w-4 h-4 text-[#009fe3]" />
          Takvim ayı (bitmiş ayı gösterir)
          <select
            value={ym}
            onChange={e => setYm(e.target.value)}
            className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-slate-800 font-semibold"
          >
            {monthOptions.map(m => (
              <option key={m} value={m}>{yearMonthTrLabel(m)}</option>
            ))}
          </select>
        </label>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="rounded-2xl border border-[#d7e6f2] bg-white px-4 py-3">
          <div className="text-[10px] font-bold uppercase tracking-wider text-[#5b7c99]">Satışlar</div>
          <div className="text-2xl font-black tabular-nums text-[#0f2744] mt-1">{money(girdi)} ₺</div>
          <div className="mt-3 h-1.5 w-14 rounded-full bg-[#d7eef8] overflow-hidden">
            <div className="h-full bg-[#009fe3]" style={{ width: `${(girdi / barMax) * 100}%` }} />
          </div>
          <p className="text-[10px] text-[#7eb0cc] mt-2">{model.prevLabel} faturaları</p>
        </div>
        <div className="rounded-2xl border border-[#d7e6f2] bg-white px-4 py-3">
          <div className="text-[10px] font-bold uppercase tracking-wider text-[#5b7c99]">Giderler</div>
          <div className="text-2xl font-black tabular-nums text-[#0f2744] mt-1">{money(cikti)} ₺</div>
          <div className="mt-3 h-1.5 w-14 rounded-full bg-[#d7eef8] overflow-hidden">
            <div className="h-full bg-[#0f2744]" style={{ width: `${(cikti / barMax) * 100}%` }} />
          </div>
        </div>
        <div className="rounded-2xl border border-[#009fe3]/30 bg-[#f3f9fc] px-4 py-3">
          <div className="text-[10px] font-bold uppercase tracking-wider text-[#009fe3]">Net</div>
          <div className="text-3xl font-black tabular-nums text-[#009fe3] mt-1">
            {model.net < 0 ? '−' : ''}{money(Math.abs(model.net))} ₺
          </div>
        </div>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {[
          ['Taşeron', model.subcontractorTotal],
          ['Personel', model.personnelTotal],
          ['Kasa', model.cashOutTotal],
          ['Kart', model.cardOutTotal]
        ].map(([label, amount]) => (
          <div key={String(label)} className="rounded-xl border border-[#d7e6f2] px-3 py-2">
            <div className="text-[10px] font-bold uppercase tracking-wider text-[#7eb0cc]">{label}</div>
            <div className="text-sm font-black tabular-nums text-[#0f2744] mt-0.5">{money(Number(amount))} ₺</div>
          </div>
        ))}
      </div>

      <div className="space-y-2">
        <FoldBlock
          id="sales"
          title={`Satış faturaları — ${model.prevLabel}`}
          rows={model.salesLines}
          formatDateTR={formatDateTR}
          empty="Önceki ay satış faturası yok."
          open={!!openFolds.sales}
          onToggle={() => toggleFold('sales')}
        />
        <FoldBlock
          id="sub"
          title={`Alt yüklenici faturaları — ${model.prevLabel}`}
          rows={model.subcontractorLines}
          formatDateTR={formatDateTR}
          empty="Önceki ay alt yüklenici faturası yok."
          open={!!openFolds.sub}
          onToggle={() => toggleFold('sub')}
        />
        <FoldBlock
          id="personnel"
          title={`Personel ödemeleri — ${model.prevLabel} + ${model.currentLabel} 1–7`}
          rows={model.personnelLines}
          formatDateTR={formatDateTR}
          empty="O dönem için personel ödemesi yok."
          open={!!openFolds.personnel}
          onToggle={() => toggleFold('personnel')}
        />
        <FoldBlock
          id="cash"
          title={`Kasa ve kart çıkışları — ${model.prevLabel}`}
          rows={model.monthOutLines}
          formatDateTR={formatDateTR}
          empty="O ay kasa veya kart çıkışı yok."
          open={!!openFolds.cash}
          onToggle={() => toggleFold('cash')}
        />
      </div>
    </div>
  );
}
