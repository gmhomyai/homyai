const channel = 'BroadcastChannel' in window ? new BroadcastChannel('karaoke-player') : null;
const state = { songs: [], queue: [], history: [], folderName: '', user: null };
let resultItems=[],resultPage=0,playlistItems=[],playlistPage=0;
const selectedPlaylistSongs=new Map();
let autoPlayNext = localStorage.getItem('karaoke-auto-next') !== 'false';
let displayMode = 'combined';
let remoteSeq=0,serverLibraryStatus='loading',playRequestSeq=0;
let outputAudio={media:null,context:null,gain:null,panner:null,source:null,low:null,mid:null,high:null,normGain:null,analyser:null,stopLoudness:null,vocals:false};
let youtubeVolumeCleanup=null;
let audioSettings=null,eqControls=null;
const audioApi=globalThis.KaraokeAudioSettings||null;
function normStatus(text){const el=$('normStatus');if(el)el.textContent=/^(กำลังแปลง|แปลงเสร็จ|แปลงไฟล์)/.test(String(text))?text:`ความดัง: ${text}`;}
function applyAudioSettingsToOutput(){
  if(!audioApi)return null;
  const settings=audioApi.normalize(audioSettings||audioApi.load());
  audioSettings=settings;
  if(outputAudio.chain)outputAudio.chain.update(settings);
  if(outputAudio.media)audioApi.applyToMedia(outputAudio.media,settings);
  if(currentSong?.source==='youtube')pushKeyToYouTubeFrame($('inlineStage')?.querySelector('iframe'));
  return settings;
}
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
function setupOutputAudio(media,song) {
  if(outputAudio.media===media)return;
  try {
    outputAudio.stopLoudness?.();
    outputAudio.context?.close();
    const context=new AudioContext();
    const source=context.createMediaElementSource(media);
    const analyser=context.createAnalyser(); analyser.fftSize=1024;
    const normGain=context.createGain(), gain=context.createGain(), panner=context.createStereoPanner();
    const chain=audioApi?.createChain(context,analyser,audioSettings||audioApi.load())||null;
    if(chain)chain.output.connect(normGain); else analyser.connect(normGain);
    source.connect(analyser);
    gain.connect(panner).connect(context.destination);
    normGain.connect(gain);
    const split=context.createChannelSplitter(2), merge=context.createChannelMerger(2), l=context.createGain(), r=context.createGain();
    l.gain.value=1; r.gain.value=-1;
    split.connect(l,0); split.connect(r,1);
    l.connect(merge,0,0); l.connect(merge,0,1); r.connect(merge,0,0); r.connect(merge,0,1);
    outputAudio={media,song,context,gain,panner,source,chain,normGain,analyser,split,merge,vocals:false,stopLoudness:null};
    applyAudioSettingsToOutput();
    gain.gain.value=Number($('volumeControl').value);
    panner.pan.value=Number($('balanceControl').value);
    normGain.gain.value=1;
    const normalizer=globalThis.KaraokeNormalization;
    outputAudio.stopLoudness=normalizer?.trackLoudness({context,analyser,gainNode:normGain,song,onUpdate:(value,cached)=>normStatus(value?`${normalizer.formatGain(value)}${cached?' (จำแล้ว)':''}`:'กำลังวัด...')})||(()=>{});
  } catch { normStatus('ไม่รองรับ'); }
}
state.history=JSON.parse(localStorage.getItem('karaoke-history')||'[]').slice(0,30); localStorage.setItem('karaoke-history',JSON.stringify(state.history));
const $ = (id) => document.getElementById(id);
async function loadSession(){
 try{const response=await fetch('/api/session',{cache:'no-store'});const data=await response.json();state.user=data.user||null;}
 catch{state.user=null;}
 applyRoleUI();
}
async function loadVisitStats(){
 try{
  const data=await fetch('/api/visits',{cache:'no-store'}).then(r=>r.json());
  const today=$('visitorsToday'),total=$('visitorsTotal'),badge=$('visitorBadge');
  if(today)today.textContent=data.today??0;
  if(total)total.textContent=data.total??0;
  if(badge)badge.hidden=false;
 }catch{}
}
function notice(text){const hint=$('resultHint');if(hint)hint.textContent=text;else alert(text);}
function applyRoleUI(){
 const role=state.user?.role||'guest';
 document.body.dataset.role=role;
 const points=$('pointsBadge');if(points){points.hidden=role==='guest';$('pointsValue').textContent=state.user?.points??0;}
 const roleBadge=$('roleBadge');if(roleBadge)roleBadge.textContent=({guest:'ผู้เข้าชม',member:'สมาชิก',admin:'แอดมิน'})[role]||role;
 const searchPanel=document.querySelector('.search-panel');if(searchPanel)searchPanel.hidden=role==='guest';
 const playlistPanel=document.querySelector('.playlist-panel');if(playlistPanel)playlistPanel.hidden=role==='guest';
 const adminLink=$('adminLink');if(adminLink)adminLink.hidden=role!=='admin';
 if(role==='guest'&&selectedPlaylistSongs.size)selectedPlaylistSongs.clear();
 updateBulkPlaylistBar();
}
async function spendPoints(kind){
 if(state.user?.role!=='member')return true;
 try{
  const response=await fetch('/api/points/use',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({kind})});
  const data=await response.json();
  if(!response.ok)throw new Error(data.error||'ใช้แต้มไม่ได้');
  if(Number.isFinite(data.points)){state.user.points=data.points;const value=$('pointsValue');if(value)value.textContent=data.points;}
  return true;
 }catch(error){notice(error.message);return false;}
}
const supported = /\.(mpg|mpeg|avi|mp4|m4v|webm|mp3|wav|mid|midi)$/i;

function send(message) { channel?.postMessage(message); localStorage.setItem('karaoke-player-event', JSON.stringify({ ...message, at: Date.now() })); fetch('/api/remote/event',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(message)}).catch(()=>{}); }
document.querySelector('#logoutBtn')?.addEventListener('click',async()=>{try{const r=await fetch('/account-api/logout',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});if(!r.ok)throw new Error('ออกจากระบบไม่สำเร็จ');location.assign('/account');}catch(error){alert(error.message);}});
function closeCastHelp(){document.getElementById('castHelpModal').classList.add('hidden');document.getElementById('castHelpBtn').focus();}
document.getElementById('castHelpBtn').addEventListener('click',()=>{document.getElementById('castHelpModal').classList.remove('hidden');document.getElementById('closeCastHelp').focus();});
document.getElementById('closeCastHelp').addEventListener('click',closeCastHelp);document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!document.getElementById('castHelpModal').classList.contains('hidden'))closeCastHelp();});
function escapeText(value) { return String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function cleanName(name) { return name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim(); }
function parseInfoText(text) { const info={}; text.split(/\r?\n/).forEach(line=>{ const i=line.indexOf('='); if(i>0) info[line.slice(0,i).trim()]=line.slice(i+1).trim(); }); return info; }
function parseDbf(buffer) { const bytes=new Uint8Array(buffer), view=new DataView(buffer); const decoder=new TextDecoder('windows-874'); const records=view.getUint32(4,true), header=view.getUint16(8,true), recordLength=view.getUint16(10,true); const fields=[]; for(let p=32; p<bytes.length && bytes[p]!==13; p+=32) fields.push({name:decoder.decode(bytes.slice(p,p+11)).replace(/\0/g,'').trim(), length:bytes[p+16]}); const rows=[]; for(let r=0;r<records;r++){ const row={}, start=header+r*recordLength; let p=start+1; fields.forEach(f=>{row[f.name]=decoder.decode(bytes.slice(p,p+f.length)).trim();p+=f.length;}); rows.push(row); } return rows; }
function sourceBadge(source) { return source === 'youtube' ? '<span class="source-badge youtube">YOUTUBE</span>' : source==='server'?'<span class="source-badge local">SERVER</span>':'<span class="source-badge local">LOCAL</span>'; }
function youtubeVideoId(url) { return String(url||'').match(/(?:v=|youtu\.be\/|shorts\/)([\w-]{6,})/i)?.[1]; }
const thumbPlaceholder='data:image/svg+xml;charset=UTF-8,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="96" height="60"><rect width="96" height="60" fill="#273451"/><text x="48" y="36" text-anchor="middle" fill="#a6b4ff" font-size="24">▶</text></svg>');
const thumbObservers=new WeakMap();
function attachThumbnail(song, image) {
  image.alt=''; image.loading='lazy'; image.classList.add('song-thumb'); image.src=thumbPlaceholder;
  if (song.source === 'youtube') { const id=youtubeVideoId(song.url); image.src=id ? `https://img.youtube.com/vi/${id}/mqdefault.jpg` : thumbPlaceholder; return; }
  if (!song.url || !/\.(mpg|mpeg|avi|mp4|m4v|webm)$/i.test(song.fileName||song.code||'')) return;
  const needsTranscode=song.source==='server'&&/\.(mpg|mpeg|avi)$/i.test(song.fileName||song.code||'');
  let started=false,checking=false;
  const capture=()=>{
    if(started)return; started=true;
    const video=document.createElement('video'); video.muted=true; video.preload='metadata'; video.src=song.url;
    let finished=false;
    const cleanup=()=>{ video.removeAttribute('src'); video.load(); video.remove(); };
    const done=()=>{ if(finished)return; finished=true; try { const canvas=document.createElement('canvas'); canvas.width=160; canvas.height=90; canvas.getContext('2d').drawImage(video,0,0,160,90); image.src=canvas.toDataURL('image/jpeg',.72); } catch {} cleanup(); };
    const failed=()=>{ if(finished)return; finished=true; cleanup(); };
    video.addEventListener('loadeddata',()=>{ try { video.currentTime=Math.min(1,video.duration||1); } catch { done(); } },{once:true});
    video.addEventListener('seeked',done,{once:true}); video.addEventListener('error',failed,{once:true});
    setTimeout(()=>{ if(video.readyState>=2)done(); else failed(); },4000);
  };
  // Never start a transcode just to draw a thumbnail: only use an existing cache.
  const begin=needsTranscode?(async()=>{
    if(started||checking)return; checking=true;
    try{
      const token=String(song.id||'').slice('server:'.length);
      const response=await fetch(`/api/library/transcode/${encodeURIComponent(token)}?check=1`,{cache:'no-store'});
      if(!response.ok)return;
      const data=await response.json();
      if(data.state==='done')capture();
    }catch{}
  }):capture;
  if ('IntersectionObserver' in window) {
    const timer=setTimeout(()=>{ if(!started)begin(); },1200);
    const observer=new IntersectionObserver(entries=>{ if(entries.some(e=>e.isIntersecting)){clearTimeout(timer);observer.disconnect();thumbObservers.delete(image);begin();} },{rootMargin:'600px 0px'});
    const previous=thumbObservers.get(image); if(previous)previous.disconnect();
    thumbObservers.set(image,observer); observer.observe(image);
  } else begin();
}

function serverFolder(song) {
  if (song.folder !== undefined) return song.folder;
  if (song.source !== 'server' || !song.id?.startsWith('server:')) return '';
  try {
    const raw = song.id.slice('server:'.length).replace(/-/g, '+').replace(/_/g, '/');
    const binary = atob(raw.padEnd(Math.ceil(raw.length / 4) * 4, '='));
    const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
    const parts = new TextDecoder().decode(bytes).split(/[\\/]/);
    return parts.length > 1 ? parts.slice(0, -1).join('/') : '';
  } catch { return ''; }
}

function songCard(song, inQueue = false) {
  const article = document.createElement('article'); article.className = 'song-item';
  const folder = serverFolder(song);
  const selectable = !inQueue && ['server','youtube'].includes(song.source) && state.user?.role !== 'guest';
  article.innerHTML = `<div class="song-main">${selectable ? '<label class="playlist-check" title="เลือกเพื่อเพิ่มเข้าเพลย์ลิสต์"><input type="checkbox" aria-label="เลือกเพลงเพื่อเพิ่มเข้าเพลย์ลิสต์"></label>' : ''}<img class="song-thumb" aria-hidden="true"><div class="song-copy"><div class="song-heading">${sourceBadge(song.source)}${folder ? `<span class="folder-badge">📁 ${escapeText(folder)}</span>` : ''}<strong class="song-title">${escapeText(song.title)}</strong></div><span class="song-meta">${escapeText(song.meta || (song.source === 'youtube' ? 'ลิงก์ออนไลน์' : song.code || 'ไฟล์ในเครื่อง'))}</span></div></div><div class="song-actions">${inQueue ? '<button class="remove-queue">ลบ</button>' : '<button class="add-queue">+ คิว</button>'}<details class="song-menu"><summary class="song-menu-btn">⋯</summary><div class="song-menu-items">${inQueue ? '' : '<button class="play-now">เล่น</button>'}${['server','youtube'].includes(song.source)&&state.user?.role!=='guest'?'<button class="save-playlist">+ เพลย์ลิสต์</button>':''}${song.source==='youtube'&&state.user?.role!=='guest'?'<button class="download-youtube">⬇ ดาวน์โหลด</button>':''}</div></details></div>`;

  article.querySelector('.download-youtube')?.addEventListener('click', async () => {
    const btn = article.querySelector('.download-youtube');
    if (btn) { btn.disabled = true; btn.textContent = 'กำลังดาวน์โหลด...'; }
    try {
      const id = youtubeVideoId(song.url);
      const r = await fetch('/api/youtube-download', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ videoId: id, title: song.title }) });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || 'ดาวน์โหลดไม่สำเร็จ');
      if (btn) btn.textContent = 'ดาวน์โหลดแล้ว';
      alert('ดาวน์โหลดเสร็จ — กด "อัปเดตคลังเพลงเซิร์ฟเวอร์" เพื่อเห็นในรายการ');
    } catch (e) {
      if (btn) { btn.disabled = false; btn.textContent = '⬇ ดาวน์โหลด'; }
      alert(e.message);
    }
  });
  attachThumbnail(song, article.querySelector('.song-thumb'));
  if (selectable) {
    const box = article.querySelector('.playlist-check input');
    box.checked = selectedPlaylistSongs.has(song.id);
    article.classList.toggle('playlist-selected', box.checked);
    box.addEventListener('change', () => {
      if (box.checked) selectedPlaylistSongs.set(song.id, { id:song.id, title:song.title });
      else selectedPlaylistSongs.delete(song.id);
      article.classList.toggle('playlist-selected', box.checked);
      updateBulkPlaylistBar();
    });
  }
  article.querySelector('.play-now')?.addEventListener('click', () => playSong(song,true));
  article.querySelector('.add-queue')?.addEventListener('click', () => addToQueue(song,true,true));
  article.querySelector('.save-playlist')?.addEventListener('click',()=>addPlaylistSong(song));
  article.querySelector('.remove-queue')?.addEventListener('click', () => { state.queue = state.queue.filter(item => item.id !== song.id); renderQueue(); send({ type:'queue', queue:state.queue.map(publicSong) }); });
  if (inQueue) { article.draggable=true; article.addEventListener('dblclick',()=>playSong(song,true)); article.addEventListener('dragstart',event=>{event.dataTransfer.setData('text/karaoke-song',song.id); article.classList.add('dragging');}); article.addEventListener('dragend',()=>article.classList.remove('dragging')); article.addEventListener('dragover',event=>event.preventDefault()); article.addEventListener('drop',event=>{event.preventDefault(); const id=event.dataTransfer.getData('text/karaoke-song'); const from=state.queue.findIndex(item=>item.id===id); const to=state.queue.findIndex(item=>item.id===song.id); if(from<0||to<0||from===to)return; const [moved]=state.queue.splice(from,1); state.queue.splice(to,0,moved); renderQueue(); send({type:'queue',queue:state.queue.map(publicSong)});}); }
  return article;
}
function publicSong(song) { return { id:song.id, title:song.title, meta:song.meta, source:song.source, url:song.url, code:song.code, fileName:song.fileName, artist:song.artist, folder:serverFolder(song) }; }
function renderResults(list = null) { const query=$('searchInput').value.trim().toLowerCase(), mode=$('searchMode').value; if (!list) list=state.songs.filter(s => (mode==='both' || mode===s.source || (mode==='local'&&s.source==='server')) && (!query || `${s.title} ${s.meta} ${s.code}`.toLowerCase().includes(query)));if(!query&&mode!=='youtube')list=[...list].sort((a,b)=>(b.updatedAt||b.file?.lastModified||0)-(a.updatedAt||a.file?.lastModified||0));$('resultsTitle').textContent=!query&&mode!=='youtube'?'เพลงที่อัปเดตล่าสุด':'รายการเพลง';resultItems=list;resultPage=0;$('resultHint').textContent=`${list.length} รายการ`;renderResultPage(); }
function renderResultPage(){const root=$('results'),pages=Math.max(1,Math.ceil(resultItems.length/20));resultPage=Math.max(0,Math.min(resultPage,pages-1));root.replaceChildren();root.className=resultItems.length?'song-list':'song-list empty-state';if(!resultItems.length){const msg=document.createElement('span');msg.textContent='ไม่พบเพลงในแหล่งที่เลือก';root.append(msg);}for(const song of resultItems.slice(resultPage*20,resultPage*20+20))root.append(songCard(song));$('resultsPage').textContent=`หน้า ${resultPage+1} / ${pages}`;$('resultsPrev').disabled=resultPage===0;$('resultsNext').disabled=resultPage>=pages-1;}
$('resultsPrev').onclick=()=>{resultPage--;renderResultPage();};$('resultsNext').onclick=()=>{resultPage++;renderResultPage();};
function renderQueue() { const root=$('queue'); root.innerHTML=''; if (!state.queue.length) { root.className='song-list empty-state compact'; root.innerHTML='<span>ยังไม่มีเพลงในคิว</span>'; return; } root.className='song-list'; state.queue.forEach(s => root.appendChild(songCard(s,true))); }
function renderHistory() { const root=$('history'); root.innerHTML=''; if(!state.history.length){root.className='song-list empty-state compact';root.innerHTML='<span>ยังไม่มีประวัติการเล่น</span>';return;} root.className='song-list'; state.history.slice(0,10).forEach(s=>root.appendChild(songCard(s,false))); }
let playlistRevision=0;
async function playlistRequest(url,method='GET',data){const options={method,headers:{}};if(data!==undefined){options.headers['Content-Type']='application/json';options.body=JSON.stringify(data);}const r=await fetch(url,options);const body=await r.json();if(!r.ok)throw new Error(body.error||`HTTP ${r.status}`);return body;}
function resolvePopularSongs(popular,library,limit){return popular.map(p=>{const found=library.find(s=>s.id===p.id&&(s.source==='server'||s.source==='youtube'));if(found)return {...found,meta:`เล่น ${p.plays} ครั้ง · ${found.meta||''}`};const m=p.source==='youtube'&&/^youtube:([A-Za-z0-9_-]{11})$/.exec(p.id);return m?{id:p.id,source:'youtube',title:p.title,meta:`เล่น ${p.plays} ครั้ง · YouTube`,url:`https://www.youtube.com/watch?v=${m[1]}`}:null;}).filter(Boolean).slice(0,limit);}
async function loadPopularSidebar(){const root=$('popularTop10');try{const data=await playlistRequest('/api/stats'),songs=resolvePopularSongs(data.popular||[],state.songs,10);root.replaceChildren();if(!songs.length){const empty=document.createElement('span');empty.className='muted';empty.textContent='ยังไม่มีเพลงที่เล่นบ่อย';root.append(empty);return;}for(const [i,song] of songs.entries()){const row=document.createElement('div');row.className='popular-entry';const thumb=document.createElement('img');thumb.className='popular-thumb';attachThumbnail(song,thumb);row.append(thumb);const label=document.createElement('span');label.className='popular-name';label.textContent=`${i+1}. ${song.title}`;label.title=`${song.title} · ${song.meta}`;const play=document.createElement('button');play.type='button';play.className='popular-play';play.textContent='เล่น';play.onclick=()=>playSong(song,true);const queue=document.createElement('button');queue.type='button';queue.className='popular-play';queue.textContent='+ คิว';queue.onclick=()=>addToQueue(song,true,true);row.append(label,play,queue);root.append(row);}}catch{root.textContent='โหลดรายการเพลงที่เล่นบ่อยไม่ได้';}}
async function loadPlaylists(selectId){try{const data=state.user?.role==='guest'?{playlists:[]}:await playlistRequest('/api/playlists'),select=$('playlistSelect'),previous=selectId??select.value;select.replaceChildren();const common=document.createElement('option');common.value='popular';common.textContent='เพลงที่เล่นบ่อย · ทุกคน';select.append(common);const folders=[...new Set(state.songs.filter(s=>s.source==='server').map(serverFolder).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'th'));if(folders.length){const group=document.createElement('optgroup');group.label='โฟลเดอร์ในคลังเพลง';for(const name of folders){const option=document.createElement('option');option.value=`folder:${name}`;option.textContent=`📁 ${name}`;group.append(option);}select.append(group);}for(const p of data.playlists){const option=document.createElement('option');option.value=String(p.id);option.textContent=p.name;select.append(option);}select.value=[...select.options].some(o=>o.value===String(previous))?String(previous):'popular';await loadPlaylistSongs();}catch(e){$('playlistStatus').textContent=`โหลดเพลย์ลิสต์ไม่ได้: ${e.message}`;}}
async function loadPlaylistSongs(){const revision=++playlistRevision,id=$('playlistSelect').value,isPopular=id==='popular',isFolder=id.startsWith('folder:');$('playlistRename').disabled=isPopular||isFolder;$('playlistDelete').disabled=isPopular||isFolder;$('playlistStatus').textContent='กำลังโหลด...';try{let items;if(isPopular){const data=await playlistRequest('/api/stats');items=resolvePopularSongs(data.popular||[],state.songs,20);}else if(isFolder){const name=id.slice('folder:'.length);items=state.songs.filter(s=>s.source==='server'&&serverFolder(s)===name);}else items=(await playlistRequest(`/api/playlists/${encodeURIComponent(id)}/items`)).items;if(revision!==playlistRevision)return;playlistItems=items;playlistPage=0;$('playlistStatus').textContent=isFolder?`${items.length} เพลง · 📁 ${id.slice('folder:'.length)}`:`${items.length} เพลง`;renderPlaylistPage();}catch(e){if(revision!==playlistRevision)return;playlistItems=[];renderPlaylistPage();$('playlistStatus').textContent=`โหลดรายการไม่ได้: ${e.message}`;}}
function renderPlaylistPage(){const root=$('playlistSongs'),pages=Math.max(1,Math.ceil(playlistItems.length/20));playlistPage=Math.max(0,Math.min(playlistPage,pages-1));root.replaceChildren();root.className=playlistItems.length?'song-list':'song-list empty-state compact';if(!playlistItems.length){const empty=document.createElement('span');empty.textContent='ยังไม่มีเพลงในรายการ';root.append(empty);}for(const song of playlistItems.slice(playlistPage*20,playlistPage*20+20)){const card=songCard(song);if(song.itemId){const b=document.createElement('button');b.textContent='ลบจากรายการ';b.onclick=()=>removePlaylistSong(song.itemId);card.querySelector('.song-actions').append(b);}root.append(card);}$('playlistPage').textContent=`หน้า ${playlistPage+1} / ${pages}`;$('playlistPrev').disabled=playlistPage===0;$('playlistNext').disabled=playlistPage>=pages-1;}
async function addPlaylistSong(song){const id=$('playlistSelect').value;if(id==='popular'||id.startsWith('folder:')){alert('กรุณาสร้างหรือเลือกเพลย์ลิสต์ส่วนตัวก่อน');return;}try{await playlistRequest(`/api/playlists/${encodeURIComponent(id)}/items`,'POST',{id:song.id,title:song.title});$('playlistStatus').textContent='เพิ่มเพลงแล้ว';await loadPlaylistSongs();}catch(e){$('playlistStatus').textContent=e.message;}}
function updateBulkPlaylistBar(){const bar=$('bulkPlaylistBar');if(!bar)return;const enabled=state.user?.role&&state.user.role!=='guest',count=selectedPlaylistSongs.size;bar.hidden=!enabled;$('bulkCount').textContent=`เลือก ${count} เพลง`;$('bulkAddBtn').disabled=count===0;}
function clearPlaylistSelection(){selectedPlaylistSongs.clear();updateBulkPlaylistBar();renderResultPage();renderHistory();renderPlaylistPage();}
async function addSelectedToPlaylist(){const id=$('playlistSelect').value;if(id==='popular'||id.startsWith('folder:')){alert('กรุณาสร้างหรือเลือกเพลย์ลิสต์ส่วนตัวก่อน');return;}if(!selectedPlaylistSongs.size)return;const button=$('bulkAddBtn');button.disabled=true;try{const songs=[...selectedPlaylistSongs.values()].map(s=>({id:s.id,title:s.title})),result=await playlistRequest(`/api/playlists/${encodeURIComponent(id)}/items/batch`,'POST',{songs}),summary=[`เพิ่ม ${result.added} เพลง`];if(result.duplicates)summary.push(`ซ้ำ ${result.duplicates} เพลง`);if(result.invalid)summary.push(`ข้าม ${result.invalid} เพลง`);$('playlistStatus').textContent=summary.join(' · ');clearPlaylistSelection();await loadPlaylistSongs();}catch(e){$('playlistStatus').textContent=e.message;}finally{button.disabled=false;}}
$('bulkSelectPageBtn').onclick=()=>{for(const song of resultItems.slice(resultPage*20,resultPage*20+20)){if(!['server','youtube'].includes(song.source))continue;selectedPlaylistSongs.set(song.id,{id:song.id,title:song.title});}updateBulkPlaylistBar();renderResultPage();};
$('bulkAddBtn').onclick=addSelectedToPlaylist;
$('bulkClearBtn').onclick=clearPlaylistSelection;
async function removePlaylistSong(itemId){const id=$('playlistSelect').value;try{await playlistRequest(`/api/playlists/${encodeURIComponent(id)}/items/${encodeURIComponent(itemId)}`,'DELETE');await loadPlaylistSongs();}catch(e){$('playlistStatus').textContent=e.message;}}
$('playlistSelect').onchange=loadPlaylistSongs;$('playlistPrev').onclick=()=>{playlistPage--;renderPlaylistPage();};$('playlistNext').onclick=()=>{playlistPage++;renderPlaylistPage();};
$('playlistCreate').onclick=async()=>{const name=prompt('ชื่อเพลย์ลิสต์ใหม่ (สร้างรายการละ 5 แต้ม สำหรับสมาชิก)');if(name===null)return;try{const p=await playlistRequest('/api/playlists','POST',{name});await loadSession();await loadPlaylists(p.id);}catch(e){$('playlistStatus').textContent=e.message;}};
$('playlistRename').onclick=async()=>{const select=$('playlistSelect'),id=select.value;if(id==='popular'||id.startsWith('folder:'))return;const name=prompt('ชื่อเพลย์ลิสต์ใหม่',select.selectedOptions[0].textContent);if(name===null)return;try{await playlistRequest(`/api/playlists/${encodeURIComponent(id)}`,'PATCH',{name});await loadPlaylists(id);}catch(e){$('playlistStatus').textContent=e.message;}};
$('playlistDelete').onclick=async()=>{const select=$('playlistSelect'),id=select.value;if(id==='popular'||id.startsWith('folder:')||!confirm(`ลบเพลย์ลิสต์ “${select.selectedOptions[0].textContent}” หรือไม่? ไฟล์เพลงต้นฉบับจะไม่ถูกลบ`))return;try{await playlistRequest(`/api/playlists/${encodeURIComponent(id)}`,'DELETE');await loadPlaylists('popular');}catch(e){$('playlistStatus').textContent=e.message;}};
loadSession().then(()=>{loadPlaylists();loadVisitStats();});
function syncRemoteCatalog(){fetch('/api/remote/catalog',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({catalog:state.songs.map(publicSong)})}).catch(()=>{});}
async function loadServerLibrary(refresh=false){serverLibraryStatus='loading';$('serverLibraryStatus').textContent='กำลังโหลดคลังเพลงเซิร์ฟเวอร์...';$('serverRefreshBtn').disabled=true;try{const r=await fetch(refresh?'/api/library?refresh=1':'/api/library',{cache:'no-store'});if(!r.ok)throw new Error(`HTTP ${r.status}`);const data=await r.json();if(!Array.isArray(data.songs))throw new Error('ข้อมูลคลังไม่ถูกต้อง');state.songs=[...state.songs.filter(s=>s.source!=='server'),...data.songs];serverLibraryStatus=data.truncated?'incomplete':'ready';$('serverLibraryStatus').textContent=data.notice||`เพลงบนเซิร์ฟเวอร์ ${data.songs.length} รายการ${data.truncated?' (แสดงไม่ครบ: ถึงขีดจำกัด)':''}`;renderResults();syncRemoteCatalog();loadPlaylists();}catch(error){serverLibraryStatus='error';$('serverLibraryStatus').textContent=`โหลดคลังเซิร์ฟเวอร์ไม่ได้: ${error.message}`;}finally{$('serverRefreshBtn').disabled=false;}}
async function pollRemote(){try{const r=await fetch('/api/remote/state');const d=await r.json();if(!d.catalog?.length&&state.songs.length)syncRemoteCatalog();const cmd=d.command;if(cmd?.seq>remoteSeq){remoteSeq=cmd.seq;const s=state.songs.find(x=>x.id===cmd.id)||cmd.song;const fromRoom=!!cmd.room;if(s&&cmd.action==='add')addToQueue(s,true);if(s&&cmd.action==='play'){if(fromRoom){if(await spendPoints('play'))addToQueue(s,false);}else playSong(s,true);}if(cmd.action==='clear'){state.queue=[];renderQueue();send({type:'queue',queue:[]});}if(!fromRoom){if(cmd.action==='pause')sendControl('togglePause');if(cmd.action==='next')advanceQueue(true,true);if(cmd.action==='previous')playRelative(-1,true);if(cmd.action==='skip')advanceQueue(true,true);}if(cmd.action==='volumeUp'||cmd.action==='volumeDown'){const media=$('inlineStage').querySelector('video,audio');if(media){media.volume=Math.max(0,Math.min(1,media.volume+(cmd.action==='volumeUp'?.1:-.1)));send({type:cmd.action});}else if(currentSong?.source==='youtube')changeYouTubeVolume(cmd.action==='volumeUp'?5:-5);}if(cmd.action==='reorder'){const from=state.queue.findIndex(x=>x.id===cmd.id),to=from+cmd.direction;if(from>=0&&to>=0&&to<state.queue.length){const [m]=state.queue.splice(from,1);state.queue.splice(to,0,m);renderQueue();send({type:'queue',queue:state.queue.map(publicSong)});}}}}catch{}}
function recordHistory(song) { if(!song)return; state.history=[publicSong(song),...state.history.filter(s=>s.id!==song.id)].slice(0,30); localStorage.setItem('karaoke-history',JSON.stringify(state.history)); renderHistory(); send({type:'history',history:state.history}); }
async function addToQueue(song, charge=false, autoStart=false) {
  if(charge&&!(await spendPoints('play')))return;
  const wasEmpty=!state.queue.length;
  if (!state.queue.some(s=>s.id===song.id)) state.queue.push(song);
  renderQueue();
  send({type:'queue', queue:state.queue.map(publicSong)});
  if(autoStart&&wasEmpty) playSong(song,false);
}
let playerWindow=null;
function applyDisplayMode() { $('inlinePlayer').classList.remove('hidden');$('inlinePlayer').classList.toggle('mode-hidden',displayMode!=='combined'); }
function openPlayerWindow() { if(!playerWindow || playerWindow.closed){playerWindow=window.open(currentSong?'player.html':'player.html?empty=1','karaoke-player-screen','width=1200,height=800');if(playerWindow){try{playerWindow.opener=null;}catch{}}}else playerWindow.focus();return playerWindow; }
function switchToSeparate(){const opened=openPlayerWindow();if(!opened){alert('กรุณาอนุญาตหน้าต่างป๊อปอัปเพื่อเปิดจอเล่นเพลง');return;}displayMode='separate';$('inlineStage').replaceChildren();applyDisplayMode();}
function watchPlayerWindow(){if(displayMode==='separate'&&playerWindow&&playerWindow.closed){playerWindow=null;displayMode='combined';applyDisplayMode();if(currentSong)playInline(currentSong);}}
async function playSong(song, charge=false) { if(charge&&!(await spendPoints('play')))return; addToQueue(song,false); updateMini(song); const shared=publicSong(song); localStorage.setItem('karaoke-current',JSON.stringify(shared)); if(displayMode==='combined') playInline(song); else openPlayerWindow(); send({type:'play', song:shared});if(['server','youtube'].includes(song.source))fetch('/api/stats/play',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({song:shared})}).then(r=>{if(r.ok){loadPopularSidebar();if($('playlistSelect').value==='popular')loadPlaylistSongs();}}).catch(()=>{}); }
async function playInline(song) { const playSeq=++playRequestSeq; currentSong=song; const stage=$('inlineStage'); $('inlinePlayer').classList.remove('hidden'); $('inlineTitle').textContent=song.title||'ไม่ทราบชื่อเพลง'; $('inlineMeta').textContent=song.meta||''; youtubeVolumeCleanup?.(); youtubeVolumeCleanup=null; const normalizer=globalThis.KaraokeNormalization; $('youtubeVolumeControls').classList.toggle('hidden',song.source!=='youtube'); if(song.source!=='youtube')normStatus('รอการเล่น...'); stage.innerHTML=''; let playUrl=song.url;
 if(song.source==='server'&&/\.(mpg|mpeg|avi)$/i.test(song.fileName||'')){
  try{
   playUrl=await ensurePlayable(song,data=>{
    if(playSeq!==playRequestSeq)return;
    const pct=data.progress>0?` ${Math.round(data.progress*100)}%`:'';
    normStatus(`กำลังแปลงเป็น MP4${pct}...`);
   });
  }catch(error){
   if(playSeq!==playRequestSeq)return;
   stage.innerHTML=`<span>${escapeText(error.message||'แปลงไฟล์ไม่สำเร็จ')}</span>`;
   normStatus('แปลงไฟล์ไม่สำเร็จ');return;
  }
  if(playSeq!==playRequestSeq)return;
  normStatus('แปลงเสร็จ · กำลังเล่น');
 }
 if(song.source==='youtube'){ const id=youtubeVideoId(song.url); if(!id){stage.textContent='ลิงก์ YouTube ไม่ถูกต้อง';return;} const frame=document.createElement('iframe'); frame.allow='autoplay; encrypted-media; picture-in-picture'; frame.allowFullscreen=true; frame.src=normalizer?.youtubeEmbedSrc(id)||`https://www.youtube.com/embed/${id}?autoplay=1&enablejsapi=1`; stage.appendChild(frame); youtubeVolumeCleanup=normalizer?.attachYouTubeVolume(frame,id)||null; pushKeyToYouTubeFrame(frame); $('ytVolValue').textContent=`${normalizer?.getYouTubeVolume(id)??100}%`; normStatus('ปรับเองต่อคลิป'); return; } const audioOnly=/\.(mp3|mid|midi)$/i.test(song.fileName||song.code||''); if(audioOnly){ const visual=document.createElement('div'); visual.className='audio-visual'; visual.innerHTML=`<div class="audio-glow"></div><div class="audio-note">♫</div><strong>${escapeText(song.title||'เพลงไม่มีภาพ')}</strong><small>${escapeText(song.artist||'Karaoke Audio')}</small><div class="equalizer">${Array.from({length:18},()=>'<i></i>').join('')}</div><div class="lyrics-placeholder">เนื้อเพลงจะแสดงตรงนี้เมื่ออ่านข้อมูล LyrHdr/NCN ได้</div>`; const media=document.createElement('audio'); media.controls=true; media.autoplay=true; media.src=playUrl||''; media.addEventListener('error',()=>{visual.querySelector('.lyrics-placeholder').textContent='เบราว์เซอร์เล่นไฟล์เสียงนี้ไม่ได้';}); visual.appendChild(media); stage.appendChild(visual); media.play().catch(()=>{}); return; } const media=document.createElement('video'); media.controls=true; media.autoplay=true; media.src=playUrl||''; media.addEventListener('error',()=>{stage.innerHTML='<span>เล่นไฟล์นี้ไม่ได้ กรุณาลองแปลงใหม่หรือเลือกไฟล์ MP4</span>';}); stage.appendChild(media); media.play().catch(()=>{}); }
let currentSong = null;
function updateMini(song) { currentSong=song; $('miniTitle').textContent=song?.title||'ยังไม่มีเพลง'; $('miniMeta').textContent=song?.meta||''; const badge=$('miniSource'); badge.textContent=(song?.source||'local').toUpperCase(); badge.className=`source-badge ${song?.source||'local'}`; }
function queueIndex() { return currentSong ? state.queue.findIndex(s=>s.id===currentSong.id) : -1; }
function playRelative(direction, charge=false) { if (!state.queue.length) return; let i=queueIndex(); i=i<0 ? 0 : (i+direction+state.queue.length)%state.queue.length; playSong(state.queue[i],charge); updateMini(state.queue[i]); }
let advancing=false;
async function advanceQueue(forcePlay=false, charge=false) {
  if(advancing||(!state.queue.length&&!currentSong))return;
  advancing=true;
  try{
    const current=state.queue.length?state.queue[Math.max(0,queueIndex())]:currentSong;
    recordHistory(current);
    state.queue=state.queue.filter(s=>s.id!==current?.id);
    renderQueue(); send({type:'queue',queue:state.queue.map(publicSong)});
    if(!(forcePlay||autoPlayNext))return;
    if(state.queue.length){playSong(state.queue[0],charge);return;}
    const pool=state.songs.filter(s=>s.source==='local'||s.source==='server'||s.source==='youtube');
    const recent=state.history.slice(0,5).map(s=>s.id);
    const next=await (window.KaraokeTempo?.chooseNext||((list,now)=>list.find(s=>s.id!==now?.id)||null))(pool,current,recent);
    if(next&&next.id!==current?.id)playSong(next,charge);
  }finally{advancing=false;}
}
async function toggleVocalReduction() { const media=$('inlineStage').querySelector('audio,video'); if(!media || media.tagName==='IFRAME' || outputAudio.media!==media || !outputAudio.panner){ alert('ฟังก์ชันนี้ใช้กับไฟล์เสียง/วิดีโอในเครื่องเท่านั้น'); return; } try { const {context,panner,split,merge}=outputAudio; if(outputAudio.vocals){ panner.disconnect(); panner.connect(context.destination); merge.disconnect(); outputAudio.vocals=false; $('vocalReduceBtn').textContent='ลดเสียงร้อง'; } else { panner.disconnect(); panner.connect(split); merge.connect(context.destination); await context.resume(); outputAudio.vocals=true; $('vocalReduceBtn').textContent='เสียงร้องลดแล้ว'; } } catch { alert('เบราว์เซอร์ไม่รองรับการประมวลผลเสียงนี้'); } }
function sendControl(type) { if(type==='togglePause'){ const media=$('inlineStage').querySelector('video,audio'); if(media){ if(media.paused) media.play().catch(()=>{}); else media.pause(); } } send({type}); }

async function walk(entry, path = '') { const result=[]; for await (const [name, handle] of entry.entries()) { if (handle.kind === 'file' && supported.test(name)) { const file=await handle.getFile(); result.push({ id:`local:${path}/${name}`, title:cleanName(name), meta:path ? `${path} · ${file.type || name.split('.').pop().toUpperCase()}` : (file.type || name.split('.').pop().toUpperCase()), source:'local', code:cleanName(name), fileName:name, file, url:URL.createObjectURL(file), handle }); } else if (handle.kind==='file' && /\.snf$/i.test(name)) { const file=await handle.getFile(); result.push({kind:'metadata', code:cleanName(name), info:parseInfoText(await file.text())}); } else if (handle.kind==='directory' && !name.startsWith('.')) result.push(...await walk(handle, path ? `${path}/${name}` : name)); } return result; }
async function chooseFolder() { if (!window.showDirectoryPicker) { alert('เบราว์เซอร์นี้ยังไม่รองรับการเลือกโฟลเดอร์ กรุณาใช้ Chrome หรือ Edge ผ่าน Local Server'); return; } try { const handle=await window.showDirectoryPicker({mode:'read'}); state.folderName=handle.name; $('folderLabel').textContent=`โฟลเดอร์: ${handle.name}`; $('rescanBtn').disabled=false; await scanFolder(handle); } catch (e) { if (e.name !== 'AbortError') alert(`เลือกโฟลเดอร์ไม่สำเร็จ: ${e.message}`); } }
async function chooseFiles() { if(!window.showOpenFilePicker){ alert('เบราว์เซอร์นี้ยังไม่รองรับการเลือกไฟล์ กรุณาใช้ Chrome หรือ Edge'); return; } try { const handles=await window.showOpenFilePicker({multiple:true,types:[{description:'เพลงและวิดีโอ',accept:{'audio/*':['.mp3','.wav','.mid','.midi'],'video/*':['.mpg','.mpeg','.avi','.mp4','.m4v','.webm']}}]}); const files=await Promise.all(handles.map(async handle=>{const file=await handle.getFile();return {id:`file:${file.name}:${file.lastModified}`,title:cleanName(file.name),meta:`ไฟล์ที่เลือก · ${file.type||file.name.split('.').pop().toUpperCase()}`,source:'local',code:cleanName(file.name),fileName:file.name,file,url:URL.createObjectURL(file)};})); state.songs=[...state.songs.filter(s=>s.source==='server'),...files]; syncRemoteCatalog(); state.folderName='ไฟล์ที่เลือก'; $('folderLabel').textContent=`เลือกแล้ว ${files.length} ไฟล์`; $('localCount').textContent=files.length; $('rescanBtn').disabled=true; renderResults(); $('resultHint').textContent=`${files.length} ไฟล์ที่เลือก`; } catch(e){ if(e.name!=='AbortError') alert(`เลือกไฟล์ไม่สำเร็จ: ${e.message}`); } }
async function scanFolder(handle) { $('resultHint').textContent='กำลังสแกน...'; const entries=await walk(handle); const files=entries.filter(item=>item.source==='local'); const metadata=new Map(entries.filter(item=>item.kind==='metadata').map(item=>[item.code.toUpperCase(),item.info])); try { const dataDir=await handle.getDirectoryHandle('Data'); const dbf=await dataDir.getFileHandle('SONG.DBF'); const rows=parseDbf(await (await dbf.getFile()).arrayBuffer()); rows.forEach(row=>metadata.set(String(row.CODE||'').trim().toUpperCase(),row)); } catch {} files.forEach(song=>{ const info=metadata.get(song.code.toUpperCase()); if(info){ song.title=info.TITLE||song.title; song.meta=[info.ARTIST, song.meta].filter(Boolean).join(' · '); song.album=info.ALBUM; song.artist=info.ARTIST; song.language=info.LANGUAGE; } }); state.songs=[...state.songs.filter(s=>s.source==='server'),...files]; syncRemoteCatalog(); $('localCount').textContent=files.length; renderResults(); $('resultHint').textContent=`${files.length} รายการในเครื่อง`; }
async function searchYouTube(query) { const response=await fetch(`/api/youtube-search?q=${encodeURIComponent(query)}`); const data=await response.json(); if (!response.ok) throw new Error(data.error || 'ค้นหา YouTube ไม่สำเร็จ'); return (data.items||[]).map(item=>({id:`youtube:${item.id}`,source:'youtube',title:item.title,meta:`${item.channelTitle} · YouTube`,url:`https://www.youtube.com/watch?v=${item.id}`})); }
let searchRevision=0;
async function searchAll() {
 const revision=++searchRevision,query=$('searchInput').value.trim(),mode=$('searchMode').value;
 if(state.user?.role==='guest'){notice('ผู้เข้าชมไม่สามารถค้นหาได้');return;}
 if(!query){renderResults();return;}
 const local=state.songs.filter(s=>(s.source==='local'||s.source==='server')&&`${s.title} ${s.meta} ${s.code}`.toLowerCase().includes(query.toLowerCase()));
 renderResults(mode==='youtube'?[]:local);
 if(mode==='local')return;
 if(mode==='both'&&local.length){$('resultHint').textContent=`พบในเครื่อง ${local.length} รายการ · ไม่ใช้ YouTube API`;return;}
 if(mode==='both'&&serverLibraryStatus!=='ready'){$('resultHint').textContent=serverLibraryStatus==='loading'?'รอโหลดคลังเพลงเซิร์ฟเวอร์ก่อน':serverLibraryStatus==='incomplete'?'คลังเซิร์ฟเวอร์มีมากเกินขีดจำกัด เลือก YouTube โดยตรงหากต้องการ':'โหลดคลังเซิร์ฟเวอร์ไม่สำเร็จ กดอัปเดตหรือเลือก YouTube โดยตรง';return;}
 if(state.user?.role==='member'&&!(await spendPoints('search')))return;
 $('resultHint').textContent=mode==='both'?'ไม่พบในเครื่อง · กำลังค้นหา YouTube...':'กำลังค้นหา YouTube...';
 try{const online=await searchYouTube(query);if(revision!==searchRevision)return;renderResults(online);}
 catch(error){if(revision!==searchRevision)return;$('resultHint').textContent=`YouTube: ${error.message}`;if(mode==='youtube'){$('results').className='song-list empty-state';$('results').innerHTML=`<span>${escapeText(error.message)}</span>`;}}
}

$('chooseFolderBtn').addEventListener('click', chooseFolder); $('chooseFilesBtn').addEventListener('click', chooseFiles); $('rescanBtn').addEventListener('click', chooseFolder); $('searchInput').addEventListener('input', () => {searchRevision++;renderResults();}); $('searchInput').addEventListener('keydown', e => { if(e.key==='Enter') searchAll(); }); $('searchMode').addEventListener('change', () => {searchRevision++;renderResults();}); $('searchBtn').addEventListener('click', searchAll); $('clearQueueBtn').addEventListener('click', () => { state.queue=[]; renderQueue(); send({type:'queue',queue:[]}); });
$('prevBtn').addEventListener('click',()=>playRelative(-1,true)); $('nextBtn').addEventListener('click',()=>advanceQueue(true,true)); $('skipBtn').addEventListener('click',()=>advanceQueue(true,true)); $('pauseBtn').addEventListener('click',()=>sendControl('togglePause')); $('clearHistoryBtn').addEventListener('click',()=>{state.history=[];localStorage.removeItem('karaoke-history');renderHistory();}); renderHistory();
$('inlineStopBtn').addEventListener('click',()=>{ const media=$('inlineStage').querySelector('video,audio'); if(media) media.pause(); });
$('vocalReduceBtn').addEventListener('click',toggleVocalReduction);
$('mixerBtn').addEventListener('click',()=>{$('mixerPanel').classList.toggle('hidden');}); $('closeMixerBtn').addEventListener('click',()=>{$('mixerPanel').classList.add('hidden');}); $('mixerMaster').addEventListener('input',e=>{$('volumeControl').value=e.target.value;$('volumeControl').dispatchEvent(new Event('input'));}); $('mixerBalance').addEventListener('input',e=>{$('balanceControl').value=e.target.value;$('balanceControl').dispatchEvent(new Event('input'));}); $('masterOutput').addEventListener('input',e=>{$('mixerMaster').value=e.target.value;$('mixerMaster').dispatchEvent(new Event('input'));}); $('muteAllBtn').addEventListener('click',()=>{$('masterOutput').value=0;$('masterOutput').dispatchEvent(new Event('input'));});
$('micButton').addEventListener('click',async()=>{try{await navigator.mediaDevices.getUserMedia({audio:true});$('micButton').textContent='ไมโครโฟนพร้อมใช้งาน';$('micButton').classList.add('primary');}catch{$('micButton').textContent='ไม่อนุญาตไมโครโฟน';}});
$('volumeControl').addEventListener('input',e=>{if(outputAudio.gain)outputAudio.gain.gain.value=Number(e.target.value);}); $('balanceControl').addEventListener('input',e=>{if(outputAudio.panner)outputAudio.panner.pan.value=Number(e.target.value);}); document.addEventListener('play',e=>{if((e.target.tagName==='AUDIO'||e.target.tagName==='VIDEO')&&e.target.closest('#inlineStage'))setupOutputAudio(e.target,currentSong);},true);
function changeYouTubeVolume(delta){const id=youtubeVideoId(currentSong?.url),normalizer=globalThis.KaraokeNormalization;if(!id||!normalizer)return;const volume=normalizer.setYouTubeVolume(id,normalizer.getYouTubeVolume(id)+delta);$('ytVolValue').textContent=`${volume}%`;normalizer.applyYouTubeVolume($('inlineStage').querySelector('iframe'),id);send({type:'youtubeVolume',id,volume});}
$('ytVolDown').addEventListener('click',()=>changeYouTubeVolume(-5)); $('ytVolUp').addEventListener('click',()=>changeYouTubeVolume(5));
if(audioApi){
  audioSettings=audioApi.load();
  eqControls=audioApi.mountControls({presetId:'eqPreset',bandsId:'eqBands',trimId:'eqTrim',trimValueId:'eqTrimValue',keyId:'eqKey',keyValueId:'eqKeyValue'},settings=>{
    audioSettings=settings;
    applyAudioSettingsToOutput();
    send({type:'audioSettings',settings});
    const label=audioApi.findPreset(settings.preset)?.name||'กำหนดเอง';
    $('eqStatus').textContent=`${label} · คีย ${audioApi.formatKey(settings.key)} · ใช้กับจอเล่นแยกแล้ว`;
  });
  eqControls?.refresh(audioSettings);
  applyAudioSettingsToOutput();
  $('eqStatus').textContent=`${audioApi.findPreset(audioSettings.preset)?.name||'กำหนดเอง'} · คีย ${audioApi.formatKey(audioSettings.key)}`;
  $('saveEqBtn').addEventListener('click',()=>{
    const name=prompt('ชื่อแม่แบบของคุณ (สูงสุด 40 ตัวอักษร)','แม่แบบของฉัน');
    if(!name?.trim())return;
    audioSettings=audioApi.saveCustomPreset(eqControls?.collect()||audioSettings,name.trim());
    eqControls?.refresh(audioSettings);
    applyAudioSettingsToOutput();
    send({type:'audioSettings',settings:audioSettings});
    $('eqStatus').textContent=`บันทึกแม่แบบ "${name.trim()}" แล้ว`;
  });
  channel?.addEventListener('message',e=>{
    if(e.data?.type!=='audioSettings'||!e.data.settings)return;
    audioSettings=audioApi.normalize(e.data.settings);
    eqControls?.refresh(audioSettings);
    applyAudioSettingsToOutput();
    $('eqStatus').textContent=`รับค่าจากจอเล่น · คีย ${audioApi.formatKey(audioSettings.key)}`;
  });
  window.addEventListener('storage',e=>{
    if(e.key!==audioApi.STORAGE_KEY||!e.newValue)return;
    try{
      audioSettings=audioApi.normalize(JSON.parse(e.newValue));
      eqControls?.refresh(audioSettings);
      applyAudioSettingsToOutput();
      $('eqStatus').textContent=`รับค่าจากหน้าอื่น · คีย ${audioApi.formatKey(audioSettings.key)}`;
    }catch{}
  });
} else {
  $('eqStatus').textContent='ไม่โหลดระบบปรับเสียง กรุณารีเฟรชหน้าเว็บ';
  $('saveEqBtn').disabled=true;
}
document.addEventListener('ended', event => { if (autoPlayNext && (event.target.tagName === 'AUDIO' || event.target.tagName === 'VIDEO')) advanceQueue(); }, true);
const autoToggle=$('autoPlayToggle'); autoToggle.checked=autoPlayNext; autoToggle.addEventListener('change',()=>{autoPlayNext=autoToggle.checked; localStorage.setItem('karaoke-auto-next',String(autoPlayNext));});
setInterval(pollRemote,1000);
$('openPlayerBtn').addEventListener('click', switchToSeparate);
$('serverRefreshBtn').addEventListener('click',()=>loadServerLibrary(true));loadServerLibrary().then(loadPopularSidebar);
setInterval(watchPlayerWindow,1000);
$('remoteBtn').addEventListener('click',async()=>{let url=`${location.origin}/karaoke-player/remote.html`;if(location.protocol==='http:'){try{const info=await (await fetch('/api/connect-info')).json();if(info.hosts?.length)url=`http://${info.hosts[0]}:${info.port}/karaoke-player/remote.html`;}catch{}} try{const r=await fetch('/api/remote/pair',{method:'POST'});if(r.ok){const token=(await r.json()).token;if(token)url+=`?token=${encodeURIComponent(token)}`;}}catch{} $('remoteUrl').textContent=url; $('qrImage').src=`https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=${encodeURIComponent(url)}`; $('remoteModal').classList.remove('hidden');}); $('closeRemoteBtn').addEventListener('click',()=>$('remoteModal').classList.add('hidden'));
applyDisplayMode();
window.addEventListener('storage', e => { if (e.key==='karaoke-player-event' && e.newValue) { try { const msg=JSON.parse(e.newValue); if(msg.type==='queue'){ state.queue=msg.queue||[]; renderQueue(); } } catch {} } if(e.key==='karaoke-youtube-volume-v1'&&currentSong?.source==='youtube'){ const id=youtubeVideoId(currentSong.url),value=globalThis.KaraokeNormalization?.getYouTubeVolume(id); if(Number.isFinite(value))$('ytVolValue').textContent=`${value}%`; } });
channel?.addEventListener('message', event=>{ if(event.data?.type==='ended') advanceQueue(); });
window.addEventListener('message', e=>{ if(e.data?.type==='remoteNext') playRelative(1,true); if(e.data?.type==='remotePrevious') playRelative(-1,true); if(e.data?.type==='remoteSkip') advanceQueue(true,true); });
