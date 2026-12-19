// 작은 도우미 함수 모음 (전화번호 정리, 무게 표기, 날짜, 검색)

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

export const esc = (v) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ---------- 전화번호 ---------- */
export const phoneDigits = (v) => String(v ?? '').replace(/\D/g, '');

// '010-9932 8930', '01099328930', '1099328930'(엑셀에서 0이 빠진 경우) → '010-9932-8930'
export function formatPhone(v) {
  let d = phoneDigits(v);
  if (/^1[016789]\d{7,8}$/.test(d)) d = '0' + d; // 엑셀이 앞자리 0을 지운 번호
  if (d.length === 11) return d.replace(/^(\d{3})(\d{4})(\d{4})$/, '$1-$2-$3');
  if (d.length === 10) {
    if (d.startsWith('02')) return d.replace(/^(\d{2})(\d{4})(\d{4})$/, '$1-$2-$3');
    return d.replace(/^(\d{3})(\d{3})(\d{4})$/, '$1-$2-$3');
  }
  if (d.length === 9 && d.startsWith('02')) return d.replace(/^(\d{2})(\d{3})(\d{4})$/, '$1-$2-$3');
  if (d.length === 8 && /^1[5-9]/.test(d)) return d.replace(/^(\d{4})(\d{4})$/, '$1-$2');
  return String(v ?? '').trim();
}

/* ---------- 우편번호 ---------- */
// 엑셀에서 숫자로 바뀌어 앞자리 0이 빠진 우편번호(4자리)를 5자리로 되돌림
export function formatZip(v) {
  const d = phoneDigits(v);
  if (!d) return '';
  if (d.length === 4) return '0' + d;
  return d;
}

/* ---------- 무게 ---------- */
// ('10키로', 36) → '10키로 (36개)' / 과수가 비면 '10키로'
export function formatWeight(base, count) {
  const b = String(base ?? '').trim();
  const n = phoneDigits(count);
  if (!b) return n ? `(${n}개)` : '';
  return n ? `${b} (${Number(n)}개)` : b;
}

// '10키로 (36개)' → { base:'10키로', count:'36' }
export function parseWeight(s) {
  const t = normalizeWeight(s);
  const m = t.match(/^(.*?)\s*\((\d+)개\)$/);
  return m ? { base: m[1].trim(), count: m[2] } : { base: t, count: '' };
}

// 엑셀에서 가져온 여러 표기를 통일: '10kg', '10 키로', '10키로36과', '10키로(36)' → '10키로 (36개)'
export function normalizeWeight(s) {
  let t = String(s ?? '').trim();
  if (!t) return '';
  t = t.replace(/\s*(kg|KG|Kg|킬로그램|킬로|키로)\s*/g, '키로');
  const m = t.match(/^(\d+(?:\.\d+)?)키로\s*\(?\s*(\d+)\s*(?:개|과)?\s*\)?$/);
  if (m) return `${m[1]}키로 (${Number(m[2])}개)`;
  const m2 = t.match(/^(\d+(?:\.\d+)?)키로$/);
  if (m2) return `${m2[1]}키로`;
  return t;
}

/* ---------- 날짜 ---------- */
const pad = (n) => String(n).padStart(2, '0');
export const dateKey = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const monthKey = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
export function prettyDate(k) {
  if (!k) return '';
  const [y, m, d] = k.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  const w = '일월화수목금토'[dt.getDay()];
  const t = dateKey();
  if (k === t) return `오늘 · ${m}월 ${d}일 (${w})`;
  const yd = new Date(); yd.setDate(yd.getDate() - 1);
  if (k === dateKey(yd)) return `어제 · ${m}월 ${d}일 (${w})`;
  return `${y !== new Date().getFullYear() ? y + '년 ' : ''}${m}월 ${d}일 (${w})`;
}
export const shortDate = (k) => (k ? `${Number(k.slice(5, 7))}.${Number(k.slice(8, 10))}` : '');

/* ---------- 검색 (초성 검색 지원: ㅂㅈㅅ → 박정숙) ---------- */
const CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
export function chosung(s) {
  return [...String(s ?? '')].map((ch) => {
    const c = ch.charCodeAt(0) - 0xac00;
    return c >= 0 && c <= 11171 ? CHO[Math.floor(c / 588)] : ch;
  }).join('');
}
const isChoOnly = (q) => /^[ㄱ-ㅎ]+$/.test(q);
export function matches(q, ...texts) {
  const query = String(q ?? '').replace(/\s/g, '').toLowerCase();
  if (!query) return false;
  return texts.some((t) => {
    const s = String(t ?? '').replace(/\s/g, '').toLowerCase();
    if (!s) return false;
    if (s.includes(query)) return true;
    if (isChoOnly(query)) return chosung(s).includes(query);
    return phoneDigits(query).length >= 4 && phoneDigits(s).includes(phoneDigits(query));
  });
}
