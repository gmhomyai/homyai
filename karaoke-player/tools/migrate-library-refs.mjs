#!/usr/bin/env node
// หลังแปลงไฟล์ในคลังที่เซิร์ฟเวอร์ใช้งานอยู่ ให้หยุด server แล้วรันสคริปต์นี้ด้วย report จาก convert-to-mp4.mjs
// ตัวอย่าง: node tools/migrate-library-refs.mjs runtime/convert-reports/convert-report-xxx.json
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pool } from '../../karaoke-auth/player-access.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const STATS = path.join(HERE, '..', 'karaoke-data.json');
const reportArg = process.argv[2];
if (!reportArg) {
  console.log('usage: node tools/migrate-library-refs.mjs <report.json>');
  process.exit(1);
}
const report = JSON.parse(await fsp.readFile(path.resolve(reportArg), 'utf8'));
const entries = (report.entries || []).filter(entry => entry.status === 'converted' && entry.oldToken && entry.newToken);
const map = new Map(entries.map(entry => [entry.oldToken, entry.newToken]));

let dbAdmin = 0, dbPlaylist = 0;
const connection = await pool.getConnection();
try {
  await connection.beginTransaction();
  for (const [oldToken, newToken] of map) {
    const [a] = await connection.execute("UPDATE karaoke_admin_songs SET track_key=? WHERE source='server' AND track_key=?", [newToken, oldToken]);
    dbAdmin += a.affectedRows;
    const [p] = await connection.execute("UPDATE karaoke_playlist_items SET track_key=? WHERE source='server' AND track_key=?", [newToken, oldToken]);
    dbPlaylist += p.affectedRows;
  }
  await connection.commit();
} catch (error) {
  await connection.rollback();
  throw error;
} finally {
  connection.release();
}
await pool.end();

const stats = JSON.parse(await fsp.readFile(STATS, 'utf8'));
let statsMigrated = 0;
if (stats.popular && typeof stats.popular === 'object' && !Array.isArray(stats.popular)) {
  const next = { ...stats.popular };
  for (const [key, value] of Object.entries(stats.popular)) {
    if (!key.startsWith('server:')) continue;
    const newToken = map.get(key.slice(7));
    if (!newToken) continue;
    const newKey = `server:${newToken}`;
    const existing = next[newKey];
    if (!existing || (value.plays || 0) > (existing.plays || 0)) next[newKey] = { ...value, id: newKey };
    delete next[key];
    statsMigrated++;
  }
  stats.popular = next;
  await fsp.writeFile(STATS, `${JSON.stringify(stats, null, 2)}\n`, 'utf8');
}
console.log('MIGRATED', JSON.stringify({ mappings: map.size, dbAdmin, dbPlaylist, statsMigrated }));
process.exit(0);
