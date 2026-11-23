# KaraokePlayer Portable

เปิดใช้งานด้วย `KaraokePlayer.exe` หรือ `KaraokePlayer.bat` โดยไม่ต้องติดตั้ง Node.js เพิ่ม เพราะมี `runtime\node.exe` อยู่ในชุดโปรแกรม

`KaraokePlayer.exe` เป็นตัวเปิดแบบ Portable สำหรับ Windows ส่วนโปรแกรมเว็บจะเปิดที่ `http://localhost:8787/karaoke-player/`

วางเพลงเดิมไว้ที่ใดก็ได้ แล้วเลือกโฟลเดอร์ `eXtreme Karaoke VCD` จากหน้าโปรแกรม ส่วน FFmpeg ใช้จาก PATH หรือ `tools\ffmpeg\bin\ffmpeg.exe`

ไฟล์เพลงต้นฉบับจะไม่ถูกแก้ไข โปรแกรมใช้เฉพาะไฟล์ตั้งค่าและ cache ของตัวเอง
