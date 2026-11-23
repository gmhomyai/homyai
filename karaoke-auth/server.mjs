// Local-only account prototype. This does NOT protect the existing karaoke server.
import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import mysql from 'mysql2/promise';
import {validateRegistration,hashPassword,verifyPassword,newToken} from './security.mjs';
const PORT=Number(process.env.KARAOKE_AUTH_PORT||8788);
if(!Number.isInteger(PORT)||PORT<1||PORT>65535)throw new Error('Invalid KARAOKE_AUTH_PORT');
const pool=mysql.createPool({host:process.env.KARAOKE_DB_HOST||'127.0.0.1',port:Number(process.env.KARAOKE_DB_PORT||3306),user:process.env.KARAOKE_DB_USER||'root',password:process.env.KARAOKE_DB_PASSWORD||'',database:process.env.KARAOKE_DB_NAME||'homyai_karaoke_accounts',connectionLimit:5,charset:'utf8mb4'});
const sessions=new Map(),attempts=new Map(),SESSION_MS=8*60*60*1000;
const json=(res,status,obj,headers={})=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...headers});res.end(JSON.stringify(obj));};
function limited(ip){const now=Date.now();for(const [key,entry] of attempts)if(entry.until<now)attempts.delete(key);let e=attempts.get(ip);if(!e){e={count:0,until:now+60000};attempts.set(ip,e);}return ++e.count>20;}
function getSession(req){const token=(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith('karaoke_session='))?.slice('karaoke_session='.length);const s=sessions.get(token);if(!s||s.expires<Date.now()){if(token)sessions.delete(token);return null;}return {token,...s};}
async function body(req){let size=0,parts=[];for await(const chunk of req){size+=chunk.length;if(size>4096)throw new Error('BODY_TOO_LARGE');parts.push(chunk);}return JSON.parse(Buffer.concat(parts).toString('utf8'));}
const server=http.createServer(async(req,res)=>{
 const url=new URL(req.url,`http://127.0.0.1:${PORT}`),ip=req.socket.remoteAddress;
 res.setHeader('Content-Security-Policy',"default-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");res.setHeader('X-Frame-Options','DENY');
 if(req.method==='GET'&&url.pathname==='/'){try{const html=await readFile(new URL('./public/index.html',import.meta.url));res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});return res.end(html);}catch{return json(res,500,{error:'ไม่สามารถเปิดหน้าเว็บ'});}}
 if(req.method==='GET'&&url.pathname==='/app.js'){const js=await readFile(new URL('./public/app.js',import.meta.url));res.writeHead(200,{'Content-Type':'text/javascript; charset=utf-8','Cache-Control':'no-store'});return res.end(js);}
 if(req.method==='GET'&&url.pathname==='/style.css'){const css=await readFile(new URL('./public/style.css',import.meta.url));res.writeHead(200,{'Content-Type':'text/css; charset=utf-8','Cache-Control':'no-store'});return res.end(css);}
 if(req.method==='GET'&&url.pathname==='/api/session'){const s=getSession(req);if(!s)return json(res,200,{user:null});try{const [rows]=await pool.execute('SELECT id,username,display_name,role,is_active FROM members WHERE id=?',[s.userId]);if(!rows.length||!rows[0].is_active){sessions.delete(s.token);return json(res,200,{user:null});}const u=rows[0];return json(res,200,{user:{id:u.id,username:u.username,displayName:u.display_name,role:u.role}});}catch{return json(res,503,{error:'ระบบฐานข้อมูลขัดข้อง'});}}
 if(req.method!=='POST'||!['/api/register','/api/login','/api/logout'].includes(url.pathname))return json(res,404,{error:'ไม่พบหน้า'});
 if(req.headers.origin!==`http://127.0.0.1:${PORT}`||!String(req.headers['content-type']||'').startsWith('application/json'))return json(res,403,{error:'คำขอไม่ถูกต้อง'});
 if(limited(ip))return json(res,429,{error:'มีคำขอมากเกินไป กรุณารอสักครู่'});
 if(url.pathname==='/api/logout'){const s=getSession(req);if(s)sessions.delete(s.token);return json(res,200,{ok:true},{'Set-Cookie':'karaoke_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0'});}
 let data;try{data=await body(req);}catch{return json(res,400,{error:'ข้อมูลไม่ถูกต้อง'});}
 try{
  if(url.pathname==='/api/register'){const problem=validateRegistration(data);if(problem)return json(res,400,{error:problem});const hash=await hashPassword(data.password);try{await pool.execute("INSERT INTO members (username,display_name,password_hash,role) VALUES (?,?,?,'member')",[data.username,data.displayName.trim(),hash]);}catch(err){if(err.code==='ER_DUP_ENTRY')return json(res,409,{error:'ชื่อผู้ใช้นี้ถูกใช้แล้ว'});throw err;}return json(res,201,{ok:true});}
  if(typeof data.username!=='string'||data.username.length>32||typeof data.password!=='string'||data.password.length>128)return json(res,401,{error:'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง'});
  const [rows]=await pool.execute('SELECT id,password_hash,is_active FROM members WHERE username=?',[data.username]);const u=rows[0];if(!u||!u.is_active||!await verifyPassword(data.password,u.password_hash))return json(res,401,{error:'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง'});
  const old=getSession(req);if(old)sessions.delete(old.token);const token=newToken();sessions.set(token,{userId:u.id,expires:Date.now()+SESSION_MS});return json(res,200,{ok:true},{'Set-Cookie':`karaoke_session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_MS/1000}`});
 }catch(err){console.error('Account operation failed:',err.code||err.message);return json(res,500,{error:'ระบบฐานข้อมูลขัดข้อง'});}
});
server.listen(PORT,'127.0.0.1',()=>console.log(`Karaoke account prototype: http://127.0.0.1:${PORT}/ (local only)`));
