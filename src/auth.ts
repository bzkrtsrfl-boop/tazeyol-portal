import { supabase } from './supabase';

export type UserRole = 'admin' | 'reporter' | 'saha';
export type AccessLevel = 'view' | 'edit';

export const PORTAL_MODULES = [
  { id: 'rental_settlements', label: 'Kiralık araç mutabakatı' },
  { id: 'plate_rentals', label: 'Belge plaka kiraları' },
  { id: 'fleet', label: 'İç filo (öz mal)' },
  { id: 'arac_filosu', label: 'Araç filosu (künye)' },
  { id: 'profitability', label: 'Öz mal karlılık' },
  { id: 'sales_customers', label: 'Satış faturaları' },
  { id: 'dis_alim', label: 'Dış alım mutabakatı' },
  { id: 'customers', label: 'Müşteri kartları' },
  { id: 'collections', label: 'Müşteri tahsilatları' },
  { id: 'subcontractors', label: 'Hakediş faturaları' },
  { id: 'incoming_invoices', label: 'Gelen faturalar' },
  { id: 'sub_accounts', label: 'Alt yüklenici cari' },
  { id: 'sub_ibans', label: 'Alt yüklenici tanımları' },
  { id: 'payments', label: 'Banka ödeme talimatı' },
  { id: 'employees', label: 'Personel ve bordro' },
  { id: 'credit_cards', label: 'Kredi kartları' },
  { id: 'general_expenses', label: 'Genel giderler' },
  { id: 'monthly_view', label: 'Aylık görünüm' },
  { id: 'income_report', label: 'Gelir gider raporu' },
  { id: 'hal_saha', label: 'Hal saha' },
  { id: 'trip_settlements', label: 'Filo (sefer)' }
] as const;

export type PortalModuleId = (typeof PORTAL_MODULES)[number]['id'];

/** Soldaki menüyle aynı ana / alt başlıklar. follows: kendi anahtarı yok, bağlı menünün yetkisini kullanır. */
export const PORTAL_MENU_GROUPS: {
  id: string;
  label: string;
  items: { id: string; label: string; follows?: string }[];
}[] = [
  {
    id: 'money',
    label: 'Para',
    items: [
      { id: 'sales_customers', label: 'Satış faturaları' },
      { id: 'collections', label: 'Müşteri tahsilatları' },
      { id: 'customers', label: 'Müşteri kartları' },
      { id: 'credit_cards', label: 'Kredi kartları' },
      { id: 'general_expenses', label: 'Genel giderler' }
    ]
  },
  {
    id: 'sub',
    label: 'Alt yüklenici',
    items: [
      { id: 'incoming_invoices', label: 'Gelen faturalar' },
      { id: 'subcontractors', label: 'Hakediş faturaları' },
      { id: 'payments', label: 'Banka ödeme talimatı' },
      { id: 'sub_accounts', label: 'Cari kartları' },
      { id: 'sub_ibans', label: 'Alt yüklenici tanımları' },
      { id: 'rental_settlements', label: 'Kiralık araçlar' },
      { id: 'trip_settlements', label: 'Filo (sefer)' }
    ]
  },
  {
    id: 'fleet',
    label: 'Araç',
    items: [
      { id: 'arac_filosu', label: 'Araç filosu (künye)' },
      { id: 'fleet', label: 'İç filo (öz mal)' },
      { id: 'plate_rentals', label: 'Belge plaka kiraları' }
    ]
  },
  {
    id: 'reports',
    label: 'Raporlar',
    items: [
      { id: 'monthly_view', label: 'Aylık görünüm' },
      { id: 'income_report', label: 'Gelir gider raporu' },
      { id: 'profitability', label: 'Öz mal karlılık' },
      { id: 'dis_alim', label: 'Dış alım mutabakatı' },
      { id: 'hal_saha_report', label: 'Hal saha takibi', follows: 'hal_saha' }
    ]
  },
  {
    id: 'hal',
    label: 'Hal saha',
    items: [
      { id: 'hal_saha', label: 'Sefer ve tahsilat' }
    ]
  },
  {
    id: 'people',
    label: 'İnsan ve yetki',
    items: [
      { id: 'employees', label: 'Personel ve bordro' }
    ]
  }
];

export function portalAccessLevelWord(level: AccessLevel | '' | undefined) {
  if (level === 'edit') return 'görüp işler';
  if (level === 'view') return 'görür';
  return 'kapalı';
}

/** Kapalı satırda kısa özet. Yönetici ve rapor rolü menü menü seçilmez. */
export function portalAccessBrief(role: UserRole | null, stored: Record<string, AccessLevel>) {
  if (role === 'admin') return 'Tüm menüler · görüp işler';
  if (role === 'reporter') return 'Tüm menüler · görür';
  const shown = displayAccess('saha', stored);
  const names: string[] = [];
  PORTAL_MENU_GROUPS.forEach(g => {
    g.items.forEach(it => {
      if (it.follows) return;
      const lv = shown[it.id];
      if (lv === 'view' || lv === 'edit') names.push(it.label);
    });
  });
  if (!names.length) return 'Açık menü yok';
  if (names.length <= 3) return names.join(' · ');
  return `${names.slice(0, 3).join(' · ')} +${names.length - 3}`;
}

export const FINANCE_DATA_MODULES: PortalModuleId[] = [
  'sales_customers', 'dis_alim', 'collections', 'customers', 'general_expenses',
  'employees', 'payments', 'credit_cards', 'subcontractors', 'sub_accounts',
  'income_report', 'monthly_view', 'profitability'
];

export function moduleAccessLevel(
  access: Record<string, AccessLevel>,
  mod: string
): AccessLevel | '' {
  const direct = access[mod];
  if (direct === 'view' || direct === 'edit') return direct;
  return '';
}

/** Gelen fatura kendi yetkisidir. Kayıtta yoksa eski hesaplar hakediş yetkisini kullanır. */
export function incomingInvoiceAccess(access: Record<string, AccessLevel>): AccessLevel | '' {
  return moduleAccessLevel(access, 'incoming_invoices') || moduleAccessLevel(access, 'subcontractors');
}

export function roleCanView(
  role: UserRole | null,
  access: Record<string, AccessLevel>,
  mod: string
) {
  if (role === 'admin' || role === 'reporter') return true;
  if (role !== 'saha') return false;
  const a = moduleAccessLevel(access, mod);
  return a === 'view' || a === 'edit';
}

/** Kullanıcılar ekranı: yönetici İşler, rapor Görür, personel kayıtlı yetki. */
export function displayAccess(
  role: UserRole | null,
  stored: Record<string, AccessLevel>
): Record<string, AccessLevel | ''> {
  const out: Record<string, AccessLevel | ''> = {};
  PORTAL_MODULES.forEach(m => {
    if (role === 'admin') out[m.id] = 'edit';
    else if (role === 'reporter') out[m.id] = 'view';
    else out[m.id] = stored[m.id] || '';
  });
  return out;
}

export function needsFinanceData(role: UserRole | null, access: Record<string, AccessLevel>) {
  return FINANCE_DATA_MODULES.some(m => roleCanView(role, access, m));
}

export const ACCESS_PRESETS: { id: string; label: string; access: Record<string, AccessLevel> }[] = [
  { id: 'saha_kiralik', label: 'Kiralık saha', access: { rental_settlements: 'edit' } },
  { id: 'filo_sadece', label: 'Sadece iç filo', access: { fleet: 'edit' } },
  { id: 'arac_filosu_sadece', label: 'Araç filosu künye', access: { arac_filosu: 'edit' } },
  { id: 'hal_saha_sadece', label: 'Hal saha giriş (gece sefer yazar)', access: { hal_saha: 'edit' } },
  { id: 'filo_saha', label: 'Filo depo (sefer yazar)', access: { trip_settlements: 'edit' } },
  { id: 'arac', label: 'Araç sorumlusu (künye + iç filo + plaka + karlılık)', access: { arac_filosu: 'edit', fleet: 'edit', plate_rentals: 'edit', profitability: 'edit' } },
  { id: 'on_muhasebe', label: 'Ön muhasebe', access: {
    sales_customers: 'edit', dis_alim: 'edit', customers: 'edit', collections: 'edit',
    subcontractors: 'edit', sub_accounts: 'edit', sub_ibans: 'edit', trip_settlements: 'edit',
    payments: 'edit', credit_cards: 'edit', general_expenses: 'edit', employees: 'edit',
    monthly_view: 'view',
    income_report: 'view'
  } }
];

export type PortalProfile = {
  role: UserRole;
  rental_work_group: string | null;
  rental_work_groups: string[];
  filo_depots: string[];
  portal_access: Record<string, AccessLevel>;
  full_name: string | null;
  is_active: boolean;
};

export function normalizeGroups(raw: any, fallback?: string | null): string[] {
  const fromArr = Array.isArray(raw) ? raw.map((x) => String(x || '').trim()).filter(Boolean) : [];
  if (fromArr.length) return [...new Set(fromArr)];
  if (fallback) return [fallback];
  return [];
}

export function normalizeAccess(raw: any): Record<string, AccessLevel> {
  const out: Record<string, AccessLevel> = {};
  let src = raw;
  if (typeof src === 'string') {
    try { src = JSON.parse(src); } catch { return out; }
  }
  if (!src || typeof src !== 'object' || Array.isArray(src)) return out;
  Object.entries(src).forEach(([k, v]) => {
    if (v === 'view' || v === 'edit') out[k] = v;
  });
  return out;
}

export async function fetchProfile(userId: string): Promise<PortalProfile | null> {
  const selects = [
    'role, rental_work_group, rental_work_groups, filo_depots, portal_access, full_name, is_active',
    'role, rental_work_group, rental_work_groups, portal_access, full_name, is_active',
    'role, rental_work_group, portal_access, full_name',
    'role, portal_access, full_name',
    'role, rental_work_group, full_name'
  ];
  let data: any = null;
  let error: { message?: string } | null = null;
  for (const cols of selects) {
    const res = await supabase.from('profiles').select(cols).eq('id', userId).maybeSingle();
    data = res.data;
    error = res.error;
    if (!error) break;
    if (!/rental_work_groups|portal_access|filo_depots|is_active|rental_work_group/i.test(error.message || '')) break;
  }

  if (error) {
    console.error('Rol okunamadı:', error.message);
    return null;
  }

  if (data?.role === 'admin' || data?.role === 'reporter' || data?.role === 'saha') {
    const groups = normalizeGroups((data as any).rental_work_groups, (data as any).rental_work_group);
    const access = normalizeAccess((data as any).portal_access);
    return {
      role: data.role,
      rental_work_group: groups[0] || null,
      rental_work_groups: groups,
      filo_depots: normalizeGroups((data as any).filo_depots),
      portal_access: access,
      full_name: data.full_name || null,
      is_active: (data as any).is_active !== false
    };
  }

  return null;
}

export async function fetchUserRole(userId: string): Promise<UserRole | null> {
  const profile = await fetchProfile(userId);
  return profile?.role || null;
}
