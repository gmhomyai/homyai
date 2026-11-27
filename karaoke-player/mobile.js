const $ = id => document.getElementById(id);
const params = new URLSearchParams(location.search);
const room = params.get('room') || '';
const token = params.get('token') || '';
const placeholder = 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="96" height="60"><rect width="96" height="60" fill="#273451"/><text x="48" y="38" text-anchor="middle" fill="#a6b4ff" font-size="25">♪</text></svg>');
let state = {}, catalog = [], online = [], results = [], sessionUser = null;
let mode = 'both', searchTimer = null, lastQuery = '', noticeUntil = 0;
let currentId = null, localActive = false, localMedia = null;
let nextSong = null, queueSig = '', resultsSig = '', nowSig = '';
let activeView = 'playing', resultHint = 'แตะหน้าปกเพื่อเล่น · กด ＋ คิวเพื่อเพิ่มเข้าคิว';

function notice(text) { $('mobileStatus').textContent = text; noticeUntil = Date.now() + 4000; }
function youtubeId(url) { return String(url || '').match(/(?:v=|youtu\.be\/|shorts\/)([\w-]{6,})/i)?.[1] || null; }
function cover(song) {
  const id = song?.source === 'youtube' ? youtubeId(song.url || '') : null;
  if (id) return `https://img.youtube.com/vi/${id}/mqdefault.jpg`;
  const label = ([...String(song?.title || '♪').trim()][0] || '♪').replace(/[<>&"']/g, '');
  const hue = [...String(song?.id || '')].reduce((sum, ch) => sum + ch.charCodeAt(0), 0) % 360;
  return 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="240" height="160"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop stop-color="hsl(${hue},62%,32%)"/><stop offset="1" stop-color="hsl(${(hue + 45) % 360},58%,16%)"/></linearGradient></defs><rect width="240" height="160" fill="url(#g)"/><circle cx="205" cy="26" r="40" fill="#ffffff10"/><text x="120" y="108" text-anchor="middle" fill="#ffffff" font-family="sans-serif" font-size="78" font-weight="700">${label}</text></svg>`);
}
function thumb(song) { return cover(song); }
function withParams(file) { const p = new URLSearchParams(); if (room) p.set('room', room); if (token) p.set('token', token); const qs = p.toString(); return file + (qs ? '?' + qs : ''); }

function showView(name) {
  activeView = name === 'picker' ? 'picker' : 'playing';
  $('viewPlaying').classList.toggle('hidden', activeView !== 'playing');
  $('viewPicker').classList.toggle('hidden', activeView !== 'picker');
  $('viewPlay').classList.toggle('active', activeView === 'playing');
  $('viewPick').classList.toggle('active', activeView === 'picker');
  $('viewPlay').setAttribute('aria-selected', String(activeView === 'playing'));
  $('viewPick').setAttribute('aria-selected', String(activeView === 'picker'));
  $('mobileTitle').textContent = activeView === 'picker' ? 'เลือกเพลง + ค้นหา' : 'หน้าจอเล่นเพลง';
  if (activeView === 'picker' && !$('mobileSearch').value.trim()) { results = catalog.slice(0, 60); resultHint = 'แตะหน้าปกเพื่อเล่น · กด ＋ คิวเพื่อเพิ่มเข้าคิว'; renderResults(); }
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

async function checkSession() {
  try { const r = await fetch('/api/remote/session', { cache: 'no-store' }); sessionUser = r.ok ? (await r.json()).user : null; }
  catch { sessionUser = null; }
  if (sessionUser) {
    $('sessionInfo').textContent = `${sessionUser.displayName || sessionUser.username} · ${sessionUser.role} · ${sessionUser.points} แต้ม`;
    $('loginLink').textContent = 'จัดการบัญชี';
  } else {
    $('sessionInfo').textContent = 'เปิดได้โดยไม่ต้องล็อกอิน · เล่นในเครื่องต้องล็อกอิน';
    $('loginLink').textContent = 'เข้าสู่ระบบ';
  }
  updateLocalButton();
}

function updateLocalButton() {
  const s = state.current;
  $('localPlay').classList.toggle('hidden', !s || (!sessionUser && !localActive));
  $('localPlay').textContent = localActive ? '■ หยุดในเครื่อง' : '▶ เล่นในเครื่องนี้';
}

async function refresh() {
  try {
    const r = await fetch('/api/remote/state', { cache: 'no-store' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    state = await r.json();
    catalog = state.catalog || [];
    if (Date.now() > noticeUntil) $('mobileStatus').textContent = 'เชื่อมต่อแล้ว';
    renderNow(); renderBanner(); renderQueue();
    if (activeView === 'picker' && !$('mobileSearch').value.trim()) { results = catalog.slice(0, 60); renderResults(); }
  } catch {
    if (Date.now() > noticeUntil) $('mobileStatus').textContent = 'เชื่อมต่อไม่ได้';
  }
}

function renderNow() {
  const s = state.current || null;
  updateLocalButton();
  const sig = s ? JSON.stringify([s.id, s.title, s.meta, s.source, s.folder]) : 'none';
  if (sig === nowSig) return;
  nowSig = sig;
  if ((s?.id || null) !== currentId) {
    currentId = s?.id || null;
    if (localActive) stopLocal();
    $('mobileMedia').replaceChildren();
    $('stageEmpty').classList.toggle('hidden', !!s);
  }
  $('nowTitle').textContent = s?.title || 'ยังไม่มีเพลง';
  $('nowMeta').textContent = s?.meta || 'รอการเชื่อมต่อ...';
  $('nowThumb').src = thumb(s);
  const badge = $('nowBadge');
  badge.textContent = (s?.source || 'server').toUpperCase();
  badge.className = `source-badge ${s?.source === 'youtube' ? 'youtube' : 'local'}`;
  const folder = $('nowFolder');
  if (s?.folder) { folder.textContent = '📁 ' + s.folder; folder.classList.remove('hidden'); }
  else folder.classList.add('hidden');
}

function renderBanner() {
  const q = state.queue || [];
  nextSong = q[0] || null;
  $('nextBanner').classList.toggle('hidden', !nextSong);
  if (!nextSong) return;
  $('nextThumb').src = thumb(nextSong);
  $('nextTitle').textContent = nextSong.title || 'ไม่ทราบชื่อเพลง';
  $('nextMeta').textContent = `${nextSong.meta || ''}${q.length > 1 ? ` · +อีก ${q.length - 1} เพลง` : ''}`.trim();
}

function row(song, index, actions) {
  const row = document.createElement('article');
  row.className = 'mobile-row';
  row.innerHTML = '<span class="mobile-rank"></span><img class="mobile-row-thumb" alt=""><div class="mobile-row-copy"><div class="mobile-row-heading"></div><span class="mobile-row-meta"></span></div><div class="mobile-row-actions"></div>';
  row.querySelector('.mobile-rank').textContent = String(index + 1);
  row.querySelector('img').src = thumb(song);
  const heading = row.querySelector('.mobile-row-heading');
  const badge = document.createElement('span');
  badge.className = 'source-badge ' + (song.source === 'youtube' ? 'youtube' : 'local');
  badge.textContent = (song.source || 'server').toUpperCase();
  heading.append(badge);
  if (song.folder) { const f = document.createElement('span'); f.className = 'folder-badge'; f.textContent = '📁 ' + song.folder; heading.append(f); }
  const title = document.createElement('strong');
  title.textContent = song.title || 'ไม่ทราบชื่อเพลง';
  heading.append(title);
  row.querySelector('.mobile-row-meta').textContent = song.meta || '';
  const box = row.querySelector('.mobile-row-actions');
  for (const a of actions) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = a.label;
    b.className = a.className || '';
    b.title = a.title || '';
    b.disabled = !!a.disabled;
    b.onclick = a.onClick;
    box.append(b);
  }
  return row;
}

function emptyList(text) { const p = document.createElement('p'); p.className = 'mobile-empty'; p.textContent = text; return p; }

function renderQueue() {
  const q = state.queue || [];
  $('queueCount').textContent = String(q.length);
  const sig = q.map(s => s.id).join('|');
  if (sig === queueSig) return;
  queueSig = sig;
  const root = $('mobileQueue');
  root.replaceChildren();
  if (!q.length) { root.append(emptyList('ยังไม่มีเพลงในคิว · ค้นหาแล้วกด + คิวได้เลย')); return; }
  q.forEach((s, i) => root.append(row(s, i, [
    { label: '▲', title: 'เลื่อนขึ้น', disabled: i === 0, onClick: () => act('reorder', s, -1) },
    { label: '▼', title: 'เลื่อนลง', disabled: i === q.length - 1, onClick: () => act('reorder', s, 1) },
    { label: '▶', title: 'เล่นเพลงนี้ตอนนี้', className: 'row-play', onClick: () => act('play', s) }
  ])));
}

function songCard(song) {
  const card = document.createElement('article');
  card.className = 'song-card';
  const hit = document.createElement('button');
  hit.type = 'button';
  hit.className = 'song-card-hit';
  hit.title = 'เล่นเพลงนี้ตอนนี้';
  const image = document.createElement('img');
  image.className = 'song-card-cover';
  image.src = cover(song);
  image.loading = 'lazy';
  image.alt = '';
  const copy = document.createElement('span');
  copy.className = 'song-card-copy';
  const title = document.createElement('strong');
  title.className = 'song-card-title';
  title.textContent = song.title || 'ไม่ทราบชื่อเพลง';
  const badges = document.createElement('span');
  badges.className = 'song-card-badges';
  const badge = document.createElement('span');
  badge.className = 'source-badge ' + (song.source === 'youtube' ? 'youtube' : 'local');
  badge.textContent = (song.source || 'server').toUpperCase();
  badges.append(badge);
  if (song.folder) { const f = document.createElement('span'); f.className = 'folder-badge'; f.textContent = '📁 ' + song.folder; badges.append(f); }
  const meta = document.createElement('small');
  meta.textContent = song.meta || '';
  copy.append(title, badges, meta);
  hit.append(image, copy);
  hit.onclick = () => { act('play', song); showView('playing'); };
  const actions = document.createElement('div');
  actions.className = 'song-card-actions';
  const play = document.createElement('button');
  play.type = 'button';
  play.className = 'card-play';
  play.textContent = '▶ เล่น';
  play.onclick = () => { act('play', song); showView('playing'); };
  const add = document.createElement('button');
  add.type = 'button';
  add.textContent = '＋ คิว';
  add.onclick = () => { act('add', song); notice('เพิ่มเข้าคิวแล้ว'); };
  actions.append(play, add);
  card.append(hit, actions);
  return card;
}

function renderResults() {
  const sig = results.map(s => s.id).join('|');
  if (sig === resultsSig) return;
  resultsSig = sig;
  const root = $('mobileResults');
  root.replaceChildren();
  $('resultCount').textContent = String(results.length);
  $('pickerHint').textContent = resultHint;
  if (!results.length) { root.append(emptyList('ไม่พบเพลง · ลองค้นหาชื่ออื่น')); return; }
  results.forEach(s => root.append(songCard(s)));
}

async function runSearch() {
  const q = $('mobileSearch').value.trim();
  if (!q) { online = []; lastQuery = ''; results = catalog.slice(0, 60); resultHint = 'แตะหน้าปกเพื่อเล่น · กด ＋ คิวเพื่อเพิ่มเข้าคิว'; renderResults(); return; }
  const local = catalog.filter(s => `${s.title || ''} ${s.meta || ''}`.toLowerCase().includes(q.toLowerCase()));
  if (q === lastQuery && online.length) { results = [...local, ...online]; resultHint = `ผลค้นหา "${q}" จากคลังและ YouTube`; renderResults(); return; }
  if (mode === 'both' && local.length) {
    online = []; lastQuery = ''; results = local.slice(0, 60);
    resultHint = `พบ ${results.length} เพลงในคลัง · เปลี่ยนเป็น YouTube เท่านั้นเพื่อดูผลจาก YouTube`;
    renderResults(); return;
  }
  if (!token) {
    results = local.slice(0, 60);
    resultHint = 'สแกน QR ใหม่จากหน้าควบคุมที่ล็อกอินเพื่อค้นหา YouTube';
    notice(resultHint);
    renderResults();
    return;
  }
  try {
    const r = await fetch(`/api/remote/search?q=${encodeURIComponent(q)}&token=${encodeURIComponent(token)}`);
    const d = await r.json();
    if (!r.ok) { results = local.slice(0, 60); resultHint = d.error || 'ค้นหา YouTube ไม่ได้'; notice(resultHint); renderResults(); return; }
    online = (d.items || []).map(x => ({ id: `youtube:${x.id}`, source: 'youtube', title: x.title, meta: `${x.channelTitle} · YouTube`, url: `https://www.youtube.com/watch?v=${x.id}` }));
    results = [...local, ...online];
    lastQuery = q;
    resultHint = `ผลค้นหา "${q}" · ${results.length} เพลง${Number.isFinite(d.points) ? ` · แต้มคงเหลือ ${d.points}` : ''}`;
    if (Number.isFinite(d.points)) notice(`ค้นหา YouTube แล้ว · แต้มคงเหลือ ${d.points}`);
  } catch (error) {
    results = local.slice(0, 60);
    resultHint = 'ค้นหา YouTube ไม่ได้: ' + error.message;
    notice(resultHint);
  }
  renderResults();
}

async function act(action, song, direction) {
  const payload = { action };
  if (song) { payload.id = song.id; payload.song = song; }
  if (direction !== undefined) payload.direction = direction;
  if (room) payload.room = room;
  else if (action === 'volumeUp' || action === 'volumeDown') payload.room = 'main';
  try {
    const r = await fetch('/api/remote/action', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
    if (!r.ok) throw new Error('HTTP ' + r.status);
  } catch (error) { notice('ส่งคำสั่งไม่ได้: ' + error.message); }
  setTimeout(refresh, 250);
}

function stopLocal() {
  if (localMedia) { try { localMedia.pause(); } catch {} localMedia = null; }
  localActive = false;
  $('mobileMedia').replaceChildren();
  updateLocalButton();
}

async function toggleLocal() {
  if (localActive) { stopLocal(); return; }
  const s = state.current;
  if (!s) return;
  if (!sessionUser) { notice('เข้าสู่ระบบบนโดเมนนี้ก่อนเล่นในเครื่อง'); return; }
  const stage = $('mobileMedia');
  stage.replaceChildren();
  if (s.source === 'youtube') {
    const id = youtubeId(s.url || '');
    if (!id) { notice('ลิงก์ YouTube ไม่ถูกต้อง'); return; }
    const frame = document.createElement('iframe');
    frame.allow = 'autoplay; encrypted-media; picture-in-picture';
    frame.allowFullscreen = true;
    frame.src = `https://www.youtube.com/embed/${id}?autoplay=1&enablejsapi=1`;
    stage.append(frame);
    localActive = true;
    updateLocalButton();
    return;
  }
  if (!s.url) { notice('เพลงนี้ไม่มีไฟล์ที่เล่นได้ในเครื่อง'); return; }
  const audio = /\.(mp3|wav|mid|midi)$/i.test(s.fileName || s.code || '');
  const media = document.createElement(audio ? 'audio' : 'video');
  media.controls = true;
  media.src = s.url;
  media.addEventListener('error', () => notice('เล่นไฟล์นี้ในเครื่องไม่ได้'));
  stage.append(media);
  localMedia = media;
  localActive = true;
  updateLocalButton();
  media.play().catch(() => {});
}

$('viewPlay').onclick = () => showView('playing');
$('viewPick').onclick = () => showView('picker');
$('pickerBack').onclick = () => showView('playing');

let swipeStart = null;
document.addEventListener('touchstart', event => {
  if (event.touches.length !== 1) { swipeStart = null; return; }
  const point = event.touches[0];
  const target = point.target instanceof Element ? point.target : null;
  if (target && target.closest('input, textarea, select, .mobile-list')) { swipeStart = null; return; }
  swipeStart = { x: point.clientX, y: point.clientY };
}, { passive: true });
document.addEventListener('touchend', event => {
  if (!swipeStart) return;
  const point = event.changedTouches[0];
  const dx = point.clientX - swipeStart.x;
  const dy = point.clientY - swipeStart.y;
  swipeStart = null;
  if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.4) return;
  if (dx > 0 && activeView === 'playing') showView('picker');
  else if (dx < 0 && activeView === 'picker') showView('playing');
}, { passive: true });
document.addEventListener('keydown', event => {
  if (event.target instanceof Element && event.target.closest('input, textarea, select')) return;
  if (event.key === 'ArrowRight' && activeView === 'playing') showView('picker');
  if (event.key === 'ArrowLeft' && activeView === 'picker') showView('playing');
});

$('mobileRemoteLink').href = withParams('remote.html');
$('ctrlPlayLabel').textContent = 'เล่น/หยุด';
$('ctrlPrev').onclick = () => act('previous');
$('ctrlPlay').onclick = () => act('pause');
$('ctrlNext').onclick = () => act('next');
$('ctrlVolDown').onclick = () => act('volumeDown');
$('ctrlVolUp').onclick = () => act('volumeUp');
$('clearQueue').onclick = () => { if ((state.queue || []).length && confirm('ล้างคิวทั้งหมดหรือไม่?')) act('clear'); };
$('nextPlay').onclick = () => { if (nextSong) act('play', nextSong); };
$('nextUp').onclick = () => { if (nextSong) act('reorder', nextSong, -1); };
$('nextDown').onclick = () => { if (nextSong) act('reorder', nextSong, 1); };
$('nextBanner').ondblclick = event => { if (event.target.closest('button')) return; if (nextSong) act('play', nextSong); };
$('localPlay').onclick = toggleLocal;
$('searchNow').onclick = () => { clearTimeout(searchTimer); runSearch(); };
$('mobileSearch').addEventListener('input', () => { clearTimeout(searchTimer); searchTimer = setTimeout(runSearch, 350); });
$('mobileSearch').addEventListener('keydown', event => { if (event.key === 'Enter') { clearTimeout(searchTimer); runSearch(); } });
$('searchMode').onclick = () => {
  mode = mode === 'both' ? 'youtube' : 'both';
  $('searchMode').textContent = mode === 'youtube' ? 'YouTube เท่านั้น' : 'คลัง + YouTube';
  $('searchMode').dataset.mode = mode;
  lastQuery = '';
  runSearch();
};

checkSession();
refresh();
setInterval(refresh, 1500);
setInterval(checkSession, 60000);
