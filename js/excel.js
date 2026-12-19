// 엑셀(.xlsx) 만들기 · 읽기 — 주상우체국 발송목록 양식
// 라이브러리: vendor/xlsx.bundle.js (xlsx-js-style 1.2.0 = SheetJS + 셀 서식)
import { formatPhone, formatZip, normalizeWeight, dateKey } from './utils.js';

const XLSX = () => window.XLSX;
export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export const HEADERS = ['', '이름', '우편번호', '받는주소', '휴대전화', '무게', '보내는사람'];

// 보내는사람 칸: 실제 양식 그대로
// {대표 이름}(보내는사람 : {이름}, {전화},\n{발송지 주소})   ← 값은 ⚙️ 설정에서
export function senderCell(name, phone, settings) {
  return `${settings.labelOwner}(보내는사람 : ${name}, ${phone},\n${settings.originAddress})`;
}

const border = { style: 'thin', color: { rgb: 'BFBFBF' } };
const BORDER = { top: border, bottom: border, left: border, right: border };
const ST_HEAD = {
  font: { bold: true, sz: 11 },
  fill: { patternType: 'solid', fgColor: { rgb: 'F2E6D9' } },
  alignment: { horizontal: 'center', vertical: 'center' },
  border: BORDER,
};
const ST_CELL = { alignment: { vertical: 'center', wrapText: true }, border: BORDER, font: { sz: 11 } };
const ST_TEXT = { ...ST_CELL, numFmt: '@' };

// shipments → 행 (수량만큼 같은 행을 복제)
export function shipmentRows(shipments, settings) {
  const rows = [];
  shipments.forEach((s) => {
    const n = Math.max(1, Number(s.qty) || 1);
    for (let i = 0; i < n; i++) {
      rows.push(['', s.name, s.zip || '', s.address, formatPhone(s.phone), s.weight, senderCell(s.senderName, s.senderPhone, settings)]);
    }
  });
  return rows;
}

export function buildWorkbook(shipments, settings, sheetName) {
  const X = XLSX();
  const rows = shipmentRows(shipments, settings);
  const ws = {};
  const put = (r, c, v, style) => {
    const ref = X.utils.encode_cell({ r, c });
    ws[ref] = { t: 's', v: String(v ?? ''), s: style };
    if (style === ST_TEXT) ws[ref].z = '@'; // 텍스트 형식: 전화번호·우편번호 앞자리 0 보존
  };
  HEADERS.forEach((h, c) => put(0, c, h, ST_HEAD));
  rows.forEach((row, i) => {
    row.forEach((v, c) => put(i + 1, c, v, c === 2 || c === 4 ? ST_TEXT : ST_CELL));
  });
  ws['!ref'] = X.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: Math.max(rows.length, 1), c: HEADERS.length - 1 } });
  ws['!cols'] = [{ wch: 3 }, { wch: 10 }, { wch: 9 }, { wch: 46 }, { wch: 15 }, { wch: 15 }, { wch: 44 }];
  ws['!rows'] = [{ hpt: 22 }, ...rows.map(() => ({ hpt: 36 }))];
  const wb = X.utils.book_new();
  X.utils.book_append_sheet(wb, ws, sheetName);
  return { wb, rowCount: rows.length };
}

export function workbookToFile(wb, fileName) {
  const buf = XLSX().write(wb, { bookType: 'xlsx', type: 'array' });
  return new File([buf], fileName, { type: XLSX_MIME });
}

/* ---------- 기존 발송목록 엑셀 읽기 ---------- */
// 헤더 글자로 열 위치를 찾고, 못 찾으면 양식대로 B~G 로 읽어요
function findCols(header) {
  const at = (re, fb) => {
    const i = header.findIndex((h) => re.test(String(h || '').replace(/\s/g, '')));
    return i >= 0 ? i : fb;
  };
  return {
    name: at(/^(이름|받는분|성명|수취인)/, 1),
    zip: at(/우편/, 2),
    address: at(/주소/, 3),
    phone: at(/(전화|휴대|연락)/, 4),
    weight: at(/(무게|중량|품목)/, 5),
    sender: at(/보내/, 6),
  };
}

function parseSender(v) {
  const m = String(v || '').match(/보내는\s*사람\s*:\s*([^,]+),\s*([0-9\-\s]+)/);
  return m ? { name: m[1].trim(), phone: formatPhone(m[2]) } : null;
}

function guessDate(fileName, sheetName) {
  const f = String(fileName).match(/(20\d{2})[-_.]?(\d{2})[-_.]?(\d{2})/);
  if (f) return `${f[1]}-${f[2]}-${f[3]}`;
  const s = String(sheetName).match(/(20\d{2})[-_.]?(\d{1,2})/);
  if (s) return `${s[1]}-${String(s[2]).padStart(2, '0')}-01`;
  return dateKey();
}

// 결과: [{ name, zip, address, phone, weight, sender:{name,phone}|null, date }]
export async function readShipFile(file) {
  const X = XLSX();
  const wb = X.read(await file.arrayBuffer(), { type: 'array' });
  const out = [];
  wb.SheetNames.forEach((sn) => {
    const rows = X.utils.sheet_to_json(wb.Sheets[sn], { header: 1, raw: false, defval: '' });
    if (!rows.length) return;
    const hi = rows.findIndex((r) => r.some((c) => /^(이름|받는분|성명)$/.test(String(c).replace(/\s/g, ''))));
    const cols = findCols(hi >= 0 ? rows[hi] : []);
    const date = guessDate(file.name, sn);
    rows.slice(hi >= 0 ? hi + 1 : 0).forEach((r) => {
      const name = String(r[cols.name] || '').trim();
      const address = String(r[cols.address] || '').trim();
      const phone = formatPhone(r[cols.phone]);
      if (!name || !address || name === '이름') return;
      out.push({
        name, address, phone,
        zip: formatZip(r[cols.zip]),
        weight: normalizeWeight(r[cols.weight]),
        sender: parseSender(r[cols.sender]),
        date,
      });
    });
  });
  return out;
}
