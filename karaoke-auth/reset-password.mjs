// Local maintenance only. Reads a password from stdin, never arguments or logs.
import mysql from 'mysql2/promise';
import {hashPassword,validateRegistration} from './security.mjs';

const username=process.argv[2];
if(!username||!/^[A-Za-z0-9_]{3,32}$/.test(username)||process.stdin.isTTY){console.error('Usage: provide a username and pipe the password via stdin.');process.exit(1);}
let input='';process.stdin.setEncoding('utf8');
for await(const chunk of process.stdin){input+=chunk;if(input.length>512){console.error('Input too long');process.exit(1);}}
const password=input.replace(/\r?\n$/, '');input='';
const problem=validateRegistration({username,displayName:'local',password});
if(problem){console.error(problem);process.exit(1);}
const db=await mysql.createConnection({host:process.env.KARAOKE_DB_HOST||'127.0.0.1',port:Number(process.env.KARAOKE_DB_PORT||3306),user:process.env.KARAOKE_DB_USER||'root',password:process.env.KARAOKE_DB_PASSWORD||'',database:process.env.KARAOKE_DB_NAME||'homyai_karaoke_accounts'});
try{const [result]=await db.execute('UPDATE members SET password_hash=? WHERE username=? AND is_active=1',[await hashPassword(password),username]);if(result.affectedRows!==1){console.error('ไม่พบบัญชีที่เปิดใช้งาน');process.exitCode=1;}else console.log('เปลี่ยนรหัสผ่านแล้ว');}catch(error){console.error('เปลี่ยนรหัสผ่านไม่สำเร็จ:',error.code||'database error');process.exitCode=1;}finally{await db.end();}
