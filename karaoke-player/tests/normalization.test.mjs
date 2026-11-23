import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);

const store=new Map();
globalThis.localStorage={
  getItem:key=>store.has(key)?store.get(key):null,
  setItem:(key,value)=>store.set(key,String(value)),
  removeItem:key=>store.delete(key)
};
globalThis.location={protocol:'https:',origin:'https://example.test'};
const norm=require('../normalization.js');

test('maps measured levels to a gain clamped to +/-12 dB',()=>{
  assert(Math.abs(norm.gainFromLevels(0.075,0.3)-2)<1e-9);
  assert(Math.abs(norm.gainFromLevels(0.01,0.2)-norm.MAX_GAIN)<1e-9);
  assert.equal(norm.gainFromLevels(0,0.2),null);
  assert.equal(norm.gainFromLevels(0.15,NaN),1);
});

test('limits gain so loud peaks do not clip',()=>{
  const gain=norm.gainFromLevels(0.05,0.4);
  assert(gain<2.25+1e-9 && gain>2.2,`gain ${gain}`);
});

test('caches the measured gain per song id',()=>{
  store.clear();
  norm.setCached('song-a',1.8);
  assert.equal(norm.getCached('song-a'),1.8);
  assert.equal(norm.getCached('song-b'),null);
  norm.setCached('song-a',99);
  assert.equal(norm.getCached('song-a'),norm.MAX_GAIN);
});

test('applies a cached gain immediately without measuring again',()=>{
  store.clear();
  norm.setCached('song-c',1.5);
  const gainNode={gain:{value:1}},updates=[];
  const cancel=norm.trackLoudness({context:{},analyser:{},gainNode,song:{id:'song-c',source:'server'},onUpdate:(value,cached)=>updates.push([value,cached])});
  assert.equal(gainNode.gain.value,1.5);
  assert.deepEqual(updates,[[1.5,true]]);
  cancel();
});

test('remembers a per-video YouTube volume between 0 and 100',()=>{
  store.clear();
  assert.equal(norm.getYouTubeVolume('video-1'),100);
  assert.equal(norm.setYouTubeVolume('video-1',130),100);
  assert.equal(norm.setYouTubeVolume('video-1',-20),0);
  assert.equal(norm.setYouTubeVolume('video-1',45),45);
  assert.equal(norm.getYouTubeVolume('video-1'),45);
});

test('sends the saved volume to the YouTube iframe',()=>{
  store.clear();
  norm.setYouTubeVolume('video-2',60);
  let sent=null;
  norm.applyYouTubeVolume({contentWindow:{postMessage:(message,origin)=>{sent={message,origin};}}},'video-2');
  assert.deepEqual(JSON.parse(sent.message),{event:'command',func:'setVolume',args:[60]});
  assert.equal(sent.origin,'*');
});

test('enables the iframe player API on YouTube embeds',()=>{
  const src=norm.youtubeEmbedSrc('video-3');
  assert(src.includes('enablejsapi=1'));
  assert(src.includes('origin=https%3A%2F%2Fexample.test'));
});
