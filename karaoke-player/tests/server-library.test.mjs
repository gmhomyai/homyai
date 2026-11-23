import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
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
