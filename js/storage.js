// ─────────────────────────────────────────────────────────────
// 데이터 저장 담당 (화면 코드 app.js 는 store.* 함수만 써요)
//
// js/config.js 가 비어 있으면  → LocalAdapter : 이 휴대폰 브라우저 안에만 저장
// js/config.js 가 채워져 있으면 → CloudAdapter : Supabase(온라인)에 저장 + 폰 안에 사본
//   · 가족 공용 계정 하나로 로그인 → 아빠 폰·엄마 폰·내 폰이 같은 목록
//   · 인터넷이 끊겨도 폰 안 사본으로 계속 쓰고, 연결되면 밀린 내용을 올려요
//   · 다른 폰에서 바꾸면 몇 초 안에 이 폰에도 반영돼요 (실시간)
//
// 데이터 종류
//   contacts  : 주소록 — 같은 이름이 주소별로 여러 줄일 수 있음
//               { id, name, company, zip, address, phone, weight, memo, createdAt, updatedAt }
//   shipments : 발송 기록 — 등록할 때마다 한 줄, 엑셀 보내면 sentAt 이 찍힘
//               { id, date, contactId, name, company, zip, address, phone, weight,
//                 senderName, senderPhone, qty, sentAt, createdAt }
//   senders   : 보내는 사람 { id, name, phone }
//   settings  : 설정 한 덩어리 { originAddress, labelOwner, countFavs, defaultSenderId, lastWeight, lastSenderId }
//
// Supabase 테이블: apple_items (owner, kind, id, data, updated_at) — 만드는 SQL 은 supabase/schema.sql
// ─────────────────────────────────────────────────────────────
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';

export const KINDS = ['contacts', 'shipments', 'senders'];

// 개인정보(이름·전화·주소)는 코드에 넣지 않아요. 처음 열 때 한 번 입력.
export const DEFAULT_SETTINGS = {
  originAddress: '',
  labelOwner: '',
  countFavs: [36, 42, 48],
  defaultSenderId: '',
  lastWeight: '10키로',
  lastSenderId: '',
};

const LOCAL_KEY = 'geochang-apple-ship-v1';
const CACHE_KEY = 'geochang-apple-ship-cloud-v1';
const QUEUE_KEY = 'geochang-apple-ship-pending';
const TABLE = 'apple_items';

function normalize(db = {}) {
  return {
    contacts: db.contacts || [],
    shipments: db.shipments || [],
    senders: db.senders || [],
    settings: { ...DEFAULT_SETTINGS, ...(db.settings || {}) },
  };
}

/* ---------- 1) 이 기기 저장 ---------- */
class LocalAdapter {
  constructor(key = LOCAL_KEY) { this.key = key; }
  _read() {
    try { return JSON.parse(localStorage.getItem(this.key)) || {}; } catch (e) { return {}; }
  }
  _write(db) {
    try { localStorage.setItem(this.key, JSON.stringify(db)); }
    catch (e) { alert('저장 공간이 부족해서 저장하지 못했어요. 백업 후 오래된 내역을 정리해 주세요.'); throw e; }
  }
  hasData() { const d = this._read(); return !!((d.contacts && d.contacts.length) || (d.shipments && d.shipments.length)); }
  async loadAll() { return normalize(this._read()); }
  async upsertMany(kind, items) {
    const db = normalize(this._read());
    const map = new Map(db[kind].map((x) => [x.id, x]));
    items.forEach((it) => map.set(it.id, it));
    db[kind] = [...map.values()];
    this._write(db);
  }
  async upsert(kind, item) { return this.upsertMany(kind, [item]); }
  async remove(kind, id) {
    const db = normalize(this._read());
    db[kind] = db[kind].filter((x) => x.id !== id);
    this._write(db);
  }
  async saveSettings(settings) {
    const db = normalize(this._read());
    db.settings = settings;
    this._write(db);
  }
  async replaceAll(all) { this._write(normalize(all)); }
  subscribe() { return () => {}; }
  clear() { localStorage.removeItem(this.key); }
}

/* ---------- 2) Supabase (온라인 공유) ---------- */
class CloudAdapter {
  constructor() {
    this.sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, storageKey: 'apple-ship-auth' },
    });
    this.cache = new LocalAdapter(CACHE_KEY);
    this.user = null;
    this.online = false;
    this.lastWrite = 0;
    this.flushing = null;
  }
  async session() {
    const { data } = await this.sb.auth.getSession();
    this.user = data.session ? data.session.user : null;
    return this.user;
  }
  async signIn(email, password) {
    const { data, error } = await this.sb.auth.signInWithPassword({ email, password });
    if (error) {
      const m = error.message || '';
      throw new Error(/invalid/i.test(m) ? '이메일이나 비밀번호가 맞지 않아요'
        : /fetch|network/i.test(m) ? '인터넷 연결을 확인해 주세요'
        : /confirm/i.test(m) ? '이메일 인증이 안 된 계정이에요 (Supabase에서 Auto Confirm 확인)'
        : m);
    }
    this.user = data.user;
  }
  async signOut() {
    await this.sb.auth.signOut();
    this.user = null;
    this.cache.clear();
    localStorage.removeItem(QUEUE_KEY);
  }

  // 밀린 작업 (인터넷 끊겼을 때 쌓아 두는 곳)
  _pending() { try { return JSON.parse(localStorage.getItem(QUEUE_KEY)) || []; } catch (e) { return []; } }
  _setPending(p) { if (p.length) localStorage.setItem(QUEUE_KEY, JSON.stringify(p)); else localStorage.removeItem(QUEUE_KEY); }
  _queue(op) { const p = this._pending(); p.push(op); this._setPending(p); this.lastWrite = Date.now(); return this.flush(); }
  pendingCount() { return this._pending().length; }

  _row(kind, id, data) { return { kind, id, data, updated_at: new Date().toISOString() }; }
  _check(res) { if (res.error) throw res.error; return res.data; }
  async _apply(op) {
    if (op.t === 'up') {
      for (let i = 0; i < op.rows.length; i += 500) {
        const rows = op.rows.slice(i, i + 500).map((r) => ({ ...r, owner: this.user.id }));
        this._check(await this.sb.from(TABLE).upsert(rows, { onConflict: 'owner,kind,id' }));
      }
    } else if (op.t === 'del') {
      this._check(await this.sb.from(TABLE).delete().eq('owner', this.user.id).eq('kind', op.kind).eq('id', op.id));
    } else if (op.t === 'replace') {
      this._check(await this.sb.from(TABLE).delete().eq('owner', this.user.id));
      await this._apply({ t: 'up', rows: op.rows });
    }
  }
  flush() {
    if (this.flushing) return this.flushing;
    this.flushing = (async () => {
      if (!this.user) return;
      let p = this._pending();
      while (p.length) {
        try { await this._apply(p[0]); this.online = true; } catch (e) { this.online = false; return; } // 순서를 지키려고 실패하면 멈춤
        p = this._pending().slice(1); this._setPending(p);
      }
    })().finally(() => { this.flushing = null; });
    return this.flushing;
  }

  async _fetchAll() {
    const rows = [];
    for (let from = 0; ; from += 1000) {
      const data = this._check(await this.sb.from(TABLE).select('kind,id,data').eq('owner', this.user.id).order('kind').order('id').range(from, from + 999));
      rows.push(...data);
      if (data.length < 1000) break;
    }
    return rows;
  }
  async loadAll() {
    const cached = await this.cache.loadAll();
    if (!this.user) return cached;
    try {
      await this.flush();
      if (this._pending().length) return cached; // 아직 못 올린 게 있으면 폰 사본 우선
      const rows = await this._fetchAll();
      const db = { contacts: [], shipments: [], senders: [], settings: {} };
      rows.forEach((r) => { if (r.kind === 'settings') db.settings = r.data; else if (db[r.kind]) db[r.kind].push(r.data); });
      const all = normalize(db);
      this.cache._write(all);
      this.online = true;
      return all;
    } catch (e) {
      this.online = false;
      return cached;
    }
  }
  async isCloudEmpty() {
    const { count, error } = await this.sb.from(TABLE).select('id', { count: 'exact', head: true }).eq('owner', this.user.id);
    if (error) throw error;
    return !count;
  }
  async upsertMany(kind, items) {
    await this.cache.upsertMany(kind, items);
    await this._queue({ t: 'up', rows: items.map((it) => this._row(kind, it.id, it)) });
  }
  async upsert(kind, item) { return this.upsertMany(kind, [item]); }
  async remove(kind, id) {
    await this.cache.remove(kind, id);
    await this._queue({ t: 'del', kind, id });
  }
  async saveSettings(settings) {
    await this.cache.saveSettings(settings);
    await this._queue({ t: 'up', rows: [this._row('settings', 'main', settings)] });
  }
  async replaceAll(all) {
    const n = normalize(all);
    await this.cache.replaceAll(n);
    const rows = [];
    KINDS.forEach((k) => n[k].forEach((it) => rows.push(this._row(k, it.id, it))));
    rows.push(this._row('settings', 'main', n.settings));
    this._setPending([]); // 통째로 바꾸므로 밀린 작업은 의미 없음
    await this._queue({ t: 'replace', rows });
  }
  // 다른 폰에서 바꾸면 알려 줌 (내가 방금 바꾼 메아리는 무시)
  subscribe(onChange) {
    let timer;
    const fire = () => { clearTimeout(timer); timer = setTimeout(onChange, 600); };
    const ch = this.sb.channel('apple-items')
      .on('postgres_changes', { event: '*', schema: 'public', table: TABLE }, () => { if (Date.now() - this.lastWrite > 4000) fire(); })
      .subscribe();
    const onOnline = () => this.flush().then(fire);
    window.addEventListener('online', onOnline);
    return () => { this.sb.removeChannel(ch); window.removeEventListener('online', onOnline); };
  }
}

const CLOUD = !!(SUPABASE_URL && SUPABASE_ANON_KEY && window.supabase);
const adapter = CLOUD ? new CloudAdapter() : new LocalAdapter();

/* ---------- 화면 코드가 쓰는 창구 ---------- */
export const store = {
  data: normalize(),
  cloud: CLOUD,
  get user() { return CLOUD ? adapter.user : null; },
  get online() { return CLOUD ? adapter.online : false; },
  pendingCount() { return CLOUD ? adapter.pendingCount() : 0; },
  async init() {
    if (CLOUD) await adapter.session();
    this.data = await adapter.loadAll();
    return this.data;
  },
  needsLogin() { return CLOUD && !adapter.user; },
  async signIn(email, password) { await adapter.signIn(email, password); return this.init(); },
  async signOut() { await adapter.signOut(); this.data = normalize(); },
  // 예전에 이 폰에만 저장해 둔 내용이 있고 온라인이 비어 있으면, 올릴지 물어보려고 돌려줌
  async localLeftover() {
    if (!CLOUD) return null;
    const local = new LocalAdapter(LOCAL_KEY);
    if (!local.hasData()) return null;
    try { if (!(await adapter.isCloudEmpty())) return null; } catch (e) { return null; }
    return local.loadAll();
  },
  async reload() { this.data = await adapter.loadAll(); return this.data; },
  list(kind) { return this.data[kind]; },
  get settings() { return this.data.settings; },
  async upsert(kind, item) {
    const now = new Date().toISOString();
    const it = { ...item, updatedAt: now, createdAt: item.createdAt || now };
    const list = this.data[kind];
    const i = list.findIndex((x) => x.id === it.id);
    if (i >= 0) list[i] = it; else list.push(it);
    await adapter.upsert(kind, it);
    return it;
  },
  async upsertMany(kind, items) {
    const now = new Date().toISOString();
    const its = items.map((x) => ({ ...x, updatedAt: now, createdAt: x.createdAt || now }));
    const map = new Map(this.data[kind].map((x) => [x.id, x]));
    its.forEach((it) => map.set(it.id, it));
    this.data[kind] = [...map.values()];
    await adapter.upsertMany(kind, its);
  },
  async remove(kind, id) {
    this.data[kind] = this.data[kind].filter((x) => x.id !== id);
    await adapter.remove(kind, id);
  },
  async saveSettings(patch) {
    this.data.settings = { ...this.data.settings, ...patch };
    await adapter.saveSettings(this.data.settings);
  },
  /* 백업 · 복원 */
  exportJSON() {
    return { app: 'geochang-apple-ship', version: 1, exportedAt: new Date().toISOString(), ...this.data };
  },
  async importJSON(obj) {
    if (!obj || obj.app !== 'geochang-apple-ship') throw new Error('이 앱의 백업 파일이 아니에요.');
    await this.replaceAll(obj);
  },
  async replaceAll(all) { const n = normalize(all); await adapter.replaceAll(n); this.data = n; },
  subscribe(cb) { return adapter.subscribe(cb); },
};
