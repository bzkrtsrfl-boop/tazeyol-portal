/** Portal ve mutabakat fişi için tek kurumsal kimlik. */
export const COMPANY_IDENTITY = {
  brand: 'Tazeyol',
  brandTag: 'Soğuk Zincir Lojistiği',
  legalName: 'Alkan Nakliyat Gıda Otomotiv Tekstil Ticaret Limited Şirketi',
  shortName: 'Alkan Nakliyat',
  address: 'Emek Mh. Sütlüce Sk. No:28/B Sancaktepe - İstanbul',
  district: 'Sultanbeyli',
  phone: '054 038 0536',
  tagline: 'Tazeyol gücünü Alkan Nakliyat’tan almaktadır.',
  tazeyolLogo: '/logo.png',
  alkanLogo: '/alkan-logo.png'
} as const;

function pdfEsc(s: any) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Bütün PDF’lerin üst şeridi. Solda Tazeyol, ortada başlık, sağda Alkan, altta mavi çizgi. */
export function pdfBrandHeaderHtml(title: string, subtitle = '') {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const sub = subtitle
    ? `<div style="font-size:18px;font-weight:800;margin-top:4px">${pdfEsc(subtitle)}</div>`
    : '';
  return `<div style="display:flex;justify-content:space-between;align-items:center;gap:24px;border-bottom:2px solid #009fe3;padding-bottom:12px">
      <img src="${origin}${COMPANY_IDENTITY.tazeyolLogo}" alt="Tazeyol" style="height:48px;object-fit:contain" />
      <div style="text-align:center">
        <div style="font-size:11px;font-weight:900;letter-spacing:2px;color:#009fe3">${pdfEsc(title)}</div>
        ${sub}
      </div>
      <img src="${origin}${COMPANY_IDENTITY.alkanLogo}" alt="Alkan Nakliyat" style="height:48px;object-fit:contain" />
    </div>`;
}
