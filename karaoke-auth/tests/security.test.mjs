import test from 'node:test';
import assert from 'node:assert/strict';
import {validateRegistration,hashPassword,verifyPassword,newToken} from '../security.mjs';
test('registration validation and hard requirements',()=>{assert.equal(validateRegistration({username:'member_1',displayName:'ผู้ใช้',password:'long password 123'}),null);assert(validateRegistration({username:'bad space',displayName:'x',password:'long password 123'}));assert(validateRegistration({username:'valid',displayName:'x',password:'short'}));});
test('password hashing, verification and salt',async()=>{const a=await hashPassword('long password 123'),b=await hashPassword('long password 123');assert.notEqual(a,b);assert(await verifyPassword('long password 123',a));assert.equal(await verifyPassword('wrong password',a),false);assert.equal(await verifyPassword('x','invalid'),false);});
test('tokens are random',()=>{assert.match(newToken(),/^[0-9a-f]{64}$/);assert.notEqual(newToken(),newToken());});
