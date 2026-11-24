# KaraokePlayer Portable

เปิดใช้งานด้วย `KaraokePlayer.exe` หรือ `KaraokePlayer.bat` โดยไม่ต้องติดตั้ง Node.js เพิ่ม เพราะมี `runtime\node.exe` อยู่ในชุดโปรแกรม

`KaraokePlayer.exe` เป็นตัวเปิดแบบ Portable สำหรับ Windows ส่วนโปรแกรมเว็บจะเปิดที่ `http://localhost:8787/karaoke-player/`

วางเพลงเดิมไว้ที่ใดก็ได้ แล้วเลือกโฟลเดอร์ `eXtreme Karaoke VCD` จากหน้าโปรแกรม มาพร้อม FFmpeg แบบพกพาที่ `tools\ffmpeg\bin\ffmpeg.exe` (ใช้จาก PATH ถ้าไม่พบไฟล์นี้) ไฟล์ `MPG`/`AVI` จะถูกแปลงเป็น MP4 เก็บใน `runtime\transcoded\` อัตโนมัติตอนเล่นครั้งแรก โดยไม่แก้ไขต้นฉบับ สำหรับแปลงล่วงหน้าทั้งโฟลเดอร์หรือหลายไฟล์ ให้ลากไฟล์/โฟลเดอร์ลง `tools\convert-to-mp4.bat` (โปรแกรมจะถามว่าจะลบต้นฉบับหลังแปลงหรือไม่)

ไฟล์เพลงต้นฉบับจะไม่ถูกแก้ไข โปรแกรมใช้เฉพาะไฟล์ตั้งค่าและ cache ของตัวเอง
