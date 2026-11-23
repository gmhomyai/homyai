import fs from 'node:fs/promises';
import {pool,publicUser,invalidateUser} from './player-access.mjs';
import {validateRegistration,hashPassword} from './security.mjs';

const json=(res,status,data)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(data));};
async function readBody(req,limit=16384){const parts=[];let size=0;for await(const part of req){size+=part.length;if(size>limit)throw new Error('BODY_TOO_LARGE');parts.push(part);}const value=JSON.parse(Buffer.concat(parts).toString('utf8'));if(!value||typeof value!=='object'||Array.isArray(value))throw new Error('INVALID');return value;}
const ROLES=new Set(['guest','member','admin']);
const validDbId=value=>/^\d+$/.test(String(value))&&Number.isSafeInteger(Number(value))&&Number(value)>0;
const validPoints=value=>Number.isSafeInteger(value)&&value>=0&&value<=1000000000;
const songKey=(source,trackKey)=>`${source}:${trackKey}`;
const validYouTubeId=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{11}$/.test(value);
const validServerKey=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,2048}$/.test(value);
const cleanText=(value,max,fallback='')=>typeof value==='string'&&value.trim()?value.trim().slice(0,max):fallback;

export async function applySongOverrides(songs){
 const [rows]=await pool.execute('SELECT source,track_key,title,meta,hidden FROM karaoke_admin_songs');
 const hidden=new Set(),overrides=new Map(),manual=[];
 for(const row of rows){
  const id=songKey(row.source,row.track_key);
  if(row.hidden)hidden.add(id);
  if(row.source==='youtube')manual.push({id,source:'youtube',title:row.title,meta:row.meta||'YouTube · เพิ่มโดยแอดมิน',url:`https://www.youtube.com/watch?v=${row.track_key}`});
  else overrides.set(id,row);
 }
 const server=songs.filter(song=>!hidden.has(song.id)).map(song=>{
  const override=overrides.get(song.id);
  return override?{...song,title:override.title||song.title,meta:override.meta||song.meta}:song;
 });
 return [...server,...manual];
}

async function listSongs(library){
 let scanned=[];
 try{scanned=(await library.scan()).songs;}catch{}
 const [rows]=await pool.execute('SELECT id,source,track_key,title,meta,hidden FROM karaoke_admin_songs ORDER BY id DESC');
 const byKey=new Map(rows.map(row=>[songKey(row.source,row.track_key),row]));
 const songs=scanned.map(song=>{
  const row=byKey.get(song.id),key=song.id.slice('server:'.length);
  return {adminId:row?.id??null,id:song.id,source:'server',trackKey:key,title:row?.title||song.title,meta:row?.meta||song.meta,hidden:Boolean(row?.hidden),fileName:song.fileName,fileExists:true};
 });
 const seen=new Set(scanned.map(song=>song.id));
 for(const row of rows){
  const id=songKey(row.source,row.track_key);
  if(seen.has(id))continue;
  let fileExists=false;
  if(row.source==='server'){try{fileExists=Boolean(await library.resolve(row.track_key));}catch{}}
  songs.push({adminId:row.id,id,source:row.source,trackKey:row.track_key,title:row.title,meta:row.meta,hidden:Boolean(row.hidden),fileName:null,fileExists});
 }
 return songs;
}

async function removeServerFile(library,trackKey){
 if(!validServerKey(trackKey))return false;
 const found=await library.resolve(trackKey);
 if(!found)return false;
 try{await fs.unlink(found.file);}catch(error){if(error.code!=='ENOENT')throw error;}
 await pool.execute("DELETE FROM karaoke_playlist_items WHERE source='server' AND track_key=?",[trackKey]);
 return true;
}

export async function handleAdmin(req,res,pathname,user,library){
 if(!pathname.startsWith('/admin-api/'))return false;
 if(user.role!=='admin'){json(res,403,{error:'เฉพาะผู้ดูแลระบบ'});return true;}
 try{
  if(req.method==='GET'&&pathname==='/admin-api/members'){
   const [rows]=await pool.execute('SELECT id,username,display_name,role,is_active,points,created_at FROM members ORDER BY id');
   return json(res,200,{members:rows.map(row=>({...publicUser(row),createdAt:row.created_at}))}),true;
  }
  if(req.method==='POST'&&pathname==='/admin-api/members'){
   const data=await readBody(req),problem=validateRegistration(data);
   if(problem)return json(res,400,{error:problem}),true;
   const role=ROLES.has(data.role)?data.role:'guest';
   const points=data.points===undefined?(role==='member'?100:0):Number(data.points);
   if(!validPoints(points))return json(res,400,{error:'แต้มเริ่มต้นไม่ถูกต้อง'}),true;
   const hash=await hashPassword(data.password);
   try{await pool.execute('INSERT INTO members (username,display_name,password_hash,role,points,is_active) VALUES (?,?,?,?,?,1)',[data.username,data.displayName.trim(),hash,role,points]);}
   catch(error){if(error.code==='ER_DUP_ENTRY')return json(res,409,{error:'ชื่อผู้ใช้นี้ถูกใช้แล้ว'}),true;throw error;}
   const [rows]=await pool.execute('SELECT id,username,display_name,role,is_active,points FROM members WHERE username=?',[data.username]);
   return json(res,201,{member:publicUser(rows[0])}),true;
  }
  const memberMatch=/^\/admin-api\/members\/(\d+)\/?$/.exec(pathname);
  if(memberMatch&&validDbId(memberMatch[1])){
   const id=Number(memberMatch[1]);
   if(req.method==='PATCH'){
    const data=await readBody(req);
    const [existing]=await pool.execute('SELECT id,username,display_name,role,is_active,points FROM members WHERE id=?',[id]);
    if(!existing.length)return json(res,404,{error:'ไม่พบสมาชิก'}),true;
    const self=id===user.id,fields=[],values=[];
    let permissionChanged=false;
    if(data.displayName!==undefined){const name=cleanText(data.displayName,80);if(!name)return json(res,400,{error:'ชื่อที่แสดงไม่ถูกต้อง'}),true;fields.push('display_name=?');values.push(name);}
    if(data.password!==undefined){
     if(typeof data.password!=='string'||data.password.length<12||data.password.length>128)return json(res,400,{error:'รหัสผ่านต้องมี 12–128 ตัวอักษร'}),true;
     fields.push('password_hash=?');values.push(await hashPassword(data.password));permissionChanged=true;
    }
    if(data.role!==undefined){if(!ROLES.has(data.role))return json(res,400,{error:'ระดับไม่ถูกต้อง'}),true;if(self&&data.role!=='admin')return json(res,400,{error:'เปลี่ยนระดับของตัวเองไม่ได้'}),true;if(data.role!==existing[0].role)permissionChanged=true;fields.push('role=?');values.push(data.role);}
    if(data.isActive!==undefined){if(typeof data.isActive!=='boolean')return json(res,400,{error:'สถานะไม่ถูกต้อง'}),true;if(self&&!data.isActive)return json(res,400,{error:'ระงับบัญชีตัวเองไม่ได้'}),true;if(Number(data.isActive)!==existing[0].is_active)permissionChanged=true;fields.push('is_active=?');values.push(Number(data.isActive));}
    if(data.points!==undefined){if(!validPoints(data.points))return json(res,400,{error:'แต้มไม่ถูกต้อง'}),true;fields.push('points=?');values.push(data.points);}
    if(data.pointsDelta!==undefined){if(!Number.isSafeInteger(data.pointsDelta)||Math.abs(data.pointsDelta)>1000000000)return json(res,400,{error:'จำนวนแต้มไม่ถูกต้อง'}),true;fields.push('points=GREATEST(0,points+?)');values.push(data.pointsDelta);}
    if(!fields.length)return json(res,400,{error:'ไม่มีข้อมูลที่แก้ไข'}),true;
    await pool.execute(`UPDATE members SET ${fields.join(',')} WHERE id=?`,[...values,id]);
    if(permissionChanged)invalidateUser(id);
    const [rows]=await pool.execute('SELECT id,username,display_name,role,is_active,points FROM members WHERE id=?',[id]);
    return json(res,200,{member:publicUser(rows[0])}),true;
   }
   if(req.method==='DELETE'){
    if(id===user.id)return json(res,400,{error:'ลบบัญชีตัวเองไม่ได้'}),true;
    const [result]=await pool.execute('DELETE FROM members WHERE id=?',[id]);
    if(!result.affectedRows)return json(res,404,{error:'ไม่พบสมาชิก'}),true;
    invalidateUser(id);
    return json(res,200,{ok:true}),true;
   }
  }
  if(req.method==='GET'&&pathname==='/admin-api/songs')return json(res,200,{songs:await listSongs(library)}),true;
  if(req.method==='POST'&&pathname==='/admin-api/songs/delete-file'){
   const data=await readBody(req);
   if(data.source!=='server'||!validServerKey(data.trackKey))return json(res,400,{error:'รหัสเพลงเซิร์ฟเวอร์ไม่ถูกต้อง'}),true;
   const deleted=await removeServerFile(library,data.trackKey);
   if(!deleted)return json(res,404,{error:'ไม่พบไฟล์เพลง'}),true;
   return json(res,200,{ok:true}),true;
  }
  if(req.method==='POST'&&pathname==='/admin-api/songs'){
   const data=await readBody(req),source=data.source;
   const title=cleanText(data.title,200),meta=cleanText(data.meta,200,'');
   const hidden=data.hidden===true?1:0;
   if(!title)return json(res,400,{error:'ต้องระบุชื่อเพลง'}),true;
   let trackKey=cleanText(data.trackKey,2048);
   if(source==='youtube'){
    trackKey=trackKey.match(/(?:v=|youtu\.be\/|shorts\/)([A-Za-z0-9_-]{11})/)?.[1]||trackKey;
    if(!validYouTubeId(trackKey))return json(res,400,{error:'รหัส video YouTube ไม่ถูกต้อง'}),true;
   }else if(source==='server'){
    if(!validServerKey(trackKey))return json(res,400,{error:'รหัสเพลงเซิร์ฟเวอร์ไม่ถูกต้อง'}),true;
    let found=null;try{found=await library.resolve(trackKey);}catch{}
    if(!found)return json(res,404,{error:'ไม่พบไฟล์เพลงในคลังเซิร์ฟเวอร์'}),true;
   }else return json(res,400,{error:'แหล่งเพลงไม่ถูกต้อง'}),true;
   await pool.execute('INSERT INTO karaoke_admin_songs (source,track_key,title,meta,hidden) VALUES (?,?,?,?,?) ON DUPLICATE KEY UPDATE title=VALUES(title),meta=VALUES(meta),hidden=VALUES(hidden)',[source,trackKey,title,meta,hidden]);
   return json(res,200,{ok:true,id:songKey(source,trackKey)}),true;
  }
  const songMatch=/^\/admin-api\/songs\/(\d+)\/?$/.exec(pathname);
  if(songMatch&&validDbId(songMatch[1])){
   const id=Number(songMatch[1]);
   if(req.method==='PATCH'){
    const data=await readBody(req);
    const [rows]=await pool.execute('SELECT source,track_key,title,meta,hidden FROM karaoke_admin_songs WHERE id=?',[id]);
    if(!rows.length)return json(res,404,{error:'ไม่พบรายการเพลง'}),true;
    const title=data.title===undefined?rows[0].title:cleanText(data.title,200);
    if(!title)return json(res,400,{error:'ชื่อเพลงไม่ถูกต้อง'}),true;
    const meta=data.meta===undefined?rows[0].meta:cleanText(data.meta,200);
    const hidden=data.hidden===undefined?rows[0].hidden:(data.hidden===true?1:0);
    await pool.execute('UPDATE karaoke_admin_songs SET title=?,meta=?,hidden=? WHERE id=?',[title,meta,hidden,id]);
    return json(res,200,{ok:true}),true;
   }
   if(req.method==='DELETE'){
    const [rows]=await pool.execute('SELECT source,track_key FROM karaoke_admin_songs WHERE id=?',[id]);
    if(!rows.length)return json(res,404,{error:'ไม่พบรายการเพลง'}),true;
    const deleteFile=new URL(req.url,'http://localhost').searchParams.get('file')==='1';
    if(deleteFile&&rows[0].source==='server')await removeServerFile(library,rows[0].track_key);
    await pool.execute('DELETE FROM karaoke_admin_songs WHERE id=?',[id]);
    return json(res,200,{ok:true}),true;
   }
  }
  return json(res,404,{error:'ไม่พบหน้า'}),true;
 }catch(error){
  if(['INVALID','BODY_TOO_LARGE','INVALID_KIND'].includes(error.message)||error instanceof SyntaxError)return json(res,400,{error:'ข้อมูลไม่ถูกต้อง'}),true;
  console.error('Admin operation failed:',error.code||error.message);
  return json(res,500,{error:'ระบบจัดการขัดข้อง'}),true;
 }
}
