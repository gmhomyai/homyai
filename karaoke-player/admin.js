const $ = id => document.getElementById(id);
const roleName = { guest:'ผู้เข้าชม', member:'สมาชิก', admin:'แอดมิน' };
let currentUserId = null, members = [], songs = [];

function setStatus(id, text, isError=false) { const el=$(id); el.textContent=text; el.classList.toggle('error',isError); }
async function api(path, options={}) {
  const response = await fetch(path, { ...options, headers:{'Content-Type':'application/json',...(options.headers||{})} });
  const data = await response.json().catch(()=>({}));
  if(!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
  return data;
}
function button(label, className, onClick) { const el=document.createElement('button'); el.type='button'; el.className=`button ${className} small`; el.textContent=label; el.onclick=onClick; return el; }
function cell(text) { const td=document.createElement('td'); td.textContent=text; return td; }
function tag(text, kind) { const span=document.createElement('span'); span.className=`tag ${kind}`; span.textContent=text; return span; }

async function init() {
  try {
    const session = await api('/api/session');
    if(session.user?.role!=='admin') { location.replace('/karaoke-player/'); return; }
    currentUserId = session.user.id;
    $('adminUser').textContent = `${session.user.displayName} (${session.user.username}) · ${session.user.points} แต้ม`;
    await Promise.all([loadMembers(), loadSongs(), loadVisits()]);
  } catch(error) { setStatus('memberStatus',error.message,true); setStatus('songStatus',error.message,true); }
}

async function loadVisits() {
  try { const data=await api('/api/visits'); $('adminVisitsToday').textContent=data.today; $('adminVisitsTotal').textContent=data.total; }
  catch {}
}

async function loadMembers() {
  try { members=(await api('/admin-api/members')).members; renderMembers(); }
  catch(error) { setStatus('memberStatus',error.message,true); }
}
function renderMembers() {
  const body=$('memberRows'); body.replaceChildren();
  const select=$('pointsMember'), previous=select.value;
  select.replaceChildren();
  for(const member of members) {
    const option=document.createElement('option'); option.value=String(member.id);
    option.textContent=`${member.username} · ${roleName[member.role]||member.role} · ${member.points} แต้ม`;
    select.append(option);
  }
  if([...select.options].some(option=>option.value===previous)) select.value=previous;
  for(const member of members) {
    const row=document.createElement('tr');
    row.append(cell(member.username),cell(member.displayName));
    const roleCell=document.createElement('td'); roleCell.append(tag(roleName[member.role]||member.role,member.role)); row.append(roleCell);
    const activeCell=document.createElement('td'); activeCell.append(tag(member.isActive?'เปิดใช้งาน':'ระงับ',member.isActive?'on':'off')); row.append(activeCell);
    row.append(cell(String(member.points)));
    const actions=document.createElement('td'); actions.className='actions';
    actions.append(button('แก้ไข','ghost',()=>editMember(member)));
    if(member.id!==currentUserId) {
      actions.append(button(member.isActive?'บล็อก':'ปลดบล็อก','ghost',()=>toggleMember(member)));
      actions.append(button('ลบ','danger',()=>deleteMember(member)));
    }
    const actionsCell=document.createElement('td'); actionsCell.append(actions); row.append(actionsCell);
    body.append(row);
  }
  if(!members.length) { const row=document.createElement('tr'),td=document.createElement('td'); td.colSpan=6; td.className='muted'; td.textContent='ยังไม่มีสมาชิก'; row.append(td); body.append(row); }
}
function editMember(member) {
  $('memberId').value=String(member.id);
  $('memberUsername').value=member.username; $('memberUsername').disabled=true;
  $('memberDisplayName').value=member.displayName; $('memberPassword').value='';
  $('memberRole').value=member.role; $('memberPoints').value=String(member.points);
  $('memberActive').checked=Boolean(member.isActive);
  $('memberFormTitle').textContent=`แก้ไข: ${member.username}`;
  $('memberSubmit').textContent='บันทึกการแก้ไข';
  $('memberPassword').placeholder='เว้นไว้หากไม่เปลี่ยนรหัสผ่าน';
}
function resetMemberForm() {
  $('memberForm').reset(); $('memberId').value=''; $('memberUsername').disabled=false;
  $('memberFormTitle').textContent='เพิ่มสมาชิก'; $('memberSubmit').textContent='เพิ่มสมาชิก';
  $('memberPoints').value='0'; $('memberPassword').placeholder='อย่างน้อย 12 ตัวอักษร';
}
async function toggleMember(member) {
  if(!confirm(`${member.isActive?'บล็อก':'ปลดบล็อก'} ${member.username} หรือไม่?`))return;
  try { await api(`/admin-api/members/${member.id}`,{method:'PATCH',body:JSON.stringify({isActive:!member.isActive})}); await loadMembers(); setStatus('memberStatus','อัปเดตสถานะแล้ว'); }
  catch(error) { setStatus('memberStatus',error.message,true); }
}
async function deleteMember(member) {
  if(!confirm(`ลบบัญชี ${member.username} ถาวรหรือไม่? เพลย์ลิสต์ของบัญชีนี้จะถูกลบด้วย`))return;
  try { await api(`/admin-api/members/${member.id}`,{method:'DELETE'}); if(Number($('memberId').value)===member.id)resetMemberForm(); await loadMembers(); setStatus('memberStatus','ลบบัญชีแล้ว'); }
  catch(error) { setStatus('memberStatus',error.message,true); }
}

async function loadSongs() {
  try { songs=(await api('/admin-api/songs')).songs; renderSongs(); }
  catch(error) { setStatus('songStatus',error.message,true); }
}
function renderSongs() {
  const body=$('songRows'); body.replaceChildren();
  for(const song of songs) {
    const row=document.createElement('tr');
    row.append(cell(song.title));
    const sourceCell=document.createElement('td'); sourceCell.append(tag(song.source==='youtube'?'YouTube':'เซิร์ฟเวอร์',song.source==='youtube'?'youtube':'member')); row.append(sourceCell);
    row.append(cell(song.fileName||song.trackKey));
    const statusCell=document.createElement('td');
    if(song.hidden)statusCell.append(tag('ซ่อน','hidden'));
    if(song.source==='server'&&!song.fileExists)statusCell.append(tag('ไม่พบไฟล์','off'));
    if(!statusCell.childNodes.length)statusCell.append(tag('แสดงอยู่','on'));
    row.append(statusCell);
    const actions=document.createElement('td'); actions.className='actions';
    if(song.adminId) {
      actions.append(button('แก้ไข','ghost',()=>editSong(song)));
      actions.append(button(song.hidden?'แสดง':'ซ่อน','ghost',()=>toggleSong(song)));
      actions.append(button('ลบรายการ','danger',()=>deleteSong(song)));
    } else {
      actions.append(button('ตั้งชื่อ/ซ่อน','ghost',()=>editSong(song)));
    }
    if(song.source==='server'&&song.fileExists) {
      actions.append(button('ลบไฟล์จริง','danger',()=>deleteFile(song)));
    }
    const actionsCell=document.createElement('td'); actionsCell.append(actions); row.append(actionsCell);
    body.append(row);
  }
  if(!songs.length) { const row=document.createElement('tr'),td=document.createElement('td'); td.colSpan=5; td.className='muted'; td.textContent='ยังไม่มีรายการเพลง'; row.append(td); body.append(row); }
}
function editSong(song) {
  $('songAdminId').value=song.adminId?String(song.adminId):'';
  $('songSource').value=song.source;
  $('songTrackKey').value=song.trackKey;
  $('songTitle').value=song.title;
  $('songMeta').value=song.meta||'';
  $('songHidden').checked=Boolean(song.hidden);
  $('songFormTitle').textContent=`แก้ไข: ${song.title}`;
  $('songSubmit').textContent='บันทึกการแก้ไข';
}
function resetSongForm() {
  $('songForm').reset(); $('songAdminId').value='';
  $('songFormTitle').textContent='เพิ่มเพลง / แก้ไขรายการ';
  $('songSubmit').textContent='บันทึก';
}
async function toggleSong(song) {
  try { await api(`/admin-api/songs/${song.adminId}`,{method:'PATCH',body:JSON.stringify({hidden:!song.hidden})}); await loadSongs(); setStatus('songStatus',song.hidden?'แสดงรายการแล้ว':'ซ่อนรายการแล้ว'); }
  catch(error) { setStatus('songStatus',error.message,true); }
}
async function deleteSong(song) {
  if(!confirm(`ลบรายการ “${song.title}” ออกจากระบบหรือไม่? ไฟล์ต้นฉบับยังอยู่ (ใช้ปุ่มลบไฟล์จริงถ้าต้องการลบไฟล์)`))return;
  try { await api(`/admin-api/songs/${song.adminId}`,{method:'DELETE'}); if($('songAdminId').value===String(song.adminId))resetSongForm(); await loadSongs(); setStatus('songStatus','ลบรายการแล้ว'); }
  catch(error) { setStatus('songStatus',error.message,true); }
}
async function deleteFile(song) {
  if(!confirm(`ลบไฟล์จริง “${song.fileName||song.trackKey}” ออกจากคลังเซิร์ฟเวอร์ด้วยหรือไม่? การนี้ไม่สามารถย้อนกลับได้`))return;
  try { await api('/admin-api/songs/delete-file',{method:'POST',body:JSON.stringify({source:'server',trackKey:song.trackKey})}); resetSongForm(); await loadSongs(); setStatus('songStatus','ลบไฟล์จริงออกจากคลังแล้ว'); }
  catch(error) { setStatus('songStatus',error.message,true); }
}

document.querySelectorAll('.tab-button').forEach(tab => tab.addEventListener('click', () => {
  document.querySelectorAll('.tab-button').forEach(item => item.classList.toggle('active',item===tab));
  $('tab-members').hidden=tab.dataset.tab!=='members';
  $('tab-songs').hidden=tab.dataset.tab!=='songs';
}));
$('memberReset').onclick=resetMemberForm;
$('songReset').onclick=resetSongForm;
$('membersReload').onclick=loadMembers;
$('visitsReload').onclick=loadVisits;
$('songsReload').onclick=loadSongs;
$('memberRole').onchange=()=>{ if(!$('memberId').value)$('memberPoints').value=$('memberRole').value==='member'?'100':'0'; };
$('memberForm').onsubmit=async event => {
  event.preventDefault();
  const id=$('memberId').value;
  const payload={displayName:$('memberDisplayName').value,role:$('memberRole').value,points:Number($('memberPoints').value),isActive:$('memberActive').checked};
  const password=$('memberPassword').value;
  if(!id||password)payload.password=password;
  try {
    if(id)await api(`/admin-api/members/${id}`,{method:'PATCH',body:JSON.stringify(payload)});
    else await api('/admin-api/members',{method:'POST',body:JSON.stringify({username:$('memberUsername').value,...payload})});
    resetMemberForm(); await loadMembers(); setStatus('memberStatus',id?'อัปเดตสมาชิกแล้ว':'เพิ่มสมาชิกแล้ว');
  } catch(error) { setStatus('memberStatus',error.message,true); }
};
$('pointsSubmit').onclick=async () => {
  const id=$('pointsMember').value,amount=Number($('pointsAmount').value);
  if(!id||!Number.isSafeInteger(amount)) { setStatus('memberStatus','เลือกสมาชิกและจำนวนแต้มให้ถูกต้อง',true); return; }
  try { await api(`/admin-api/members/${id}`,{method:'PATCH',body:JSON.stringify({pointsDelta:amount})}); await loadMembers(); setStatus('memberStatus',`${amount>0?'เติม':'หัก'}แต้ม ${Math.abs(amount)} แล้ว`); }
  catch(error) { setStatus('memberStatus',error.message,true); }
};
$('songForm').onsubmit=async event => {
  event.preventDefault();
  const id=$('songAdminId').value;
  const payload={source:$('songSource').value,trackKey:$('songTrackKey').value,title:$('songTitle').value,meta:$('songMeta').value,hidden:$('songHidden').checked};
  try {
    if(id)await api(`/admin-api/songs/${id}`,{method:'PATCH',body:JSON.stringify({title:payload.title,meta:payload.meta,hidden:payload.hidden})});
    else await api('/admin-api/songs',{method:'POST',body:JSON.stringify(payload)});
    resetSongForm(); await loadSongs(); setStatus('songStatus','บันทึกรายการเพลงแล้ว');
  } catch(error) { setStatus('songStatus',error.message,true); }
};
$('adminLogout').onclick=async () => {
  try { await api('/account-api/logout',{method:'POST',body:'{}'}); } catch {}
  location.assign('/account');
};
init();
