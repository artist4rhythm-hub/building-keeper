// ═══════════════════════════════════════════════════════════════
// 건물 지킴이 · app.js  v3 (2026-12-31)
// v3: 설정 서랍이 왼쪽 아래에 비쳐 보이며 뜨던 것을 고침 (오른쪽에서 반듯하게 열림). 이름이 겹친 꾸밈 이름을 바꿈.
// v1: 첫 판. 구글 로그인, 등급 네 단계(수퍼관리자 · 관리자 · 선생님 · 부서담당자) + 공용 PC,
//     재실 확인(건물 그림, 있을 곳 고르기, 나간 것 확인, 마지막 퇴근), 관리자 모드.
//     평면도는 이 저장소에 두지 않고, 로그인한 사람만 Firebase에서 받는다.
// ═══════════════════════════════════════════════════════════════
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js';
import { getAuth, onAuthStateChanged, GoogleAuthProvider, signInWithPopup, signInWithCredential, signOut, connectAuthEmulator } from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js';
import { getFirestore, connectFirestoreEmulator, doc, getDoc, setDoc, updateDoc, deleteDoc, addDoc, collection, onSnapshot, query, orderBy, limit, getDocs, writeBatch, serverTimestamp, Timestamp } from 'https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js';

const VERSION = 'v3';
const SUPER = 'artist4rhythm@gmail.com';
const app = initializeApp({
  apiKey: 'AIzaSyAuQyOfAv6t0dY1oXH_RyiR9lHWcT1nuhY',
  authDomain: 'building-keeper-ce00d.firebaseapp.com',
  projectId: 'building-keeper-ce00d',
  storageBucket: 'building-keeper-ce00d.firebasestorage.app',
  messagingSenderId: '979474395867',
  appId: '1:979474395867:web:e0d591f16137dc458c92fe'
});
const auth = getAuth(app), db = getFirestore(app);
// 만드는 사람 컴퓨터에서 시험할 때만 시험용 서버에 붙는다
if (location.hostname === '127.0.0.1' && location.port === '5179') {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  connectFirestoreEmulator(db, '127.0.0.1', 8787);
  window.__bkTest = who => signInWithCredential(auth, GoogleAuthProvider.credential(JSON.stringify(who)));
}

// ── 작은 도구 ────────────────────────────────────────────────
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ic = (n, c = '') => `<span class="ms ${c}" aria-hidden="true">${n}</span>`;
const ms = t => (t && t.toMillis) ? t.toMillis() : 0;
const pad = n => String(n).padStart(2, '0');
const hm = t => { const d = new Date(t); return pad(d.getHours()) + ':' + pad(d.getMinutes()); };
const DAYS = '일월화수목금토';
const ROLE = { super: '수퍼관리자', admin: '관리자', teacher: '선생님', dept: '부서담당자', kiosk: '공용 PC' };
const STATUS = { active: '쓰는 중', pending: '승인 대기', blocked: '막음' };
const store = { get: k => { try { return JSON.parse(localStorage.getItem('bk.' + k)); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem('bk.' + k, JSON.stringify(v)); } catch (e) { } } };

// ── 상태 ─────────────────────────────────────────────────────
const S = {
  phase: 'boot', user: null, me: null, err: '',
  plan: null, rooms: {}, settings: {}, presence: [], lit: [], floors: [], guard: null, depts: [], users: [], invites: [], logs: [], hist: [],
  view: 'home', floor: null, sheet: null, form: {}, adm: 'home', sel: null, drawer: false, toast: '',
  prefs: store.get('prefs') || { theme: 'auto', font: 'normal' }
};
let subs = [], dataKey = '', toastT = 0, errCount = 0;
const off = () => { subs.forEach(u => { try { u(); } catch (e) { } }); subs = []; dataKey = ''; };
const uid = () => S.user && S.user.uid;
const role = () => (S.me && S.me.role) || '';
const isAdmin = () => ['super', 'admin'].includes(role());
const isStaff = () => ['super', 'admin', 'teacher'].includes(role());
const isKiosk = () => role() === 'kiosk';
const FL = () => (S.plan && S.plan.floors) || [];
const roomName = (f, r) => (S.rooms[f] && S.rooms[f][r] && S.rooms[f][r].name) || r;
const deptName = id => (S.depts.find(d => d.id === id) || {}).name || '';

function toast(t) { S.toast = t; clearTimeout(toastT); toastT = setTimeout(() => { S.toast = ''; render(); }, 3200); render(); }
function fail(e) { console.error(e); toast(e && e.code === 'permission-denied' ? '권한이 없어서 하지 못했어요' : '잘 안 됐어요. 잠시 뒤 다시 해 주세요'); }
function log(type, text) { if (!S.me || S.me.status !== 'active') return; addDoc(collection(db, 'logs'), { by: uid(), at: serverTimestamp(), type, text: String(text).slice(0, 300) }).catch(() => { }); }
// 오류 알림판: 화면에서 난 오류의 글만 남긴다 (입력한 자료는 보내지 않는다)
addEventListener('error', e => { if (errCount++ < 5) log('error', (e.message || '오류') + ' @' + String(e.filename || '').split('/').pop() + ':' + (e.lineno || 0)); });
addEventListener('unhandledrejection', e => { if (errCount++ < 5) log('error', '처리 안 된 오류: ' + String((e.reason && (e.reason.code || e.reason.message)) || e.reason).slice(0, 200)); });

// ── 보기 설정 (테마 · 글자 크기) ──────────────────────────────
function applyPrefs() {
  const dark = S.prefs.theme === 'dark' || (S.prefs.theme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.documentElement.dataset.font = S.prefs.font || 'normal';
  const m = $('meta[name=theme-color]'); if (m) m.content = dark ? '#0B111E' : '#172541';
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyPrefs);
function setPref(k, v) {
  S.prefs = { ...S.prefs, [k]: v }; store.set('prefs', S.prefs); applyPrefs(); render();
  if (S.me) updateDoc(doc(db, 'users', uid()), { prefs: S.prefs }).catch(() => { });
}

// ── 들어오기 ─────────────────────────────────────────────────
onAuthStateChanged(auth, async u => {
  off(); S.user = u; S.me = null; S.sheet = null; S.drawer = false;
  if (!u) { S.phase = 'login'; return render(); }
  S.phase = 'boot'; render();
  try { await enter(u); } catch (e) { console.error(e); S.phase = 'error'; S.err = e.code || e.message || String(e); render(); }
});
async function enter(u) {
  const ref = doc(db, 'users', u.uid), snap = await getDoc(ref);
  if (!snap.exists()) {
    const email = (u.email || '').toLowerCase(), name = (u.displayName || email.split('@')[0] || '이름').slice(0, 30);
    if (email === SUPER) await setDoc(ref, { email, name, role: 'super', status: 'active', createdAt: serverTimestamp() });
    else {
      const inv = await getDoc(doc(db, 'invites', email));
      if (inv.exists()) {   // 관리자가 미리 등록해 둔 계정
        const v = inv.data(), b = writeBatch(db), d = { email, name: (v.name || name).slice(0, 30), role: v.role, status: 'active', createdAt: serverTimestamp() };
        if (v.deptId != null) d.deptId = v.deptId;
        if (v.expiresAt != null) d.expiresAt = v.expiresAt;
        b.set(ref, d); b.delete(inv.ref); await b.commit();
      } else { S.phase = 'apply'; S.form = { name, ask: '', phone: '' }; return render(); }
    }
  }
  watchMe();
}
function watchMe() {
  subs.push(onSnapshot(doc(db, 'users', uid()), s => {
    if (!s.exists()) { off(); S.me = null; S.phase = 'apply'; S.form = { name: (S.user.displayName || '').slice(0, 30), ask: '', phone: '' }; return render(); }
    S.me = s.data();
    if (S.me.prefs && !S.prefsLoaded) { S.prefsLoaded = true; S.prefs = { ...S.prefs, ...S.me.prefs }; store.set('prefs', S.prefs); applyPrefs(); }
    const expired = ms(S.me.expiresAt) && ms(S.me.expiresAt) < Date.now();
    S.phase = S.me.status === 'pending' ? 'pending' : S.me.status === 'blocked' ? 'blocked' : expired ? 'expired' : 'ready';
    const key = S.phase + ':' + S.me.role;
    if (key !== dataKey) startData(key);
    render();
  }, e => { console.error(e); S.phase = 'error'; S.err = e.code || String(e); render(); }));
}
function startData(key) {
  const mine = subs.shift(); off(); subs = [mine]; dataKey = key;   // 내 문서 지켜보기는 그대로 둔다
  if (S.phase !== 'ready') return;
  const col = (name, k, after) => subs.push(onSnapshot(collection(db, name), q => { S[k] = q.docs.map(d => ({ id: d.id, ...d.data() })); after && after(); render(); }, e => console.warn(name, e.code)));
  const one = (path, fn) => subs.push(onSnapshot(doc(db, ...path), d => { fn(d.exists() ? d.data() : null); render(); }, e => console.warn(path.join('/'), e.code)));
  one(['config', 'plan'], d => { S.plan = d; S.planLoaded = true; setTimeout(afterLoad, 0); });
  one(['config', 'building'], d => { S.rooms = (d && d.rooms) || {}; });
  one(['config', 'settings'], d => { S.settings = d || {}; });
  col('floors', 'floors'); col('depts', 'depts');
  if (isStaff() || isKiosk()) { col('lit', 'lit'); one(['state', 'guard'], d => { S.guard = d; }); }
  if (isStaff()) col('presence', 'presence', () => { S.presenceLoaded = true; setTimeout(afterLoad, 0); });
  if (isAdmin()) { col('users', 'users'); col('invites', 'invites'); }
}

// ── 화면에 보일 사람들 ───────────────────────────────────────
function people() {
  const t = Date.now(), out = [];
  if (isStaff()) {
    for (const p of S.presence) if (p.state === 'in') out.push({ uid: p.id, me: p.id === uid(), name: p.id === uid() ? '나' : p.name, floor: p.floor, room: p.room, count: p.count || 1, until: ms(p.until), since: ms(p.since), kind: 'staff', late: !!ms(p.until) && ms(p.until) < t });
    for (const l of S.lit) if (l.kind === 'dept') out.push({ uid: l.id, name: '예약한 부서', floor: l.floor, room: l.room, count: l.count || 1, until: ms(l.until), kind: 'dept', late: false });
  } else if (isKiosk()) {
    for (const l of S.lit) out.push({ uid: l.id, name: l.floor + ' ' + roomName(l.floor, l.room), floor: l.floor, room: l.room, count: l.count || 1, until: ms(l.until), kind: l.kind, late: l.kind === 'staff' && !!ms(l.until) && ms(l.until) < t });
  } else for (const f of S.floors) out.push({ uid: f.id, floor: f.floor, count: f.count || 1, kind: f.kind, late: false });
  return out;
}
const total = P => P.reduce((a, p) => a + p.count, 0);
const myPresence = () => S.presence.find(p => p.id === uid() && p.state === 'in');

// ── 건물 그림 ────────────────────────────────────────────────
const M = 'matrix(.5 .115 -.31 .185 212 0)';
const DEFS = `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>
<radialGradient id="lampG" cx=".5" cy=".42" r=".75"><stop offset="0" style="stop-color:var(--lampa)"/><stop offset="1" style="stop-color:var(--lamp)"/></radialGradient>
<radialGradient id="gstG" cx=".5" cy=".42" r=".75"><stop offset="0" style="stop-color:var(--gsta)"/><stop offset="1" style="stop-color:var(--gst)"/></radialGradient>
<radialGradient id="haloL"><stop offset="0" stop-opacity=".5" style="stop-color:var(--lamp)"/><stop offset="1" stop-opacity="0" style="stop-color:var(--lamp)"/></radialGradient>
<radialGradient id="haloG"><stop offset="0" stop-opacity=".5" style="stop-color:var(--gst)"/><stop offset="1" stop-opacity="0" style="stop-color:var(--gst)"/></radialGradient>
<radialGradient id="ground"><stop offset="0" stop-color="#0A1428" stop-opacity=".3"/><stop offset="1" stop-color="#0A1428" stop-opacity="0"/></radialGradient>
</defs></svg>`;
function roomState(f, r, P) {
  const here = r.k === 'x' ? [] : P.filter(p => p.floor === f.t && p.room === r.n);
  if (!here.length) return null;
  return { count: total(here), dept: here.every(p => p.kind === 'dept'), late: here.every(p => p.late) };
}
function roomFill(r, st) { return st ? (st.late ? 'var(--warnbg)' : st.dept ? 'url(#gstG)' : 'url(#lampG)') : r.k === 'x' ? 'var(--quiet)' : r.k === 'd' ? 'var(--slab)' : 'var(--room)'; }
// 층을 쌓은 건축 모형. floorsOnly: 방은 모르고 층만 아는 사람(부서담당자)에게는 층 전체를 밝힌다
function model(P, floorsOnly) {
  const fl = FL(); if (!fl.length) return '';
  const layer = (f, dy, c, w) => `<g transform="translate(0 ${dy}) ${M}"><path d="${f.w}" fill="none" stroke-linejoin="round" style="stroke:var(--${c});stroke-width:${w}"/></g>`;
  let g = '';
  for (let i = fl.length - 1; i >= 0; i--) {
    const f = fl[i], onFloor = P.filter(p => p.floor === f.t);
    let s = [7, 4.5, 2].map(d => `<g transform="translate(0 ${d}) ${M}"><path d="${f.o}" style="fill:var(--side)"/></g>`).join('');
    s += `<g transform="${M}"><path d="${f.o}" style="fill:var(--slab)"/>`;
    if (floorsOnly) s += onFloor.length ? `<path d="${f.o}" fill="url(#lampG)" opacity=".8"/>` : '';
    else s += f.rooms.map(r => `<path d="${r.d}" style="fill:${roomFill(r, roomState(f, r, P))}"/>`).join('');
    s += `<path d="${f.s || ''}" fill="none" stroke-width="2" style="stroke:var(--wside)"/></g>`;
    s += [1.5, 3, 4.5, 6, 7.5, 9, 10.5].map(d => layer(f, -d, 'wside', 6)).join('') + layer(f, -12, 'wtop', 5);
    if (!floorsOnly) s += f.rooms.map(r => { const st = roomState(f, r, P); return st && !st.late ? `<g transform="translate(0 -8) ${M}"><circle cx="${r.x}" cy="${r.y}" r="150" fill="url(#${st.dept ? 'haloG' : 'haloL'})"/></g>` : ''; }).join('');
    g += `<g transform="translate(0 ${i * 103})">${s}</g>`;
  }
  return `<svg class="model" viewBox="0 -18 540 540" role="img" aria-label="층별로 불 켜진 방을 보여 주는 건물 모형"><ellipse cx="262" cy="440" rx="262" ry="66" fill="url(#ground)"/>${g}</svg>`;
}
// 한 층 평면도. o.pick: 방을 누를 수 있게, o.sel: 고른 방
function flat(f, P, o = {}) {
  if (!f) return '';
  const line = (d, w, c, x = '') => d ? `<path d="${d}" fill="none" stroke-width="${w}" pointer-events="none" style="stroke:var(--${c});${x}"/>` : '';
  let fills = '', halos = '', labels = '';
  for (const r of f.rooms) {
    const st = roomState(f, r, P), sel = o.sel === r.n && r.k !== 'x', can = o.pick && r.k !== 'x';
    const fill = sel ? 'url(#lampG)' : roomFill(r, st), tc = sel ? 'var(--onlamp)' : st ? (st.late ? 'var(--warn)' : st.dept ? 'var(--ongst)' : 'var(--onlamp)') : r.k === 'x' ? 'var(--onquiet)' : 'var(--ink)';
    fills += `<path d="${r.d}" style="fill:${fill}${can ? ';cursor:pointer' : ''}"${can ? ` data-act="room" data-floor="${esc(f.t)}" data-room="${esc(r.n)}"` : ''}/>`;
    if (st && !st.late && !sel) halos += `<circle cx="${r.x}" cy="${r.y}" r="150" opacity=".55" fill="url(#${st.dept ? 'haloG' : 'haloL'})"/>`;
    const name = r.k === 'x' ? (r.n.length < 3 ? r.n : '') : roomName(f.t, r.n), sub = st ? (st.late ? '확인 필요' : st.count + '명') : '';
    if (st && st.late) labels += `<path d="${r.d}" fill="none" stroke-width="5" stroke-dasharray="11 8" style="stroke:var(--warn)"/>`;
    labels += `<text x="${r.x}" y="${sub ? r.y - 6 : r.y + 7}" text-anchor="middle" font-size="${r.k === 'x' ? 17 : 23}" font-weight="600" style="fill:${tc}">${esc(name)}</text>`;
    if (sub) labels += `<text x="${r.x}" y="${r.y + 18}" text-anchor="middle" font-size="21" font-weight="500" style="fill:${tc}">${sub}</text>`;
  }
  return `<svg class="flat" viewBox="0 -6 652 700" role="img" aria-label="${esc(f.t)} 평면도"><path d="${f.o}" style="fill:var(--slab)"/>${fills}<g pointer-events="none">${halos}</g>${line(f.s, 1.6, 'onquiet', 'opacity:.55')}${line(f.x, 1.6, 'onquiet', 'opacity:.6')}${line(f.w, 5, 'wall', 'stroke-linejoin:round')}${line(f.g, 7, 'slab')}${line(f.dr, 1.5, 'wall', 'opacity:.75')}${line(f.wi, 2.2, 'win')}<g pointer-events="none">${labels}</g></svg>`;
}

// ── 재실: 있을게요 · 나가요 · 나간 것 확인 · 경비 ─────────────
function afterLoad() {   // 평면도와 재실 자료가 모두 온 뒤 한 번
  if (!isStaff() || !S.planLoaded || !S.presenceLoaded) return;
  if (location.hash === '#in' && !S.stickerDone) { S.stickerDone = true; history.replaceState(null, '', location.pathname); if (!myPresence()) return openStay('in'); }   // 현관 스티커로 들어온 경우
  maybeAsk();
}
function maybeAsk() {   // 평일 퇴근 시간이 지났는데 아직 답하지 않았으면 한 번 물어본다
  if (!isStaff() || !S.planLoaded || !S.presenceLoaded || S.sheet || S.drawer || S.view !== 'home' || !FL().length || myPresence()) return;
  const d = new Date(), end = S.settings.workEnd || '17:00', weekend = d.getDay() === 0 || d.getDay() === 6;
  if (weekend || hm(d) < end || store.get('asked') === d.toDateString()) return;
  openStay('ask');
}
function openStay(mode) {
  const fl = FL(); if (!fl.length) return toast('평면도가 아직 없어요');
  const mine = myPresence(), last = store.get('last') || {}, f = (mine && mine.floor) || last.floor || fl[0].t;
  const fo = fl.find(x => x.t === f) || fl[0], rr = (mine && mine.room) || last.room, r = fo.rooms.find(x => x.n === rr && x.k !== 'x') || fo.rooms.find(x => x.k === 'r');
  S.sheet = 'stay'; S.form = { mode, floor: fo.t, room: r ? r.n : '', till: timeOptions()[1].v, extra: mine ? (mine.count || 1) - 1 : 0 }; render();
}
function timeOptions() { const o = [], d = new Date(); d.setMinutes(0, 0, 0); for (let i = 1; i <= 5; i++) { const t = new Date(d.getTime() + i * 3600e3); o.push({ v: t.getTime(), t: hm(t) }); } return o; }
async function stay() {
  const f = S.form, mine = myPresence(); if (!f.room) return toast('있을 방을 눌러 주세요');
  const b = writeBatch(db), until = Timestamp.fromMillis(f.till), count = 1 + (f.extra || 0), base = { by: uid(), updatedAt: serverTimestamp() };
  b.set(doc(db, 'presence', uid()), { name: S.me.name, floor: f.floor, room: f.room, count, state: 'in', since: (mine && mine.since) || Timestamp.now(), until, how: f.mode === 'in' ? 'sticker' : 'app', ...base });
  b.set(doc(db, 'lit', uid()), { floor: f.floor, room: f.room, count, kind: 'staff', until, ...base });
  b.set(doc(db, 'floors', uid()), { floor: f.floor, count, kind: 'staff', until, ...base });
  if (S.guard && S.guard.armed) b.set(doc(db, 'state', 'guard'), { armed: false, by: uid(), name: S.me.name, at: serverTimestamp() });
  try { await b.commit(); store.set('last', { floor: f.floor, room: f.room }); store.set('asked', new Date().toDateString()); S.sheet = null; log('presence', `${f.floor} ${roomName(f.floor, f.room)} · ${hm(f.till)}까지`); toast(`${hm(f.till)}까지 불을 켜 둘게요`); } catch (e) { fail(e); }
}
async function leave() {
  const mine = S.presence.find(p => p.id === uid()), b = writeBatch(db);
  if (mine) { const { id, ...rest } = mine; b.set(doc(db, 'presence', uid()), { ...rest, state: 'out', by: uid(), updatedAt: serverTimestamp() }); }
  b.delete(doc(db, 'lit', uid())); b.delete(doc(db, 'floors', uid()));
  try {
    await b.commit(); store.set('asked', new Date().toDateString()); log('presence', '퇴근');
    const others = people().filter(p => !p.me);
    if (!others.some(p => !p.late)) { S.sheet = 'last'; S.form = { ck: [false, false, false, false] }; } else { S.sheet = null; toast('조심히 들어가세요'); }
    render();
  } catch (e) { fail(e); }
}
async function confirmOut(id) {   // 다른 선생님이 나간 것을 직접 확인했을 때
  const b = writeBatch(db);
  b.update(doc(db, 'presence', id), { state: 'out', by: uid(), updatedAt: serverTimestamp() });
  b.delete(doc(db, 'lit', id)); b.delete(doc(db, 'floors', id));
  const p = S.presence.find(x => x.id === id);
  try { await b.commit(); log('presence', `${p ? p.name : ''} 나간 것 확인`); } catch (e) { fail(e); }
}
async function setGuard(armed) {
  try { await setDoc(doc(db, 'state', 'guard'), { armed, by: uid(), name: S.me.name, at: serverTimestamp() }); log('guard', armed ? '경비를 걸었어요' : '경비 풀림'); if (armed) { S.sheet = null; toast('수고하셨어요. 경비 중으로 표시했어요'); } } catch (e) { fail(e); }
}

// ── 관리자: 저장하기 직전 값을 보관하고 저장 (타임머신) ────────
async function saveConfig(id, data, note) {
  const ref = doc(db, 'config', id), cur = await getDoc(ref);
  if (cur.exists() && id !== 'plan') {
    await addDoc(collection(ref, 'history'), { data: cur.data(), at: serverTimestamp(), by: uid(), name: S.me.name, note: note || '' });
    const old = await getDocs(query(collection(ref, 'history'), orderBy('at', 'desc')));
    old.docs.slice(15).forEach(d => deleteDoc(d.ref).catch(() => { }));
  }
  await setDoc(ref, { ...data, updatedAt: serverTimestamp(), updatedBy: uid() });
  log('admin', note || (id + ' 저장'));
}
async function loadLogs() {
  try {
    const q = await getDocs(query(collection(db, 'logs'), orderBy('at', 'desc'), limit(60))); S.logs = q.docs.map(d => ({ id: d.id, ...d.data() }));
    const h = await getDocs(query(collection(db, 'config', 'building', 'history'), orderBy('at', 'desc'), limit(15))); S.hist = h.docs.map(d => ({ id: d.id, ...d.data() }));
  } catch (e) { console.warn(e); } render();
}
const months = n => Timestamp.fromMillis(Date.now() + n * 30 * 86400e3);

// ── 누르면 하는 일 ───────────────────────────────────────────
const ACT = {
  login: async () => { try { await signInWithPopup(auth, new GoogleAuthProvider()); } catch (e) { if (e.code !== 'auth/popup-closed-by-user' && e.code !== 'auth/cancelled-popup-request') toast(e.code === 'auth/popup-blocked' ? '로그인 창이 막혔어요. 팝업을 허용해 주세요' : '로그인하지 못했어요'); } },
  logout: () => signOut(auth),
  apply: async () => {
    const f = S.form, name = (f.name || '').trim(); if (!name) return toast('이름을 적어 주세요');
    const d = { email: S.user.email.toLowerCase(), name: name.slice(0, 30), role: 'dept', status: 'pending', createdAt: serverTimestamp() };
    if ((f.ask || '').trim()) d.ask = f.ask.trim().slice(0, 40);
    if ((f.phone || '').trim()) d.phone = f.phone.trim().slice(0, 20);
    try { await setDoc(doc(db, 'users', uid()), d); watchMe(); } catch (e) { fail(e); }
  },
  theme: () => setPref('theme', document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'),
  pref: d => setPref(d.k, d.v),
  drawer: () => { S.drawer = !S.drawer; render(); },
  floor: d => { S.floor = d.f || null; render(); },
  view: d => { S.view = d.v; S.drawer = false; if (d.v === 'admin') S.adm = 'home'; render(); },
  stay: () => openStay('app'),
  close: () => { if (S.sheet === 'stay' && S.form.mode === 'ask') store.set('asked', new Date().toDateString()); S.sheet = null; render(); },
  sfloor: d => { const f = FL().find(x => x.t === d.f), r = f.rooms.find(x => x.k === 'r'); S.form.floor = d.f; S.form.room = r ? r.n : ''; render(); },
  room: d => {
    if (S.sheet === 'stay') { S.form.floor = d.floor; S.form.room = d.room; }
    else if (S.view === 'admin') { S.rsel = { f: d.floor, r: d.room }; }
    render();
  },
  till: d => { S.form.till = +d.v; render(); },
  extra: d => { S.form.extra = Math.max(0, Math.min(98, (S.form.extra || 0) + (+d.n))); render(); },
  doStay: stay, leave, more: async () => { const m = myPresence(); if (!m) return; S.form = { mode: 'app', floor: m.floor, room: m.room, till: Date.now() + 3600e3, extra: (m.count || 1) - 1 }; await stay(); },
  confirmOut: d => confirmOut(d.id),
  ck: d => { S.form.ck[+d.i] = !S.form.ck[+d.i]; render(); },
  arm: () => setGuard(true), disarm: () => setGuard(false),
  // 관리자 모드
  adm: d => { S.adm = d.s; S.sel = null; if (d.s === 'log') loadLogs(); render(); },
  sel: d => { S.sel = d.id; render(); },
  invite: async () => {
    const f = S.form, email = (f.email || '').trim().toLowerCase(); if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return toast('구글 계정(이메일)을 정확히 적어 주세요');
    if (S.users.some(u => u.email === email)) return toast('이미 등록된 계정이에요');
    const r = f.irole || 'teacher', d = { role: r, by: uid(), at: serverTimestamp() };
    if (r === 'dept') { if (!f.idept) return toast('부서를 골라 주세요'); d.deptId = f.idept; const n = +(f.iexp || 6); if (n) d.expiresAt = months(n); }
    try { await setDoc(doc(db, 'invites', email), d); S.form = { irole: r }; log('admin', `${email} 등록 (${ROLE[r]})`); toast('등록했어요. 그 계정으로 들어오면 바로 쓸 수 있어요'); } catch (e) { fail(e); }
  },
  uninvite: async d => { try { await deleteDoc(doc(db, 'invites', d.id)); } catch (e) { fail(e); } },
  uset: async d => {   // 한 사람의 등급 · 상태 · 부서 · 기한 바꾸기
    const u = S.users.find(x => x.id === S.sel); if (!u) return;
    const ch = { updatedAt: serverTimestamp(), updatedBy: uid() };
    if (d.k === 'status') { if (d.v === 'active' && u.role === 'dept' && !u.deptId) return toast('먼저 부서를 골라 주세요'); ch.status = d.v; }
    if (d.k === 'exp') ch.expiresAt = +d.v ? months(+d.v) : null;
    try { await updateDoc(doc(db, 'users', u.id), ch); log('admin', `${u.name} · ${d.k === 'status' ? STATUS[d.v] : '기한 ' + (+d.v ? d.v + '개월' : '계속')}`); } catch (e) { fail(e); }
  },
  udel: async () => { const u = S.users.find(x => x.id === S.sel); if (!u || S.form.delAsk !== u.id) { S.form.delAsk = u && u.id; return render(); } try { await deleteDoc(doc(db, 'users', u.id)); S.sel = null; log('admin', `${u.name} 계정 지움`); } catch (e) { fail(e); } },
  deptAdd: async () => { const n = (S.form.dname || '').trim(); if (!n) return toast('부서 이름을 적어 주세요'); try { await addDoc(collection(db, 'depts'), { name: n.slice(0, 30), on: true, updatedAt: serverTimestamp(), updatedBy: uid() }); S.form.dname = ''; log('admin', `부서 추가: ${n}`); render(); } catch (e) { fail(e); } },
  deptDel: async d => { if (S.users.some(u => u.deptId === d.id)) return toast('담당자가 있는 부서는 지울 수 없어요'); try { await deleteDoc(doc(db, 'depts', d.id)); } catch (e) { fail(e); } },
  rfloor: d => { S.rfloor = d.f; S.rsel = null; render(); },
  rsave: async () => {
    const s = S.rsel; if (!s) return; const v = ($('#rname') || {}).value || '', rooms = JSON.parse(JSON.stringify(S.rooms));
    rooms[s.f] = rooms[s.f] || {}; rooms[s.f][s.r] = { ...(rooms[s.f][s.r] || {}), name: v.trim().slice(0, 12) };
    if (!rooms[s.f][s.r].name) delete rooms[s.f][s.r].name;
    try { await saveConfig('building', { rooms }, `방 이름: ${s.f} ${s.r} → ${v.trim() || s.r}`); toast('저장했어요'); } catch (e) { fail(e); }
  },
  restore: async d => { const h = S.hist.find(x => x.id === d.id); if (!h) return; try { await saveConfig('building', { rooms: (h.data && h.data.rooms) || {} }, '방 이름 되돌리기'); toast('되돌렸어요'); loadLogs(); } catch (e) { fail(e); } },
  sset: async d => { try { await saveConfig('settings', { ...S.settings, [d.k]: d.v === 'true' ? true : d.v === 'false' ? false : d.v }, '재실 확인 설정'); } catch (e) { fail(e); } }
};
document.addEventListener('click', e => {
  if (e.target.classList && e.target.classList.contains('sheet')) { if (S.drawer) { S.drawer = false; return render(); } if (S.sheet === 'stay') return ACT.close(); }   // 바깥을 누르면 닫는다
  const el = e.target.closest('[data-act]'); if (!el || el.disabled) return; const a = document.activeElement; if (a && a !== el && /^(INPUT|TEXTAREA)$/.test(a.tagName)) a.blur(); const fn = ACT[el.dataset.act]; if (fn) { e.preventDefault(); fn(el.dataset, el, e); } });
document.addEventListener('input', e => { const k = e.target.dataset && e.target.dataset.model; if (k) S.form[k] = e.target.value; });
document.addEventListener('change', async e => {
  const t = e.target, d = t.dataset || {};
  if (d.model && t.tagName === 'SELECT') { S.form[d.model] = t.value; render(); }
  if (d.change === 'urole' || d.change === 'udept') {
    const u = S.users.find(x => x.id === S.sel); if (!u) return;
    try { await updateDoc(doc(db, 'users', u.id), { [d.change === 'urole' ? 'role' : 'deptId']: t.value || null, updatedAt: serverTimestamp(), updatedBy: uid() }); log('admin', `${u.name} · ${d.change === 'urole' ? ROLE[t.value] : '부서 ' + deptName(t.value)}`); } catch (err) { fail(err); }
  }
  if (d.change === 'plan' && t.files[0]) {   // 평면도 올리기 (수퍼관리자)
    try {
      const j = JSON.parse(await t.files[0].text()), fl = Array.isArray(j) ? j : j.floors;
      if (!Array.isArray(fl) || !fl.every(f => f.t && f.o && Array.isArray(f.rooms))) throw new Error('shape');
      await setDoc(doc(db, 'config', 'plan'), { v: 1, floors: fl, updatedAt: serverTimestamp(), updatedBy: uid() }); log('admin', '평면도 올림'); toast('평면도를 올렸어요');
    } catch (err) { console.error(err); toast(err.message === 'shape' || err instanceof SyntaxError ? '평면도 파일이 아니에요' : '올리지 못했어요'); }
    t.value = '';
  }
});
setInterval(() => { if (S.phase === 'ready' && !S.sheet) { render(); maybeAsk(); } }, 60000);

// ── 화면 ─────────────────────────────────────────────────────
function render() {
  const a = document.activeElement;   // 글자를 치는 중에는 화면을 다시 그리지 않는다
  if (a && a.closest && a.closest('#app') && /^(INPUT|TEXTAREA)$/.test(a.tagName) && !['checkbox', 'file'].includes(a.type) && !render.force) { render.later = true; return; }
  render.later = false;
  const root = $('#app'), sc = root.querySelector('.scroll'), top = sc ? sc.scrollTop : 0;
  root.innerHTML = DEFS + screen() + (S.toast ? `<div class="toast" role="status">${esc(S.toast)}</div>` : '');
  const sc2 = root.querySelector('.scroll'); if (sc2) sc2.scrollTop = top;
}
document.addEventListener('focusout', () => setTimeout(() => { if (render.later) render(); }, 0));
function screen() {
  if (S.phase === 'boot') return vSplash('불을 켜는 중이에요');
  if (S.phase === 'login') return vLogin();
  if (S.phase === 'error') return vNote('error', '연결하지 못했어요', '인터넷을 확인하고 다시 열어 주세요. (' + esc(S.err) + ')', true);
  if (S.phase === 'apply') return vApply();
  if (S.phase === 'pending') return vNote('schedule', '승인을 기다리고 있어요', '관리자가 확인하면 바로 쓸 수 있어요. 이 화면은 저절로 바뀝니다.', true);
  if (S.phase === 'blocked') return vNote('block', '지금은 쓸 수 없어요', '관리자에게 문의해 주세요.', true);
  if (S.phase === 'expired') return vNote('event_busy', '이용 기한이 지났어요', '계속 쓰시려면 관리자에게 알려 주세요.', true);
  const body = S.view === 'admin' && isAdmin() ? vAdmin() : isStaff() || isKiosk() ? vHome() : vDept();
  return body + (S.drawer ? vDrawer() : '') + (S.sheet === 'stay' ? vStay() : S.sheet === 'last' ? vLast() : '');
}
const sky = `<div class="sky" aria-hidden="true"><i></i><i></i><i></i></div>`;
const mark = `<svg class="mark" viewBox="0 0 96 96" aria-hidden="true"><path d="M14 84V34L48 12l34 22v50z" style="fill:var(--slab)"/><path d="M14 84V34L48 12l34 22v50z" fill="none" stroke-width="4" stroke-linejoin="round" style="stroke:var(--wall)"/><rect x="28" y="42" width="16" height="16" rx="2" fill="url(#lampG)"/><rect x="52" y="42" width="16" height="16" rx="2" style="fill:var(--room)"/><rect x="28" y="64" width="16" height="20" rx="2" style="fill:var(--room)"/><rect x="52" y="64" width="16" height="20" rx="2" style="fill:var(--room)"/></svg>`;
const vSplash = t => `<div class="full hero">${sky}<div class="center">${mark}<p class="mut">${t}</p></div></div>`;
const vLogin = () => `<div class="full hero">${sky}<div class="center">${mark}<h1 class="t1">건물 지킴이</h1><p class="mut">지금 건물에 누가 있는지 함께 확인해요</p><button class="btn pri big" data-act="login">${ic('login')}구글 계정으로 들어가기</button><p class="mut small">등록된 계정만 쓸 수 있어요</p></div></div>`;
const vNote = (i, t, s, out) => `<div class="full hero">${sky}<div class="center"><span class="bubble">${ic(i)}</span><h1 class="t2">${t}</h1><p class="mut">${s}</p>${out ? `<button class="btn ghost" data-act="logout">다른 계정으로 들어가기</button>` : ''}</div></div>`;
const vApply = () => `<div class="full hero">${sky}<div class="center wide"><h1 class="t2">부서담당자 등록 신청</h1><p class="mut">${esc(S.user.email)} 계정은 아직 등록되지 않았어요.<br>공간을 예약해서 쓰는 부서의 담당자라면 신청해 주세요.</p>
<div class="card form"><label>이름<input class="in" data-model="name" maxlength="30" value="${esc(S.form.name)}"></label><label>부서 이름<input class="in" data-model="ask" maxlength="40" value="${esc(S.form.ask)}" placeholder="예: 찬양부"></label><label>전화번호<input class="in" type="tel" data-model="phone" maxlength="20" value="${esc(S.form.phone)}"></label><button class="btn pri big" data-act="apply">등록 신청하기</button></div>
<button class="btn ghost" data-act="logout">다른 계정으로 들어가기</button><p class="mut small">선생님은 신청하지 말고 관리자에게 구글 계정을 알려 주세요.</p></div></div>`;

const topButtons = () => `<button class="ibtn" data-act="theme" aria-label="${document.documentElement.dataset.theme === 'dark' ? '밝게 보기' : '어둡게 보기'}">${ic(document.documentElement.dataset.theme === 'dark' ? 'light_mode' : 'dark_mode')}</button><button class="ibtn" data-act="drawer" aria-label="설정 열기">${ic('settings')}</button>`;
function guardBar(P) {
  const late = P.filter(p => p.late).length, n = total(P);
  if (S.guard && S.guard.armed && !n) return `<div class="bar ok">${ic('shield_lock')}<span><b>경비 중이에요</b><small>${esc(S.guard.name || '')} · ${hm(ms(S.guard.at) || Date.now())}에 걸었어요</small></span></div>`;
  if (!n) return `<div class="bar">${ic('nightlight')}<span><b>지금은 아무도 없어요</b><small>들어오시면 ‘학교에 있어요’를 눌러 주세요</small></span></div>`;
  return `<div class="bar bad">${ic('lock')}<span><b>경비를 걸면 안 돼요</b><small>있는 사람 ${n}명${late ? ' · 그중 확인이 필요한 사람 ' + late + '명' : ''}</small></span></div>`;
}
function rows(P) {
  if (!P.length) return `<div class="empty">${ic('bedtime')}<span>불 켜진 방이 없어요</span></div>`;
  return P.map(p => `<div class="row"><i class="dot ${p.late ? 'late' : p.kind}"></i><span class="grow"><b>${esc(p.name)}${p.count > 1 && p.kind === 'staff' && !isKiosk() ? ` <small>외 ${p.count - 1}명</small>` : ''}</b><small>${isKiosk() ? (p.kind === 'dept' ? '예약한 부서 ' : '') + p.count + '명' : esc(p.floor + ' ' + roomName(p.floor, p.room)) + (p.since ? ' · ' + hm(p.since) + '부터' : p.kind === 'dept' ? ' · ' + p.count + '명' : '')}</small></span>${p.late ? (isStaff() && !p.me ? `<button class="btn soft sm" data-act="confirmOut" data-id="${p.uid}">나간 것 확인함</button>` : `<b class="warn">확인 필요</b>`) : `<b class="till">${p.until ? hm(p.until) + '까지' : ''}</b>`}</div>`).join('');
}
function myCard() {
  if (isKiosk()) return `<section class="card mycard"><span class="grow"><b>공용 PC 화면</b><small>이름은 보이지 않고, 불 켜진 방만 보여요</small></span></section>`;
  const m = myPresence();
  if (!m) return `<section class="card mycard"><span class="grow"><b>지금은 밖에 있어요</b><small>건물에 계시면 눌러 주세요</small></span><button class="btn pri" data-act="stay">학교에 있어요</button></section>`;
  const late = ms(m.until) < Date.now();
  return `<section class="card mycard ${late ? 'late' : ''}"><span class="grow"><b>${late ? '약속한 시간이 지났어요' : esc(m.floor + ' ' + roomName(m.floor, m.room)) + '에 있어요'}</b><small>${late ? '아직 계신가요?' : hm(ms(m.until)) + '까지 · <a href="#" data-act="stay">바꾸기</a>'}</small></span>${late ? `<button class="btn soft" data-act="more">1시간 더</button>` : ''}<button class="btn pri" data-act="leave">퇴근해요</button></section>`;
}
function vHome() {
  const P = people(), fl = FL(), n = total(P), d = new Date(), cur = fl.find(f => f.t === S.floor);
  if (!fl.length) return `<div class="full hero">${sky}<div class="center">${mark}<h1 class="t2">${S.planLoaded ? '평면도가 아직 없어요' : '건물을 그리는 중이에요'}</h1>${S.planLoaded ? `<p class="mut">${role() === 'super' ? '관리자 모드에서 평면도 파일을 올려 주세요.' : '수퍼관리자가 평면도를 올리면 바로 보여요.'}</p>${isAdmin() ? `<button class="btn pri big" data-act="view" data-v="admin">관리자 모드 열기</button>` : ''}<button class="btn ghost" data-act="logout">나가기</button>` : ''}</div></div>`;
  const cnt = f => total(P.filter(p => p.floor === f.t));
  const stage = cur ? `<div class="one">${flat(cur, P)}</div>` : `<div class="stack">${model(P)}<div class="flabels">${fl.map(f => `<button data-act="floor" data-f="${esc(f.t)}"><b>${esc(f.t)}</b><small class="${cnt(f) ? 'on' : ''}">${cnt(f) ? cnt(f) + '명' : '비어 있음'}</small></button>`).join('')}</div></div>`;
  return `<div class="home"><div class="left scroll"><section class="hero heroTop"><header class="top"><div><span class="when">${d.getMonth() + 1}월 ${d.getDate()}일 ${DAYS[d.getDay()]}요일 ${hm(d)}</span><h1 class="t1">${cur ? esc(cur.t) + '에 ' + cnt(cur) + '명' : '지금 ' + n + '명'} 있어요</h1></div>${topButtons()}</header>${stage}
<div class="tabs" role="group" aria-label="층 고르기">${[{ t: null, l: '전체' }, ...fl.map(f => ({ t: f.t, l: f.t }))].map(x => `<button aria-pressed="${S.floor === x.t}" class="${S.floor === x.t ? 'on' : ''}" data-act="floor" data-f="${x.t ? esc(x.t) : ''}">${esc(x.l)}</button>`).join('')}</div></section>
<main class="side">${guardBar(P)}${myCard()}<section class="card list"><h2>${isKiosk() ? '지금 불 켜진 곳' : cur ? esc(cur.t) + '에 있는 사람' : '지금 있는 사람'}</h2>${rows(cur ? P.filter(p => p.floor === cur.t) : P)}</section>
<div class="legend"><span><i class="dot staff"></i>선생님 있음</span><span><i class="dot dept"></i>예약한 부서</span><span><i class="dot late"></i>확인 필요</span></div></main></div>
<section class="board">${fl.map(f => `<article class="card fcard"><header><h2>${esc(f.t)}</h2><b class="${cnt(f) ? 'on' : 'mut'}">${cnt(f) ? cnt(f) + '명' : '비어 있음'}</b></header>${flat(f, P)}</article>`).join('')}</section></div>`;
}
function vDept() {
  const P = people(), fl = FL(), on = f => total(P.filter(p => p.floor === f.t));
  return `<div class="home solo"><div class="left scroll"><section class="hero heroTop"><header class="top"><div><span class="when">${esc(deptName(S.me.deptId) || '부서담당자')}</span><h1 class="t1">${total(P) ? '지금 건물에 사람이 있어요' : '지금은 아무도 없어요'}</h1></div>${topButtons()}</header><div class="stack">${model(P, true)}<div class="flabels">${fl.map(f => `<div><b>${esc(f.t)}</b><small class="${on(f) ? 'on' : ''}">${on(f) ? '사람 있음' : '없음'}</small></div>`).join('')}</div></div></section>
<main class="side"><section class="card"><h2>사람이 있는 층</h2><div class="chips4">${fl.map(f => `<span class="chip ${on(f) ? 'lit' : ''}">${esc(f.t)}${on(f) ? '' : ' 없음'}</span>`).join('')}</div><p class="mut small">누가 있는지는 보이지 않고, 몇 층에 사람이 있는지만 보여요.</p></section>
<section class="card"><div class="empty">${ic('calendar_month')}<span>공간 예약과 문 열기는 다음 단계에서 열려요</span></div></section></main></div></div>`;
}
function vStay() {
  const f = S.form, fo = FL().find(x => x.t === f.floor), ask = f.mode === 'ask';
  return `<div class="sheet" role="dialog" aria-label="있을 곳 고르기"><div class="sheetCard scroll"><div class="hero pick"><h2 class="t2">${ask ? '퇴근 시간이에요.<br>학교에 더 계시나요?' : f.mode === 'in' ? '어디에 계실 건가요?' : '어디에, 몇 시까지 계시나요?'}</h2><div class="tabs">${FL().map(x => `<button class="${x.t === f.floor ? 'on' : ''}" aria-pressed="${x.t === f.floor}" data-act="sfloor" data-f="${esc(x.t)}">${esc(x.t)}</button>`).join('')}</div><div class="pickPlan">${flat(fo, [], { pick: true, sel: f.room })}</div></div>
<div class="sheetBody"><b class="t3">${f.room ? esc(f.floor + ' ' + roomName(f.floor, f.room)) : '방을 눌러 주세요'}</b>
<div class="seg">${timeOptions().slice(0, 4).map(o => `<button class="${o.v === f.till ? 'on' : ''}" aria-pressed="${o.v === f.till}" data-act="till" data-v="${o.v}">${o.t}</button>`).join('')}</div>
<div class="stepper"><span class="grow">함께 있는 학생·손님</span><button class="ibtn line" data-act="extra" data-n="-1" aria-label="한 명 줄이기">${ic('remove')}</button><b>${f.extra || 0}명</b><button class="ibtn line" data-act="extra" data-n="1" aria-label="한 명 늘리기">${ic('add')}</button></div>
<button class="btn pri big" data-act="doStay">${hm(f.till)}까지 있을게요</button>${ask ? `<button class="btn line big" data-act="close">퇴근했어요</button><p class="mut small center">답을 안 하셔도 저절로 ‘나감’으로 바뀌지는 않아요.</p>` : `<button class="btn ghost" data-act="close">닫기</button>`}</div></div></div>`;
}
function vLast() {
  const late = people().filter(p => p.late && !p.me && p.kind === 'staff'), ck = S.form.ck || [], ok = !late.length && ck.every(Boolean);
  return `<div class="sheet" role="dialog" aria-label="마지막으로 나갈 때"><div class="sheetCard scroll"><div class="sheetBody"><h2 class="t2">${late.length ? '나가기 전에 확인해 주세요' : '마지막으로 나가시네요'}</h2><p class="mut">${late.length ? '아직 답이 없는 분이 있어요. 직접 확인되면 눌러 주세요.' : '문단속을 확인하고 경비를 걸어 주세요.'}</p>
${late.map(p => `<div class="row"><i class="dot late"></i><span class="grow"><b>${esc(p.name)}</b><small>${esc(p.floor + ' ' + roomName(p.floor, p.room))} · ${hm(p.until)}까지라고 했어요</small></span><button class="btn soft sm" data-act="confirmOut" data-id="${p.uid}">나간 것 확인함</button></div>`).join('')}
<div class="checks">${['창문과 불', '냉난방', '교실 문', '현관문'].map((t, i) => `<button class="check ${ck[i] ? 'on' : ''}" aria-pressed="${!!ck[i]}" data-act="ck" data-i="${i}">${ic(ck[i] ? 'check_circle' : 'radio_button_unchecked')}${t}</button>`).join('')}</div>
<button class="btn pri big" data-act="arm" ${ok ? '' : 'disabled'}>${ok ? '경비를 걸었어요' : '확인을 마치면 누를 수 있어요'}</button><button class="btn ghost" data-act="close">나중에 할게요</button></div></div></div>`;
}
function vDrawer() {
  const p = S.prefs, seg = (k, opts) => `<div class="seg">${opts.map(([v, l]) => `<button class="${p[k] === v ? 'on' : ''}" aria-pressed="${p[k] === v}" data-act="pref" data-k="${k}" data-v="${v}">${l}</button>`).join('')}</div>`;
  return `<div class="sheet right" role="dialog" aria-label="설정"><div class="drawer"><header><h2 class="t2">설정</h2><button class="ibtn" data-act="drawer" aria-label="닫기">${ic('close')}</button></header>
<div class="who"><b>${esc(S.me.name)}</b><small>${ROLE[role()] || ''}${S.me.deptId ? ' · ' + esc(deptName(S.me.deptId)) : ''} · ${esc(S.me.email)}</small></div>
<h3>화면</h3>${seg('theme', [['light', '밝게'], ['dark', '어둡게'], ['auto', '기기 따라']])}<h3>글자 크기</h3>${seg('font', [['normal', '보통'], ['big', '크게'], ['huge', '아주 크게']])}
${isAdmin() ? `<button class="btn soft big" data-act="view" data-v="${S.view === 'admin' ? 'home' : 'admin'}">${ic(S.view === 'admin' ? 'apartment' : 'admin_panel_settings')}${S.view === 'admin' ? '건물 화면으로' : '관리자 모드'}</button>` : ''}
${S.guard && S.guard.armed && isStaff() ? `<button class="btn line big" data-act="disarm">경비 중 표시 풀기</button>` : ''}
<button class="btn line big" data-act="logout">${ic('logout')}나가기</button><p class="mut small">건물 지킴이 ${VERSION}</p></div></div>`;
}

// ── 관리자 모드 ──────────────────────────────────────────────
const ADM = [['home', 'dashboard', '한눈에'], ['users', 'group', '등록 계정'], ['depts', 'groups', '부서'], ['rooms', 'meeting_room', '방 이름'], ['rule', 'schedule', '재실 확인'], ['log', 'history', '기록과 되돌리기']];
function vAdmin() {
  const wait = S.users.filter(u => u.status === 'pending').length;
  return `<div class="adm"><nav aria-label="관리자 메뉴"><div class="brand"><b>건물 지킴이</b><small>관리자 모드</small></div><div class="menu">${ADM.map(([k, i, t]) => `<button class="${S.adm === k ? 'on' : ''}" aria-current="${S.adm === k ? 'page' : 'false'}" data-act="adm" data-s="${k}">${ic(i)}<span>${t}</span>${k === 'users' && wait ? `<em>${wait}</em>` : ''}</button>`).join('')}</div><button class="back" data-act="view" data-v="home">${ic('apartment')}<span>건물 화면으로</span></button></nav>
<main class="scroll"><header class="admTop"><h1 class="t1">${ADM.find(a => a[0] === S.adm)[2]}</h1>${topButtons()}</header>${{ home: aHome, users: aUsers, depts: aDepts, rooms: aRooms, rule: aRule, log: aLog }[S.adm]()}</main></div>`;
}
function aHome() {
  const P = people(), fl = FL(), all = fl.reduce((a, f) => a + f.rooms.filter(r => r.k === 'r').length, 0), named = fl.reduce((a, f) => a + f.rooms.filter(r => r.k === 'r' && S.rooms[f.t] && S.rooms[f.t][r.n] && S.rooms[f.t][r.n].name).length, 0);
  const tile = (t, v, s, k) => `<button class="card tile" data-act="adm" data-s="${k}"><small>${t}</small><b>${v}</b><span>${s}</span></button>`;
  return `<div class="tiles">${tile('승인을 기다리는 계정', S.users.filter(u => u.status === 'pending').length + '명', '눌러서 보기', 'users')}${tile('지금 건물에 있는 사람', total(P) + '명', P.filter(p => p.late).length ? '확인 필요 ' + P.filter(p => p.late).length + '명' : '확인 필요 없음', 'rule')}${tile('등록 계정', S.users.length + '명', '부서 ' + S.depts.length + '곳', 'users')}${tile('방 이름', named + ' / ' + all, '정한 곳 / 전체', 'rooms')}</div>
${role() === 'super' ? `<section class="card pad"><h2>평면도</h2><p class="mut">${fl.length ? `지금 ${fl.length}개 층이 올라가 있어요. 새 파일을 올리면 바뀝니다.` : '아직 평면도가 없어요. Claude가 드린 plan.json 파일을 골라 주세요.'}</p><label class="btn ${fl.length ? 'line' : 'pri'} big file">${ic('upload_file')}평면도 파일 올리기<input type="file" accept=".json,application/json" data-change="plan"></label><p class="mut small">평면도는 누구나 보는 GitHub에 두지 않고, 로그인한 사람만 받도록 여기에 올립니다.</p></section>` : ''}`;
}
function aUsers() {
  const f = S.form, r = f.irole || 'teacher', me = role(), u = S.users.find(x => x.id === S.sel), order = { pending: 0, active: 1, blocked: 2 };
  const list = [...S.users].sort((a, b) => order[a.status] - order[b.status] || (a.name || '').localeCompare(b.name || '', 'ko'));
  const roles = [['teacher', '선생님'], ['dept', '부서담당자'], ['kiosk', '공용 PC'], ...(me === 'super' ? [['admin', '관리자']] : [])];
  const deptOpts = sel => `<option value="">부서 고르기</option>` + S.depts.map(d => `<option value="${d.id}" ${sel === d.id ? 'selected' : ''}>${esc(d.name)}</option>`).join('');
  const canEdit = u && u.role !== 'super' && u.id !== uid() && (me === 'super' || u.role !== 'admin');
  const exp = x => ms(x.expiresAt) ? new Date(ms(x.expiresAt)).toLocaleDateString('ko-KR', { month: 'numeric', day: 'numeric' }) + '까지' : '계속';
  return `<section class="card pad"><h2>구글 계정 등록하기</h2><div class="addRow"><input class="in grow" type="email" data-model="email" placeholder="등록할 구글 계정 (이메일)" value="${esc(f.email || '')}" aria-label="등록할 구글 계정"><select class="in" data-model="irole" aria-label="등급">${roles.map(([v, l]) => `<option value="${v}" ${r === v ? 'selected' : ''}>${l}</option>`).join('')}</select>${r === 'dept' ? `<select class="in" data-model="idept" aria-label="부서">${deptOpts(f.idept)}</select><select class="in" data-model="iexp" aria-label="이용 기한">${[['3', '3개월'], ['6', '6개월'], ['0', '계속']].map(([v, l]) => `<option value="${v}" ${(f.iexp || '6') === v ? 'selected' : ''}>${l}</option>`).join('')}</select>` : ''}<button class="btn pri" data-act="invite">등록하기</button></div>
${S.invites.length ? `<div class="invs">${S.invites.map(i => `<span class="chip">${esc(i.id)} · ${ROLE[i.role]}${i.deptId ? ' · ' + esc(deptName(i.deptId)) : ''}<button class="x" data-act="uninvite" data-id="${esc(i.id)}" aria-label="${esc(i.id)} 등록 지우기">${ic('close')}</button></span>`).join('')}</div><p class="mut small">위 계정은 처음 들어올 때 바로 쓸 수 있어요.</p>` : ''}</section>
<div class="two"><section class="card pad grow2"><h2>계정 ${S.users.length}명</h2><div class="tbl"><table><thead><tr><th>이름 · 구글 계정</th><th>등급</th><th>부서</th><th>기한</th><th>상태</th></tr></thead><tbody>${list.map(x => `<tr class="${x.id === S.sel ? 'on' : ''}"><td><button class="link" data-act="sel" data-id="${x.id}"><b>${esc(x.name)}</b><small>${esc(x.email)}</small></button></td><td>${ROLE[x.role] || ''}</td><td>${esc(deptName(x.deptId) || (x.ask ? '신청: ' + x.ask : ''))}</td><td>${exp(x)}</td><td><span class="pill ${x.status}">${STATUS[x.status]}</span></td></tr>`).join('')}</tbody></table></div></section>
${u ? `<section class="card pad grow1"><h2>${esc(u.name)}</h2><p class="mut">${esc(u.email)}${u.phone ? ' · ' + esc(u.phone) : ''}${u.ask ? '<br>신청한 부서: ' + esc(u.ask) : ''}</p>${canEdit ? `
<label class="fld">등급<select class="in" data-change="urole">${roles.map(([v, l]) => `<option value="${v}" ${u.role === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
${u.role === 'dept' ? `<label class="fld">부서<select class="in" data-change="udept">${deptOpts(u.deptId)}</select></label>` : ''}
<div class="fld">이용 기한 <small class="mut">지금: ${exp(u)}</small><div class="seg">${[['3', '3개월'], ['6', '6개월'], ['0', '계속']].map(([v, l]) => `<button data-act="uset" data-k="exp" data-v="${v}">${l}</button>`).join('')}</div></div>
${u.status === 'pending' ? `<button class="btn pri big" data-act="uset" data-k="status" data-v="active">승인하기</button>` : u.status === 'blocked' ? `<button class="btn pri big" data-act="uset" data-k="status" data-v="active">다시 쓰게 하기</button>` : `<button class="btn bad big" data-act="uset" data-k="status" data-v="blocked">지금 바로 막기</button>`}
<button class="btn ghost" data-act="udel">${f.delAsk === u.id ? '정말 지울까요? 한 번 더 누르면 지워요' : '계정 지우기'}</button><p class="mut small">막으면 이 계정은 바로 아무것도 볼 수 없어요.</p>` : `<p class="mut">${u.id === uid() ? '내 계정은 여기서 바꿀 수 없어요.' : '이 계정은 수퍼관리자만 바꿀 수 있어요.'}</p>`}</section>` : ''}</div>`;
}
function aDepts() {
  return `<section class="card pad"><div class="addRow"><input class="in grow" data-model="dname" maxlength="30" placeholder="새 부서 이름" aria-label="새 부서 이름" value="${esc(S.form.dname || '')}"><button class="btn pri" data-act="deptAdd">부서 추가하기</button></div></section>
<div class="tiles">${S.depts.length ? [...S.depts].sort((a, b) => a.name.localeCompare(b.name, 'ko')).map(d => { const n = S.users.filter(u => u.deptId === d.id).length; return `<section class="card pad"><h2>${esc(d.name)}</h2><p class="${n ? 'on' : 'mut'}">${n ? '담당자 ' + n + '명' : '담당자를 정해 주세요'}</p>${n ? '' : `<button class="btn ghost" data-act="deptDel" data-id="${d.id}">지우기</button>`}</section>`; }).join('') : `<div class="card pad empty">${ic('groups')}<span>아직 부서가 없어요. 위에서 추가해 주세요</span></div>`}</div>`;
}
function aRooms() {
  const fl = FL(), f = fl.find(x => x.t === (S.rfloor || (fl[0] && fl[0].t))); if (!f) return `<div class="card pad empty">${ic('map')}<span>평면도를 먼저 올려 주세요</span></div>`;
  const s = S.rsel && S.rsel.f === f.t ? S.rsel : null, cur = s ? ((S.rooms[f.t] || {})[s.r] || {}).name || '' : '';
  return `<div class="two"><section class="card pad grow2 hero roomsHero"><div class="tabs">${fl.map(x => `<button class="${x.t === f.t ? 'on' : ''}" aria-pressed="${x.t === f.t}" data-act="rfloor" data-f="${esc(x.t)}">${esc(x.t)}</button>`).join('')}</div>${flat(f, [], { pick: true, sel: s && s.r })}</section>
<section class="card pad grow1">${s ? `<small class="mut">도면 이름: ${esc(f.t + ' ' + s.r)}</small><h2>${esc(cur || s.r)}</h2><label class="fld">실제로 부르는 이름<input class="in" id="rname" maxlength="12" value="${esc(cur)}" placeholder="${esc(s.r)}"></label><button class="btn pri big" data-act="rsave">저장하기</button><p class="mut small">비워 두고 저장하면 도면 이름으로 돌아가요.</p>` : `<div class="empty">${ic('touch_app')}<span>왼쪽 그림에서 방을 눌러 주세요</span></div>`}</section></div>`;
}
function aRule() {
  const st = S.settings, seg = (k, cur, opts) => `<div class="seg">${opts.map(([v, l]) => `<button class="${String(cur) === v ? 'on' : ''}" aria-pressed="${String(cur) === v}" data-act="sset" data-k="${k}" data-v="${v}">${l}</button>`).join('')}</div>`;
  return `<section class="card pad"><h2>언제 물어보나요</h2><div class="opt"><span class="grow"><b>평일 퇴근 시간</b><small>이 시간이 지나 앱을 열면 ‘더 계시나요?’ 하고 물어봐요</small></span>${seg('workEnd', st.workEnd || '17:00', [['16:30', '16:30'], ['17:00', '17:00'], ['17:30', '17:30'], ['18:00', '18:00']])}</div>
<div class="opt"><span class="grow"><b>약속한 시간이 지나면</b><small>저절로 나간 것으로 바꾸지 않고 ‘확인 필요’로 남겨요</small></span><span class="pill active">항상</span></div></section>
<section class="card pad"><h2>지금 있는 사람</h2>${rows(people())}</section>`;
}
function aLog() {
  const when = t => { const d = new Date(ms(t)); return ms(t) ? `${d.getMonth() + 1}/${d.getDate()} ${hm(d)}` : ''; }, name = id => (S.users.find(u => u.id === id) || {}).name || '';
  const errs = S.logs.filter(l => l.type === 'error');
  return `<div class="two"><section class="card pad grow1"><h2>방 이름 되돌리기</h2>${S.hist.length ? S.hist.map(h => `<div class="row"><span class="grow"><b>${esc(h.note || '저장')}</b><small>${esc(h.name || '')} · ${when(h.at)} 직전 상태</small></span><button class="btn soft sm" data-act="restore" data-id="${h.id}">이때로 되돌리기</button></div>`).join('') : `<div class="empty">${ic('history')}<span>아직 바꾼 기록이 없어요</span></div>`}</section>
<section class="card pad grow1"><h2>오류 알림</h2>${errs.length ? errs.slice(0, 8).map(l => `<div class="row"><span class="grow"><b>${esc(l.text)}</b><small>${esc(name(l.by))} · ${when(l.at)}</small></span></div>`).join('') : `<div class="empty">${ic('check_circle')}<span>들어온 오류가 없어요</span></div>`}</section></div>
<section class="card pad"><h2>최근 기록</h2>${S.logs.filter(l => l.type !== 'error').length ? S.logs.filter(l => l.type !== 'error').map(l => `<div class="row thin"><small class="when2">${when(l.at)}</small><span class="grow">${esc(name(l.by))} · ${esc(l.text)}</span></div>`).join('') : `<div class="empty">${ic('receipt_long')}<span>아직 기록이 없어요</span></div>`}</section>`;
}

applyPrefs(); render();
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => { });
