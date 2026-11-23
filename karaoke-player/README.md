# Karaoke Player prototype

ต้นแบบเว็บแอปแบบอ่านไฟล์เพลงจากโฟลเดอร์เดิม และเปิดจอเล่นเพลงแยกจากจอควบคุม

## ทดสอบ

ต้องเปิดผ่าน Local Server (การเลือกโฟลเดอร์ใช้ File System Access API และไม่ทำงานกับ `file://` ในเบราว์เซอร์ส่วนใหญ่)

จากโฟลเดอร์โปรเจกต์ ให้รัน:

```powershell
node server.mjs
```

แล้วเปิด `http://localhost:8787/karaoke-player/`

ใช้ Chrome หรือ Edge กด **เลือกโฟลเดอร์เพลง** แล้วเลือก `H:\eXtreme Karaoke VCD` จากนั้นกด **เปิดจอเล่นเพลง**

การค้นหา YouTube อัตโนมัติต้องตั้งค่า YouTube Data API v3 key ก่อนรันเซิร์ฟเวอร์:

```powershell
$env:YOUTUBE_API_KEY="ใส่คีย์ของคุณ"
node server.mjs
```

หากไม่ตั้งค่า โปรแกรมยังค้นหาเพลงในเครื่องและเพิ่ม YouTube ด้วยลิงก์ได้ โดยไม่ดาวน์โหลดหรือแก้ไขไฟล์ต้นฉบับ
