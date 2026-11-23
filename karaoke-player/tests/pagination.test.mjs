import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
const src=await readFile(new URL('../app.js',import.meta.url),'utf8');
const fn=src.split('\n').find(line=>line.startsWith('function renderResultPage('));
test('song list displays at most 20 rows per page',()=>{const root={children:[],replaceChildren(){this.children=[];},append(v){this.children.push(v);}},elements={results:root,resultsPage:{},resultsPrev:{},resultsNext:{}};const ctx={resultItems:Array.from({length:43},(_,i)=>({id:i})),resultPage:0,$:id=>elements[id],songCard:s=>s,document:{createElement:()=>({})},Math};vm.runInNewContext(fn,ctx);ctx.renderResultPage();assert.equal(root.children.length,20);assert.equal(elements.resultsPrev.disabled,true);assert.equal(elements.resultsNext.disabled,false);ctx.resultPage=1;ctx.renderResultPage();assert.equal(root.children.length,20);assert.equal(root.children[0].id,20);ctx.resultPage=2;ctx.renderResultPage();assert.equal(root.children.length,3);assert.equal(elements.resultsNext.disabled,true);});
