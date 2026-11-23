const $=s=>document.querySelector(s),status=text=>$('#status').textContent=text;
async function request(path,data){const response=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});const result=await response.json();if(!response.ok)throw new Error(result.error||'เกิดข้อผิดพลาด');return result;}
async function refresh(){try{const response=await fetch('/api/session');if(!response.ok)throw new Error('ตรวจสอบสถานะไม่ได้');const {user}=await response.json();$('#guest').hidden=!!user;$('#member').hidden=!user;$('#who').textContent=user?`${user.displayName} (${user.username}) · ${user.role}`:'';}catch(err){status(err.message);}}
function showView(view){$('#loginView').hidden=view!=='login';$('#registerView').hidden=view!=='register';status('');}
$('#showRegister').onclick=()=>showView('register');$('#showLogin').onclick=()=>showView('login');
$('#register').onsubmit=async e=>{e.preventDefault();try{await request('/api/register',Object.fromEntries(new FormData(e.target)));e.target.reset();showView('login');status('สมัครสำเร็จ กรุณาเข้าสู่ระบบ');}catch(err){status(err.message);}};
$('#login').onsubmit=async e=>{e.preventDefault();try{await request('/api/login',Object.fromEntries(new FormData(e.target)));e.target.reset();status('เข้าสู่ระบบสำเร็จ');await refresh();}catch(err){status(err.message);}};
$('#logout').onclick=async()=>{try{await request('/api/logout',{});status('ออกจากระบบแล้ว');await refresh();}catch(err){status(err.message);}};
refresh();
