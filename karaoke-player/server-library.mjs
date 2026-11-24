import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {pipeline} from 'node:stream';
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';

const mime={'.mp3':'audio/mpeg','.wav':'audio/wav','.mid':'audio/midi','.midi':'audio/midi','.mp4':'video/mp4','.m4v':'video/mp4','.webm':'video/webm','.mpg':'video/mpeg','.mpeg':'video/mpeg','.avi':'video/x-msvideo'};
const NEEDS_TRANSCODE=new Set(['.mpg','.mpeg','.avi']);
const TRANSCODE_VERSION=1;
const MAX_FILES=15000;
const validExtension=name=>Object.hasOwn(mime,path.extname(name).toLowerCase());
const within=(root,candidate)=>{const rel=path.relative(root,candidate);return rel!==''&&!rel.startsWith('..'+path.sep)&&rel!=='..'&&!path.isAbsolute(rel);};
const reply=(res,status,data)=>{if(res.headersSent||res.writableEnded||res.destroyed){try{res.end();}catch{}return;}res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(data));};
export function createLibrary(root=path.join(os.homedir(),'Karaoke','Songs'),transform=null,options={}){
  const ffmpeg=options.ffmpeg||'ffmpeg';
  const cacheDir=options.cacheDir||path.join(os.tmpdir(),'homyai-karaoke-transcode');
  let cached=null,cachedAt=0,inFlight=null,activeTranscodes=0;
  const transcodes=new Map(),transcodeQueue=[];
  const MAX_ACTIVE_TRANSCODES=2;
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
  function cachePaths(token,stat){
   const key=createHash('sha256').update(`${TRANSCODE_VERSION}|${token}|${stat.size}|${Math.floor(stat.mtimeMs)}`).digest('hex').slice(0,32);
   const final=path.join(cacheDir,`${key}.mp4`);
   return {dir:cacheDir,final,temp:`${final}.part`};
  }
  async function probe(file){try{const stat=await fs.promises.stat(file);return stat.size>0?stat:null;}catch{return null;}}
  function publicStatus(record){
   return {state:record.state,progress:record.progress,elapsedMs:Date.now()-record.startedAt,message:record.message||''};
  }
  function startNextTranscode(){
   while(activeTranscodes<MAX_ACTIVE_TRANSCODES&&transcodeQueue.length){
    const token=transcodeQueue.shift(),record=transcodes.get(token);
    if(!record||record.state!=='queued')continue;
    activeTranscodes++;record.state='running';record.startedAt=Date.now();
    record.promise=runTranscode(record,record.file).then(final=>{
      record.state='done';record.progress=1;record.file=final;
      setTimeout(()=>{if(transcodes.get(token)===record)transcodes.delete(token);},60000).unref?.();
    }).catch(error=>{
      record.state='error';record.message=String(error?.message||error);
      setTimeout(()=>{if(transcodes.get(token)===record)transcodes.delete(token);},15000).unref?.();
    }).finally(()=>{activeTranscodes--;startNextTranscode();});
   }
  }
  async function runTranscode(record,file){
   await fs.promises.mkdir(record.dir,{recursive:true});
   await fs.promises.rm(record.temp,{force:true}).catch(()=>{});
   const args=['-hide_banner','-nostdin','-y','-progress','pipe:1','-nostats','-i',file,
     '-map','0:v:0','-map','0:a:0?',
     '-vf','scale=trunc(min(1280\\,iw)/2)*2:-2',
     '-c:v','libx264','-preset','veryfast','-crf','21','-pix_fmt','yuv420p',
     '-c:a','aac','-b:a','192k','-ar','48000','-ac','2',
     '-movflags','+faststart','-f','mp4',record.temp];
   return await new Promise((resolve,reject)=>{
    let child;
    try{child=spawn(ffmpeg,args,{windowsHide:true,stdio:['ignore','pipe','pipe']});}catch(error){reject(error);return;}
    let outTail='',errTail='';
    child.stdout?.setEncoding('utf8');child.stderr?.setEncoding('utf8');
    child.stdout?.on('data',text=>{
     outTail=(outTail+text).slice(-8192);
     for(const line of outTail.split(/\r?\n/)){
      const match=/^out_time_ms=(\d+)\s*$/.exec(line.trim());
      if(match&&record.durationMs>0)record.progress=Math.min(.99,Number(match[1])/1000/record.durationMs);
     }
    });
    child.stderr?.on('data',text=>{
     errTail=(errTail+text).slice(-16384);
     const duration=/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(errTail);
     if(duration)record.durationMs=(Number(duration[1])*3600+Number(duration[2])*60+Number(duration[3]))*1000;
     const lines=errTail.split(/\r?\n/).map(line=>line.trim()).filter(Boolean);
     if(lines.length)record.message=lines.at(-1).slice(0,240);
    });
    child.once('error',reject);
    child.once('close',async code=>{
     if(code!==0){
      await fs.promises.rm(record.temp,{force:true}).catch(()=>{});
      const last=errTail.split(/\r?\n/).map(line=>line.trim()).filter(Boolean).at(-1);
      reject(new Error(last||`ffmpeg exit ${code}`));return;
     }
     try{await fs.promises.rename(record.temp,record.final);resolve(record.final);}catch(error){reject(error);}
    });
   });
  }
  async function transcodeStatus(token,file,stat,check=false){
   const streamUrl=`/api/library/stream/${token}`;
   if(!NEEDS_TRANSCODE.has(path.extname(file).toLowerCase()))return {state:'done',progress:1,url:streamUrl};
   const paths=cachePaths(token,stat),existing=transcodes.get(token);
   if(existing)return {...publicStatus(existing),url:streamUrl,...(existing.file?{file:existing.file}:{})};
   const ready=await probe(paths.final);
   if(ready)return {state:'done',progress:1,url:streamUrl,file:paths.final,size:ready.size};
   if(check)return {state:'idle',progress:0,url:streamUrl,message:'ยังไม่มีไฟล์ MP4 ใน cache'};
   // Metadata thumbnails use check=1; only an explicit play starts a transcode.
   const record={...paths,state:'queued',progress:0,startedAt:Date.now(),durationMs:0,message:'กำลังแปลงเป็น MP4...',file,stat};
   transcodes.set(token,record);
   transcodeQueue.push(token);
   startNextTranscode();
   return {...publicStatus(record),url:streamUrl};
  }
  async function handle(req,res,pathname){
   if(pathname==='/api/library'&&req.method==='GET'){try{const refresh=new URL(req.url,'http://localhost').searchParams.get('refresh')==='1';if(refresh||!cached||Date.now()-cachedAt>60000){if(!inFlight)inFlight=scan().then(data=>{cached=data;cachedAt=Date.now();return data;}).finally(()=>{inFlight=null;});await inFlight;}const payload=transform?{...cached,songs:await transform(cached.songs)}:cached;reply(res,200,payload);}catch(e){if(e.code==='ENOENT')reply(res,200,{songs:[],truncated:false,notice:'ไม่พบโฟลเดอร์เพลงบนเซิร์ฟเวอร์'});else reply(res,500,{error:'อ่านคลังเพลงเซิร์ฟเวอร์ไม่ได้'});}return true;}
   const transcodePrefix='/api/library/transcode/';
   if(pathname.startsWith(transcodePrefix)&&req.method==='GET'){
    try{const token=pathname.slice(transcodePrefix.length),found=await resolve(token);if(!found){reply(res,404,{error:'ไม่พบเพลง'});return true;}
     const check=new URL(req.url,'http://localhost').searchParams.get('check')==='1';
     const data=await transcodeStatus(token,found.file,found.stat,check);delete data.file;reply(res,200,data);return true;
    }catch(e){reply(res,500,{error:'ตรวจสถานะการแปลงไม่ได้'});return true;}
   }
   if(!pathname.startsWith('/api/library/stream/'))return false;
   if(!['GET','HEAD'].includes(req.method)){reply(res,405,{error:'Method not allowed'});return true;}
   try{const token=pathname.slice('/api/library/stream/'.length),found=await resolve(token);if(!found){reply(res,404,{error:'ไม่พบเพลง'});return true;}
    let {file,stat}=found,contentType=mime[path.extname(file).toLowerCase()];
    if(NEEDS_TRANSCODE.has(path.extname(file).toLowerCase())){
     const status=await transcodeStatus(token,file,stat);
     if(status.state!=='done'){reply(res,503,{error:'กำลังแปลงไฟล์เป็น MP4',...status});return true;}
     file=status.file;stat=await fs.promises.stat(file);contentType='video/mp4';
    }
    const size=stat.size;let start=0,end=size-1,status=200;
    if(req.headers.range){const m=/^bytes=(\d*)-(\d*)$/.exec(req.headers.range);if(!m||(!m[1]&&!m[2])||size===0){res.writeHead(416,{'Content-Range':`bytes */${size}`});res.end();return true;}if(!m[1]){const suffix=Number(m[2]);if(!Number.isSafeInteger(suffix)||suffix<=0){res.writeHead(416,{'Content-Range':`bytes */${size}`});res.end();return true;}start=Math.max(0,size-suffix);}else{start=Number(m[1]);if(m[2])end=Number(m[2]);}if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start>=size||start>end){res.writeHead(416,{'Content-Range':`bytes */${size}`});res.end();return true;}end=Math.min(end,size-1);status=206;}
    const headers={'Content-Type':contentType,'Accept-Ranges':'bytes','Content-Length':size===0?0:end-start+1,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'};if(status===206)headers['Content-Range']=`bytes ${start}-${end}/${size}`;if(res.headersSent||res.writableEnded||res.destroyed)return true;res.writeHead(status,headers);res.on('error',()=>{});if(req.method==='HEAD'||size===0){res.end();return true;}pipeline(fs.createReadStream(file,{start,end}),res,()=>{});return true;
   }catch(e){console.error('Library stream error:',e);reply(res,e.code==='ENOENT'?404:500,{error:'เปิดไฟล์เพลงไม่ได้'});return true;}
  }
  return {scan,resolve,handle,transcodeStatus,cacheDir};
 }
