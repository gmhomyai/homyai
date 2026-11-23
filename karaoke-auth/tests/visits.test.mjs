import test from 'node:test';
import assert from 'node:assert/strict';
import {visitorKey} from '../player-access.mjs';

const request = (ip, agent) => ({ headers:{'cf-connecting-ip':ip,'user-agent':agent}, socket:{remoteAddress:ip} });

test('visitor key is stable per IP + agent and never stores raw IP', () => {
  const key = visitorKey(request('1.2.3.4','Browser A'));
  assert.match(key,/^[a-f0-9]{64}$/);
  assert.equal(key,visitorKey(request('1.2.3.4','Browser A')));
  assert.notEqual(key,visitorKey(request('1.2.3.5','Browser A')));
  assert.notEqual(key,visitorKey(request('1.2.3.4','Browser B')));
  assert.equal(key.includes('1.2.3.4'),false);
});
