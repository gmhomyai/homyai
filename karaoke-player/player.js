const channel = 'BroadcastChannel' in window ? new BroadcastChannel('karaoke-player') : null;
const $ = id => document.getElementById(id);
function closeCastHelp(){ $('castHelpModal').classList.add('hidden');$('castHelpBtn').focus(); }
$('castHelpBtn').addEventListener('click',()=>{$('castHelpModal').classList.remove('hidden');$('closeCastHelp').focus();});$('closeCastHelp').addEventListener('click',closeCastHelp);document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('castHelpModal').classList.contains('hidden'))closeCastHelp();});
let currentUrl = null; let currentVideo = null; let paused = false; let currentSong = null; let outputAudio = null; let youtubeVolumeCleanup = null; let playRequestSeq=0;
let audioSettings=null;
const audioApi=globalThis.KaraokeAudioSettings||null;
function normStatus(text){const el=$('normStatus');if(el)el.textContent=/^(กำลังแปลง|แปลงเสร็จ|แปลงไฟล์)/.test(String(text))?text:`ความดัง: ${text}`;}
function pushKeyToYouTubeFrame(frame) {
  if(!frame||!audioApi)return;
  const normalizer=globalThis.KaraokeNormalization;
  if(!normalizer)return;
  const rate=audioApi.keyToYouTubeRate((audioSettings||audioApi.load()).key);
  const send=()=>{ if(frame.isConnected!==false) normalizer.youtubeCommand(frame,'setPlaybackRate',[rate]); };
  send(); [300,1000,2000].forEach(delay=>setTimeout(send,delay));
}
async function ensurePlayable(song, onProgress) {
  const name=song?.fileName||'';
  if(song?.source!=='server'||!/\.(mpg|mpeg|avi)$/i.test(name))return song?.url;
  const token=String(song.id||'').slice('server:'.length);
  if(!/^[A-Za-z0-9_-]{1,2048}$/.test(token))return song.url;
  for(let attempt=0;attempt<900;attempt++){
    try{
      const response=await fetch(`/api/library/transcode/${encodeURIComponent(token)}`,{cache:'no-store'});
      if(!response.ok)throw new Error('ตรวจสถานะการแปลงไม่ได้');
      const data=await response.json();
      onProgress?.(data);
      if(data.state==='done')return song.url;
      if(data.state==='error')throw new Error(data.message||'แปลงไฟล์เป็น MP4 ไม่สำเร็จ');
    }catch(error){ if(attempt>=3)throw error; }
    await new Promise(resolve=>setTimeout(resolve,1000));
  }
  throw new Error('แปลงไฟล์เป็น MP4 นานเกินไป กรุณาลองใหม่');
}
function applyAudioSettings() {
  if(!audioApi)return null;
  const settings=audioApi.normalize(audioSettings||audioApi.load());
  audioSettings=settings;
  if(outputAudio?.chain)outputAudio.chain.update(settings);
  if(outputAudio?.media)audioApi.applyToMedia(outputAudio.media,settings);
  if(currentSong?.source==='youtube')pushKeyToYouTubeFrame($('playerStage').querySelector('iframe'));
  return settings;
}
function setupOutputAudio(media,song) {
  if(outputAudio?.media===media)return;
  outputAudio?.stopLoudness?.();
  outputAudio?.context?.close();
  try {
    const context=new AudioContext();
    const source=context.createMediaElementSource(media);
    const analyser=context.createAnalyser(); analyser.fftSize=1024;
    const normGain=context.createGain();
    const chain=audioApi?.createChain(context,analyser,audioSettings||audioApi.load())||null;
    if(chain)chain.output.connect(normGain); else analyser.connect(normGain);
    source.connect(analyser);
    normGain.connect(context.destination);
    media.addEventListener('playing',()=>context.resume().catch(()=>{}));
    const normalizer=globalThis.KaraokeNormalization;
    const stopLoudness=normalizer?.trackLoudness({context,analyser,gainNode:normGain,song,onUpdate:(value,cached)=>normStatus(value?`${normalizer.formatGain(value)}${cached?' (จำแล้ว)':''}`:'กำลังวัด...')})||(()=>{});
    outputAudio={media,context,source,chain,analyser,normGain,stopLoudness};
    applyAudioSettings();
  } catch { normStatus('ไม่รองรับ'); }
}
function setupYouTubeVolume(id,frame) {
  const normalizer=globalThis.KaraokeNormalization;
  $('youtubeVolumeControls').classList.toggle('hidden',!id);
  if(!id){normStatus('—');return null;}
  $('ytVolValue').textContent=`${normalizer?.getYouTubeVolume(id)??100}%`;
  normStatus('ปรับเองต่อคลิป');
  return normalizer?.attachYouTubeVolume(frame,id)||null;
}
const escapeText = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
document.addEventListener('ended',event=>{ if(event.target.tagName==='AUDIO'||event.target.tagName==='VIDEO') channel?.postMessage({type:'ended'}); },true);
const remoteRoom = (location.search.match(/[?&]room=([^&]+)/)||[])[1] ? decodeURIComponent((location.search.match(/[?&]room=([^&]+)/)||[])[1]) : 'main'; let remoteCursor=0;
function setNow(song) { $('nowTitle').textContent=song.title||'ไม่ทราบชื่อเพลง'; $('nowMeta').textContent=song.meta||''; $('playerSource').textContent=(song.source||'local').toUpperCase(); $('playerSource').className=`source-badge ${song.source||'local'}`; }
function youtubeId(url) { const m=String(url||'').match(/(?:v=|youtu\.be\/|shorts\/)([\w-]{6,})/i); return m?.[1]; }
function showStartButton(video) { const button=document.createElement('button'); button.className='start-play-button'; button.textContent='▶ เริ่มเล่นเสียง'; button.addEventListener('click',()=>{ video.play().then(()=>button.remove()).catch(()=>{}); }); $('playerStage').appendChild(button); }
async function play(song) { const playSeq=++playRequestSeq; setNow(song); paused=false; currentSong=song; youtubeVolumeCleanup?.(); youtubeVolumeCleanup=null; const stage=$('playerStage'); stage.innerHTML=''; currentVideo=null; let playUrl=song.url;
 if(song.source==='server'&&/\.(mpg|mpeg|avi)$/i.test(song.fileName||'')){
  try{
   playUrl=await ensurePlayable(song,data=>{
    if(playSeq!==playRequestSeq)return;
    const pct=data.progress>0?` ${Math.round(data.progress*100)}%`:'';
    normStatus(`กำลังแปลงเป็น MP4${pct}...`);
   });
  }catch(error){
   if(playSeq!==playRequestSeq)return;
   stage.innerHTML=`<div class="player-placeholder"><h1>แปลงไฟล์ไม่สำเร็จ</h1><p>${escapeText(error.message||'แปลงไฟล์เป็น MP4 ไม่ได้')}</p></div>`;
   return;
  }
  if(playSeq!==playRequestSeq)return;
  normStatus('แปลงเสร็จ · กำลังเล่น');
 }
 if (song.source==='youtube') { const id=youtubeId(song.url); if(!id){ stage.innerHTML='<div class="player-placeholder"><h1>ลิงก์ YouTube ไม่ถูกต้อง</h1></div>'; setupYouTubeVolume(null,null); return; } const frame=document.createElement('iframe'); frame.allow='autoplay; encrypted-media; picture-in-picture'; frame.allowFullscreen=true; const normalizer=globalThis.KaraokeNormalization; frame.src=normalizer?.youtubeEmbedSrc(id)||`https://www.youtube.com/embed/${id}?autoplay=1&enablejsapi=1`; stage.appendChild(frame); youtubeVolumeCleanup=setupYouTubeVolume(id,frame); pushKeyToYouTubeFrame(frame); return; } setupYouTubeVolume(null,null); normStatus('รอการเล่น...'); if (song.url && /\.(mp3|wav|mid|midi)$/i.test(song.fileName||song.code||'')) { const visual=document.createElement('div'); visual.className='audio-visual'; visual.innerHTML=`<div class="audio-glow"></div><div class="audio-note">♫</div><strong>${escapeText(song.title||'เพลงไม่มีภาพ')}</strong><small>${escapeText(song.artist||'Karaoke Audio')}</small><div class="equalizer">${Array.from({length:18},()=>'<i></i>').join('')}</div>`; const audio=document.createElement('audio'); currentVideo=audio; audio.controls=true; audio.src=playUrl; setupOutputAudio(audio,song); audio.addEventListener('loadedmetadata',()=>audio.play().catch(()=>showStartButton(audio))); visual.appendChild(audio); stage.appendChild(visual); return; } if (song.url) { const video=document.createElement('video'); currentVideo=video; video.controls=true; video.src=playUrl; setupOutputAudio(video,song); video.addEventListener('loadedmetadata',()=>{ video.play().catch(()=>showStartButton(video)); }); video.addEventListener('error',()=>{ stage.innerHTML='<div class="player-placeholder"><h1>เล่นไฟล์นี้ไม่ได้</h1><p>กรุณาลองแปลงใหม่หรือเลือกไฟล์ MP4</p></div>'; }); stage.appendChild(video); } }
function receive(msg) { if(msg?.type==='volumeUp'||msg?.type==='volumeDown'){remoteCommand(msg.type);return;} if(msg?.type==='audioSettings'&&msg.settings&&audioApi){ audioSettings=audioApi.normalize(msg.settings); applyAudioSettings(); return; } if(msg?.type==='play'){ play(msg.song); loadUpNext(); } if(msg?.type==='queue'){ loadUpNext(); } if(msg?.type==='youtubeVolume'&&msg.id){ const normalizer=globalThis.KaraokeNormalization; if(!normalizer)return; normalizer.setYouTubeVolume(msg.id,msg.volume); if(currentSong?.source==='youtube'&&youtubeId(currentSong.url)===msg.id){ $('ytVolValue').textContent=`${msg.volume}%`; normalizer.applyYouTubeVolume($('playerStage').querySelector('iframe'),msg.id); } } if(msg?.type==='togglePause' && currentVideo) { if(currentVideo.paused){currentVideo.play();paused=false;}else{currentVideo.pause();paused=true;} } }
function changeYouTubeVolume(delta){const id=youtubeId(currentSong?.url),normalizer=globalThis.KaraokeNormalization;if(!id||!normalizer)return;const volume=normalizer.setYouTubeVolume(id,normalizer.getYouTubeVolume(id)+delta);$('ytVolValue').textContent=`${volume}%`;normalizer.applyYouTubeVolume($('playerStage').querySelector('iframe'),id);}
$('ytVolDown').addEventListener('click',()=>changeYouTubeVolume(-5)); $('ytVolUp').addEventListener('click',()=>changeYouTubeVolume(5));
function remoteCommand(type,payload={}) { if(type==='play' && payload.song){ play(payload.song); loadUpNext(); return; } if(type==='playYoutube' && payload.url){ play({title:'YouTube',meta:payload.url,source:'youtube',url:payload.url}); return; } if(type==='togglePause' && currentVideo){ currentVideo.paused?currentVideo.play():currentVideo.pause(); return; } if(type==='stop' && currentVideo){ currentVideo.pause(); currentVideo.currentTime=0; return; } if(type==='volumeUp' || type==='volumeDown'){ if(currentVideo) currentVideo.volume=Math.max(0,Math.min(1,currentVideo.volume+(type==='volumeUp'?.1:-.1))); return; } if(type==='next') window.opener?.postMessage({type:'remoteNext'},'*'); if(type==='previous') window.opener?.postMessage({type:'remotePrevious'},'*'); if(type==='skip') window.opener?.postMessage({type:'remoteSkip'},'*'); }
async function pollRemote(){ try { const r=await fetch(`/api/remote/events?room=${encodeURIComponent(remoteRoom)}&after=${remoteCursor}`,{cache:'no-store'}); const data=await r.json(); for(const event of data.events||[]){remoteCursor=Math.max(remoteCursor,event.id);remoteCommand(event.type,event.payload);} } catch {} setTimeout(pollRemote,1000); }
pollRemote();

const upNextPanel = $('upNextPanel');
const upNextList = $('upNextList');
const upNextCount = $('upNextCount');
const upNextMore = $('upNextMore');
const upNextEmpty = $('upNextEmpty');
const upNextToggle = $('upNextToggle');
const nextOverlay = $('nextSongOverlay');
const nextTitle = $('nextSongTitle');
const nextMeta = $('nextSongMeta');
const nextThumb = $('nextSongThumb');
const nextPlayNow = $('nextPlayNow');
const nextReorderUp = $('nextReorderUp');
const nextReorderDown = $('nextReorderDown');
const upNextPlaceholder = 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="96" height="60"><rect width="96" height="60" fill="#273451"/><text x="48" y="36" text-anchor="middle" fill="#a6b4ff" font-size="24">♪</text></svg>');
function upNextThumbSrc(song) { const id = song?.source === 'youtube' ? youtubeId(song.url) : null; return id ? `https://img.youtube.com/vi/${id}/mqdefault.jpg` : upNextPlaceholder; }
const UP_NEXT_LIMIT = 10;
let upNextQueue = [];
let upNextSong = null;
let upNextSignature = '';
let upNextCollapsed = localStorage.getItem('karaoke-up-next-collapsed') === '1';
upNextPanel?.classList.toggle('collapsed', upNextCollapsed);
if (upNextToggle) {
  upNextToggle.textContent = upNextCollapsed ? '+' : '−';
  upNextToggle.setAttribute('aria-expanded', String(!upNextCollapsed));
  upNextToggle.addEventListener('click', () => {
    upNextCollapsed = upNextPanel.classList.toggle('collapsed');
    localStorage.setItem('karaoke-up-next-collapsed', upNextCollapsed ? '1' : '0');
    upNextToggle.textContent = upNextCollapsed ? '+' : '−';
    upNextToggle.setAttribute('aria-expanded', String(!upNextCollapsed));
  });
}
async function sendRemoteAction(data) {
  try {
    const response = await fetch('/api/remote/action', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...data, room: remoteRoom })
    });
    if (!response.ok) return false;
    setTimeout(loadUpNext, 1200);
    return true;
  } catch { return false; }
}
function playNextSong() { if (upNextSong) sendRemoteAction({ action: 'play', id: upNextSong.id, song: upNextSong }); }
function reorderNextSong(direction) {
  if (!upNextSong) return;
  const from = upNextQueue.findIndex(song => song.id === upNextSong.id);
  if (from < 0 || from + direction < 0 || from + direction >= upNextQueue.length) return;
  sendRemoteAction({ action: 'reorder', id: upNextSong.id, direction });
}
nextOverlay?.addEventListener('dblclick', event => { if (event.target.closest('button')) return; playNextSong(); });
nextPlayNow?.addEventListener('click', event => { event.stopPropagation(); playNextSong(); });
nextReorderUp?.addEventListener('click', event => { event.stopPropagation(); reorderNextSong(-1); });
nextReorderDown?.addEventListener('click', event => { event.stopPropagation(); reorderNextSong(1); });
function renderUpNext(queue, currentId) {
  if (!upNextPanel || !upNextList) return;
  const upcoming = (queue || []).filter(song => song && song.id && song.id !== currentId);
  const items = upcoming.slice(0, UP_NEXT_LIMIT);
  const signature = `${currentId || ''}|${upcoming.map(song => song.id).join(',')}|${upcoming[0]?.title || ''}|${upcoming[0]?.meta || ''}`;
  if (signature === upNextSignature) return;
  upNextSignature = signature;
  upNextQueue = queue || [];
  const next = upcoming[0] || null;
  upNextSong = next;
  if (!next) nextOverlay?.classList.add('hidden');
  else {
    nextOverlay?.classList.remove('hidden');
    if (nextTitle) nextTitle.textContent = next.title || 'ไม่ทราบชื่อเพลง';
    if (nextMeta) nextMeta.textContent = `${next.meta || (next.source || 'local').toUpperCase()}${upcoming.length > 1 ? ` · +อีก ${upcoming.length - 1} เพลง` : ''}`;
    if (nextThumb) nextThumb.src = upNextThumbSrc(next);
  }
  upNextCount.textContent = String(upcoming.length);
  upNextPanel.classList.toggle('hidden', upcoming.length === 0);
  upNextEmpty.hidden = upcoming.length > 0;
  upNextMore.hidden = upcoming.length <= UP_NEXT_LIMIT;
  upNextMore.textContent = upcoming.length > UP_NEXT_LIMIT ? `+ อีก ${upcoming.length - UP_NEXT_LIMIT} เพลง` : '';
  upNextList.replaceChildren();
  for (const [index, song] of items.entries()) {
    const row = document.createElement('li'); row.className = 'up-next-item';
    const rank = document.createElement('span'); rank.className = 'up-next-rank'; rank.textContent = String(index + 1);
    const thumb = document.createElement('img'); thumb.className = 'up-next-thumb'; thumb.alt = ''; thumb.loading = 'lazy';
    thumb.src = upNextThumbSrc(song);
    const copy = document.createElement('div'); copy.className = 'up-next-copy';
    const badges = document.createElement('div'); badges.className = 'up-next-badges';
    const badge = document.createElement('span'); badge.className = `source-badge ${song.source === 'youtube' ? 'youtube' : 'local'}`; badge.textContent = (song.source || 'local').toUpperCase(); badges.append(badge);
    if (song.folder) { const folder = document.createElement('span'); folder.className = 'folder-badge'; folder.textContent = `📁 ${song.folder}`; badges.append(folder); }
    const title = document.createElement('strong'); title.className = 'up-next-title'; title.textContent = song.title || 'ไม่ทราบชื่อเพลง';
    const meta = document.createElement('span'); meta.className = 'up-next-meta'; meta.textContent = song.meta || '';
    copy.append(badges, title, meta); row.append(rank, thumb, copy); upNextList.append(row);
  }
}
async function loadUpNext() {
  try {
    const response = await fetch('/api/remote/state', { cache: 'no-store' });
    if (!response.ok) return;
    const data = await response.json();
    renderUpNext(data.queue, data.current?.id || currentSong?.id);
  } catch {}
}
loadUpNext();
setInterval(loadUpNext, 2000);

const qrRoom = remoteRoom;
let qrUrl = `${location.origin}/karaoke-player/remote.html?room=${encodeURIComponent(qrRoom)}`;
document.getElementById('remoteQrBtn')?.addEventListener('click',async()=>{ if(location.protocol==='http:'){try{const info=await (await fetch('/api/connect-info')).json();if(info.hosts?.length)qrUrl=`http://${info.hosts[0]}:${info.port}/karaoke-player/remote.html?room=${encodeURIComponent(qrRoom)}`;}catch{}} try{const r=await fetch('/api/remote/pair',{method:'POST'});if(r.ok){const token=(await r.json()).token;if(token)qrUrl+=`&token=${encodeURIComponent(token)}`;}}catch{} document.getElementById('remoteQr').src=`https://api.qrserver.com/v1/create-qr-code/?size=280x280&data=${encodeURIComponent(qrUrl)}`; document.getElementById('remoteUrl').textContent=qrUrl; document.getElementById('qrModal').classList.remove('hidden'); });
document.getElementById('closeQrBtn')?.addEventListener('click',()=>document.getElementById('qrModal').classList.add('hidden'));
channel?.addEventListener('message', e => receive(e.data));
window.addEventListener('storage', e=>{ if(e.key==='karaoke-player-event'&&e.newValue){try{receive(JSON.parse(e.newValue));}catch{}}});
window.addEventListener('storage', e=>{ if(audioApi&&e.key===audioApi.STORAGE_KEY&&e.newValue){try{audioSettings=audioApi.normalize(JSON.parse(e.newValue));applyAudioSettings();}catch{}}});
if(!new URLSearchParams(location.search).has('empty'))try { const current=JSON.parse(localStorage.getItem('karaoke-current')||'null'); if(current) play(current); } catch {}
loadUpNext();
