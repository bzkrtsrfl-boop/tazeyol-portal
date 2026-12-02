import { useState } from 'react';
import { ChevronRight } from 'lucide-react';
import {
  ACCESS_PRESETS,
  PORTAL_MENU_GROUPS,
  displayAccess,
  portalAccessLevelWord,
  type AccessLevel,
  type UserRole
} from './auth';

type Opt = { id: string; label: string };

type Props = {
  role: UserRole;
  access: Record<string, AccessLevel>;
  groups: string[];
  filoDepots: string[];
  rentalOptions: Opt[];
  filoOptions: Opt[];
  onAccess: (next: Record<string, AccessLevel>) => void;
  onGroups: (next: string[]) => void;
  onFiloDepots: (next: string[]) => void;
};

const LEVELS: { id: '' | AccessLevel; label: string }[] = [
  { id: '', label: 'Kapalı' },
  { id: 'view', label: 'Görür' },
  { id: 'edit', label: 'Görüp işler' }
];

function writeLevel(access: Record<string, AccessLevel>, id: string, level: '' | AccessLevel) {
  const next = { ...access };
  if (!level) delete next[id];
  else next[id] = level;
  return next;
}

function LevelPick({
  value,
  disabled,
  onChange
}: {
  value: '' | AccessLevel;
  disabled?: boolean;
  onChange: (v: '' | AccessLevel) => void;
}) {
  return (
    <div className="flex rounded-lg border border-slate-200 overflow-hidden shrink-0">
      {LEVELS.map(o => {
        const on = value === o.id;
        const tone = !on
          ? 'bg-white text-slate-500'
          : o.id === 'edit'
            ? 'bg-emerald-600 text-white'
            : o.id === 'view'
              ? 'bg-sky-600 text-white'
              : 'bg-slate-700 text-white';
        return (
          <button
            key={o.label}
            type="button"
            disabled={disabled}
            onClick={() => onChange(o.id)}
            className={`px-2 py-1 text-[10px] font-bold disabled:opacity-60 ${tone}`}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export default function UserAccessPanel({
  role,
  access,
  groups,
  filoDepots,
  rentalOptions,
  filoOptions,
  onAccess,
  onGroups,
  onFiloDepots
}: Props) {
  const [permOpen, setPermOpen] = useState(false);
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});
  const shown = displayAccess(role, access);
  const locked = role !== 'saha';

  const granted = PORTAL_MENU_GROUPS.map(g => ({
    ...g,
    items: g.items.filter(it => {
      const key = it.follows || it.id;
      return shown[key] === 'view' || shown[key] === 'edit';
    })
  })).filter(g => g.items.length);

  const setMany = (ids: string[], level: '' | AccessLevel) => {
    const next = { ...access };
    ids.forEach(id => {
      if (!level) delete next[id];
      else next[id] = level;
    });
    onAccess(next);
  };

  return (
    <div className="space-y-3">
      <div>
        <div className="text-[10px] font-bold uppercase text-slate-400 mb-1">Açık menüler</div>
        {locked ? (
          <p className="text-xs text-slate-600 bg-slate-50 rounded-xl px-3 py-2">
            {role === 'admin'
              ? 'Yönetici tüm menülerde görüp işler. Bu rolde menü menü seçilmez.'
              : 'Rapor hesabı tüm menülerde yalnız görür. Kayıt yapamaz. Bu rolde menü menü seçilmez.'}
          </p>
        ) : granted.length === 0 ? (
          <p className="text-xs text-slate-500 bg-slate-50 rounded-xl px-3 py-2">Bu kişinin açık menüsü yok. Yetki’den ana menü açın.</p>
        ) : (
          <div className="space-y-2">
            {granted.map(g => (
              <div key={g.id} className="rounded-xl bg-slate-50 px-3 py-2">
                <div className="text-[10px] font-bold uppercase text-slate-400">{g.label}</div>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {g.items.map(it => {
                    const key = it.follows || it.id;
                    const lv = shown[key];
                    return (
                      <span
                        key={it.id}
                        className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${lv === 'edit' ? 'bg-emerald-100 text-emerald-800' : 'bg-sky-100 text-sky-800'}`}
                      >
                        {it.label} · {portalAccessLevelWord(lv)}
                        {it.follows ? ' · bağlı' : ''}
                      </span>
                    );
                  })}
                </div>
                {g.id === 'sub' && groups.length > 0 && (shown.rental_settlements === 'view' || shown.rental_settlements === 'edit') && (
                  <p className="text-[11px] text-slate-500 mt-1">
                    Kiralık grup: {groups.map(id => rentalOptions.find(o => o.id === id)?.label || id).join(', ')}
                  </p>
                )}
                {g.id === 'sub' && filoDepots.length > 0 && (shown.trip_settlements === 'view' || shown.trip_settlements === 'edit') && (
                  <p className="text-[11px] text-slate-500 mt-1">
                    Filo depo: {filoDepots.map(id => filoOptions.find(o => o.id === id)?.label || id).join(', ')}
                  </p>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {!locked && (
        <div className="border border-slate-200 rounded-xl">
          <button
            type="button"
            onClick={() => setPermOpen(v => !v)}
            className="w-full flex items-center justify-between gap-2 px-3 py-2 text-left"
          >
            <span className="text-xs font-bold text-slate-800">Yetki</span>
            <span className="text-[10px] text-slate-400">Ana menüyü aç, alt menüyü seç</span>
            <ChevronRight className={`w-4 h-4 text-slate-400 transition ${permOpen ? 'rotate-90' : ''}`} />
          </button>
          {permOpen && (
            <div className="border-t border-slate-100 px-3 py-2 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value=""
                  onChange={e => {
                    const preset = ACCESS_PRESETS.find(p => p.id === e.target.value);
                    if (!preset) return;
                    onAccess({ ...preset.access });
                    const open: Record<string, boolean> = {};
                    PORTAL_MENU_GROUPS.forEach(g => {
                      if (g.items.some(it => !it.follows && preset.access[it.id])) open[g.id] = true;
                    });
                    setOpenGroups(open);
                  }}
                  className="px-2 py-1.5 border border-slate-200 rounded-lg text-xs font-semibold bg-white"
                >
                  <option value="">Şablon uygula…</option>
                  {ACCESS_PRESETS.map(p => (
                    <option key={p.id} value={p.id}>{p.label}</option>
                  ))}
                </select>
                <p className="text-[10px] text-slate-500">
                  Ana menüdeki düğme alttakilerin hepsini değiştirir. Bir alt menüyü sonra ayrıca değiştirebilirsiniz.
                </p>
              </div>
              {PORTAL_MENU_GROUPS.map(g => {
                const own = g.items.filter(it => !it.follows);
                const openCount = own.filter(it => shown[it.id] === 'view' || shown[it.id] === 'edit').length;
                const groupOpen = !!openGroups[g.id];
                return (
                  <div key={g.id} className="rounded-lg border border-slate-100">
                    <div className="flex flex-wrap items-center gap-2 px-2 py-1.5">
                      <button
                        type="button"
                        onClick={() => setOpenGroups(prev => ({ ...prev, [g.id]: !groupOpen }))}
                        className="flex items-center gap-1 text-xs font-bold text-slate-800"
                      >
                        <ChevronRight className={`w-3.5 h-3.5 text-slate-400 transition ${groupOpen ? 'rotate-90' : ''}`} />
                        {g.label}
                      </button>
                      <span className="text-[10px] text-slate-400">{openCount ? `${openCount} açık` : 'kapalı'}</span>
                      <div className="ml-auto flex rounded-lg border border-slate-200 overflow-hidden">
                        {LEVELS.map(o => (
                          <button
                            key={o.label}
                            type="button"
                            onClick={() => setMany(own.map(it => it.id), o.id)}
                            className="px-2 py-1 text-[10px] font-bold bg-white text-slate-600 hover:bg-slate-100"
                          >
                            {o.id === '' ? 'Hepsini kapat' : o.id === 'view' ? 'Hepsi görür' : 'Hepsi işler'}
                          </button>
                        ))}
                      </div>
                    </div>
                    {groupOpen && (
                      <div className="border-t border-slate-100 px-2 py-1 space-y-1">
                        {g.items.map(it => {
                          const parent = it.follows ? (shown[it.follows] || '') : '';
                          const value = (it.follows ? parent : (shown[it.id] || '')) as '' | AccessLevel;
                          return (
                            <div key={it.id} className="py-1">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="text-[11px] text-slate-700">
                                  {it.label}
                                  {it.follows ? <span className="text-slate-400"> · bağlı menüyle aynı</span> : null}
                                </span>
                                <LevelPick
                                  value={value}
                                  disabled={!!it.follows}
                                  onChange={level => onAccess(writeLevel(access, it.id, level))}
                                />
                              </div>
                              {it.id === 'rental_settlements' && (value === 'view' || value === 'edit') && (
                                <div className="mt-1.5 flex flex-wrap gap-1.5">
                                  {rentalOptions.map(opt => (
                                    <button
                                      key={opt.id}
                                      type="button"
                                      onClick={() => {
                                        const next = groups.includes(opt.id) ? groups.filter(x => x !== opt.id) : [...groups, opt.id];
                                        onGroups(next);
                                      }}
                                      className={`text-[11px] font-semibold px-2 py-1 rounded-lg border ${groups.includes(opt.id) ? 'bg-[#009fe3] text-white border-[#009fe3]' : 'bg-white text-slate-600 border-slate-200'}`}
                                    >
                                      {opt.label}
                                    </button>
                                  ))}
                                </div>
                              )}
                              {it.id === 'trip_settlements' && (value === 'view' || value === 'edit') && (
                                <div className="mt-1.5 flex flex-wrap gap-1.5">
                                  {filoOptions.map(opt => (
                                    <button
                                      key={opt.id}
                                      type="button"
                                      onClick={() => {
                                        const next = filoDepots.includes(opt.id) ? filoDepots.filter(x => x !== opt.id) : [...filoDepots, opt.id];
                                        onFiloDepots(next);
                                      }}
                                      className={`text-[11px] font-semibold px-2 py-1 rounded-lg border ${filoDepots.includes(opt.id) ? 'bg-[#009fe3] text-white border-[#009fe3]' : 'bg-white text-slate-600 border-slate-200'}`}
                                    >
                                      {opt.label}
                                    </button>
                                  ))}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
