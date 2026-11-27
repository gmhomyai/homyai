const $ = id => document.getElementById(id);
const params = new URLSearchParams(location.search);
const room = params.get('room') || '';
const token = params.get('token') || '';
const placeholder = 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="96" height="60"><rect width="96" height="60" fill="#273451"/><text x="48" y="38" text-anchor="middle" fill="#a6b4ff" font-size="25">♪</text></svg>');
let state = {}, catalog = [], online = [], results = [], sessionUser = null;
let mode = 'both', searchTimer = null, lastQuery = '', noticeUntil = 0;
let currentId = null, localActive = false, localMedia = null;
let nextSong = null, queueSig = '', resultsSig = '', nowSig = '';

function notice(text) { $('mobileStatus').textContent = text; noticeUntil = Date.now() + 4000; }
function youtubeId(url) { return String(url || '').match(/(?:v=|youtu\.be\/|shorts\/)([\w-]{6,})/i)?.[1] || null; }
function thumb(song) { const id = song?.source === 'youtube' ? youtubeId(song.url || '') : null; return id ? `https://img.youtube.com/vi/${id}/mqdefault.jpg` : placeholder; }
function withParams(file) { const p = new URLSearchParams(); if (room) p.set('room', room); if (token) p.set('token', token); const qs = p.toString(); return file + (qs ? '?' + qs : ''); }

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

function renderResults() {
  const sig = results.map(s => s.id).join('|');
  if (sig === resultsSig) return;
  resultsSig = sig;
  const root = $('mobileResults');
  root.replaceChildren();
  if (!results.length) { root.append(emptyList('พิมพ์ชื่อเพลงแล้วกดค้นหา')); return; }
  results.forEach((s, i) => root.append(row(s, i, [
    { label: '▶', title: 'เล่นตอนนี้', className: 'row-play', onClick: () => act('play', s) },
    { label: '+ คิว', title: 'เพิ่มเข้าคิว', onClick: () => act('add', s) }
  ])));
}

async function runSearch() {
  const q = $('mobileSearch').value.trim();
  if (!q) { online = []; lastQuery = ''; results = catalog.slice(0, 30); renderResults(); return; }
  const local = catalog.filter(s => `${s.title || ''} ${s.meta || ''}`.toLowerCase().includes(q.toLowerCase()));
  if (q === lastQuery && online.length) { results = [...local, ...online]; renderResults(); return; }
  if (mode === 'both' && local.length) { online = []; lastQuery = ''; results = local.slice(0, 60); renderResults(); return; }
  if (!token) {
    results = local.slice(0, 60);
    notice('สแกน QR ใหม่จากหน้าควบคุมที่ล็อกอินเพื่อค้นหา YouTube');
    renderResults();
    return;
  }
  try {
    const r = await fetch(`/api/remote/search?q=${encodeURIComponent(q)}&token=${encodeURIComponent(token)}`);
    const d = await r.json();
    if (!r.ok) { results = local.slice(0, 60); notice(d.error || 'ค้นหา YouTube ไม่ได้'); renderResults(); return; }
    online = (d.items || []).map(x => ({ id: `youtube:${x.id}`, source: 'youtube', title: x.title, meta: `${x.channelTitle} · YouTube`, url: `https://www.youtube.com/watch?v=${x.id}` }));
    results = [...local, ...online];
    lastQuery = q;
    if (Number.isFinite(d.points)) notice(`ค้นหา YouTube แล้ว · แต้มคงเหลือ ${d.points}`);
  } catch (error) {
    results = local.slice(0, 60);
    notice('ค้นหา YouTube ไม่ได้: ' + error.message);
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
