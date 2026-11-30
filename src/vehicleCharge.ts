export type VehicleChargeKind = 'muayene' | 'sigorta' | 'kasko';

const CHARGE_TAG: Record<VehicleChargeKind, string> = {
  muayene: 'MUAYENE',
  sigorta: 'SIGORTA',
  kasko: 'KASKO'
};

export function vehicleChargeTag(kind: VehicleChargeKind) {
  return `[${CHARGE_TAG[kind]}]`;
}

export function inferVehicleChargeKind(inv: any): VehicleChargeKind | '' {
  const hay = `${inv?.invoice_no || ''} ${inv?.description || ''}`;
  const t = hay.toLocaleLowerCase('tr-TR')
    .replace(/ı/g, 'i')
    .replace(/ü/g, 'u')
    .replace(/ö/g, 'o')
    .replace(/ş/g, 's')
    .replace(/ç/g, 'c')
    .replace(/ğ/g, 'g');
  if (/\[MUAYENE\]/i.test(hay) || t.includes('muayene') || t.includes('tuvturk') || t.includes('tu v turk')) return 'muayene';
  if (/\[KASKO\]/i.test(hay) || t.includes('kasko')) return 'kasko';
  if (/\[SIGORTA\]/i.test(hay) || t.includes('sigorta')) return 'sigorta';
  return '';
}

export function stripVehicleChargeTags(title: string) {
  return String(title || '')
    .replace(/\[(MUAYENE|SIGORTA|KASKO)\]/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function calendarDayFromValue(d: any) {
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

/** Plaka kartı hareket türü: MTV, kasko, trafik sigortası, muayene, ceza… */
export function classifyVehicleMovement(inv: any) {
  const hay = `${inv?.invoice_no || ''} ${inv?.description || ''} ${inv?.category || ''}`;
  const t = hay.toLocaleLowerCase('tr-TR');
  if (t.includes('mtv') || t.includes('motorlu tasit') || t.includes('motorlu taşıt')) return 'mtv';
  const charge = inferVehicleChargeKind(inv);
  if (charge) return charge;
  const cat = String(inv?.category || '');
  if (cat === 'traffic_fines') return 'ceza';
  if (cat === 'taxes_sgk') return 'mtv';
  if (cat === 'insurance_inspection') {
    if (t.includes('tuvturk') || t.includes('muayene')) return 'muayene';
    if (t.includes('kasko')) return 'kasko';
    return 'sigorta';
  }
  return cat;
}

export function vehicleMovementLabel(kind: string) {
  if (kind === 'mtv') return 'MTV';
  if (kind === 'kasko') return 'Kasko';
  if (kind === 'sigorta') return 'Trafik sigortası';
  if (kind === 'muayene') return 'Muayene';
  if (kind === 'ceza') return 'Trafik cezası';
  return '';
}

export function vehicleMovementDate(inv: any) {
  const kind = classifyVehicleMovement(inv);
  if (kind === 'ceza') return calendarDayFromValue(inv?.due_date || inv?.issue_date || inv?.created_at);
  return calendarDayFromValue(inv?.issue_date || inv?.due_date || inv?.created_at);
}
