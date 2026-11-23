import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
const source=await readFile(new URL('../app.js',import.meta.url),'utf8');
const start=source.indexOf('let searchRevision=0;'),end=source.indexOf('\n}',start)+2;
if(start<0||end<2)throw new Error('Search function not found');
function harness(mode,query,songs){const elements={searchInput:{value:query},searchMode:{value:mode},resultHint:{textContent:''},results:{}};let calls=0,rendered=[];const context={state:{songs},serverLibraryStatus:'ready',$:id=>elements[id],renderResults:items=>{rendered=items;},searchYouTube:async()=>{calls++;return [{source:'youtube',title:'online'}];},escapeText:String};vm.runInNewContext(source.slice(start,end),context);return {context,elements,get calls(){return calls;},get rendered(){return rendered;}};}
test('default search finds local songs without YouTube API',async()=>{const h=harness('both','hello',[{source:'local',title:'Hello',meta:'',code:''}]);await h.context.searchAll();assert.equal(h.calls,0);assert.equal(h.rendered.length,1);assert.match(h.elements.resultHint.textContent,/ไม่ใช้ YouTube API/);});
test('default search falls back to YouTube only when local is empty',async()=>{const h=harness('both','missing',[]);await h.context.searchAll();assert.equal(h.calls,1);assert.equal(h.rendered[0].source,'youtube');});
test('server songs count as local and failed library does not silently call YouTube',async()=>{const h=harness('both','song',[{source:'server',title:'Song',meta:'',code:''}]);await h.context.searchAll();assert.equal(h.calls,0);assert.equal(h.rendered[0].source,'server');const failed=harness('both','missing',[]);failed.context.serverLibraryStatus='error';await failed.context.searchAll();assert.equal(failed.calls,0);assert.match(failed.elements.resultHint.textContent,/โหลดคลังเซิร์ฟเวอร์ไม่สำเร็จ/);});
test('local-only never calls YouTube; YouTube mode always searches online',async()=>{const l=harness('local','missing',[]);await l.context.searchAll();assert.equal(l.calls,0);const y=harness('youtube','hello',[{source:'local',title:'Hello',meta:'',code:''}]);await y.context.searchAll();assert.equal(y.calls,1);assert.equal(y.rendered[0].source,'youtube');});
