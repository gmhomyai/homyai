import {randomBytes,scrypt as scryptCallback,timingSafeEqual} from 'node:crypto';
import {promisify} from 'node:util';
const scrypt=promisify(scryptCallback);
export function validateRegistration({username,displayName,password}){
 if(typeof username!=='string'||!/^[a-zA-Z0-9_]{3,32}$/.test(username))return 'ชื่อผู้ใช้ต้องมี 3–32 ตัว ใช้อักษรอังกฤษ ตัวเลข หรือ _';
 if(typeof displayName!=='string'||displayName.trim().length<1||displayName.trim().length>80)return 'ชื่อที่แสดงต้องมี 1–80 ตัวอักษร';
 if(typeof password!=='string'||password.length<12||password.length>128)return 'รหัสผ่านต้องมี 12–128 ตัวอักษร';
 return null;
}
export async function hashPassword(password){const salt=randomBytes(16),hash=await scrypt(password,salt,64);return `scrypt:${salt.toString('hex')}:${hash.toString('hex')}`;}
export async function verifyPassword(password,stored){if(typeof stored!=='string'||typeof password!=='string')return false;const parts=stored.split(':');if(parts.length!==3||parts[0]!=='scrypt'||!/^[a-f0-9]{32}$/.test(parts[1])||!/^[a-f0-9]{128}$/.test(parts[2]))return false;const expected=Buffer.from(parts[2],'hex'),actual=await scrypt(password,Buffer.from(parts[1],'hex'),expected.length);return timingSafeEqual(actual,expected);}
export function newToken(){return randomBytes(32).toString('hex');}
