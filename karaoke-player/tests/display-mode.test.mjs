import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
const source=await readFile(new URL('../app.js',import.meta.url),'utf8');
const lines=['applyDisplayMode','openPlayerWindow','switchToSeparate','watchPlayerWindow'].map(name=>source.split('\n').find(line=>line.startsWith(`function ${name}(`)));
function makeContext(open){const state={hidden:true,modeHidden:false,cleared:false,resumed:0,alerts:0,url:null};const inline={classList:{remove(){state.hidden=false;},toggle(_,value){state.modeHidden=value;}}};const stage={replaceChildren(){state.cleared=true;}};const ctx={state,displayMode:'combined',playerWindow:null,currentSong:null,window:{open:(url,...args)=>{state.url=url;return open(url,...args);}},alert:()=>state.alerts++,playInline:()=>state.resumed++,$:id=>id==='inlinePlayer'?inline:stage};vm.runInNewContext(lines.join('\n'),ctx);return ctx;}
test('defaults to combined and preserves it when popup blocked',()=>{const ctx=makeContext(()=>null);ctx.applyDisplayMode();assert.equal(ctx.state.hidden,false);assert.equal(ctx.state.modeHidden,false);ctx.switchToSeparate();assert.equal(ctx.displayMode,'combined');assert.equal(ctx.state.cleared,false);assert.equal(ctx.state.alerts,1);});
test('opens separate then restores combined after closing',()=>{const popup={closed:false,focus(){}};const ctx=makeContext(()=>popup);ctx.currentSong={id:'example'};ctx.switchToSeparate();assert.equal(ctx.displayMode,'separate');assert.equal(ctx.state.modeHidden,true);assert.equal(ctx.state.cleared,true);assert.equal(ctx.state.url,'player.html');popup.closed=true;ctx.watchPlayerWindow();assert.equal(ctx.displayMode,'combined');assert.equal(ctx.state.modeHidden,false);assert.equal(ctx.state.resumed,1);});
test('opening without a current song uses an empty player',()=>{const ctx=makeContext(()=>({closed:false,focus(){}}));ctx.switchToSeparate();assert.equal(ctx.state.url,'player.html?empty=1');});
