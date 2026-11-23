import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT || 8787);
const configPath = path.join(root, 'youtube-config.json');
const dataPath = path.join(root, 'karaoke-data.json');
const localFfmpeg = process.platform === 'win32' ? path.join(root, 'tools', 'ffmpeg', 'bin', 'ffmpeg.exe') : path.join(root, 'tools', 'ffmpeg', 'bin', 'ffmpeg');
const ffmpegCommand = fs.existsSync(localFfmpeg) ? localFfmpeg : 'ffmpeg';
const remoteState = {catalog:[],queue:[],history:[],current:null,command:null,seq:0};
const remoteEvents = new Map();
let youtubeKey = process.env.YOUTUBE_API_KEY || '';
if (!youtubeKey && fs.existsSync(configPath)) { try { youtubeKey = JSON.parse(fs.readFileSync(configPath, 'utf8')).youtubeApiKey || ''; } catch {} }
let stats = {searches:[], popular:{}, youtubeCache:{}};
if (fs.existsSync(dataPath)) { try { stats = {...stats, ...JSON.parse(fs.readFileSync(dataPath, 'utf8'))}; } catch {} }
function saveStats() { try { fs.writeFileSync(dataPath, JSON.stringify(stats, null, 2), 'utf8'); } catch {} }
function json(res, code, data) { res.writeHead(code, {'Content-Type':'application/json; charset=utf-8'}); res.end(JSON.stringify(data)); }
const types = {'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json'};
import { execFile, spawn } from 'node:child_process';
const server = http.createServer((req,res)=>{
  const pathname = decodeURIComponent(new URL(req.url, `http://${req.headers.host}`).pathname);
  if (pathname === '/api/remote/state' && req.method === 'GET') { res.writeHead(200,{'Content-Type':'application/json; charset=utf-8'}); return res.end(JSON.stringify(remoteState)); }
  if (pathname === '/api/connect-info' && req.method === 'GET') { const hosts=Object.values(os.networkInterfaces()).flat().filter(x=>x&&x.family==='IPv4'&&!x.internal).map(x=>x.address); res.writeHead(200,{'Content-Type':'application/json; charset=utf-8'}); return res.end(JSON.stringify({hosts,port:candidatePort})); }
  if (pathname === '/api/remote/catalog' && req.method === 'POST') { let body=''; req.on('data',c=>body+=c); req.on('end',()=>{try{remoteState.catalog=JSON.parse(body).catalog||[];res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({ok:true}));}catch{res.writeHead(400);res.end('Bad request');}}); return; }
  if (pathname === '/api/remote/action' && req.method === 'POST') { let body=''; req.on('data',c=>body+=c); req.on('end',()=>{try{const data=JSON.parse(body);remoteState.command={...data,seq:++remoteState.seq};res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({ok:true}));}catch{res.writeHead(400);res.end('Bad request');}}); return; }
  if (pathname === '/api/remote/event' && req.method === 'POST') { let body=''; req.on('data',c=>body+=c); req.on('end',()=>{try{const data=JSON.parse(body);if(data.type==='queue')remoteState.queue=data.queue||[];if(data.type==='play')remoteState.current=data.song||null;if(data.type==='history')remoteState.history=data.history||[];res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({ok:true}));}catch{res.writeHead(400);res.end('Bad request');}}); return; }
  if (pathname === '/api/stats' && req.method === 'GET') { const popular=Object.values(stats.popular).sort((a,b)=>b.plays-a.plays).slice(0,20); return json(res,200,{searches:stats.searches.slice(0,20),popular}); }
  if (pathname === '/api/stats/search' && req.method === 'POST') { let body=''; req.on('data',c=>body+=c); req.on('end',()=>{try{const data=JSON.parse(body),query=String(data.query||'').trim();if(query){stats.searches=[{query,at:Date.now()},...stats.searches.filter(x=>x.query!==query)].slice(0,100);saveStats();}json(res,200,{ok:true});}catch{json(res,400,{error:'Bad request'});}}); return; }
  if (pathname === '/api/stats/play' && req.method === 'POST') { let body=''; req.on('data',c=>body+=c); req.on('end',()=>{try{const s=JSON.parse(body).song||{},id=String(s.id||'');if(id){const old=stats.popular[id]||{id,title:s.title||id,source:s.source||'local',plays:0};old.title=s.title||old.title;old.plays++;old.lastPlayed=Date.now();stats.popular[id]=old;saveStats();}json(res,200,{ok:true});}catch{json(res,400,{error:'Bad request'});}}); return; }
  if (pathname === '/api/remote/push' && req.method === 'POST') {
    let body=''; req.setEncoding('utf8'); req.on('data', chunk => { body += chunk; if (body.length > 20000) req.destroy(); });
    req.on('end', () => { try { const data=JSON.parse(body); const room=String(data.room||'main').replace(/[^a-zA-Z0-9_-]/g,'').slice(0,40)||'main'; const list=remoteEvents.get(room)||[]; list.push({id:Date.now()+Math.random(),type:data.type,payload:data.payload||{}}); remoteEvents.set(room,list.slice(-100)); res.writeHead(200,{'Content-Type':'application/json; charset=utf-8'}); res.end(JSON.stringify({ok:true})); } catch(error) { res.writeHead(400,{'Content-Type':'application/json; charset=utf-8'}); res.end(JSON.stringify({error:error.message})); } }); return;
  }
  if (pathname === '/api/remote/events' && req.method === 'GET') { const url=new URL(req.url, `http://${req.headers.host}`), room=String(url.searchParams.get('room')||'main').replace(/[^a-zA-Z0-9_-]/g,'').slice(0,40)||'main', after=Number(url.searchParams.get('after')||0); const events=(remoteEvents.get(room)||[]).filter(event=>event.id>after); res.writeHead(200,{'Content-Type':'application/json; charset=utf-8'}); res.end(JSON.stringify({events})); return; }
  if (pathname === '/api/ffmpeg-status') { execFile(ffmpegCommand,['-version'],{windowsHide:true},(error,stdout)=>{res.writeHead(200,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify({available:!error,local:ffmpegCommand===localFfmpeg,version:!error?stdout.split('\n')[0].trim():''}));}); return; }
  if (pathname === '/api/restart' && req.method === 'POST') { res.writeHead(200,{'Content-Type':'application/json; charset=utf-8'}); res.end(JSON.stringify({ok:true})); setTimeout(()=>{ const child=spawn(process.execPath,[process.argv[1]],{cwd:root,env:process.env,detached:true,stdio:'ignore',windowsHide:false}); child.unref(); process.exit(0); },200); return; }
  if (pathname === '/api/youtube-key' && req.method === 'POST') {
    let body=''; req.setEncoding('utf8'); req.on('data', chunk => { body += chunk; if (body.length > 10000) req.destroy(); });
    req.on('end', () => { try { const key=JSON.parse(body).key?.trim(); if (!key) throw new Error('ต้องระบุ API Key'); youtubeKey=key; fs.writeFileSync(configPath, JSON.stringify({youtubeApiKey:key}, null, 2), 'utf8'); res.writeHead(200, {'Content-Type':'application/json; charset=utf-8'}); res.end(JSON.stringify({ok:true})); } catch(error) { res.writeHead(400, {'Content-Type':'application/json; charset=utf-8'}); res.end(JSON.stringify({error:error.message})); } });
    return;
  }
  if (pathname === '/api/youtube-search') {
    const query = new URL(req.url, `http://${req.headers.host}`).searchParams.get('q')?.trim();
    if (!youtubeKey) { res.writeHead(503, {'Content-Type':'application/json; charset=utf-8'}); return res.end(JSON.stringify({error:'ยังไม่ได้ตั้งค่า YOUTUBE_API_KEY'})); }
    if (!query) { res.writeHead(400, {'Content-Type':'application/json; charset=utf-8'}); return res.end(JSON.stringify({error:'ต้องระบุคำค้นหา'})); }
    const cache=stats.youtubeCache[query.toLowerCase()]; if(cache && Date.now()-cache.at<86400000) return json(res,200,{items:cache.items,cached:true});
    const api = `https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&maxResults=10&q=${encodeURIComponent(query)}&key=${encodeURIComponent(youtubeKey)}`;
    fetch(api).then(r=>r.json().then(data=>({ok:r.ok,data}))).then(({ok,data})=>{ const items=(data.items||[]).filter(x=>x.id?.videoId).map(x=>({id:x.id.videoId,title:x.snippet.title,channelTitle:x.snippet.channelTitle})); if(ok){stats.youtubeCache[query.toLowerCase()]={at:Date.now(),items};saveStats();} json(res,ok?200:502,ok?{items,cached:false}:{error:data.error?.message||'YouTube API error'}); }).catch(error=>json(res,502,{error:error.message}));
    return;
  }
  const relativePath = pathname.replace(/^\/karaoke-player\/?/, '').replace(/^\/+/, '');
  const relative = !relativePath ? 'index.html' : relativePath;
  const file = path.resolve(root, relative);
  if (!file.startsWith(root)) { res.writeHead(403); return res.end('Forbidden'); }
  fs.stat(file,(err,stat)=>{ if(err || !stat.isFile()){res.writeHead(404);return res.end('Not found');} res.writeHead(200,{'Content-Type':types[path.extname(file).toLowerCase()]||'application/octet-stream'}); fs.createReadStream(file).pipe(res); });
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
let candidatePort = port;
listen(candidatePort);
