import mysql from 'mysql2/promise';
import path from 'node:path';
import {usePoints,refundPoints} from './player-access.mjs';
const pool=mysql.createPool({host:process.env.KARAOKE_DB_HOST||'127.0.0.1',port:Number(process.env.KARAOKE_DB_PORT||3306),user:process.env.KARAOKE_DB_USER||'root',password:process.env.KARAOKE_DB_PASSWORD||'',database:process.env.KARAOKE_DB_NAME||'homyai_karaoke_accounts',connectionLimit:5,charset:'utf8mb4'});
const respond=(res,status,data)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(data));};
async function readBody(req){let size=0;const parts=[];for await(const part of req){size+=part.length;if(size>4096)throw new Error('BODY_TOO_LARGE');parts.push(part);}const value=JSON.parse(Buffer.concat(parts).toString('utf8'));if(!value||typeof value!=='object'||Array.isArray(value))throw new Error('INVALID');return value;}
const validName=name=>typeof name==='string'&&name.trim().length>=1&&name.trim().length<=80;
function song(item){if(item.source==='youtube')return {id:`youtube:${item.track_key}`,source:'youtube',title:item.title,meta:'YouTube · เพลย์ลิสต์',url:`https://www.youtube.com/watch?v=${item.track_key}`};const name=path.basename(Buffer.from(item.track_key,'base64url').toString('utf8'));return {id:`server:${item.track_key}`,source:'server',title:item.title,meta:'เซิร์ฟเวอร์ · เพลย์ลิสต์',fileName:name,url:`/api/library/stream/${item.track_key}`};}
export async function handlePlaylists(req,res,pathname,user,library){
 if(!pathname.startsWith('/api/playlists'))return false;
 const match=/^\/api\/playlists(?:\/(\d+)(?:\/items(?:\/(\d+))?)?)?\/?$/.exec(pathname);if(!match){respond(res,404,{error:'ไม่พบรายการ'});return true;}
 const id=match[1],itemId=match[2],isItems=pathname.includes('/items');
 if(user.role==='guest'&&req.method!=='GET'){respond(res,403,{error:'ผู้เข้าชมไม่สามารถสร้างหรือแก้ไขเพลย์ลิสต์ได้'});return true;}
 try{
  if(!id&&req.method==='GET'){const [rows]=await pool.execute('SELECT id,name FROM karaoke_playlists WHERE owner_id=? ORDER BY id DESC',[user.id]);respond(res,200,{playlists:rows});return true;}
  if(!id&&req.method==='POST'){
  const data=await readBody(req);if(!validName(data.name)){respond(res,400,{error:'ชื่อเพลย์ลิสต์ต้องมี 1–80 ตัวอักษร'});return true;}
  if(user.role==='member'){
   try{await usePoints(user.id,'playlist');}catch(e){respond(res,402,{error:e.message==='NOT_ENOUGH_POINTS'?'แต้มไม่เพียงพอ (ต้องการ 5 แต้ม)':'ใช้แต้มไม่ได้',points:e.points});return true;}
  }
  try{const [r]=await pool.execute('INSERT INTO karaoke_playlists (owner_id,name) VALUES (?,?)',[user.id,data.name.trim()]);respond(res,201,{id:r.insertId,name:data.name.trim()});}
  catch(e){if(user.role==='member')await refundPoints(user.id,'playlist');throw e;}
  return true;
 }
  if(!id){respond(res,405,{error:'Method not allowed'});return true;}
  const [owned]=await pool.execute('SELECT id FROM karaoke_playlists WHERE id=? AND owner_id=?',[id,user.id]);if(!owned.length){respond(res,404,{error:'ไม่พบเพลย์ลิสต์'});return true;}
  if(!isItems&&req.method==='PATCH'){const data=await readBody(req);if(!validName(data.name)){respond(res,400,{error:'ชื่อเพลย์ลิสต์ต้องมี 1–80 ตัวอักษร'});return true;}await pool.execute('UPDATE karaoke_playlists SET name=? WHERE id=? AND owner_id=?',[data.name.trim(),id,user.id]);respond(res,200,{ok:true});return true;}
  if(!isItems&&req.method==='DELETE'){await pool.execute('DELETE FROM karaoke_playlists WHERE id=? AND owner_id=?',[id,user.id]);respond(res,200,{ok:true});return true;}
  if(isItems&&!itemId&&req.method==='GET'){const [rows]=await pool.execute('SELECT id,source,track_key,title FROM karaoke_playlist_items WHERE playlist_id=? ORDER BY id',[id]);respond(res,200,{items:rows.map(row=>({itemId:row.id,...song(row)}))});return true;}
  if(isItems&&!itemId&&req.method==='POST'){
   const data=await readBody(req);if(typeof data.title!=='string'||!data.title.trim()||data.title.length>200||typeof data.id!=='string'){respond(res,400,{error:'ข้อมูลเพลงไม่ถูกต้อง'});return true;}
   const m=/^(server|youtube):([A-Za-z0-9_-]{1,2048})$/.exec(data.id);if(!m||(m[1]==='youtube'&&!/^[A-Za-z0-9_-]{11}$/.test(m[2]))){respond(res,400,{error:'รองรับเฉพาะเพลงเซิร์ฟเวอร์หรือลิงก์ YouTube ที่ถูกต้อง'});return true;}
   if(m[1]==='server'){let found=null;try{found=await library.resolve(m[2]);}catch(e){if(e.code!=='ENOENT')throw e;}if(!found){respond(res,400,{error:'ไม่พบไฟล์เพลงในคลังเซิร์ฟเวอร์'});return true;}}
   const [existing]=await pool.execute('SELECT id FROM karaoke_playlist_items WHERE playlist_id=? AND source=? AND track_key=?',[id,m[1],m[2]]);if(existing.length){respond(res,409,{error:'เพลงนี้อยู่ในเพลย์ลิสต์แล้ว'});return true;}
   await pool.execute('INSERT INTO karaoke_playlist_items (playlist_id,source,track_key,title) VALUES (?,?,?,?)',[id,m[1],m[2],data.title.trim()]);respond(res,201,{ok:true});return true;
  }
  if(isItems&&itemId&&req.method==='DELETE'){const [r]=await pool.execute('DELETE FROM karaoke_playlist_items WHERE id=? AND playlist_id=?',[itemId,id]);respond(res,r.affectedRows?200:404,r.affectedRows?{ok:true}:{error:'ไม่พบเพลง'});return true;}
  respond(res,405,{error:'Method not allowed'});return true;
 }catch(e){if(['INVALID','BODY_TOO_LARGE'].includes(e.message)||e instanceof SyntaxError){respond(res,400,{error:'ข้อมูลไม่ถูกต้อง'});return true;}console.error('Playlist error:',e.code||e.message);respond(res,500,{error:'ระบบเพลย์ลิสต์ขัดข้อง'});return true;}
}
