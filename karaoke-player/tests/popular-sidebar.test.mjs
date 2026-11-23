import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
const src=await readFile(new URL('../app.js',import.meta.url),'utf8');
const fn=src.split('\n').find(line=>line.startsWith('function resolvePopularSongs('));
test('popular sidebar resolves playable shared songs and limits to ten',()=>{const ctx={};vm.runInNewContext(fn,ctx);const items=[{id:'local:private',source:'local',title:'private',plays:100},...Array.from({length:12},(_,i)=>({id:`server:${i}`,source:'server',title:`song ${i}`,plays:12-i}))],library=items.map(p=>({id:p.id,source:p.source,title:p.title,meta:'server'}));const result=ctx.resolvePopularSongs(items,library,10);assert.equal(result.length,10);assert.equal(result[0].id,'server:0');assert(!result.some(s=>s.id==='local:private'));});
test('restores a YouTube song without relying on an individual browser library',()=>{const ctx={};vm.runInNewContext(fn,ctx);const result=ctx.resolvePopularSongs([{id:'youtube:abcdefghijk',source:'youtube',title:'Example',plays:3}],[],10);assert.equal(result.length,1);assert.equal(result[0].url,'https://www.youtube.com/watch?v=abcdefghijk');});
