import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {createLibrary} from '../server-library.mjs';

test('library indexes only songs and serves bounded byte ranges',async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'karaoke-library-test-'));const library=createLibrary(dir);
 const server=http.createServer(async(req,res)=>{if(!await library.handle(req,res,new URL(req.url,'http://localhost').pathname)){res.writeHead(404);res.end();}});
 try{await fs.mkdir(path.join(dir,'folder'));await fs.writeFile(path.join(dir,'folder','เพลง.mp3'),'0123456789');await fs.writeFile(path.join(dir,'new.mp3'),'new');await fs.utimes(path.join(dir,'folder','เพลง.mp3'),new Date('2020-01-01'),new Date('2020-01-01'));await fs.utimes(path.join(dir,'new.mp3'),new Date('2024-01-01'),new Date('2024-01-01'));await fs.writeFile(path.join(dir,'private.txt'),'secret');await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base=`http://127.0.0.1:${server.address().port}`;
  const list=await (await fetch(base+'/api/library')).json();assert.equal(list.songs.length,2);assert.equal(list.songs[0].fileName,'new.mp3');assert(list.songs[0].updatedAt>list.songs[1].updatedAt);assert.equal(list.songs[0].source,'server');const url=base+list.songs.find(s=>s.fileName==='เพลง.mp3').url;
  let r=await fetch(url,{headers:{Range:'bytes=2-5'}});assert.equal(r.status,206);assert.equal(r.headers.get('content-range'),'bytes 2-5/10');assert.equal(await r.text(),'2345');
  r=await fetch(url,{headers:{Range:'bytes=-3'}});assert.equal(r.status,206);assert.equal(await r.text(),'789');
  r=await fetch(url,{headers:{Range:'bytes=20-30'}});assert.equal(r.status,416);
  const bad=Buffer.from('../private.mp3').toString('base64url');r=await fetch(base+'/api/library/stream/'+bad);assert.equal(r.status,404);
  const txt=Buffer.from('private.txt').toString('base64url');r=await fetch(base+'/api/library/stream/'+txt);assert.equal(r.status,404);
 }finally{await new Promise(resolve=>server.close(resolve));await fs.rm(dir,{recursive:true,force:true});}
});

test('transcodes MPG into a cached MP4 and streams it', {timeout:60000}, async t => {
 const bundled=fileURLToPath(new URL(`../tools/ffmpeg/bin/ffmpeg${process.platform==='win32'?'.exe':''}`,import.meta.url));
 let ffmpeg=bundled;
 try{await fs.access(ffmpeg);}catch{ffmpeg='ffmpeg';}
 const ready=()=>new Promise((resolve,reject)=>{const child=spawn(ffmpeg,['-version'],{windowsHide:true,stdio:'ignore'});child.once('error',reject);child.once('close',code=>code===0?resolve():reject(new Error('ffmpeg unavailable')));});
 try{await ready();}catch{return t.skip('FFmpeg ไม่พร้อมใช้งาน');}
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'karaoke-transcode-test-'));
 const library=createLibrary(dir,null,{ffmpeg,cacheDir:path.join(dir,'cache')});
 const server=http.createServer(async(req,res)=>{if(!await library.handle(req,res,new URL(req.url,'http://localhost').pathname)){res.writeHead(404);res.end();}});
 try{
  const source=path.join(dir,'sample.mpg');
  await new Promise((resolve,reject)=>{
   const child=spawn(ffmpeg,['-hide_banner','-loglevel','error','-y','-f','lavfi','-i','testsrc=size=352x288:rate=25','-t','1','-c:v','mpeg2video','-f','dvd',source],{windowsHide:true,stdio:'ignore'});
   child.once('error',reject);child.once('close',code=>code===0?resolve():reject(new Error('cannot create sample MPG')));
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base='http://127.0.0.1:'+server.address().port;
  const list=await (await fetch(base+'/api/library')).json();
  assert.equal(list.songs.length,1);
  const token=list.songs[0].id.slice('server:'.length);
  const idle=await (await fetch(base+'/api/library/transcode/'+token+'?check=1')).json();
  assert.equal(idle.state,'idle');
  let status=await (await fetch(base+'/api/library/transcode/'+token)).json();
  for(let i=0;i<60&&!['done','error'].includes(status.state);i++){
   await new Promise(resolve=>setTimeout(resolve,1000));
   status=await (await fetch(base+'/api/library/transcode/'+token)).json();
  }
  assert.equal(status.state,'done',status.message);
  assert.equal(status.file,undefined);
  const response=await fetch(base+'/api/library/stream/'+token,{headers:{Range:'bytes=0-99'}});
  assert.equal(response.status,206);
  assert.equal(response.headers.get('content-type'),'video/mp4');
  assert.equal((await response.arrayBuffer()).byteLength,100);
 }finally{await new Promise(resolve=>server.close(resolve));await fs.rm(dir,{recursive:true,force:true});}
});
