import { contractorRecordsMatch, normalizeContractorKey } from './contractorIdentity';
import { isEFaturaKind, type SendKind } from './incomingHakedis';
import { roundMoney } from './money';

export type ScanDraft = {
  invoiceNo: string;
  issueDate: string;
  taxNo: string;
  contractorName: string;
  netAmount: string;
  sendKind: SendKind;
  source: 'html' | 'pdf' | 'ocr';
  note: string;
};

const BUYER_HINT = /tazeyol|alkan\s*nakliyat|flee\s*aero/i;

function flatten(s: string) {
  return String(s || '')
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\r/g, '')
    .trim();
}

function parseTrMoney(raw: string) {
  let s = String(raw || '').replace(/[₺TL]/gi, '').replace(/\s/g, '').trim();
  if (!s) return 0;
  const hasComma = s.includes(',');
  const hasDot = s.includes('.');
  if (hasComma && hasDot) {
    if (s.lastIndexOf(',') > s.lastIndexOf('.')) s = s.replace(/\./g, '').replace(',', '.');
    else s = s.replace(/,/g, '');
  } else if (hasComma) {
    const frac = s.split(',')[1] || '';
    s = frac.length === 3 ? s.replace(/,/g, '') : s.replace(',', '.');
  } else if (hasDot) {
    const frac = s.split('.')[1] || '';
    if (frac.length === 3) s = s.replace(/\./g, '');
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : 0;
}

function toIsoDate(raw: string) {
  const s = String(raw || '').trim();
  const m = s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
  if (!m) {
    const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    return iso ? `${iso[1]}-${iso[2]}-${iso[3]}` : '';
  }
  const d = m[1].padStart(2, '0');
  const mo = m[2].padStart(2, '0');
  return `${m[3]}-${mo}-${d}`;
}

function moneyNear(text: string, labels: RegExp[]) {
  const flat = flatten(text).replace(/\n+/g, '\n');
  for (const lab of labels) {
    const re = new RegExp(lab.source + '[^\\d]{0,40}(\\d{1,3}(?:\\.\\d{3})*,\\d{2}|\\d+,\\d{2})', 'i');
    const m = flat.match(re);
    if (m) {
      const n = parseTrMoney(m[1]);
      if (n > 1) return n;
    }
  }
  return 0;
}

function firstMatch(text: string, re: RegExp) {
  const m = flatten(text).match(re);
  return m ? String(m[1] || m[0]).trim() : '';
}

const TAX_LABEL = /vkn|tckn|vergi\s*kimlik|t\.?\s*c\.?\s*kimlik(?:\s*(?:no|numaras[ıi]))?/i;

function labeledTaxNos(text: string) {
  const re = new RegExp('(?:' + TAX_LABEL.source + ')[^\\d]{0,30}(\\d{10,11})', 'gi');
  return [...text.matchAll(re)].map(m => m[1]);
}

function nearBuyer(text: string, num: string) {
  const i = text.indexOf(num);
  if (i < 0) return false;
  return BUYER_HINT.test(text.slice(Math.max(0, i - 90), i + num.length + 40));
}

/** Şahısta numara TCKN (11 hane) olabilir. Alıcı (Alkan) önce yazılır; onu alma. */
function sellerTaxNo(raw: string, invoiceNo: string) {
  const compact = raw.replace(/\n/g, ' ');
  const sellerAt = raw.search(/(?:sat[ıi]c[ıi]|d[üu]zenleyen|g[öo]nderen)/i);
  const buyerAt = raw.search(/(?:al[ıi]c[ıi]|say[ıi]n)/i);
  let seller = '';
  if (sellerAt >= 0) {
    const end = buyerAt > sellerAt ? buyerAt : Math.min(raw.length, sellerAt + 600);
    seller = raw.slice(sellerAt, end);
  }
  const own = (n: string) => n && !invoiceNo.includes(n) && !nearBuyer(compact, n);
  const fromSeller = labeledTaxNos(seller).find(own);
  if (fromSeller) return fromSeller;
  const fromPage = labeledTaxNos(compact).find(own);
  return fromPage || '';
}

/** GİB e-belge HTML’indeki karekod yazısı. vkntckn satıcıdır, avkntckn alıcı. */
function gibQrFields(compact: string) {
  const grab = (key: string) => {
    const m = compact.match(new RegExp('"' + key + '"\\s*:\\s*"([^"]*)"', 'i'));
    return m ? m[1].trim() : '';
  };
  const no = grab('no').replace(/\s+/g, '').toUpperCase();
  const tax = grab('vkntckn').replace(/\D/g, '');
  const tarih = toIsoDate(grab('tarih'));
  const senaryo = grab('senaryo').toUpperCase();
  const net = Number(String(grab('malhizmettoplam')).replace(/\s/g, '').replace(',', '.'));
  const taxOk = tax.length === 10 || tax.length === 11;
  if (!no && !taxOk && !tarih) return null;
  return {
    no,
    tax: taxOk ? tax : '',
    tarih,
    senaryo,
    net: Number.isFinite(net) && net > 1 ? roundMoney(net) : 0
  };
}

function looksLikePartyName(line: string) {
  const s = line.replace(/\s+/g, ' ').trim();
  if (s.length < 5 || s.length > 90) return false;
  if (BUYER_HINT.test(s)) return false;
  if (/^(tel|fax|web|e-?posta|vergi|tckn|vkn|mersis|ticaret|sicil|senaryo|fatura|ettn|s[ıi]ra)\b/i.test(s)) return false;
  if (/\b(tckn|vkn)\s*:/i.test(s)) return false;
  if (/^\d[\d\s./-]*$/.test(s)) return false;
  if (/[{\[]/.test(s)) return false;
  const company = /\b(a\.?\s*ş\.?|ltd|şti|sti|limited|anonim|nakliyat|ticaret)\b/i.test(s);
  const address = /\b(mah(alle|\.)?|cad(de|\.)?|sok(ak|\.)?|sk\.|bulvar|no\s*:|kap[ıi]\s*no|istanbul|ankara|izmir)\b/i.test(s);
  if (address && !company) return false;
  return /[A-Za-zÇĞİÖŞÜçğıöşü]{3,}/.test(s);
}

/** PDF tek satıra yapışır. SAYIN’dan önceki ilk ad satıcıdır. */
function sellerNameBeforeBuyer(compact: string) {
  if (!/say[ıi]n/i.test(compact)) return '';
  let head = compact.split(/say[ıi]n/i)[0] || '';
  head = head.split(/e-?\s*ar[sş]iv|e-?\s*fatura/i)[0] || head;
  const stop = /^(mah(alle)?|cad(de)?|sok(ak)?|sk|no|kap[ıi]|tel|fax|vergi|tckn|vkn|web|e-?posta|sultan|istanbul|ankara|izmir)\b/i;
  const words: string[] = [];
  for (const w of head.trim().split(/\s+/)) {
    const bare = w.replace(/[.:;,]+$/g, '');
    if (!bare) continue;
    if (/^(e-?belge|fatura|ettn|gib|qr|kod)$/i.test(bare)) continue;
    if (stop.test(bare) || /^\d/.test(bare)) break;
    words.push(bare);
    if (words.length >= 5) break;
  }
  const name = words.join(' ').trim();
  return looksLikePartyName(name) ? name : '';
}

function sellerTaxBeforeBuyer(compact: string) {
  if (!/say[ıi]n/i.test(compact)) return '';
  const head = compact.split(/say[ıi]n/i)[0] || '';
  return labeledTaxNos(head).find(n => n.length === 10 || n.length === 11) || '';
}

/** Etiket yoksa satıcı, SAYIN / e-Arşiv satırından önceki ilk isimdir. */
function sellerNameFromLines(raw: string) {
  if (!/say[ıi]n/i.test(raw) || !/e-?\s*ar[sş]iv|e-?\s*fatura|vkntckn/i.test(raw)) return '';
  const lines = raw.split(/\n+/).map(s => s.replace(/\|/g, ' ').replace(/\s+/g, ' ').trim()).filter(Boolean);
  const stop = lines.findIndex(l =>
    /^say[ıi]n$/i.test(l) || /^e-?\s*ar[sş]iv/i.test(l) || /^e-?\s*fatura/i.test(l) || l.includes('{')
  );
  const head = stop > 0 ? lines.slice(0, stop) : lines.slice(0, 12);
  return head.find(looksLikePartyName) || '';
}

/** Fotoğraf okuma GIB numarasını böler: "GİB 2026 000000013". */
function gibInvoiceNo(compact: string) {
  const m = compact.match(/G\s*[İI1l|]\s*B(?:[\s.:_-]*\d){10,}/i);
  if (!m) return '';
  const digits = m[0].replace(/\D/g, '');
  return digits.length >= 10 ? `GIB${digits}` : '';
}

export function parseInvoiceText(text: string, hint: ScanDraft['source']): ScanDraft {
  const raw = flatten(text);
  const compact = raw.replace(/\n/g, ' ');

  let invoiceNo = gibInvoiceNo(compact)
    || firstMatch(compact, /\b(GIB\d{10,})\b/i)
    || firstMatch(compact, /(?:fatura\s*(?:no|numaras[ıi]?)\s*[:.]?\s*)([A-ZÇĞİÖŞÜ]{2,5}\d{8,})/i)
    || firstMatch(compact, /\b([A-Z]{2,5}\d{10,})\b/);
  invoiceNo = invoiceNo.replace(/\s+/g, '').toUpperCase();

  let issueDate = '';
  const dateNear = compact.match(/(?:d[üu]zenleme|fatura)\s*tarih[iı]?\s*[:.]?\s*(\d{1,2}[./-]\d{1,2}[./-]\d{4})/i);
  if (dateNear) issueDate = toIsoDate(dateNear[1]);
  if (!issueDate) {
    const any = compact.match(/\b(\d{2}[./-]\d{2}[./-]\d{4})\b/);
    if (any) issueDate = toIsoDate(any[1]);
  }

  let taxNo = sellerTaxNo(raw, invoiceNo);

  let contractorName = '';
  const satici = raw.match(/(?:sat[ıi]c[ıi]|d[üu]zenleyen|g[öo]nderen)\s*[:\n]?\s*([A-ZÇĞİÖŞÜa-zçğıöşü0-9 .,'’\-/]{5,80})/i);
  if (satici && !BUYER_HINT.test(satici[1])) contractorName = satici[1].trim();
  if (!contractorName) {
    const unvan = raw.match(/unvan[ıi]?\s*[:\n]\s*([A-ZÇĞİÖŞÜa-zçğıöşü0-9 .,'’\-/]{5,80})/i);
    if (unvan && !BUYER_HINT.test(unvan[1])) contractorName = unvan[1].trim();
  }
  if (!contractorName) contractorName = sellerNameFromLines(raw);
  if (!contractorName) contractorName = sellerNameBeforeBuyer(compact);

  const qr = gibQrFields(compact);
  if (qr?.no) invoiceNo = qr.no;
  if (qr?.tarih) issueDate = qr.tarih;
  if (qr?.tax) taxNo = qr.tax;
  else {
    const beforeBuyer = sellerTaxBeforeBuyer(compact);
    if (beforeBuyer) taxNo = beforeBuyer;
  }

  const net = moneyNear(raw, [
    /mal\s*hizmet\s*toplam/,
    /vergiler\s*hari[cç]/,
    /kdv\s*hari[cç]/,
    /matrah/,
    /ara\s*toplam/
  ]);
  const gross = moneyNear(raw, [
    /[öo]denecek\s*tutar/,
    /tahsil\s*edilecek/,
    /genel\s*toplam/,
    /vergiler\s*dahil/
  ]);
  let netOut = net;
  if (qr && qr.net > 0.01) netOut = qr.net;
  else if (netOut < 0.01 && gross > 0.01) netOut = roundMoney(gross / 1.16);

  let sendKind: SendKind = 'E-ARŞİV';
  if (qr?.senaryo) sendKind = /EARSIV/.test(qr.senaryo) ? 'E-ARŞİV' : 'E-FATURA';
  else if (isEFaturaKind(compact) && !/e[\s-]*ar[sş]iv/i.test(compact)) sendKind = 'E-FATURA';
  else if (/e[\s-]*fatura/i.test(compact) && !/e[\s-]*ar[sş]iv/i.test(compact)) sendKind = 'E-FATURA';
  else if (invoiceNo && !invoiceNo.startsWith('GIB')) sendKind = 'E-FATURA';

  const filled = [invoiceNo, issueDate, taxNo, contractorName, netOut > 0 ? '1' : ''].filter(Boolean).length;
  return {
    invoiceNo,
    issueDate,
    taxNo,
    contractorName: contractorName.replace(/\s+/g, ' ').trim(),
    netAmount: netOut > 0 ? String(roundMoney(netOut)) : '',
    sendKind,
    source: hint,
    note: filled ? `${filled} alan okundu (${hint}). Kaydetmeden kontrol edin.` : 'Metin çıktı ama fatura alanları net değil. Elle yazın.'
  };
}

export function parseHtmlInvoice(html: string) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('script, style').forEach(el => el.remove());
  const text = flatten(doc.body?.innerText || doc.body?.textContent || html);
  const draft = parseInvoiceText(text, 'html');
  if (!draft.contractorName) {
    const cells = [...doc.querySelectorAll('td, th')]
      .filter(el => !el.querySelector('td, th'))
      .map(el => flatten(el.textContent || ''))
      .filter(Boolean);
    const stop = cells.findIndex(t => /^say[ıi]n$/i.test(t) || /e-?\s*ar[sş]iv|e-?\s*fatura/i.test(t));
    const head = stop > 0 ? cells.slice(0, stop) : cells.slice(0, 8);
    const name = head.find(looksLikePartyName);
    if (name) {
      draft.contractorName = name;
      const counted = draft.note.match(/^(\d+) alan/);
      if (counted) draft.note = draft.note.replace(/^\d+/, String(Number(counted[1]) + 1));
    }
  }
  return draft;
}

export function matchScanCard(cards: any[], draft: ScanDraft) {
  const tax = String(draft.taxNo || '').replace(/\D/g, '');
  if (tax) {
    const hit = (cards || []).find((c: any) => String(c.tax_no || '').replace(/\D/g, '') === tax);
    if (hit) return hit;
  }
  const name = String(draft.contractorName || '').trim();
  if (!name || normalizeContractorKey(name).length < 4) return null;
  return (cards || []).find((c: any) =>
    contractorRecordsMatch(name, String(c.name || c.company_name || ''))
  ) || null;
}

async function pdfText(buf: ArrayBuffer) {
  const pdfjs = await import('pdfjs-dist');
  const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  const doc = await pdfjs.getDocument({ data: buf }).promise;
  let text = '';
  const max = Math.min(doc.numPages, 2);
  for (let i = 1; i <= max; i++) {
    const page = await doc.getPage(i);
    const content = await page.getTextContent();
    text += content.items.map((it: any) => String(it.str || '')).join(' ') + '\n';
  }
  return { text, pdfjs, doc };
}

async function pdfToImage(doc: any) {
  const page = await doc.getPage(1);
  const viewport = page.getViewport({ scale: 2 });
  const canvas = document.createElement('canvas');
  canvas.width = viewport.width;
  canvas.height = viewport.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  await page.render({ canvasContext: ctx, viewport }).promise;
  return canvas.toDataURL('image/png');
}

async function ocrImage(src: File | string) {
  const { createWorker } = await import('tesseract.js');
  const worker = await createWorker('tur+eng');
  try {
    const { data } = await worker.recognize(src);
    return String(data?.text || '');
  } finally {
    await worker.terminate();
  }
}

export async function scanIncomingFile(file: File): Promise<ScanDraft> {
  const name = (file.name || '').toLowerCase();
  const type = (file.type || '').toLowerCase();

  if (type.includes('html') || name.endsWith('.html') || name.endsWith('.htm')) {
    const html = await file.text();
    return parseHtmlInvoice(html);
  }

  if (type.includes('pdf') || name.endsWith('.pdf')) {
    const buf = await file.arrayBuffer();
    try {
      const { text, doc } = await pdfText(buf);
      if (flatten(text).length >= 80) return parseInvoiceText(text, 'pdf');
      const img = await pdfToImage(doc);
      if (!img) return parseInvoiceText(text, 'pdf');
      const ocr = await ocrImage(img);
      return parseInvoiceText(`${text}\n${ocr}`, 'ocr');
    } catch (err: any) {
      return {
        invoiceNo: '',
        issueDate: '',
        taxNo: '',
        contractorName: '',
        netAmount: '',
        sendKind: 'E-ARŞİV',
        source: 'pdf',
        note: /failed to fetch|dynamically imported/i.test(String(err?.message || ''))
          ? 'PDF okunamadı. Sayfa eski sürümde kalmış. Bir kez yenileyip aynı dosyayı tekrar okutun.'
          : 'PDF okunamadı: ' + (err?.message || 'dosyayı görüntü olarak deneyin')
      };
    }
  }

  if (type.startsWith('image/') || /\.(jpe?g|png|webp|gif|bmp)$/i.test(name)) {
    const ocr = await ocrImage(file);
    return parseInvoiceText(ocr, 'ocr');
  }

  const asText = await file.text().catch(() => '');
  if (asText && /<html/i.test(asText)) return parseHtmlInvoice(asText);
  if (asText.length > 40) return parseInvoiceText(asText, 'html');
  return {
    invoiceNo: '',
    issueDate: '',
    taxNo: '',
    contractorName: '',
    netAmount: '',
    sendKind: 'E-ARŞİV',
    source: 'ocr',
    note: 'Bu dosya türü denemede yok. HTML, PDF veya fotoğraf atın.'
  };
}
