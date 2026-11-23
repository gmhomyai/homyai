import test from 'node:test';
import assert from 'node:assert/strict';
import {recordSharedQuery} from '../shared-search.mjs';
test('stores unique terms without account identifiers',()=>{const stats={searches:[]};recordSharedQuery(stats,'  Hello เพลง  ',100);recordSharedQuery(stats,'hello เพลง',200);assert.deepEqual(stats.searches,[{query:'Hello เพลง',at:200,count:2}]);assert(!('userId' in stats.searches[0]));});
test('keeps existing history and safely updates older entries',()=>{const old={query:'old',at:1};const stats={searches:[old,{query:'other',at:2}]};recordSharedQuery(stats,'OLD',300);assert.equal(stats.searches.length,2);assert.equal(old.at,300);assert.equal(old.count,2);recordSharedQuery(stats,'new',400);assert.equal(stats.searches.length,3);});
