import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
import os from 'node:os';
import {handleAccount,authenticatedUser,rejectUnsafeMutation,publicUser,usePoints,recordVisit,getVisitStats,createRemoteToken,resolveRemoteToken} from '../karaoke-auth/player-access.mjs';
import {createLibrary} from './server-library.mjs';
import {handlePlaylists} from '../karaoke-auth/playlists.mjs';
import {handleAdmin,applySongOverrides} from '../karaoke-auth/admin.mjs';
import {handleConvert} from './convert-jobs.mjs';
import { execFile, spawn } from 'node:child_process';
import { resolveCname } from 'node:dns/promises';
import {recordSharedQuery} from './shared-search.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT || 8787);
const configPath = path.join(root, 'youtube-config.json');
const dataPath = process.env.KARAOKE_DATA_PATH || path.join(root, 'karaoke-data.json');
const localFfmpeg = process.platform === 'win32' ? path.join(root, 'tools', 'ffmpeg', 'bin', 'ffmpeg.exe') : path.join(root, 'tools', 'ffmpeg', 'bin', 'ffmpeg');
const ffmpegCommand = fs.existsSync(localFfmpeg) ? localFfmpeg : 'ffmpeg';
const remoteState = {catalog:[],queue:[],history:[],current:null,command:null,seq:0};
const remoteEvents = new Map();
const remoteRoom = value => String(value||'main').replace(/[^a-zA-Z0-9_-]/g,'').slice(0,40)||'main';
function pushRemoteEvent(room,type,payload={}) { const list=remoteEvents.get(room)||[]; list.push({id:Date.now()+Math.random(),type,payload}); remoteEvents.set(room,list.slice(-100)); }
const remoteEventTypes = {pause:'togglePause',previous:'previous',next:'next',skip:'skip',stop:'stop',volumeUp:'volumeUp',volumeDown:'volumeDown'};
let remoteCatalogSeed=null;
async function ensureRemoteCatalog(){if(remoteState.catalog.length)return;if(!remoteCatalogSeed)remoteCatalogSeed=library.scan().then(({songs})=>{if(!remoteState.catalog.length)remoteState.catalog=songs;}).catch(()=>{}).finally(()=>{remoteCatalogSeed=null;});await remoteCatalogSeed;}
const library = createLibrary(process.env.KARAOKE_LIBRARY_ROOT || undefined, async songs => {
  try { return await applySongOverrides(songs); } catch { return songs; }
}, {ffmpeg: ffmpegCommand, cacheDir: path.join(root, 'runtime', 'transcoded')});
let youtubeKey = process.env.YOUTUBE_API_KEY || '';
if (!youtubeKey && fs.existsSync(configPath)) { try { youtubeKey = JSON.parse(fs.readFileSync(configPath, 'utf8')).youtubeApiKey || ''; } catch {} }
let stats = {searches:[], popular:{}, youtubeCache:{}};
if (fs.existsSync(dataPath)) { try { stats = {...stats, ...JSON.parse(fs.readFileSync(dataPath, 'utf8'))}; } catch {} }
function saveStats() { try { fs.writeFileSync(dataPath, JSON.stringify(stats, null, 2), 'utf8'); } catch {} }
async function fetchYouTube(query) {
  const api = `https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&maxResults=10&q=${encodeURIComponent(query)}&key=${encodeURIComponent(youtubeKey)}`;
  const response = await fetch(api);
  const data = await response.json();
  const items = (data.items||[]).filter(x=>x.id?.videoId).map(x=>({id:x.id.videoId,title:x.snippet.title,channelTitle:x.snippet.channelTitle}));
  if(response.ok){stats.youtubeCache[query.toLowerCase()]={at:Date.now(),items};recordSharedQuery(stats,query);saveStats();}
  return {ok:response.ok,items,error:data.error?.message||'YouTube API error'};
}
function json(res, code, data) { res.writeHead(code, {'Content-Type':'application/json; charset=utf-8'}); res.end(JSON.stringify(data)); }
const types = {'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json'};
const publicFiles = new Set(['index.html','player.html','remote.html','mobile.html','setup.html','app.js','player.js','remote.js','mobile.js','button-highlight.js','tempo.js','normalization.js','styles.css','mobile.css']);
const publicRemoteGet = new Set(['/karaoke-player/remote.html','/karaoke-player/remote.js','/karaoke-player/mobile.html','/karaoke-player/mobile.js','/karaoke-player/mobile.css','/karaoke-player/styles.css','/karaoke-player/button-highlight.js','/api/remote/state','/api/remote/events','/api/remote/search','/api/remote/session']);
const server = http.createServer(async(req,res)=>{
  let pathname;try{pathname=decodeURIComponent(new URL(req.url, `http://${req.headers.host}`).pathname);}catch{return json(res,400,{error:'Bad request'});}
  const visitPages=new Set(['/account','/account/','/account/password','/account/password/','/karaoke-player','/karaoke-player/','/karaoke-player/index.html','/karaoke-player/player.html','/karaoke-player/remote.html','/karaoke-player/mobile.html','/karaoke-player/setup.html','/admin','/admin/']);
  if(req.method==='GET'&&visitPages.has(pathname))recordVisit(req).catch(()=>{});
  // Phones opening the main link land straight on the mobile player.
  // ?desktop=1 forces the desktop/control page on a phone.
  if(req.method==='GET'&&['/karaoke-player','/karaoke-player/','/karaoke-player/index.html'].includes(pathname)){
    const requestUrl=new URL(req.url,`http://${req.headers.host}`);
    const mobile=/Android|iPhone|iPad|iPod|Mobile|Windows Phone/i.test(String(req.headers['user-agent']||''));
    if(mobile&&requestUrl.searchParams.get('desktop')!=='1'){
      requestUrl.pathname='/karaoke-player/mobile.html';
      res.writeHead(303,{'Location':requestUrl.pathname+requestUrl.search,'Cache-Control':'no-store','Vary':'User-Agent'});
      return res.end();
    }
  }
  try{if(await handleAccount(req,res,pathname))return;}catch{ return json(res,503,{error:'ระบบสมาชิกไม่พร้อมใช้งาน'}); }
  let user;try{user=await authenticatedUser(req);}catch{return json(res,503,{error:'ระบบสมาชิกไม่พร้อมใช้งาน'});}
  const publicRemote = (req.method==='GET'&&publicRemoteGet.has(pathname)) || (req.method==='POST'&&pathname==='/api/remote/action');
  if(!user&&!publicRemote){if(req.method==='GET'&&!pathname.startsWith('/api/')){res.writeHead(303,{'Location':'/account','Cache-Control':'no-store'});return res.end();}return json(res,401,{error:'กรุณาเข้าสู่ระบบ'});}
  if(rejectUnsafeMutation(req,res))return;
  if(['/api/youtube-key','/api/restart','/api/convert/info','/api/convert/start','/api/convert/status','/api/convert/open'].includes(pathname)&&user.role!=='admin')return json(res,403,{error:'เฉพาะผู้ดูแลระบบ'});
  if(pathname==='/api/session'&&req.method==='GET')return json(res,200,{user:publicUser(user)});
  if(pathname==='/api/remote/session'&&req.method==='GET')return json(res,200,{user:publicUser(user)});
  if(pathname==='/api/visits'&&req.method==='GET'){try{return json(res,200,await getVisitStats());}catch{return json(res,200,{today:0,total:0});}}
  if(pathname==='/api/points/use'&&req.method==='POST'){
   if(user.role==='guest')return json(res,403,{error:'ผู้เข้าชมไม่สามารถใช้แต้มได้'});
   if(user.role!=='member')return json(res,200,{ok:true,points:user.points});
   let data;try{let raw='';for await(const part of req){raw+=part;if(raw.length>4096)break;}data=JSON.parse(raw);}catch{return json(res,400,{error:'ข้อมูลไม่ถูกต้อง'});}
   if(!['search','play'].includes(data?.kind))return json(res,400,{error:'ประเภทการใช้แต้มไม่ถูกต้อง'});
   try{const points=await usePoints(user.id,data.kind);return json(res,200,{ok:true,points});}
   catch(error){if(error.message==='NOT_ENOUGH_POINTS')return json(res,402,{error:'แต้มไม่เพียงพอ',points:error.points});console.error('Points error:',error.code||error.message);return json(res,500,{error:'ระบบแต้มขัดข้อง'});}
  }
  if(pathname.startsWith('/admin-api/'))return handleAdmin(req,res,pathname,user,library);
  if(['/admin','/admin/','/admin.html','/admin.js','/admin.css'].includes(pathname)){
   if(user.role!=='admin'){
    if(req.method==='GET'&&!pathname.endsWith('.js')&&!pathname.endsWith('.css')){res.writeHead(303,{'Location':'/karaoke-player/','Cache-Control':'no-store'});return res.end();}
    return json(res,403,{error:'เฉพาะผู้ดูแลระบบ'});
   }
   const name=pathname.endsWith('.js')?'admin.js':pathname.endsWith('.css')?'admin.css':'admin.html';
   const file=path.join(root,name);
   fs.stat(file,(err,stat)=>{if(err||!stat.isFile()){res.writeHead(404);return res.end('Not found');}res.writeHead(200,{'Content-Type':types[path.extname(file).toLowerCase()]||'application/octet-stream','Cache-Control':'no-store','Content-Security-Policy':"default-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",'X-Content-Type-Options':'nosniff'});fs.createReadStream(file).pipe(res);});
   return;
  }
  if(await handleConvert(req,res,pathname,user))return;
  if(await handlePlaylists(req,res,pathname,user,library))return;
  if(await library.handle(req,res,pathname))return;
  if (pathname === '/api/remote/state' && req.method === 'GET') { ensureRemoteCatalog().finally(()=>{res.writeHead(200,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(remoteState));}); return; }
  if (pathname === '/api/connect-info' && req.method === 'GET') { const hosts=Object.values(os.networkInterfaces()).flat().filter(x=>x&&x.family==='IPv4'&&!x.internal).map(x=>x.address); res.writeHead(200,{'Content-Type':'application/json; charset=utf-8'}); return res.end(JSON.stringify({hosts,port:candidatePort})); }
  if (pathname === '/api/remote/catalog' && req.method === 'POST') { let body=''; req.on('data',c=>body+=c); req.on('end',()=>{try{remoteState.catalog=JSON.parse(body).catalog||[];res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({ok:true}));}catch{res.writeHead(400);res.end('Bad request');}}); return; }
  if (pathname === '/api/remote/action' && req.method === 'POST') { let body=''; req.setEncoding('utf8'); req.on('data',c=>{body+=c;if(body.length>20000)req.destroy();}); req.on('end',()=>{try{const data=JSON.parse(body);const hasRoom=typeof data.room==='string'&&!!data.room.trim();const room=remoteRoom(data.room);const command={...data,seq:++remoteState.seq};if(hasRoom)command.room=room;else delete command.room;remoteState.command=command;if(hasRoom){const type=remoteEventTypes[data.action];if(type)pushRemoteEvent(room,type,{});if(data.action==='play'&&data.song)pushRemoteEvent(room,'play',{song:data.song});}res.writeHead(200,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify({ok:true,seq:command.seq}));}catch{res.writeHead(400,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify({error:'Bad request'}));}}); return; }
  if (pathname === '/api/remote/event' && req.method === 'POST') { let body=''; req.on('data',c=>body+=c); req.on('end',()=>{try{const data=JSON.parse(body);if(data.type==='queue')remoteState.queue=data.queue||[];if(data.type==='play')remoteState.current=data.song||null;if(data.type==='history')remoteState.history=data.history||[];res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({ok:true}));}catch{res.writeHead(400);res.end('Bad request');}}); return; }
  if (pathname === '/api/stats' && req.method === 'GET') { const popular=Object.values(stats.popular).filter(s=>['server','youtube'].includes(s.source)).sort((a,b)=>b.plays-a.plays).slice(0,20); return json(res,200,{popular}); }
  if (pathname === '/api/stats/play' && req.method === 'POST') { let body=''; req.on('data',c=>{body+=c;if(body.length>4096)req.destroy();}); req.on('end',async()=>{try{const s=JSON.parse(body).song||{},id=typeof s.id==='string'?s.id:'',m=/^(server|youtube):([A-Za-z0-9_-]{1,2048})$/.exec(id);if(!m||m[1]!==s.source||(m[1]==='youtube'&&!/^[A-Za-z0-9_-]{11}$/.test(m[2]))||(m[1]==='server'&&!await library.resolve(m[2])))return json(res,400,{error:'ข้อมูลเพลงไม่ถูกต้อง'});const title=typeof s.title==='string'?s.title.slice(0,200):id;const old=stats.popular[id]||{id,title,source:m[1],plays:0};old.title=title;old.plays++;old.lastPlayed=Date.now();stats.popular[id]=old;saveStats();json(res,200,{ok:true});}catch{json(res,400,{error:'Bad request'});}}); return; }
  if (pathname === '/api/remote/push' && req.method === 'POST') {
    let body=''; req.setEncoding('utf8'); req.on('data', chunk => { body += chunk; if (body.length > 20000) req.destroy(); });
    req.on('end', () => { try { const data=JSON.parse(body); pushRemoteEvent(remoteRoom(data.room),data.type,data.payload||{}); res.writeHead(200,{'Content-Type':'application/json; charset=utf-8'}); res.end(JSON.stringify({ok:true})); } catch(error) { res.writeHead(400,{'Content-Type':'application/json; charset=utf-8'}); res.end(JSON.stringify({error:error.message})); } }); return;
  }
  if (pathname === '/api/remote/events' && req.method === 'GET') { const url=new URL(req.url, `http://${req.headers.host}`), room=remoteRoom(url.searchParams.get('room')), after=Number(url.searchParams.get('after')||0); const events=(remoteEvents.get(room)||[]).filter(event=>event.id>after); res.writeHead(200,{'Content-Type':'application/json; charset=utf-8'}); res.end(JSON.stringify({events})); return; }
  if (pathname === '/api/remote/pair' && req.method === 'POST') { if(!['member','admin'].includes(user.role))return json(res,403,{error:'เฉพาะสมาชิกหรือแอดมินที่ล็อกอินแล้วจับคู่รีโมทได้'}); return json(res,200,{token:createRemoteToken(user)}); }
  if (pathname === '/api/remote/search' && req.method === 'GET') {
    const url=new URL(req.url, `http://${req.headers.host}`), token=url.searchParams.get('token')||'', auth=resolveRemoteToken(token);
    if(!auth||!['member','admin'].includes(auth.role))return json(res,403,{error:'สแกน QR ใหม่จากหน้าควบคุมที่ล็อกอินด้วยบัญชีสมาชิก/แอดมินก่อนค้นหา YouTube'});
    if(!youtubeKey)return json(res,503,{error:'ยังไม่ได้ตั้งค่า YOUTUBE_API_KEY'});
    const query=url.searchParams.get('q')?.trim();
    if(!query)return json(res,400,{error:'ต้องระบุคำค้นหา'});
    if(query.length>200)return json(res,400,{error:'คำค้นยาวเกิน 200 ตัวอักษร'});
    try{
      const cache=stats.youtubeCache[query.toLowerCase()];
      const result=cache&&Date.now()-cache.at<86400000?{ok:true,items:cache.items}:await fetchYouTube(query);
      if(!result.ok)return json(res,502,{error:result.error});
      let points;
      if(auth.role==='member'){
        try{points=await usePoints(auth.userId,'search');}
        catch(error){if(error.message==='NOT_ENOUGH_POINTS')return json(res,402,{error:'แต้มไม่เพียงพอ',points:error.points});throw error;}
      }
      return json(res,200,{items:result.items,cached:!!cache,points});
    }catch(error){return json(res,502,{error:error.message});}
  }
  if (pathname === '/api/ffmpeg-status') { execFile(ffmpegCommand,['-version'],{windowsHide:true},(error,stdout)=>{res.writeHead(200,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify({available:!error,local:ffmpegCommand===localFfmpeg,version:!error?stdout.split('\n')[0].trim():''}));}); return; }
  if (pathname === '/api/restart' && req.method === 'POST') { res.writeHead(200,{'Content-Type':'application/json; charset=utf-8'}); res.end(JSON.stringify({ok:true})); setTimeout(()=>{ const child=spawn(process.execPath,[process.argv[1]],{cwd:root,env:process.env,detached:true,stdio:'ignore',windowsHide:false}); child.unref(); process.exit(0); },200); return; }
  if (pathname === '/api/youtube-key' && req.method === 'POST') {
    let body=''; req.setEncoding('utf8'); req.on('data', chunk => { body += chunk; if (body.length > 10000) req.destroy(); });
    req.on('end', () => { try { const key=JSON.parse(body).key?.trim(); if (!key) throw new Error('ต้องระบุ API Key'); youtubeKey=key; fs.writeFileSync(configPath, JSON.stringify({youtubeApiKey:key}, null, 2), 'utf8'); res.writeHead(200, {'Content-Type':'application/json; charset=utf-8'}); res.end(JSON.stringify({ok:true})); } catch(error) { res.writeHead(400, {'Content-Type':'application/json; charset=utf-8'}); res.end(JSON.stringify({error:error.message})); } });
    return;
  }
  if (pathname === '/api/youtube-download' && req.method === 'POST') {
    if (user.role === 'guest') return json(res,403,{error:'ผู้เข้าชมไม่สามารถดาวน์โหลดได้'});
    let body=''; req.setEncoding('utf8'); req.on('data', c => { body += c; if (body.length > 10000) req.destroy(); });
    req.on('end', async () => {
      try {
        const { videoId } = JSON.parse(body || '{}');
        if (!videoId || !/^[A-Za-z0-9_-]{11}$/.test(videoId)) throw new Error('videoId ไม่ถูกต้อง');
        const libraryRoot = process.env.KARAOKE_LIBRARY_ROOT || path.join(os.homedir(), 'Karaoke', 'Songs');
        const outDir = path.join(libraryRoot, 'YouTube');
        fs.mkdirSync(outDir, { recursive: true });
        const yt = path.join(__dirname, 'tools', 'yt-dlp', 'yt-dlp.exe');
        if (!fs.existsSync(yt)) throw new Error('ไม่พบ yt-dlp');
        const url = `https://www.youtube.com/watch?v=${videoId}`;
        const args = ['--no-playlist','--restrict-filenames','--ffmpeg-location', localFfmpeg, '-f', 'bestvideo[ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/best', '--merge-output-format', 'mp4', '-o', path.join(outDir, '%(title)s.%(ext)s'), url];
        await new Promise((resolve, reject) => {
          const child = spawn(yt, args, { windowsHide: true, stdio: ['ignore','pipe','pipe'] });
          let err=''; child.stderr.on('data', d => { err += d; });
          child.on('error', reject);
          child.on('close', code => { if (code !== 0) reject(new Error(err.slice(-500) || `yt-dlp exit ${code}`)); else resolve(); });
        });
        return json(res, 200, { ok: true, folder: 'YouTube' });
      } catch (e) { return json(res, 500, { error: e.message }); }
    });
    return;
  }
    if (pathname === '/api/youtube-search') {
    if(user.role==='guest')return json(res,403,{error:'ผู้เข้าชมไม่สามารถค้นหา YouTube ได้'});
    const query = new URL(req.url, `http://${req.headers.host}`).searchParams.get('q')?.trim();
    if (!youtubeKey) { res.writeHead(503, {'Content-Type':'application/json; charset=utf-8'}); return res.end(JSON.stringify({error:'ยังไม่ได้ตั้งค่า YOUTUBE_API_KEY'})); }
    if (!query) { res.writeHead(400, {'Content-Type':'application/json; charset=utf-8'}); return res.end(JSON.stringify({error:'ต้องระบุคำค้นหา'})); }
    if(query.length>200)return json(res,400,{error:'คำค้นยาวเกิน 200 ตัวอักษร'});
    const cache=stats.youtubeCache[query.toLowerCase()]; if(cache && Date.now()-cache.at<86400000){recordSharedQuery(stats,query);saveStats();return json(res,200,{items:cache.items,cached:true});}
    try{const result=await fetchYouTube(query);return json(res,result.ok?200:502,result.ok?{items:result.items,cached:false}:{error:result.error});}catch(error){return json(res,502,{error:error.message});}
  }
  const relativePath = pathname.replace(/^\/karaoke-player\/?/, '').replace(/^\/+/, '');
  const relative = !relativePath ? 'index.html' : relativePath;
  if (!publicFiles.has(relative)) { res.writeHead(404); return res.end('Not found'); }
  const file = path.join(root, relative);
  fs.stat(file,(err,stat)=>{ if(err || !stat.isFile()){res.writeHead(404);return res.end('Not found');} res.writeHead(200,{'Content-Type':types[path.extname(file).toLowerCase()]||'application/octet-stream','Cache-Control':'no-store'}); fs.createReadStream(file).pipe(res); });
});

function listen(candidate) {
  server.listen(candidate, '0.0.0.0', () => console.log(`Karaoke Player: http://localhost:${candidate}/karaoke-player/`));
}

server.on('error', error => {
  if (error.code === 'EADDRINUSE') {
    const next = candidatePort + 1;
    console.log(`พอร์ต ${candidatePort} ถูกใช้งานอยู่ กำลังลองพอร์ต ${next}`);
    candidatePort = next;
    listen(candidatePort);
  } else {
    throw error;
  }
});

function readTunnelSettings() {
  const configPath = path.join(root, 'online-config.json');
  const config = fs.existsSync(configPath) ? JSON.parse(fs.readFileSync(configPath, 'utf8')) : {};
  const cloudflareConfig = path.join(os.homedir(), '.cloudflared', 'config.yml');
  let tunnelName = 'karaoke';
  let hostname = '';
  if (fs.existsSync(cloudflareConfig)) {
    const text = fs.readFileSync(cloudflareConfig, 'utf8');
    tunnelName = text.match(/^tunnel:\s*(\S+)/m)?.[1] || tunnelName;
    hostname = text.match(/hostname:\s*(\S+)/m)?.[1] || '';
  }
  hostname = process.env.KARAOKE_PUBLIC_HOSTNAME || config.publicHostname || hostname;
  return {
    webhook: String(config.discordWebhook || process.env.DISCORD_WEBHOOK_URL || '').trim(),
    cloudflared: process.env.CLOUDFLARED_PATH || 'C:\\Program Files (x86)\\cloudflared\\cloudflared.exe',
    tunnelName,
    hostname: hostname.replace(/^https?:\/\//, '').replace(/\/+$/, '')
  };
}

async function namedTunnelReady(hostname) {
  if (!hostname) return false;
  try {
    const names = await resolveCname(hostname);
    return names.some(name => /\.cfargotunnel\.com\.?$/i.test(name));
  } catch {
    return false;
  }
}

async function startTunnel(port) {
  const settings = readTunnelSettings();
  if (!settings.webhook.startsWith('https://discord.com/api/webhooks/')) { console.error('Missing Discord webhook; tunnel not started.'); return; }
  if (!fs.existsSync(settings.cloudflared)) { console.error(`cloudflared not found: ${settings.cloudflared}`); return; }
  let mode = String(process.env.KARAOKE_TUNNEL_MODE || 'auto').toLowerCase();
  if (!['auto', 'named', 'quick'].includes(mode)) mode = 'auto';
  if (mode === 'auto') mode = await namedTunnelReady(settings.hostname) ? 'named' : 'quick';
  if (mode === 'named' && !settings.hostname) mode = 'quick';
  const statePath = path.join(root, 'online-tunnel-state.json');
  let state = {};
  try { state = JSON.parse(fs.readFileSync(statePath, 'utf8')); } catch {}
  let currentChild = null;
  console.log(`[${new Date().toISOString()}] Tunnel mode: ${mode}${mode === 'named' ? ` (${settings.hostname})` : ''}`);

  async function announce(url) {
    const link = `${url.replace(/\/+$/, '')}/karaoke-player/`;
    const content = `🎵 HOMYAI PLAYER ออนไลน์แล้ว\n[HOMYAI PLAYER](${link})`;
    const body = JSON.stringify({ content });
    const headers = { 'Content-Type': 'application/json' };
    try {
      if (state.messageId) {
        const edit = await fetch(`${settings.webhook}/messages/${state.messageId}`, { method: 'PATCH', headers, body });
        if (edit.ok || ![401, 403, 404].includes(edit.status)) { console.log(`[${new Date().toISOString()}] Discord updated ${edit.status} -> ${link}`); return; }
        console.warn(`[${new Date().toISOString()}] Discord edit failed (${edit.status}), creating a new message`);
      }
      const response = await fetch(`${settings.webhook}?wait=true`, { method: 'POST', headers, body });
      const data = await response.json().catch(() => null);
      if (response.ok && data?.id) {
        state.messageId = data.id;
        try { fs.writeFileSync(statePath, JSON.stringify(state, null, 2), 'utf8'); } catch {}
        console.log(`[${new Date().toISOString()}] Discord created ${response.status} -> ${link}`);
      } else {
        console.error(`[${new Date().toISOString()}] Discord create failed ${response.status}: ${JSON.stringify(data)}`);
      }
    } catch (error) {
      console.error(`[${new Date().toISOString()}] Discord notify failed: ${error.message}`);
    }
  }

  function run() {
    let args;
    if (mode === 'named') {
      args = ['tunnel', '--no-autoupdate', 'run', settings.tunnelName];
    } else {
      // Ignore ~/.cloudflared/config.yml (its credentials break account-less Quick Tunnels).
      const quickConfig = path.join(root, 'runtime', 'cloudflared-quick.yml');
      fs.mkdirSync(path.dirname(quickConfig), { recursive: true });
      if (!fs.existsSync(quickConfig)) fs.writeFileSync(quickConfig, '# Empty config for Cloudflare Quick Tunnel\n', 'utf8');
      args = ['tunnel', '--no-autoupdate', '--config', quickConfig, '--url', `http://127.0.0.1:${port}`];
    }
    const child = spawn(settings.cloudflared, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    currentChild = child;
    let announcedUrl = mode === 'named' ? `https://${settings.hostname}` : '';
    let buffered = '';
    if (announcedUrl) announce(announcedUrl);
    const consume = chunk => {
      const text = chunk.toString().replace(/\x1B\[[0-9;]*[A-Za-z]/g, '').replace(/\r/g, '');
      process.stdout.write(text);
      buffered = (buffered + text).slice(-8000);
      if (!announcedUrl) {
        const match = buffered.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/i);
        if (match) { announcedUrl = match[0]; announce(match[0]); }
      }
    };
    child.stdout.on('data', consume);
    child.stderr.on('data', consume);
    child.on('error', error => console.error(`[${new Date().toISOString()}] cloudflared error: ${error.message}`));
    child.on('exit', code => {
      if (currentChild !== child) return;
      currentChild = null;
      console.error(`[${new Date().toISOString()}] cloudflared exited (${code}), retrying in 5s`);
      setTimeout(run, 5000);
    });
  }

  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.on(signal, () => { try { currentChild?.kill(); } catch {} process.exit(0); });
  }
  process.on('exit', () => { try { currentChild?.kill(); } catch {} });
  run();
}

let candidatePort = port;
listen(candidatePort);
startTunnel(candidatePort);
