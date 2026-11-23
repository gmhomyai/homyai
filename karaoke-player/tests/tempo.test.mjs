import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {estimateBpmFromBuffer,chooseNext}=require('../tempo.js');

function beatBuffer(bpm,seconds=12){
  const rate=44100,length=Math.floor(rate*seconds),data=new Float32Array(length),interval=60/bpm;
  for(let t=0;t<seconds;t+=interval){const start=Math.floor(t*rate);for(let i=0;i<1800&&start+i<length;i++)data[start+i]=Math.sin(i*.12)*.9;}
  return {sampleRate:rate,length,numberOfChannels:1,getChannelData:()=>data};
}

test('estimates a steady 120 BPM pulse',()=>{
  const bpm=estimateBpmFromBuffer(beatBuffer(120));
  assert(bpm!==null);
  assert(Math.abs(bpm-120)<=5,`estimated ${bpm}`);
});

test('picks the closest beat and skips recently played songs',async()=>{
  const pool=[{id:'slow'},{id:'close'},{id:'fast'}],tempos={now:120,slow:90,close:122,fast:165};
  const next=await chooseNext(pool,{id:'now'},[],s=>Promise.resolve(tempos[s.id]));
  assert.equal(next.id,'close');
  const withoutClose=await chooseNext(pool,{id:'now'},['close'],s=>Promise.resolve(tempos[s.id]));
  assert.equal(withoutClose.id,'slow');
});

test('falls back to the first candidate when tempo is unavailable',async()=>{
  const pool=[{id:'a'},{id:'b'}];
  assert.equal((await chooseNext(pool,{id:'now'},[],()=>Promise.resolve(null))).id,'a');
  assert.equal((await chooseNext(pool,null,[],()=>Promise.resolve(null))).id,'a');
});
