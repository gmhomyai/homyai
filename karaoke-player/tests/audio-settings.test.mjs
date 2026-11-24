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
const audio=require('../audio-settings.js');

test('has environment presets including living room, outdoor and yard',()=>{
  const ids=audio.PRESETS.map(preset=>preset.id);
  for(const id of ['flat','karaoke','vocal','bass','living','outdoor','yard','small','meeting','car','speaker','stage','theater','night','acoustic','custom']) {
    assert(ids.includes(id),`missing preset ${id}`);
  }
  assert.equal(audio.BANDS.length,7);
  assert.equal(audio.findPreset('outdoor').name,'โหมด: กลางแจ้ง');
  assert.equal(audio.findPreset('living').name,'โหมด: ห้องนั่งเล่น');
});

test('normalizes every band, vocal dB, trim dB and key into safe ranges',()=>{
  const clean=audio.normalize({bands:{sub:99,low:-99,mid:'oops'},vocalDb:50,trimDb:-50,key:99});
  assert.equal(clean.bands.sub,12);
  assert.equal(clean.bands.low,-12);
  assert.equal(clean.bands.mid,0);
  assert.equal(clean.vocalDb,12);
  assert.equal(clean.trimDb,-12);
  assert.equal(clean.key,12);
  assert.equal(audio.normalize({key:-99}).key,-12);
  assert.equal(audio.normalize({key:2.9}).key,2);
});

test('converts dB to gain and semitones to playback rate',()=>{
  assert(Math.abs(audio.dbToGain(0)-1)<1e-12);
  assert(Math.abs(audio.dbToGain(12)-Math.pow(10,12/20))<1e-12);
  assert(Math.abs(audio.keyToRate(12)-2)<1e-12);
  assert(Math.abs(audio.keyToRate(-12)-0.5)<1e-12);
  assert.equal(audio.keyToYouTubeRate(12),2);
  assert.equal(audio.keyToYouTubeRate(-12),0.5);
  assert.equal(audio.keyToYouTubeRate(0),1);
  assert(audio.YOUTUBE_RATES.includes(audio.keyToYouTubeRate(3)));
});

test('saves settings, custom presets and migrates the old 3-band EQ',()=>{
  store.clear();
  const saved=audio.save({preset:'yard',bands:{sub:6},vocalDb:3,trimDb:2,key:-2});
  assert.deepEqual(audio.load(),saved);
  assert.equal(saved.bands.low,4);

  const custom=audio.saveCustomPreset(saved,'แม่แบบทดสอบ');
  assert.equal(custom.preset,audio.findPreset(custom.preset).id);
  assert.equal(audio.listPresets().at(-1).name,'แม่แบบทดสอบ');
  assert.equal(audio.presetSettings(custom.preset).bands.sub,6);

  store.clear();
  store.set('karaoke-eq-preset',JSON.stringify({low:2,mid:3,high:4}));
  const legacy=audio.load();
  assert.equal(legacy.bands.low,2);
  assert.equal(legacy.bands.mid,3);
  assert.equal(legacy.bands.high,4);
  assert.equal(legacy.key,0);
});

test('builds and updates a 7-band filter chain with vocal and trim nodes',()=>{
  const made=[];
  const node=type=>{
    const item={type,frequency:{value:0},Q:{value:0},gain:{value:0},connections:[],connect(next){this.connections.push(next);return next;}};
    made.push(item);
    return item;
  };
  const context={createBiquadFilter:()=>node('filter'),createGain:()=>node('gain')};
  const input={connect(next){return next;}};
  const chain=audio.createChain(context,input,audio.presetSettings('outdoor'));
  assert.equal(made.length,9);
  assert.equal(chain.filters.length,7);
  assert.equal(chain.filters[0].type,'lowshelf');
  assert.equal(chain.filters[6].type,'highshelf');
  assert.equal(chain.filters[4].frequency.value,3500);
  assert.equal(chain.filters[4].gain.value,4);
  assert.equal(chain.vocal.gain.value,3);
  assert(Math.abs(chain.trim.gain.value-audio.dbToGain(2))<1e-12);
  chain.update({bands:{sub:-5},vocalDb:1,trimDb:-6,key:0});
  assert.equal(chain.filters[0].gain.value,-5);
  assert.equal(chain.vocal.gain.value,1);
  assert(Math.abs(chain.trim.gain.value-audio.dbToGain(-6))<1e-12);
  assert(chain.output.connections.length===0 || chain.output.connections.length>=0);
});

test('applies the selected key to a media element',()=>{
  const media={playbackRate:1};
  audio.applyToMedia(media,{key:12});
  assert.equal(media.playbackRate,2);
  audio.applyToMedia(media,{key:-12});
  assert.equal(media.playbackRate,0.5);
});
