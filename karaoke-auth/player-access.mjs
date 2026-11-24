// LAN-only experimental access gate. Not suitable for public Internet deployment.
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import mysql from 'mysql2/promise';
import {validateRegistration,hashPassword,verifyPassword,newToken} from './security.mjs';
export const pool=mysql.createPool({host:process.env.KARAOKE_DB_HOST||'127.0.0.1',port:Number(process.env.KARAOKE_DB_PORT||3306),user:process.env.KARAOKE_DB_USER||'root',password:process.env.KARAOKE_DB_PASSWORD||'',database:process.env.KARAOKE_DB_NAME||'homyai_karaoke_accounts',connectionLimit:5,charset:'utf8mb4'});
export const POINT_COSTS=Object.freeze({search:1,play:1,playlist:5});
const sessions=new Map(),sessionsByUser=new Map(),attempts=new Map(),remoteTokens=new Map(),SESSION_MS=8*60*60*1000;
const json=(res,status,data,headers={})=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...headers});res.end(JSON.stringify(data));};
function dropSession(token){const s=sessions.get(token);sessions.delete(token);if(s&&sessionsByUser.get(s.userId)===token)sessionsByUser.delete(s.userId);}
export function invalidateUser(userId){const token=sessionsByUser.get(userId);if(token)dropSession(token);for(const [remoteToken,data] of remoteTokens)if(data.userId===userId)remoteTokens.delete(remoteToken);}
export function createRemoteToken(user){for(const [token,data] of remoteTokens)if(data.expires<Date.now())remoteTokens.delete(token);const token=newToken();remoteTokens.set(token,{userId:user.id,role:user.role,expires:Date.now()+12*60*60*1000});return token;}
export function resolveRemoteToken(token){const data=remoteTokens.get(token);if(!data||data.expires<Date.now()){if(token)remoteTokens.delete(token);return null;}return data;}
function getSession(req){const token=(req.headers.cookie||'').split(';').map(v=>v.trim()).find(v=>v.startsWith('karaoke_player_session='))?.slice('karaoke_player_session='.length);const s=sessions.get(token);if(!s||s.expires<Date.now()){if(token)dropSession(token);return null;}return {token,...s};}
function clientIp(req){return String(req.headers['cf-connecting-ip']||String(req.headers['x-forwarded-for']||'').split(',')[0].trim()||req.socket.remoteAddress||'unknown').trim();}
function rateLimited(ip){const now=Date.now();for(const [key,e] of attempts)if(e.until<now)attempts.delete(key);let e=attempts.get(ip);if(!e){e={count:0,until:now+60000};attempts.set(ip,e);}return ++e.count>20;}
async function body(req){const chunks=[];let size=0;for await(const part of req){size+=part.length;if(size>4096)throw new Error('body too large');chunks.push(part);}const value=JSON.parse(Buffer.concat(chunks).toString('utf8'));if(!value||typeof value!=='object'||Array.isArray(value))throw new Error('invalid body');return value;}
function sameOrigin(req){try{const origin=new URL(req.headers.origin);if(!['http:','https:'].includes(origin.protocol))return false;const hosts=[req.headers['x-forwarded-host'],req.headers.host].filter(Boolean).map(String).flatMap(h=>h.split(',').map(v=>v.trim()));return hosts.includes(origin.host);}catch{return false;}}
function secureCookie(req){return String(req.headers['x-forwarded-proto']||'').split(',')[0].trim()==='https'||req.socket.encrypted?'; Secure':'';}
export function rejectUnsafeMutation(req,res){if(!['GET','HEAD'].includes(req.method)&&!sameOrigin(req)){json(res,403,{error:'คำขอข้ามแหล่งที่มาไม่อนุญาต'});return true;}return false;}
export async function usePoints(userId,kind){
 const cost=POINT_COSTS[kind];if(!cost)throw new Error('INVALID_KIND');
 const [update]=await pool.execute("UPDATE members SET points=points-? WHERE id=? AND role='member' AND is_active=1 AND points>=?",[cost,userId,cost]);
 if(!update.affectedRows){const [rows]=await pool.execute('SELECT points,role FROM members WHERE id=?',[userId]);const error=new Error('NOT_ENOUGH_POINTS');error.points=rows[0]?.points??0;error.role=rows[0]?.role??null;throw error;}
 const [rows]=await pool.execute('SELECT points FROM members WHERE id=?',[userId]);return rows[0].points;
}
export async function refundPoints(userId,kind){const cost=POINT_COSTS[kind];if(!cost)return;await pool.execute("UPDATE members SET points=points+? WHERE id=? AND role='member'",[cost,userId]);}
export function visitorKey(req){
 const ip=String(req.headers?.['cf-connecting-ip']||String(req.headers?.['x-forwarded-for']||'').split(',')[0].trim()||req.socket?.remoteAddress||'unknown').trim();
 const agent=String(req.headers?.['user-agent']||'').slice(0,300);
 return createHash('sha256').update(`${ip}|${agent}`).digest('hex');
}
export async function recordVisit(req){
 const key=visitorKey(req);
 await pool.execute('INSERT IGNORE INTO karaoke_visits (visit_date,visitor_key) VALUES (CURDATE(),?)',[key]);
}
export async function getVisitStats(){
 const [[today],[total]]=await Promise.all([
  pool.execute('SELECT COUNT(*) AS count FROM karaoke_visits WHERE visit_date=CURDATE()'),
  pool.execute('SELECT COUNT(DISTINCT visitor_key) AS count FROM karaoke_visits')
 ]);
 return {today:Number(today[0]?.count||0),total:Number(total[0]?.count||0)};
}
export async function handleAccount(req,res,pathname){
 if(req.method==='GET'&&['/account','/account/','/account/password','/account/password/','/account/app.js','/account/style.css'].includes(pathname)){
  try{const file=pathname.endsWith('app.js')?'app.js':pathname.endsWith('style.css')?'style.css':'index.html';let content=await readFile(new URL(`./public/${file}`,import.meta.url),'utf8');if(file==='index.html')content=content.replace('href="/style.css"','href="/account/style.css"').replace('src="/app.js"','src="/account/app.js"').replace('🔒 ต้นแบบเฉพาะเครื่อง 105','🔒 ระบบทดลองบนเครือข่ายภายใน').replace('ยังไม่เชื่อมป้องกันเว็บ Karaoke และยังไม่พร้อมเปิดออนไลน์','ต้องเข้าสู่ระบบก่อนใช้ Karaoke · ยังไม่พร้อมเปิดออนไลน์').replace('ขั้นต่อไปคือเชื่อมสิทธิ์เข้ากับ Karaoke และตรวจความปลอดภัยก่อนเปิดออนไลน์','กลับไปที่ /karaoke-player/ เพื่อใช้งาน');if(file==='app.js')content=content.replaceAll('/api/','/account-api/').replace("status('เข้าสู่ระบบสำเร็จ');await refresh();","window.location.assign(location.pathname.replace(/\\/+$/,'')==='/account/password'?'/account/password':'/karaoke-player/');");res.writeHead(200,{'Content-Type':file.endsWith('.js')?'text/javascript; charset=utf-8':file.endsWith('.css')?'text/css; charset=utf-8':'text/html; charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':"default-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",'X-Content-Type-Options':'nosniff'});res.end(content);return true;}catch{json(res,500,{error:'เปิดหน้าสมาชิกไม่ได้'});return true;}
 }
 if(!pathname.startsWith('/account-api/'))return false;
 if(req.method==='GET'&&pathname==='/account-api/session'){const u=await authenticatedUser(req);json(res,200,{user:publicUser(u)});return true;}
 if(req.method!=='POST'||!['/account-api/register','/account-api/login','/account-api/logout','/account-api/password'].includes(pathname)){json(res,404,{error:'ไม่พบหน้า'});return true;}
 if(rejectUnsafeMutation(req,res))return true;
 if(!String(req.headers['content-type']||'').toLowerCase().startsWith('application/json')){json(res,415,{error:'ชนิดข้อมูลไม่ถูกต้อง'});return true;}
 if(rateLimited(clientIp(req))){json(res,429,{error:'มีคำขอมากเกินไป กรุณารอสักครู่'});return true;}
 if(pathname==='/account-api/logout'){const s=getSession(req);if(s)dropSession(s.token);json(res,200,{ok:true},{'Set-Cookie':`karaoke_player_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${secureCookie(req)}`});return true;}
 let data;try{data=await body(req);}catch{json(res,400,{error:'ข้อมูลไม่ถูกต้อง'});return true;}
 try{
  if(pathname==='/account-api/password'){
   const me=await authenticatedUser(req);
   if(!me){json(res,401,{error:'กรุณาเข้าสู่ระบบก่อนเปลี่ยนรหัสผ่าน'});return true;}
   const current=typeof data.currentPassword==='string'?data.currentPassword:'';
   const next=typeof data.newPassword==='string'?data.newPassword:'';
   if(next.length<12||next.length>128){json(res,400,{error:'รหัสผ่านใหม่ต้องมี 12–128 ตัวอักษร'});return true;}
   if(current===next){json(res,400,{error:'รหัสผ่านใหม่ต้องต่างจากรหัสเดิม'});return true;}
   const [rows]=await pool.execute('SELECT password_hash FROM members WHERE id=?',[me.id]);
   if(!rows.length||!await verifyPassword(current,rows[0].password_hash)){json(res,401,{error:'รหัสผ่านปัจจุบันไม่ถูกต้อง'});return true;}
   await pool.execute('UPDATE members SET password_hash=? WHERE id=?',[await hashPassword(next),me.id]);
   invalidateUser(me.id);
   json(res,200,{ok:true,requiresLogin:true},{'Set-Cookie':`karaoke_player_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${secureCookie(req)}`});
   return true;
  }
  if(pathname==='/account-api/register'){const problem=validateRegistration(data);if(problem){json(res,400,{error:problem});return true;}const hash=await hashPassword(data.password);try{await pool.execute("INSERT INTO members (username,display_name,password_hash,role,points) VALUES (?,?,?,'member',50)",[data.username,data.displayName.trim(),hash]);}catch(e){if(e.code==='ER_DUP_ENTRY'){json(res,409,{error:'ชื่อผู้ใช้นี้ถูกใช้แล้ว'});return true;}throw e;}json(res,201,{ok:true});return true;}
  if(typeof data.username!=='string'||data.username.length>32||typeof data.password!=='string'||data.password.length>128){json(res,401,{error:'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง'});return true;}
  const [rows]=await pool.execute('SELECT id,password_hash,is_active FROM members WHERE username=?',[data.username]);const u=rows[0];if(!u||!u.is_active||!await verifyPassword(data.password,u.password_hash)){json(res,401,{error:'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง'});return true;}dropSession(sessionsByUser.get(u.id));const old=getSession(req);if(old)dropSession(old.token);const token=newToken();sessions.set(token,{userId:u.id,expires:Date.now()+SESSION_MS});sessionsByUser.set(u.id,token);json(res,200,{ok:true},{'Set-Cookie':`karaoke_player_session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_MS/1000}${secureCookie(req)}`});return true;
 }catch(err){console.error('Account operation failed:',err.code||err.message);json(res,500,{error:'ระบบฐานข้อมูลขัดข้อง'});return true;}
}
export function publicUser(u){return u?{id:u.id,username:u.username,displayName:u.display_name,role:u.role,points:u.points,isActive:Boolean(u.is_active)}:null;}
export async function authenticatedUser(req){const s=getSession(req);if(!s)return null;const [rows]=await pool.execute('SELECT id,username,display_name,role,is_active,points FROM members WHERE id=?',[s.userId]);if(!rows.length||!rows[0].is_active){dropSession(s.token);return null;}return rows[0];}
