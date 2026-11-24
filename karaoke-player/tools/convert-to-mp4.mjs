#!/usr/bin/env node
// แปลงไฟล์หลายไฟล์หรือทั้งโฟลเดอร์เป็น MP4 (H.264 + AAC) ด้วย FFmpeg
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_FFMPEG = path.join(HERE, 'ffmpeg', 'bin', process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg');

const DEFAULT_EXTS = new Set([
  '.mpg', '.mpeg', '.m2v', '.avi', '.wmv', '.mov', '.mkv', '.ts', '.m2ts', '.mts',
  '.flv', '.vob', '.ogv', '.ogm', '.3gp', '.3g2', '.webm', '.m4v', '.mp4',
  '.mp3', '.wav', '.m4a', '.aac', '.flac', '.ogg', '.opus', '.wma', '.aiff', '.aif'
]);

const HELP = `
ใช้งาน: node convert-to-mp4.mjs [path ...] [options]

ตัวอย่าง
  node convert-to-mp4.mjs "D:\\Songs\\เพลง1.mpg" "D:\\Songs\\เพลง2.avi"
  node convert-to-mp4.mjs "D:\\Songs" --recursive --jobs 4
  node convert-to-mp4.mjs "D:\\Songs" --output "D:\\MP4" --replace
  node convert-to-mp4.mjs "D:\\Songs" --dry-run

options
  -o, --output <dir>       โฟลเดอร์ปลายทาง (default: แปลงข้าง ๆ ไฟล์ต้นฉบับ)
  -j, --jobs <n>           จำนวนงานพร้อมกัน (default 2)
  -r, --recursive          ลงโฟลเดอร์ย่อยด้วย (เปิดอยู่แล้วสำหรับอาร์กิวเมนต์ที่เป็นโฟลเดอร์)
      --no-recursive       ไม่ลงโฟลเดอร์ย่อย
      --replace            ลบต้นฉบับหลังแปลงสำเร็จ (ระวัง! แนะนำให้สำรองก่อน)
      --force              เขียนทับ .mp4 ที่มีอยู่แล้ว
      --ext <list>         เพิ่มนามสกุลที่ต้องการแปลง เช่น ".mid,.divx"
      --crf <n>            คุณภาพ H.264 ต่ำ=ดีกว่า (default 21)
      --preset <name>      x264 preset (default veryfast)
      --width <n>          จำกัดความกว้างสูงสุด 0=ไม่ปรับขนาด (default 1280)
      --audio-bitrate <k>  AAC bitrate เป็น kbps (default 192)
      --ffmpeg <path>      ตำแหน่ง ffmpeg.exe (default ใช้ของที่พกมา)
      --report <path>      บันทึกรายงาน JSON
      --dry-run            แสดงรายการที่จะแปลงโดยไม่เขียนไฟล์
  -q, --quiet              ลดข้อความprogress
  -h, --help               แสดงวิธีใช้

รองรับทุกรูปแบบที่ FFmpeg อ่านได้ (ดู --ext เพื่อเพิ่ม) หมายเหตุ: .mid/.midi ต้องใช้ synth เพิ่มเติม
และไฟล์ที่มี DRM/CDG ไม่สามารถแปลงด้วยชุดนี้ได้โดยตรง
`.trim();

function parseArgs(argv) {
  const options = {
    paths: [], output: '', jobs: 2, recursive: true, replace: false, force: false,
    exts: [], crf: 21, preset: 'veryfast', width: 1280, audioBitrate: 192,
    ffmpeg: DEFAULT_FFMPEG, report: '', dryRun: false, quiet: false, help: false
  };
  const values = {
    '-o': 'output', '--output': 'output', '-j': 'jobs', '--jobs': 'jobs',
    '--crf': 'crf', '--preset': 'preset', '--width': 'width',
    '--audio-bitrate': 'audioBitrate', '--ffmpeg': 'ffmpeg',
    '--report': 'report', '--ext': 'exts'
  };
  const flags = {
    '-r': ['recursive', true], '--recursive': ['recursive', true],
    '--no-recursive': ['recursive', false], '--replace': ['replace', true],
    '--force': ['force', true], '--dry-run': ['dryRun', true],
    '-q': ['quiet', true], '--quiet': ['quiet', true], '-h': ['help', true], '--help': ['help', true]
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (values[arg]) {
      const value = argv[++i];
      if (value === undefined) throw new Error(`${arg} ต้องมีค่า`);
      if (arg === '--ext') options.exts.push(...value.split(',').map(x => x.trim().toLowerCase()).filter(Boolean).map(x => x.startsWith('.') ? x : `.${x}`));
      else options[values[arg]] = value;
    } else if (flags[arg]) {
      options[flags[arg][0]] = flags[arg][1];
    } else if (arg.startsWith('-')) {
      throw new Error(`ไม่รู้จัก option: ${arg}`);
    } else options.paths.push(arg);
  }
  options.jobs = Math.max(1, Math.min(16, Number(options.jobs) || 2));
  options.crf = Math.max(0, Math.min(51, Number(options.crf) || 21));
  options.width = Math.max(0, Number(options.width) || 0);
  options.audioBitrate = Math.max(32, Math.min(512, Number(options.audioBitrate) || 192));
  return options;
}

async function walk(dir, recursive, out = []) {
  for (const entry of await fsp.readdir(dir, { withFileTypes: true })) {
    if (entry.isSymbolicLink()) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) { if (recursive) await walk(full, recursive, out); }
    else if (entry.isFile()) out.push(full);
  }
  return out;
}
async function isMp4(file) {
  try {
    const handle = await fsp.open(file, 'r');
    const head = Buffer.alloc(12);
    await handle.read(head, 0, 12, 0);
    await handle.close();
    return head.subarray(4, 8).toString('ascii') === 'ftyp';
  } catch { return false; }
}
async function sizeOf(file) { try { return (await fsp.stat(file)).size; } catch { return 0; } }
function targetFor(source, baseDir, outputRoot) {
  const ext = path.extname(source);
  const stem = source.slice(0, source.length - ext.length);
  if (!outputRoot) return `${stem}.mp4`;
  const rel = path.relative(baseDir, source);
  return path.join(outputRoot, rel.slice(0, rel.length - ext.length) + '.mp4');
}
function runFfmpeg(source, output, options, temp) {
  return new Promise((resolve, reject) => {
    const args = [
      '-hide_banner', '-loglevel', 'error', '-y', '-i', source,
      '-map', '0:v:0?', '-map', '0:a:0?', '-sn', '-dn', '-map_metadata', '0'
    ];
    if (options.width > 0) args.push('-vf', `scale=trunc(min(${options.width}\\,iw)/2)*2:-2`);
    args.push(
      '-c:v', 'libx264', '-preset', options.preset, '-crf', String(options.crf), '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-b:a', `${options.audioBitrate}k`, '-ar', '48000', '-ac', '2',
      '-movflags', '+faststart', temp
    );
    let stderr = '';
    const child = spawn(options.ffmpeg, args, { windowsHide: true });
    child.stderr.on('data', chunk => { stderr += chunk; if (stderr.length > 6000) stderr = stderr.slice(-6000); });
    child.on('error', reject);
    child.on('close', code => code === 0 ? resolve() : reject(new Error(`ffmpeg exit ${code}: ${stderr.trim().slice(-700)}`)));
  });
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help || options.paths.length === 0) { console.log(HELP); return; }
  const allowed = new Set([...DEFAULT_EXTS, ...options.exts]);
  const report = {
    startedAt: new Date().toISOString(), options: { ...options, exts: [...allowed] },
    sources: [], entries: [], failures: [], summary: {}
  };
  report.sources = options.paths;

  let plan = [];
  for (const input of options.paths) {
    let stat;
    try { stat = await fsp.stat(input); } catch (error) { report.failures.push({ source: input, error: `ไม่พบ path: ${error.message}` }); continue; }
    const baseDir = stat.isDirectory() ? input : path.dirname(path.resolve(input));
    const inputs = stat.isDirectory() ? await walk(input, options.recursive) : [path.resolve(input)];
    for (const source of inputs) {
      const name = path.basename(source);
      if (name.startsWith('.') || /\.part$|\.tmp$|\.converting-.*\.mp4$/i.test(name)) continue;
      const ext = path.extname(source).toLowerCase();
      if (!allowed.has(ext)) { report.entries.push({ source, status: 'unsupported' }); continue; }
      if (ext === '.mp4' && !options.force) { report.entries.push({ source, status: 'already-mp4' }); continue; }
      const relOld = path.relative(baseDir, source);
      const relNew = relOld.slice(0, relOld.length - ext.length) + '.mp4';
      plan.push({
        source,
        target: targetFor(source, baseDir, options.output ? path.resolve(options.output) : ''),
        oldToken: Buffer.from(relOld, 'utf8').toString('base64url'),
        newToken: Buffer.from(relNew, 'utf8').toString('base64url')
      });
    }
  }
  const claimed = new Map();
  plan = plan.filter(item => {
    const key = path.resolve(item.target).toLowerCase();
    if (claimed.has(key)) { report.entries.push({ source: item.source, target: item.target, status: 'target-conflict' }); return false; }
    claimed.set(key, item.source);
    return true;
  });
  if (!options.dryRun && options.output) await fsp.mkdir(path.resolve(options.output), { recursive: true });

  if (options.dryRun) {
    for (const item of plan) report.entries.push({ ...item, status: 'dry-run' });
  } else {
    let index = 0, done = 0;
    const started = Date.now();
    const log = message => { if (!options.quiet) console.log(message); };
    async function worker() {
      while (true) {
        const i = index++;
        if (i >= plan.length) return;
        const item = plan[i];
        const { source, target } = item;
        const sizeBefore = await sizeOf(source);
        let temp = null;
        try {
          if (!options.force && await isMp4(target)) {
            report.entries.push({ ...item, status: 'exists', sizeBefore });
          } else {
            await fsp.mkdir(path.dirname(target), { recursive: true });
            temp = path.join(path.dirname(target), `${path.basename(target)}.converting-${process.pid}-${i}.mp4`);
            await runFfmpeg(source, target, options, temp);
            if (!(await isMp4(temp))) throw new Error('ผลลัพธ์ไม่ใช่ MP4 ที่ถูกต้อง');
            if (await sizeOf(temp) === 0) throw new Error('ไฟล์ที่แปลงได้มีขนาด 0');
            if (options.force) await fsp.rm(target, { force: true });
            await fsp.rename(temp, target);
            temp = null;
            let deleted = false;
            if (options.replace && path.resolve(source) !== path.resolve(target)) { await fsp.unlink(source); deleted = true; }
            report.entries.push({ ...item, status: 'converted', deletedOriginal: deleted, sizeBefore, sizeAfter: await sizeOf(target) });
          }
        } catch (error) {
          if (temp) { try { await fsp.unlink(temp); } catch {} }
          report.failures.push({ source, target, error: String(error.message || error) });
          console.error(`FAIL ${source}: ${error.message || error}`);
        } finally {
          done++;
          if (done % 10 === 0 || done === plan.length) {
            const elapsed = (Date.now() - started) / 1000;
            const eta = done ? ((plan.length - done) / (done / elapsed)) : 0;
            log(`PROGRESS ${done}/${plan.length} elapsed=${elapsed.toFixed(0)}s eta=${eta.toFixed(0)}s`);
          }
        }
      }
    }
    await Promise.all(Array.from({ length: options.jobs }, () => worker()));
  }

  const count = status => report.entries.filter(entry => entry.status === status).length;
  report.summary = {
    planned: plan.length,
    converted: count('converted'),
    deletedOriginals: report.entries.filter(entry => entry.deletedOriginal).length,
    skippedExists: count('exists'),
    skippedAlreadyMp4: count('already-mp4'),
    skippedUnsupported: count('unsupported'),
    skippedConflict: count('target-conflict'),
    dryRun: count('dry-run'),
    failures: report.failures.length
  };
  report.finishedAt = new Date().toISOString();
  const reportPath = options.report
    ? path.resolve(options.report)
    : path.join(HERE, '..', 'runtime', 'convert-reports', `convert-report-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  await fsp.mkdir(path.dirname(reportPath), { recursive: true });
  await fsp.writeFile(reportPath, JSON.stringify(report, null, 2), 'utf8');
  console.log('SUMMARY', JSON.stringify({ ...report.summary, report: reportPath }));
}

main().catch(error => { console.error(`ERROR: ${error.message}`); process.exitCode = 1; });
