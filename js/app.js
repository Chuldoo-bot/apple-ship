// 거창사과 발송목록 — 화면 동작
import { store } from './storage.js';
import {
  uid, esc, formatPhone, phoneDigits, formatZip, formatWeight, parseWeight, normalizeWeight,
  dateKey, monthKey, prettyDate, shortDate, matches,
} from './utils.js';
import { buildWorkbook, workbookToFile, readShipFile, senderCell } from './excel.js';

const $ = (s, el = document) => el.querySelector(s);
const WEIGHTS = ['10키로', '5키로'];

/* ---------- 화면 상태 ---------- */
const S = {
  tab: 'ship',
  q: '',
  pickName: null, pickId: null,
  newMode: false,
  nf: { name: '', company: '', phone: '', zip: '', address: '', save: true },
  wBase: '10키로', wCustom: '', count: '',
  senderId: null, qty: 1, favEdit: false,
  sendFilter: 'unsent', sel: new Set(), fileName: '',
  bookQ: '',
  statYear: new Date().getFullYear(),
};

const contacts = () => store.list('contacts');
const shipments = () => store.list('shipments');
const senders = () => store.list('senders');
const cfg = () => store.settings;
const today = () => dateKey();
const boxes = (list) => list.reduce((a, s) => a + (Number(s.qty) || 1), 0);
const sender = (id) => senders().find((x) => x.id === id) || senders()[0];
const contactById = (id) => contacts().find((c) => c.id === id);
const weightNow = () => formatWeight(S.wBase === '직접' ? S.wCustom : S.wBase, S.count);
const short = (a) => String(a || '').split(/\s+/).slice(0, 3).join(' ');
const last4 = (p) => phoneDigits(p).slice(-4);
const defaultFileName = () => `${new Date().getFullYear()}_사과_${today()}.xlsx`;

/* ---------- 알림 · 창 ---------- */
let toastT;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.classList.add('on');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 2400);
}
function openModal(html, onMount) {
  $('#mbox').innerHTML = html;
  $('#modal').classList.add('on');
  if (!history.state || !history.state.modal) history.pushState({ modal: 1 }, '');
  onMount && onMount($('#mbox'));
}
function closeModal(fromBack) {
  if (!$('#modal').classList.contains('on')) return;
  if ($('#modal').dataset.lock) { if (fromBack) history.pushState({ modal: 1 }, ''); return; }
  $('#modal').classList.remove('on');
  $('#mbox').innerHTML = '';
  if (!fromBack && history.state && history.state.modal) history.back();
}
window.addEventListener('popstate', () => closeModal(true)); // 안드로이드 뒤로가기 = 창 닫기

/* ---------- 머리 ---------- */
function renderHero() {
  const h = $('#hero');
  const owner = esc(cfg().labelOwner);
  const gear = '<button class="gear" data-settings aria-label="설정">⚙️</button><div class="apple" aria-hidden="true"></div>';
  if (S.tab === 'ship') {
    const t = shipments().filter((s) => s.date === today());
    const un = shipments().filter((s) => !s.sentAt);
    h.className = 'hero big';
    h.innerHTML = `<small>거창사과 · ${owner ? owner + ' 과수원' : '처음 설정이 필요해요'}${syncBadge()}</small><h1>오늘의 사과 발송</h1>${gear}
      <div class="cnt"><span>오늘 등록</span><b>${boxes(t)} 상자</b><em>안 보낸 ${boxes(un)}상자</em></div>`;
    return;
  }
  h.className = 'hero';
  const T = {
    send: ['엑셀 보내기', '등록한 발송 건을 엑셀로 만들어 카톡·메일·문자로'],
    book: ['주소록', `${new Set(contacts().map((c) => c.name)).size}분 · 주소 ${contacts().length}곳`],
    stats: ['발송 현황', '누가 얼마나 받았는지 한눈에'],
  }[S.tab];
  h.innerHTML = `<small>거창사과 · ${owner} 과수원</small><h1>${T[0]}</h1><p class="sub">${esc(T[1])}</p>${gear}`;
}

/* ---------- ① 발송 등록 ---------- */
function shipCard(s) {
  return `<div class="card" data-edit-ship="${s.id}">
    <div class="r1"><b>${esc(s.name)}${s.company ? `<small>${esc(s.company)}</small>` : ''}</b><span class="w">${esc(s.weight)}</span></div>
    <p>${esc(short(s.address))} · ${esc(s.phone)}</p>
    <div class="r2"><span>보내는 사람 · ${esc(s.senderName)} <span class="st ${s.sentAt ? 'y' : 'n'}">${s.sentAt ? '엑셀 보냄' : '안 보냄'}</span></span>
      <span class="qty"><button data-sq="-1" data-id="${s.id}" aria-label="한 상자 빼기">−</button><b>${s.qty}상자</b><button data-sq="1" data-id="${s.id}" aria-label="한 상자 더">＋</button></span></div>
  </div>`;
}
function renderShip() {
  const list = shipments().filter((s) => s.date === today()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const oldUnsent = shipments().filter((s) => !s.sentAt && s.date !== today());
  $('#v-ship').innerHTML = `
    ${oldUnsent.length ? `<div class="notice"><span>지난 날 등록하고 <b>아직 안 보낸 ${boxes(oldUnsent)}상자</b>가 있어요</span><button data-tab="send">보내러 가기 ›</button></div>` : ''}
    <h2 class="sec-t"><span>오늘 등록한 발송</span><span>${list.length ? `${boxes(list)}상자` : ''}</span></h2>
    ${list.length ? list.map(shipCard).join('') : '<div class="empty"><span class="ap">🧺</span>아직 오늘 등록한 발송이 없어요.<br>아래에서 받는 분을 찾아 주세요.</div>'}`;
}

function recentContacts() {
  const seen = new Set(), out = [];
  shipments().slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt)).forEach((s) => {
    const c = s.contactId && contactById(s.contactId);
    if (c && !seen.has(c.name)) { seen.add(c.name); out.push(c); }
  });
  contacts().slice().sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || '')).forEach((c) => {
    if (!seen.has(c.name)) { seen.add(c.name); out.push(c); }
  });
  return out.slice(0, 12);
}

function renderSheet() {
  const sh = $('#sheet');
  if (S.tab !== 'ship') { sh.classList.add('hide'); return; }
  sh.classList.remove('hide');
  const active = S.pickName || S.newMode;
  let html = '<div class="grab"></div>';
  if (!active) {
    html += `<div class="srch"><span>🔍</span><input id="q" type="search" enterkeyhint="search" autocomplete="off" placeholder="받는 분 이름·회사 (초성도 OK)" value="${esc(S.q)}"></div>
      <div id="sugg"></div>
      <div class="chips scroll recent" id="recent">
        ${recentContacts().map((c) => `<button class="chip" data-pick="${c.id}">${esc(c.name)}</button>`).join('')}
        <button class="chip add" data-newmode>＋ 새로운 분</button>
      </div>`;
  } else {
    if (S.pickName) {
      const same = contacts().filter((c) => c.name === S.pickName);
      html += `<div class="picked"><div class="ph"><b>${esc(S.pickName)}</b><button data-unpick>✕ 다시 찾기</button></div>
        ${same.map((c) => `<label class="addr"><input type="radio" name="addr" data-pickid="${c.id}" ${c.id === S.pickId ? 'checked' : ''}>
          <div>${c.company ? `<b>${esc(c.company)}</b> ` : ''}${c.zip ? `(${esc(c.zip)}) ` : ''}${esc(c.address)}<small>${esc(c.phone)}${c.weight ? ` · 기본 ${esc(c.weight)}` : ''}</small></div>
          <button class="del" data-del-contact="${c.id}" aria-label="이 주소 삭제">🗑</button></label>`).join('')}
        <button class="link" data-newsame>＋ ${esc(S.pickName)}님 새 주소 추가</button></div>`;
    } else {
      const f = S.nf;
      html += `<div class="nf"><h4>새로운 분 입력<button data-cancelnew>✕ 취소</button></h4>
        <label class="fld"><span>이름 <i>*</i></span><input id="nfName" value="${esc(f.name)}" autocomplete="off"></label>
        <label class="fld"><span>회사명 / 구분</span><input id="nfCompany" value="${esc(f.company)}" autocomplete="off"></label>
        <label class="fld"><span>휴대전화 <i>*</i></span><input id="nfPhone" type="tel" inputmode="tel" value="${esc(f.phone)}" placeholder="010-0000-0000" autocomplete="off"></label>
        <label class="fld"><span>우편번호</span><input id="nfZip" inputmode="numeric" value="${esc(f.zip)}" placeholder="5자리" autocomplete="off"></label>
        <label class="fld"><span>받는 주소 <i>*</i></span><textarea id="nfAddr" rows="2">${esc(f.address)}</textarea></label>
        <label class="chk"><input type="checkbox" id="nfSave" ${f.save ? 'checked' : ''}> 주소록에도 저장</label></div>`;
    }
    const favs = cfg().countFavs || [];
    html += `<div class="lab"><span>무게</span></div>
      <div class="chips">${WEIGHTS.map((w) => `<button class="chip ${S.wBase === w ? 'on' : ''}" data-w="${w}">${w === '10키로' ? '🍎 ' : ''}${w}</button>`).join('')}
        <button class="chip ${S.wBase === '직접' ? 'on' : ''}" data-w="직접">직접입력</button></div>
      ${S.wBase === '직접' ? `<label class="fld"><input id="wCustom" value="${esc(S.wCustom)}" placeholder="예: 3키로, 15키로"></label>` : ''}
      <div class="lab"><span>과수 <small>(비우면 무게만)</small></span><button data-favedit>${S.favEdit ? '완료' : '즐겨찾기 편집'}</button></div>
      <div class="chips">${favs.map((n) => `<button class="chip red ${String(n) === String(S.count) ? 'on' : ''}" data-fav="${n}">${n}개${S.favEdit ? '<i class="x" aria-label="삭제">✕</i>' : ''}</button>`).join('')}
        ${favs.length ? '' : '<span style="font-size:14px;color:var(--mute)">자주 쓰는 과수를 ☆로 저장해 두세요</span>'}</div>
      <div class="stp"><button data-cnt="-1" aria-label="과수 하나 빼기">−</button><input id="cnt" inputmode="numeric" pattern="[0-9]*" value="${esc(S.count)}" placeholder="과수"><button data-cnt="1" aria-label="과수 하나 더">＋</button><button class="star" data-addfav>☆ 저장</button></div>
      <div class="lab"><span>보내는 사람</span></div>
      <div class="chips">${senders().map((p) => `<button class="chip ${p.id === S.senderId ? 'on' : ''}" data-sender="${p.id}">${esc(p.name)}</button>`).join('')}<button class="chip add" data-addsender>＋</button></div>
      <div class="go"><div class="qty"><button data-q="-1" aria-label="상자 빼기">−</button><b>${S.qty}상자</b><button data-q="1" aria-label="상자 더">＋</button></div>
        <button class="btn primary" data-register>등록하기</button></div>
      <p class="preview">엑셀 무게 칸: <b id="wPrev">${esc(weightNow() || '—')}</b> · 보내는 사람 ${esc(sender(S.senderId)?.name || '')}</p>`;
  }
  sh.innerHTML = html;
  fitPad();
}

function renderSugg() {
  const box = $('#sugg'); if (!box) return;
  const q = S.q.trim();
  const rec = $('#recent');
  if (!q) { box.innerHTML = ''; box.className = ''; if (rec) rec.style.display = ''; fitPad(); return; }
  if (rec) rec.style.display = 'none';
  const hits = contacts().filter((c) => matches(q, c.name, c.company, c.phone)).slice(0, 8);
  box.className = 'sugg';
  box.innerHTML = hits.map((c) => `<button data-pick="${c.id}"><b>${esc(c.name)}</b>${c.company ? ` · ${esc(c.company)}` : ''}
      <small>${esc(short(c.address))} · ${esc(c.phone)}${c.weight ? ` · ${esc(c.weight)}` : ''}</small></button>`).join('')
    + `<button class="new" data-newmode="${esc(q)}">＋ "${esc(q)}" 새로운 분으로 입력</button>`;
  fitPad();
}

function pickContact(id) {
  const c = contactById(id); if (!c) return;
  S.pickName = c.name; S.pickId = c.id; S.newMode = false; S.q = '';
  applyContactWeight(c);
  renderSheet();
}
function applyContactWeight(c) {
  if (!c || !c.weight) return;
  const w = parseWeight(c.weight);
  if (WEIGHTS.includes(w.base)) { S.wBase = w.base; S.wCustom = ''; }
  else if (w.base) { S.wBase = '직접'; S.wCustom = w.base; }
  S.count = w.count || '';
}
function startNew(name = '') {
  S.newMode = true; S.pickName = null; S.pickId = null; S.q = '';
  S.nf = { name, company: '', phone: '', zip: '', address: '', save: true };
  renderSheet();
  setTimeout(() => (name ? $('#nfPhone') : $('#nfName'))?.focus(), 50);
}
function readNf() {
  if (!S.newMode) return;
  S.nf = {
    name: $('#nfName').value.trim(), company: $('#nfCompany').value.trim(),
    phone: $('#nfPhone').value.trim(), zip: $('#nfZip').value.trim(),
    address: $('#nfAddr').value.trim(), save: $('#nfSave').checked,
  };
}

async function register() {
  readNf();
  const weight = weightNow();
  if (!weight || (S.wBase === '직접' && !S.wCustom.trim())) return toast('무게를 골라 주세요');
  const snd = sender(S.senderId);
  if (!snd) return toast('보내는 사람을 골라 주세요');
  let c;
  if (S.newMode) {
    const f = S.nf;
    if (!f.name) return toast('이름을 넣어 주세요');
    if (phoneDigits(f.phone).length < 9) return toast('휴대전화를 확인해 주세요');
    if (!f.address) return toast('받는 주소를 넣어 주세요');
    c = { id: uid(), name: f.name, company: f.company, zip: formatZip(f.zip), address: f.address, phone: formatPhone(f.phone), weight, memo: '' };
    if (f.save) c = await store.upsert('contacts', c);
  } else {
    c = contactById(S.pickId);
    if (!c) return toast('받는 분 주소를 골라 주세요');
    if (!c.weight) await store.upsert('contacts', { ...c, weight });
  }
  await store.upsert('shipments', {
    id: uid(), date: today(), contactId: S.newMode && !S.nf.save ? null : c.id,
    name: c.name, company: c.company || '', zip: c.zip || '', address: c.address, phone: c.phone,
    weight, senderName: snd.name, senderPhone: snd.phone, qty: S.qty, sentAt: null,
  });
  await store.saveSettings({ lastWeight: S.wBase === '직접' ? cfg().lastWeight : S.wBase, lastSenderId: snd.id });
  toast(`${c.name}님 ${weight} ${S.qty}상자 등록했어요`);
  S.pickName = null; S.pickId = null; S.newMode = false; S.q = ''; S.qty = 1; S.count = '';
  renderAll();
}

/* 발송 건 고치기 (무게 · 보내는 사람 · 상자 수 · 삭제) */
function editShipment(id) {
  const s = shipments().find((x) => x.id === id); if (!s) return;
  const w = parseWeight(s.weight);
  const isStd = WEIGHTS.includes(w.base);
  openModal(`<h3>발송 고치기<button data-close>닫기</button></h3>
    <div class="box"><h4>${esc(s.name)} ${s.company ? `<small style="color:var(--mute)">${esc(s.company)}</small>` : ''}</h4>
      <p class="help" style="margin:0">${s.zip ? `(${esc(s.zip)}) ` : ''}${esc(s.address)}<br>${esc(s.phone)} · ${esc(prettyDate(s.date))} 등록</p></div>
    <div class="box"><h4>무게</h4>
      <div class="chips" id="eW">${WEIGHTS.map((x) => `<button class="chip ${w.base === x ? 'on' : ''}" data-ew="${x}">${x}</button>`).join('')}<button class="chip ${!isStd ? 'on' : ''}" data-ew="직접">직접입력</button></div>
      <label class="fld" id="eWcWrap" ${isStd ? 'hidden' : ''}><input id="eWc" value="${esc(isStd ? '' : w.base)}" placeholder="예: 3키로"></label>
      <label class="fld"><span>과수 (비우면 무게만)</span><input id="eCnt" inputmode="numeric" value="${esc(w.count)}"></label></div>
    <div class="box"><h4>보내는 사람</h4><div class="chips" id="eS">${senders().map((p) => `<button class="chip ${p.name === s.senderName && p.phone === s.senderPhone ? 'on' : ''}" data-es="${p.id}">${esc(p.name)}</button>`).join('')}</div></div>
    <div class="box"><h4>상자 수</h4><div class="stp"><button data-eq="-1">−</button><input id="eQ" inputmode="numeric" value="${s.qty}"><button data-eq="1">＋</button></div>
      <label class="chk"><input type="checkbox" id="eSent" ${s.sentAt ? 'checked' : ''}> 엑셀로 보낸 건으로 표시</label></div>
    <div class="row"><button class="btn ghost sm" data-delship="${s.id}" style="color:var(--red)">삭제</button><button class="btn primary sm" data-saveship="${s.id}">저장</button></div>`,
  (m) => {
    m.addEventListener('click', (e) => {
      const b = e.target.closest('[data-ew],[data-es],[data-eq]'); if (!b) return;
      if (b.dataset.ew) { m.querySelectorAll('[data-ew]').forEach((x) => x.classList.toggle('on', x === b)); $('#eWcWrap', m).hidden = b.dataset.ew !== '직접'; }
      if (b.dataset.es) m.querySelectorAll('[data-es]').forEach((x) => x.classList.toggle('on', x === b));
      if (b.dataset.eq) { const i = $('#eQ', m); i.value = Math.max(1, (Number(i.value) || 1) + Number(b.dataset.eq)); }
    });
  });
}
async function saveShipment(id) {
  const s = shipments().find((x) => x.id === id); if (!s) return;
  const m = $('#mbox');
  const wb = m.querySelector('[data-ew].on')?.dataset.ew || '10키로';
  const base = wb === '직접' ? $('#eWc', m).value.trim() : wb;
  if (!base) return toast('무게를 넣어 주세요');
  const sp = sender(m.querySelector('[data-es].on')?.dataset.es) || { name: s.senderName, phone: s.senderPhone };
  const sent = $('#eSent', m).checked;
  await store.upsert('shipments', {
    ...s, weight: formatWeight(base, $('#eCnt', m).value), senderName: sp.name, senderPhone: sp.phone,
    qty: Math.max(1, Number($('#eQ', m).value) || 1), sentAt: sent ? (s.sentAt || new Date().toISOString()) : null,
  });
  closeModal(); toast('고쳤어요'); renderAll();
}

/* ---------- ② 엑셀 보내기 ---------- */
function sendList() {
  const all = shipments().slice().sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
  if (S.sendFilter === 'unsent') return all.filter((s) => !s.sentAt);
  if (S.sendFilter === 'today') return all.filter((s) => s.date === today());
  return all;
}
function resetSel() { S.sel = new Set(sendList().map((s) => s.id)); }
function renderSend() {
  const list = sendList();
  const un = shipments().filter((s) => !s.sentAt);
  const chosen = list.filter((s) => S.sel.has(s.id));
  let html = `<div class="seg">
      <button class="${S.sendFilter === 'unsent' ? 'on' : ''}" data-sf="unsent">안 보낸 것 ${un.length}</button>
      <button class="${S.sendFilter === 'today' ? 'on' : ''}" data-sf="today">오늘</button>
      <button class="${S.sendFilter === 'all' ? 'on' : ''}" data-sf="all">전체</button></div>`;
  if (!list.length) {
    html += `<div class="empty"><span class="ap">📭</span>${S.sendFilter === 'unsent' ? '안 보낸 발송이 없어요. 모두 보냈어요!' : '등록한 발송이 없어요.'}</div>`;
  } else {
    html += `<div class="selall"><label><input type="checkbox" id="selAll" ${chosen.length === list.length ? 'checked' : ''}> 모두 선택</label><span>선택 <b>${chosen.length}건 · ${boxes(chosen)}상자</b></span></div>`;
    let d = '';
    list.forEach((s) => {
      if (s.date !== d) { d = s.date; html += `<div class="dh">${esc(prettyDate(d))}</div>`; }
      html += `<label class="srow"><input type="checkbox" data-sel="${s.id}" ${S.sel.has(s.id) ? 'checked' : ''}>
        <div><b>${esc(s.name)}</b> <span class="w">${esc(s.weight)}</span> ×${s.qty}
        <small>${esc(short(s.address))} · ${esc(s.senderName)} · <span class="st ${s.sentAt ? 'y' : 'n'}">${s.sentAt ? '보냄' : '안 보냄'}</span></small></div></label>`;
    });
  }
  $('#v-send').innerHTML = html;
  const ab = $('#actbar');
  ab.innerHTML = `<div class="fn">파일 이름 <input id="fname" value="${esc(S.fileName || defaultFileName())}"></div>
    <button class="btn primary" style="width:100%" data-share>📤 카톡·메일·문자로 보내기 (${boxes(chosen)}상자)</button>
    <div class="b2"><button class="btn ghost sm" data-download>⬇ 엑셀 저장</button><button class="btn ghost sm" data-sharetext>💬 글자로 보내기</button></div>`;
  fitPad();
}
function chosenShipments() {
  const order = sendList().filter((s) => S.sel.has(s.id));
  return order.slice().sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt));
}
function makeFile() {
  const items = chosenShipments();
  if (!items.length) { toast('보낼 발송을 골라 주세요'); return null; }
  let name = ($('#fname')?.value || defaultFileName()).trim();
  if (!/\.xlsx$/i.test(name)) name += '.xlsx';
  S.fileName = name;
  const { wb, rowCount } = buildWorkbook(items, cfg(), monthKey());
  return { file: workbookToFile(wb, name), items, rowCount };
}
function download(file) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file); a.download = file.name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
async function markSentAsk(items) {
  const n = items.filter((s) => !s.sentAt).length;
  if (!n) return;
  if (!confirm(`${boxes(items)}상자를 '보낸 것'으로 표시할까요?\n(다음부터 '안 보낸 것' 목록에서 빠져요)`)) return;
  const now = new Date().toISOString();
  await store.upsertMany('shipments', items.map((s) => ({ ...s, sentAt: s.sentAt || now })));
  resetSel(); renderAll(); toast('보낸 것으로 표시했어요');
}
async function shareFile() {
  const r = makeFile(); if (!r) return;
  const data = { files: [r.file], title: r.file.name, text: `사과 발송목록 ${r.rowCount}상자 (${today()})` };
  if (navigator.canShare && navigator.canShare({ files: [r.file] })) {
    try { await navigator.share(data); await markSentAsk(r.items); return; }
    catch (e) { if (e.name === 'AbortError') return; }
  }
  download(r.file);
  openModal(`<h3>엑셀을 저장했어요<button data-close>닫기</button></h3>
    <div class="box"><h4>📁 ${esc(r.file.name)}</h4><p class="help">이 휴대폰은 앱에서 바로 파일 보내기를 지원하지 않아서 <b>다운로드 폴더</b>에 저장했어요.<br>
    · 카카오톡: 대화방 ＋ → 파일 → 다운로드(Download) → 파일 선택<br>· 메일: 새 메일 → 첨부 → 다운로드 폴더<br>· 내 파일 앱에서 길게 눌러 공유도 돼요</p></div>
    <div class="row"><button class="btn primary sm" data-close data-marksent>보낸 것으로 표시</button></div>`);
  window.__pendingSent = r.items;
}
async function downloadFile() {
  const r = makeFile(); if (!r) return;
  download(r.file); toast(`${r.file.name} 저장했어요 (다운로드 폴더)`);
  setTimeout(() => markSentAsk(r.items), 600);
}
function textSummary(items) {
  const lines = [`[거창사과 발송목록] ${today()} · 총 ${boxes(items)}상자`, ''];
  items.forEach((s, i) => {
    lines.push(`${i + 1}) ${s.name} ${s.phone}${s.qty > 1 ? ` · ${s.qty}상자` : ''}`);
    lines.push(`${s.zip ? `(${s.zip}) ` : ''}${s.address}`);
    lines.push(`${s.weight} / 보내는 사람 ${s.senderName} ${s.senderPhone}`, '');
  });
  return lines.join('\n');
}
async function shareText() {
  const items = chosenShipments();
  if (!items.length) return toast('보낼 발송을 골라 주세요');
  const text = textSummary(items);
  if (navigator.share) {
    try { await navigator.share({ text }); await markSentAsk(items); return; }
    catch (e) { if (e.name === 'AbortError') return; }
  }
  location.href = `sms:?body=${encodeURIComponent(text)}`;
}

/* ---------- ③ 주소록 ---------- */
function renderBook() {
  $('#v-book').innerHTML = `<div class="bk-top"><div class="srch"><span>🔍</span><input id="bq" type="search" placeholder="이름·회사·전화 찾기" value="${esc(S.bookQ)}" autocomplete="off"></div></div>
    <div class="chips" style="margin-top:10px"><button class="chip add" data-addcontact>＋ 새 주소</button><button class="chip" data-import>📥 기존 엑셀 가져오기</button></div>
    <div id="bkList"></div>`;
  renderBookList();
}
function renderBookList() {
  const q = S.bookQ.trim();
  const list = contacts().filter((c) => !q || matches(q, c.name, c.company, c.phone, c.address));
  const groups = new Map();
  list.forEach((c) => { if (!groups.has(c.name)) groups.set(c.name, []); groups.get(c.name).push(c); });
  const names = [...groups.keys()].sort((a, b) => a.localeCompare(b, 'ko'));
  const sent = (name) => boxes(shipments().filter((s) => s.name === name));
  $('#bkList').innerHTML = names.length ? names.map((n) => `<div class="grp">
      <div class="gh"><span><b>${esc(n)}</b><small>주소 ${groups.get(n).length}곳 · 누적 ${sent(n)}상자</small></span><button data-shipto="${groups.get(n)[0].id}">보내기</button></div>
      ${groups.get(n).map((c) => `<div class="crow"><div>${c.company ? `<b>${esc(c.company)}</b> ` : ''}${c.zip ? `(${esc(c.zip)}) ` : ''}${esc(c.address)}
        <small>${esc(c.phone)}${c.weight ? ` · 기본 ${esc(c.weight)}` : ''}${c.memo ? ` · ${esc(c.memo)}` : ''}</small></div>
        <div class="acts"><button data-editcontact="${c.id}">수정</button><button class="d" data-del-contact="${c.id}">삭제</button></div></div>`).join('')}
    </div>`).join('') : `<div class="empty"><span class="ap">📒</span>${q ? '찾는 분이 없어요.' : '주소록이 비어 있어요.<br>＋ 새 주소 또는 기존 엑셀 가져오기로 시작해요.'}</div>`;
}
function editContact(id, preset = {}) {
  const c = id ? contactById(id) : { name: '', company: '', zip: '', address: '', phone: '', weight: '', memo: '', ...preset };
  if (!c) return;
  const f = (k, label, extra = '', req = false) => `<label class="fld"><span>${label}${req ? ' <i>*</i>' : ''}</span><input id="c_${k}" value="${esc(c[k] || '')}" ${extra} autocomplete="off"></label>`;
  openModal(`<h3>${id ? '주소 고치기' : '새 주소'}<button data-close>닫기</button></h3>
    <div class="box">${f('name', '이름', '', true)}${f('company', '회사명 / 구분')}${f('phone', '휴대전화', 'type="tel" inputmode="tel" placeholder="010-0000-0000"', true)}${f('zip', '우편번호', 'inputmode="numeric"')}
      <label class="fld"><span>받는 주소 <i>*</i></span><textarea id="c_address" rows="2">${esc(c.address || '')}</textarea></label>
      ${f('weight', '기본 무게', 'placeholder="예: 10키로 (36개)"')}${f('memo', '메모')}</div>
    <div class="row"><button class="btn primary sm" data-savecontact="${id || ''}">저장</button></div>`,
  (m) => $('#c_phone', m).addEventListener('blur', (e) => { e.target.value = formatPhone(e.target.value); }));
}
async function saveContact(id) {
  const m = $('#mbox'); const v = (k) => $(`#c_${k}`, m).value.trim();
  if (!v('name')) return toast('이름을 넣어 주세요');
  if (phoneDigits(v('phone')).length < 9) return toast('휴대전화를 확인해 주세요');
  if (!v('address')) return toast('받는 주소를 넣어 주세요');
  const base = id ? contactById(id) : { id: uid() };
  await store.upsert('contacts', { ...base, name: v('name'), company: v('company'), phone: formatPhone(v('phone')), zip: formatZip(v('zip')), address: v('address'), weight: normalizeWeight(v('weight')), memo: v('memo') });
  closeModal(); toast('저장했어요'); renderAll();
}
async function deleteContact(id) {
  const c = contactById(id); if (!c) return;
  if (!confirm(`${c.name}님 주소를 주소록에서 지울까요?\n${c.address}\n\n(이미 등록한 발송 기록은 그대로 남아요)`)) return;
  await store.remove('contacts', id);
  if (S.pickId === id) {
    const rest = contacts().filter((x) => x.name === c.name);
    if (rest.length) S.pickId = rest[0].id; else { S.pickName = null; S.pickId = null; }
  }
  toast('지웠어요'); renderAll();
}

/* 기존 발송목록 엑셀 가져오기 */
const keyOf = (c) => `${String(c.name).replace(/\s/g, '')}|${phoneDigits(c.phone)}|${String(c.address).replace(/\s/g, '')}`;
async function importXlsx(file) {
  let rows;
  try { rows = await readShipFile(file); } catch (e) { return toast('엑셀을 읽지 못했어요'); }
  if (!rows.length) return toast('가져올 줄을 찾지 못했어요 (B~G열 양식인지 확인)');
  const have = new Set(contacts().map(keyOf));
  const fresh = new Map();
  rows.forEach((r) => { const k = keyOf(r); if (!have.has(k) && !fresh.has(k)) fresh.set(k, r); });
  const dates = [...new Set(rows.map((r) => r.date))].sort();
  openModal(`<h3>엑셀 가져오기<button data-close>닫기</button></h3>
    <div class="box"><h4>📄 ${esc(file.name)}</h4><p class="help" style="margin:0">읽은 줄 <b>${rows.length}줄</b><br>
      주소록에 새로 넣을 주소 <b>${fresh.size}곳</b> · 이미 있는 주소 ${rows.length - fresh.size}줄은 건너뛰어요<br>
      <small>(같은 이름이라도 주소가 다르면 따로 저장돼요)</small></p>
      <label class="chk"><input type="checkbox" id="impHist"> 발송 내역(현황)에도 넣기 — ${rows.length}상자, 날짜 ${esc(dates[0])}${dates.length > 1 ? ` ~ ${esc(dates[dates.length - 1])}` : ''}</label>
      <p class="help">같은 파일을 두 번 넣으면 현황이 두 번 쌓이니 한 번만 체크해 주세요.</p></div>
    <div class="row"><button class="btn primary sm" data-doimport>가져오기</button></div>`);
  window.__import = { rows, fresh: [...fresh.values()] };
}
async function doImport() {
  const { rows, fresh } = window.__import || {}; if (!rows) return;
  const hist = $('#impHist')?.checked;
  const newContacts = fresh.map((r) => ({ id: uid(), name: r.name, company: '', zip: r.zip, address: r.address, phone: r.phone, weight: r.weight, memo: '' }));
  if (newContacts.length) await store.upsertMany('contacts', newContacts);
  if (hist) {
    const byKey = new Map(contacts().map((c) => [keyOf(c), c]));
    const agg = new Map();
    rows.forEach((r) => {
      const snd = r.sender || { name: cfg().labelOwner, phone: sender(cfg().defaultSenderId)?.phone || '' };
      const k = `${keyOf(r)}|${r.date}|${r.weight}|${snd.name}`;
      if (agg.has(k)) { agg.get(k).qty += 1; return; }
      const c = byKey.get(keyOf(r));
      agg.set(k, { id: uid(), date: r.date, contactId: c?.id || null, name: r.name, company: '', zip: r.zip, address: r.address, phone: r.phone, weight: r.weight, senderName: snd.name, senderPhone: snd.phone, qty: 1, sentAt: `${r.date}T00:00:00.000Z`, createdAt: `${r.date}T00:00:00.000Z` });
    });
    await store.upsertMany('shipments', [...agg.values()]);
  }
  window.__import = null;
  closeModal(); toast(`주소 ${newContacts.length}곳을 넣었어요${hist ? ' · 현황에도 반영' : ''}`); renderAll();
}

/* ---------- ④ 현황 ---------- */
function renderStats() {
  const years = [...new Set(shipments().map((s) => Number(s.date.slice(0, 4))))].sort((a, b) => b - a);
  if (!years.includes(S.statYear) && years.length) S.statYear = years[0];
  const Y = String(S.statYear);
  const list = shipments().filter((s) => s.date.startsWith(Y));
  const mon = shipments().filter((s) => s.date.startsWith(monthKey()));
  const people = new Map();
  list.forEach((s) => {
    const k = `${s.name}|${phoneDigits(s.phone)}`;
    const p = people.get(k) || { name: s.name, company: s.company, phone: s.phone, n: 0, last: '' };
    p.n += Number(s.qty) || 1; if (s.date > p.last) p.last = s.date; people.set(k, p);
  });
  const top = [...people.values()].sort((a, b) => b.n - a.n || b.last.localeCompare(a.last)).slice(0, 10);
  const maxTop = top[0]?.n || 1;
  const wmap = new Map();
  list.forEach((s) => { const b = parseWeight(s.weight).base || '기타'; wmap.set(b, (wmap.get(b) || 0) + (Number(s.qty) || 1)); });
  const ws = [...wmap.entries()].sort((a, b) => b[1] - a[1]);
  const maxW = ws[0]?.[1] || 1;
  const months = Array.from({ length: 12 }, (_, i) => boxes(list.filter((s) => Number(s.date.slice(5, 7)) === i + 1)));
  const maxM = Math.max(1, ...months);
  $('#v-stats').innerHTML = `
    ${years.length > 1 ? `<div class="seg" style="margin-bottom:12px">${years.map((y) => `<button class="${y === S.statYear ? 'on' : ''}" data-year="${y}">${y}년</button>`).join('')}</div>` : ''}
    <div class="kpis"><div class="kpi"><small>${Y}년 보낸</small><b>${boxes(list)}</b><em>상자</em></div>
      <div class="kpi"><small>이번 달</small><b>${boxes(mon)}</b><em>상자</em></div>
      <div class="kpi"><small>받은 분</small><b>${people.size}</b><em>명</em></div></div>
    ${!list.length ? '<div class="empty"><span class="ap">📊</span>아직 쌓인 발송이 없어요.<br>발송을 등록하면 여기에 모여요.</div>' : `
    <h2 class="sec-t"><span>🏆 자주 받은 분 TOP ${top.length}</span></h2>
    <div class="panel">${top.map((p, i) => `<div class="bar"><span class="nm"><span class="rk ${i < 3 ? 't' : ''}">${i + 1}</span>${esc(p.name)}<small>${p.company ? esc(p.company) + ' · ' : ''}…${esc(last4(p.phone))}</small></span>
      <span class="tr"><i style="width:${Math.round((p.n / maxTop) * 100)}%"></i></span><span class="v"><b>${p.n}상자</b><small>최근 ${shortDate(p.last)}</small></span></div>`).join('')}</div>
    <h2 class="sec-t"><span>무게별</span></h2>
    <div class="panel">${ws.map(([b, n]) => `<div class="bar g"><span class="nm">${esc(b)}</span><span class="tr"><i style="width:${Math.round((n / maxW) * 100)}%"></i></span><span class="v"><b>${n}상자</b></span></div>`).join('')}</div>
    <h2 class="sec-t"><span>월별</span></h2>
    <div class="panel">${months.map((n, i) => (n ? `<div class="bar"><span class="nm">${i + 1}월</span><span class="tr"><i style="width:${Math.round((n / maxM) * 100)}%"></i></span><span class="v"><b>${n}상자</b></span></div>` : '')).join('')}</div>`}`;
}

/* ---------- 설정 (⚙️) ---------- */
function openSettings() {
  const st = cfg();
  openModal(`<h3>설정<button data-close>닫기</button></h3>
    <div class="box"><h4>보내는 사람</h4>
      ${senders().map((p) => `<div class="srow2"><div>${esc(p.name)}${p.id === st.defaultSenderId ? ' <span class="st y">기본</span>' : ''}<small>${esc(p.phone)}</small></div>
        <div class="acts">${p.id !== st.defaultSenderId ? `<button data-defsender="${p.id}">기본</button>` : ''}<button data-editsender="${p.id}">수정</button>${senders().length > 1 ? `<button data-delsender="${p.id}">삭제</button>` : ''}</div></div>`).join('')}
      <button class="link" data-addsender>＋ 보내는 사람 추가</button></div>
    <div class="box"><h4>엑셀 '보내는사람' 칸</h4>
      <label class="fld"><span>앞에 붙는 이름</span><input id="s_owner" value="${esc(st.labelOwner)}"></label>
      <label class="fld"><span>발송지 주소</span><input id="s_origin" value="${esc(st.originAddress)}"></label>
      <p class="help">미리보기: ${esc(senderCell(sender(st.defaultSenderId)?.name || '', sender(st.defaultSenderId)?.phone || '', st)).replace('\n', '<br>')}</p>
      <button class="btn ghost sm" style="width:100%;margin-top:8px" data-saveorigin>저장</button></div>
    <div class="box"><h4>과수 즐겨찾기</h4>
      <div class="chips">${(st.countFavs || []).map((n) => `<button class="chip red on" data-fav="${n}" data-unfav-s="${n}">${n}개 <i class="x">✕</i></button>`).join('') || '<span class="help">없음</span>'}</div>
      <div class="stp"><input id="s_fav" inputmode="numeric" placeholder="예: 40"><button class="star" data-addfav-s>☆ 추가</button></div></div>
    <div class="box"><h4>데이터</h4>
      <div class="chips"><button class="chip" data-import>📥 기존 엑셀 가져오기</button><button class="chip" data-backup>💾 백업 파일 저장</button><button class="chip" data-restore>♻️ 백업에서 되살리기</button></div>
      <p class="help">${store.cloud
        ? '모든 내용은 <b>온라인(가족 공용 계정)</b>에 저장돼서 같은 계정으로 로그인한 폰끼리 함께 봐요. 백업 파일은 만일을 위해 가끔 만들어 두세요.'
        : "모든 내용은 <b>이 휴대폰 안에만</b> 저장돼요. 휴대폰을 바꾸거나 다른 폰으로 옮길 때 백업 파일을 만들어 카톡으로 보내고, 새 폰에서 '되살리기'를 누르세요."}</p></div>
    ${store.cloud ? `<div class="box"><h4>계정</h4><div class="srow2"><div>${esc(store.user?.email || '')}<small>${store.online ? '온라인 연결됨' : '연결 안 됨 · 폰에 저장 중'}${store.pendingCount() ? ` · 올릴 것 ${store.pendingCount()}건` : ''}</small></div>
      <div class="acts"><button data-logout>로그아웃</button></div></div></div>` : ''}`);
}
function senderForm(id) {
  const p = id ? senders().find((x) => x.id === id) : { name: '', phone: '' };
  openModal(`<h3>${id ? '보내는 사람 고치기' : '보내는 사람 추가'}<button data-close>닫기</button></h3>
    <div class="box"><label class="fld"><span>이름 <i>*</i></span><input id="p_name" value="${esc(p.name)}"></label>
      <label class="fld"><span>전화번호 <i>*</i></span><input id="p_phone" type="tel" inputmode="tel" value="${esc(p.phone)}" placeholder="010-0000-0000"></label></div>
    <div class="row"><button class="btn primary sm" data-savesender="${id || ''}">저장</button></div>`);
}
async function saveSender(id) {
  const name = $('#p_name').value.trim(), phone = formatPhone($('#p_phone').value);
  if (!name || phoneDigits(phone).length < 9) return toast('이름과 전화번호를 확인해 주세요');
  const p = await store.upsert('senders', { ...(id ? senders().find((x) => x.id === id) : { id: uid() }), name, phone });
  if (!id) S.senderId = p.id;
  closeModal(); toast('저장했어요'); renderAll();
}

/* ---------- 처음 설정 (이름·전화·주소는 코드에 없고 여기서 한 번 입력) ---------- */
const needsSetup = () => !cfg().labelOwner || !senders().length || !cfg().originAddress;
function openSetup() {
  const st = cfg(); const p = senders()[0] || { name: '', phone: '' };
  openModal(`<h3>처음 설정</h3>
    <p class="help" style="margin-bottom:8px">엑셀 '보내는사람' 칸에 들어갈 내용이에요. 한 번만 넣으면 돼요.</p>
    <div class="box">
      <label class="fld"><span>과수원 대표 이름 (엑셀 맨 앞) <i>*</i></span><input id="su_owner" value="${esc(st.labelOwner)}" placeholder="예: 홍길동"></label>
      <label class="fld"><span>보내는 사람 이름 <i>*</i></span><input id="su_name" value="${esc(p.name)}" placeholder="보통 대표와 같아요"></label>
      <label class="fld"><span>보내는 사람 전화 <i>*</i></span><input id="su_phone" type="tel" inputmode="tel" value="${esc(p.phone)}" placeholder="010-0000-0000"></label>
      <label class="fld"><span>발송지 주소 <i>*</i></span><input id="su_origin" value="${esc(st.originAddress)}" placeholder="예: 경남 거창군 ○○면 ○○길 00"></label>
    </div>
    <div class="row"><button class="btn primary sm" data-savesetup>시작하기</button></div>`);
  $('#modal').dataset.lock = '1';
}
async function saveSetup() {
  const owner = $('#su_owner').value.trim(), name = $('#su_name').value.trim() || owner;
  const phone = formatPhone($('#su_phone').value), origin = $('#su_origin').value.trim();
  if (!owner || !origin || phoneDigits(phone).length < 9) return toast('빈칸과 전화번호를 확인해 주세요');
  const p = await store.upsert('senders', { ...(senders()[0] || { id: uid() }), name, phone });
  await store.saveSettings({ labelOwner: owner, originAddress: origin, defaultSenderId: cfg().defaultSenderId || p.id, lastSenderId: cfg().lastSenderId || p.id });
  delete $('#modal').dataset.lock; closeModal(); initState(); renderAll(); toast('준비됐어요!');
}

/* ---------- 로그인 (온라인 공유를 켰을 때만) ---------- */
function showLogin(msg) {
  let el = $('#login');
  if (!el) { el = document.createElement('div'); el.id = 'login'; el.className = 'login'; document.body.appendChild(el); }
  el.innerHTML = `<div class="lbox"><div class="apple" aria-hidden="true"></div><h2>거창사과 발송목록</h2>
    <p class="help">가족 공용 계정으로 로그인하면<br>어느 폰에서든 같은 목록을 봐요.</p>
    <form id="loginForm"><label class="fld"><span>이메일</span><input id="lg_email" type="email" autocomplete="username" inputmode="email" required></label>
    <label class="fld"><span>비밀번호</span><input id="lg_pw" type="password" autocomplete="current-password" required></label>
    ${msg ? `<p class="err">${esc(msg)}</p>` : ''}
    <button class="btn primary" style="width:100%;margin-top:14px" type="submit">로그인</button></form></div>`;
  $('#loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const b = e.target.querySelector('button'); b.disabled = true; b.textContent = '확인 중…';
    try { await store.signIn($('#lg_email').value.trim(), $('#lg_pw').value); el.remove(); await afterLogin(); }
    catch (err) { showLogin(err.message || '로그인하지 못했어요'); }
  });
}
async function afterLogin() {
  const left = await store.localLeftover();
  if (left && confirm(`이 폰에만 저장돼 있던 내용이 있어요.\n주소 ${left.contacts.length}곳 · 발송 ${left.shipments.length}건\n\n온라인으로 올려서 함께 볼까요?`)) {
    await store.replaceAll(left); toast('온라인으로 올렸어요');
  }
  initState(); renderAll(); startSync();
  if (needsSetup()) openSetup();
}
function syncBadge() {
  if (!store.cloud) return '';
  const n = store.pendingCount();
  return n ? ` · <span title="인터넷 연결되면 올려요">⏳ 올릴 것 ${n}</span>` : store.online ? ' · ☁️ 함께 보는 중' : ' · 📴 폰에 저장 중';
}
let syncOff = null, refreshT = null;
const busy = () => $('#modal').classList.contains('on') || S.newMode || S.pickName || /INPUT|TEXTAREA/.test(document.activeElement?.tagName || '');
function safeRefresh() {
  clearTimeout(refreshT);
  if (busy()) { refreshT = setTimeout(safeRefresh, 3000); return; }
  store.reload().then(() => { initState(); renderAll(); });
}
function startSync() {
  if (!store.cloud || syncOff) return;
  syncOff = store.subscribe(safeRefresh);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') safeRefresh(); });
}
async function logout() {
  if (!confirm('로그아웃할까요?\n이 폰에 남은 사본도 지워져요. (온라인 내용은 그대로)')) return;
  if (syncOff) { syncOff(); syncOff = null; }
  closeModal(); await store.signOut(); renderAll(); showLogin();
}

/* ---------- 그리기 ---------- */
function renderAll() {
  document.querySelectorAll('.view').forEach((v) => v.classList.toggle('on', v.id === `v-${S.tab}`));
  document.querySelectorAll('#tabs [data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === S.tab));
  renderHero();
  if (S.tab === 'ship') renderShip();
  if (S.tab === 'send') renderSend();
  if (S.tab === 'book') renderBook();
  if (S.tab === 'stats') renderStats();
  renderSheet();
  $('#actbar').hidden = S.tab !== 'send';
  fitPad();
}
function fitPad() { // 아래 입력판 높이만큼 본문 여백
  requestAnimationFrame(() => {
    const el = S.tab === 'ship' ? $('#sheet') : S.tab === 'send' ? $('#actbar') : null;
    const h = el && !el.hidden && !el.classList.contains('hide') ? el.offsetHeight : 0;
    document.documentElement.style.setProperty('--pad-b', `${h + 16}px`);
  });
}
function go(tab) {
  if (tab === 'send' && S.tab !== 'send') resetSel();
  S.tab = tab; window.scrollTo(0, 0); renderAll();
}

/* ---------- 누르기 (한 곳에서 처리) ---------- */
document.addEventListener('click', async (e) => {
  const t = e.target.closest('button,[data-edit-ship],[data-pick]');
  if (!t) { if (e.target === $('#modal')) closeModal(); return; }
  const d = t.dataset;
  if (d.tab) return go(d.tab);
  if ('close' in d) {
    if ('marksent' in d && window.__pendingSent) { const it = window.__pendingSent; window.__pendingSent = null; closeModal(); return markSentAsk(it); }
    return closeModal();
  }
  if ('settings' in d) return openSettings();
  // 발송 등록 시트
  if (d.pick) return pickContact(d.pick);
  if ('newmode' in d) return startNew(d.newmode && !/^\d+$/.test(d.newmode) ? d.newmode : '');
  if ('unpick' in d) { S.pickName = null; S.pickId = null; return renderSheet(); }
  if ('newsame' in d) return startNew(S.pickName);
  if ('cancelnew' in d) { S.newMode = false; return renderSheet(); }
  if (d.delContact) { e.preventDefault(); return deleteContact(d.delContact); }
  if (d.w) { readNf(); S.wBase = d.w; renderSheet(); if (d.w === '직접') $('#wCustom')?.focus(); return; }
  if (d.fav && !d.unfavS) {
    readNf();
    if (S.favEdit) { await store.saveSettings({ countFavs: cfg().countFavs.filter((n) => String(n) !== d.fav) }); return renderSheet(); }
    S.count = String(S.count) === d.fav ? '' : d.fav; return renderSheet();
  }
  if ('favedit' in d) { readNf(); S.favEdit = !S.favEdit; return renderSheet(); }
  if (d.cnt) {
    readNf();
    const cur = Number(S.count) || 0;
    const next = cur ? Math.max(0, cur + Number(d.cnt)) : (Number(d.cnt) > 0 ? Number(cfg().countFavs?.[0] || 30) : 0);
    S.count = next ? String(next) : '';
    return renderSheet();
  }
  if ('addfav' in d) {
    const n = Number(S.count); if (!n) return toast('과수를 먼저 넣어 주세요');
    readNf();
    const favs = [...new Set([...(cfg().countFavs || []), n])].sort((a, b) => a - b);
    await store.saveSettings({ countFavs: favs }); toast(`${n}개를 즐겨찾기에 저장했어요`); return renderSheet();
  }
  if (d.sender) { readNf(); S.senderId = d.sender; return renderSheet(); }
  if ('addsender' in d) { readNf(); return senderForm(); }
  if (d.q) { readNf(); S.qty = Math.max(1, S.qty + Number(d.q)); return renderSheet(); }
  if ('register' in d) return register();
  // 오늘 목록 카드
  if (d.sq) {
    e.stopPropagation();
    const s = shipments().find((x) => x.id === d.id); if (!s) return;
    const q = s.qty + Number(d.sq);
    if (q < 1) { if (!confirm(`${s.name}님 발송을 지울까요?`)) return; await store.remove('shipments', s.id); }
    else await store.upsert('shipments', { ...s, qty: q });
    return renderAll();
  }
  if (d.editShip) return editShipment(d.editShip);
  if (d.saveship) return saveShipment(d.saveship);
  if (d.delship) { if (!confirm('이 발송 기록을 지울까요?')) return; await store.remove('shipments', d.delship); closeModal(); toast('지웠어요'); return renderAll(); }
  // 엑셀 보내기
  if (d.sf) { S.sendFilter = d.sf; resetSel(); return renderSend(); }
  if ('share' in d) return shareFile();
  if ('download' in d) return downloadFile();
  if ('sharetext' in d) return shareText();
  // 주소록
  if ('addcontact' in d) return editContact(null);
  if (d.editcontact) return editContact(d.editcontact);
  if ('savecontact' in d) return saveContact(d.savecontact || null);
  if (d.shipto) { S.tab = 'ship'; renderAll(); return pickContact(d.shipto); }
  if ('import' in d) { closeModal(); return $('#fileXlsx').click(); }
  if ('doimport' in d) return doImport();
  // 현황
  if (d.year) { S.statYear = Number(d.year); return renderStats(); }
  // 설정
  if (d.defsender) { await store.saveSettings({ defaultSenderId: d.defsender }); return openSettings(); }
  if (d.editsender) return senderForm(d.editsender);
  if ('savesetup' in d) return saveSetup();
  if ('logout' in d) return logout();
  if ('savesender' in d) return saveSender(d.savesender || null);
  if (d.delsender) {
    const p = senders().find((x) => x.id === d.delsender);
    if (!confirm(`보내는 사람 '${p.name}'을(를) 지울까요?`)) return;
    await store.remove('senders', p.id);
    if (cfg().defaultSenderId === p.id) await store.saveSettings({ defaultSenderId: senders()[0]?.id || '' });
    if (S.senderId === p.id) S.senderId = cfg().defaultSenderId;
    renderAll(); return openSettings();
  }
  if ('saveorigin' in d) {
    await store.saveSettings({ labelOwner: $('#s_owner').value.trim() || cfg().labelOwner, originAddress: $('#s_origin').value.trim() });
    toast('저장했어요'); renderAll(); return openSettings();
  }
  if (d.unfavS) { await store.saveSettings({ countFavs: cfg().countFavs.filter((n) => String(n) !== d.unfavS) }); renderSheet(); return openSettings(); }
  if ('addfavS' in d) {
    const n = Number(phoneDigits($('#s_fav').value)); if (!n) return toast('숫자를 넣어 주세요');
    await store.saveSettings({ countFavs: [...new Set([...(cfg().countFavs || []), n])].sort((a, b) => a - b) });
    renderSheet(); return openSettings();
  }
  if ('backup' in d) {
    const blob = new File([JSON.stringify(store.exportJSON(), null, 1)], `사과발송_백업_${today()}.json`, { type: 'application/json' });
    if (navigator.canShare && navigator.canShare({ files: [blob] })) { try { await navigator.share({ files: [blob], title: blob.name }); return; } catch (err) { if (err.name === 'AbortError') return; } }
    download(blob); return toast('백업 파일을 다운로드 폴더에 저장했어요');
  }
  if ('restore' in d) { closeModal(); return $('#fileJson').click(); }
});

/* 글자 입력 */
document.addEventListener('input', (e) => {
  const id = e.target.id;
  if (id === 'q') { S.q = e.target.value; return renderSugg(); }
  if (id === 'cnt') { S.count = phoneDigits(e.target.value); const p = $('#wPrev'); if (p) p.textContent = weightNow() || '—'; return; }
  if (id === 'wCustom') { S.wCustom = e.target.value; const p = $('#wPrev'); if (p) p.textContent = weightNow() || '—'; return; }
  if (id === 'bq') { S.bookQ = e.target.value; return renderBookList(); }
  if (id === 'fname') { S.fileName = e.target.value; return; }
  if (id === 'selAll') { S.sel = e.target.checked ? new Set(sendList().map((s) => s.id)) : new Set(); return renderSend(); }
  if (e.target.dataset.sel) { const i = e.target.dataset.sel; e.target.checked ? S.sel.add(i) : S.sel.delete(i); return renderSend(); }
  if (e.target.dataset.pickid) { S.pickId = e.target.dataset.pickid; applyContactWeight(contactById(S.pickId)); return renderSheet(); }
});
document.addEventListener('change', (e) => {
  if (e.target.dataset.pickid) { S.pickId = e.target.dataset.pickid; applyContactWeight(contactById(S.pickId)); renderSheet(); }
});
document.addEventListener('focusout', (e) => {
  if (e.target.id === 'nfPhone') e.target.value = formatPhone(e.target.value);
});
document.addEventListener('keydown', (e) => {
  if (e.target.id === 'q' && e.key === 'Enter') { const first = $('#sugg [data-pick]'); if (first) pickContact(first.dataset.pick); }
});

$('#fileXlsx').addEventListener('change', async (e) => {
  const f = e.target.files[0]; e.target.value = '';
  if (f) importXlsx(f);
});
$('#fileJson').addEventListener('change', async (e) => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  try {
    const obj = JSON.parse(await f.text());
    if (!confirm(`백업으로 되살릴까요?\n주소 ${obj.contacts?.length || 0}곳 · 발송 ${obj.shipments?.length || 0}건\n\n지금 이 폰의 내용은 백업 내용으로 바뀌어요.`)) return;
    await store.importJSON(obj); initState(); renderAll(); toast('되살렸어요');
  } catch (err) { toast(err.message || '백업 파일을 읽지 못했어요'); }
});
window.addEventListener('resize', fitPad);

/* ---------- 시작 ---------- */
function initState() {
  const st = cfg();
  S.wBase = WEIGHTS.includes(st.lastWeight) ? st.lastWeight : '10키로';
  S.senderId = sender(st.lastSenderId)?.id || sender(st.defaultSenderId)?.id || senders()[0]?.id;
}
(async function start() {
  await store.init();
  initState();
  renderAll();
  if (store.needsLogin()) showLogin();
  else { startSync(); if (needsSetup()) openSetup(); }
  if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();
