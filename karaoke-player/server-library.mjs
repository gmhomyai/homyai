import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {pipeline} from 'node:stream';

const mime={'.mp3':'audio/mpeg','.wav':'audio/wav','.mid':'audio/midi','.midi':'audio/midi','.mp4':'video/mp4','.m4v':'video/mp4','.webm':'video/webm','.mpg':'video/mpeg','.mpeg':'video/mpeg','.avi':'video/x-msvideo'};
const MAX_FILES=15000;
const validExtension=name=>Object.hasOwn(mime,path.extname(name).toLowerCase());
const within=(root,candidate)=>{const rel=path.relative(root,candidate);return rel!==''&&!rel.startsWith('..'+path.sep)&&rel!=='..'&&!path.isAbsolute(rel);};
const reply=(res,status,data)=>{if(res.headersSent||res.writableEnded||res.destroyed){try{res.end();}catch{}return;}res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(data));};
export function createLibrary(root=path.join(os.homedir(),'Karaoke','Songs'),transform=null){
 let cached=null,cachedAt=0,inFlight=null;
 async function rootPath(){return fs.promises.realpath(root);}
 async function scan(){
  const base=await rootPath(),candidates=[];let truncated=false;const pending=[base];
  while(pending.length&&!truncated){const dir=pending.pop();let entries;try{entries=await fs.promises.readdir(dir,{withFileTypes:true});}catch{continue;}
   for(const entry of entries){if(entry.isSymbolicLink())continue;const full=path.join(dir,entry.name);if(entry.isDirectory()){pending.push(full);continue;}if(!entry.isFile()||!validExtension(entry.name))continue;
    const rel=path.relative(base,full),id=Buffer.from(rel,'utf8').toString('base64url');if(id.length>2048)continue;
    candidates.push({full,id,name:entry.name});
    if(candidates.length>=MAX_FILES){truncated=true;break;}
   }
  }
  const songs=[];
  for(let i=0;i<candidates.length;i+=32){const rows=await Promise.all(candidates.slice(i,i+32).map(async entry=>{try{const stat=await fs.promises.lstat(entry.full);if(!stat.isFile()||stat.isSymbolicLink())return null;return {id:`server:${entry.id}`,source:'server',title:path.parse(entry.name).name.replace(/[_-]+/g,' ').trim()||entry.name,meta:`เซิร์ฟเวอร์ · ${path.extname(entry.name).slice(1).toUpperCase()}`,code:path.parse(entry.name).name,fileName:entry.name,url:`/api/library/stream/${entry.id}`,updatedAt:stat.mtimeMs};}catch{return null;}}));songs.push(...rows.filter(Boolean));}
  songs.sort((a,b)=>b.updatedAt-a.updatedAt||a.title.localeCompare(b.title,'th'));return {songs,truncated};
 }
 async function resolve(token){
  if(!/^[A-Za-z0-9_-]{1,2048}$/.test(token))return null;
  const rel=Buffer.from(token,'base64url').toString('utf8');if(!rel||Buffer.from(rel,'utf8').toString('base64url')!==token||path.isAbsolute(rel)||rel.includes('\0')||!validExtension(rel))return null;
  const base=await rootPath(),candidate=path.resolve(base,rel);if(!within(base,candidate))return null;
  // Reject links at every level before resolving, including linked subfolders.
  let current=base;for(const part of path.relative(base,candidate).split(path.sep)){current=path.join(current,part);const info=await fs.promises.lstat(current);if(info.isSymbolicLink())return null;}
  const real=await fs.promises.realpath(candidate);if(!within(base,real))return null;const stat=await fs.promises.stat(real);return stat.isFile()?{file:real,stat}:null;
 }
 async function handle(req,res,pathname){
  if(pathname==='/api/library'&&req.method==='GET'){try{const refresh=new URL(req.url,'http://localhost').searchParams.get('refresh')==='1';if(refresh||!cached||Date.now()-cachedAt>60000){if(!inFlight)inFlight=scan().then(data=>{cached=data;cachedAt=Date.now();return data;}).finally(()=>{inFlight=null;});await inFlight;}const payload=transform?{...cached,songs:await transform(cached.songs)}:cached;reply(res,200,payload);}catch(e){if(e.code==='ENOENT')reply(res,200,{songs:[],truncated:false,notice:'ไม่พบโฟลเดอร์เพลงบนเซิร์ฟเวอร์'});else reply(res,500,{error:'อ่านคลังเพลงบนเซิร์ฟเวอร์ไม่ได้'});}return true;}
  if(!pathname.startsWith('/api/library/stream/'))return false;
  if(!['GET','HEAD'].includes(req.method)){reply(res,405,{error:'Method not allowed'});return true;}
  try{const found=await resolve(pathname.slice('/api/library/stream/'.length));if(!found){reply(res,404,{error:'ไม่พบเพลง'});return true;}
   const {file,stat}=found,size=stat.size;let start=0,end=size-1,status=200;
   if(req.headers.range){const m=/^bytes=(\d*)-(\d*)$/.exec(req.headers.range);if(!m||(!m[1]&&!m[2])||size===0){res.writeHead(416,{'Content-Range':`bytes */${size}`});res.end();return true;}if(!m[1]){const suffix=Number(m[2]);if(!Number.isSafeInteger(suffix)||suffix<=0){res.writeHead(416,{'Content-Range':`bytes */${size}`});res.end();return true;}start=Math.max(0,size-suffix);}else{start=Number(m[1]);if(m[2])end=Number(m[2]);}if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start>=size||start>end){res.writeHead(416,{'Content-Range':`bytes */${size}`});res.end();return true;}end=Math.min(end,size-1);status=206;}
   const headers={'Content-Type':mime[path.extname(file).toLowerCase()],'Accept-Ranges':'bytes','Content-Length':size===0?0:end-start+1,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'};if(status===206)headers['Content-Range']=`bytes ${start}-${end}/${size}`;if(res.headersSent||res.writableEnded||res.destroyed)return true;res.writeHead(status,headers);res.on('error',()=>{});if(req.method==='HEAD'||size===0){res.end();return true;}pipeline(fs.createReadStream(file,{start,end}),res,()=>{});return true;
  }catch(e){reply(res,e.code==='ENOENT'?404:500,{error:'เปิดไฟล์เพลงไม่ได้'});return true;}
 }
 return {scan,resolve,handle};
}
