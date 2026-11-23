import test from 'node:test';
import assert from 'node:assert/strict';
import {POINT_COSTS} from '../player-access.mjs';

test('point costs for member actions',()=>{
 assert.equal(POINT_COSTS.search,1);
 assert.equal(POINT_COSTS.play,1);
 assert.equal(POINT_COSTS.playlist,5);
 assert.equal(POINT_COSTS.unknown,undefined);
});
