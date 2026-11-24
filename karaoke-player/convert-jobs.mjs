// ตัวกลางระหว่างหน้า "เครื่องมือ" กับโปรแกรมแปลง MP4 แบบ standalone
// worker รันแยก process จึงยังทำงานต่อได้ตอนหยุด server เพื่อแปลงคลังที่กำลังใช้งาน
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const jobsDir = path.join(root, 'runtime', 'convert-jobs');
const converter = path.join(root, 'tools', 'convert-to-mp4.mjs');
const migrator = path.join(root, 'tools', 'migrate-library-refs.mjs');
const toolsDir = path.join(root, 'tools');
const batFile = path.join(toolsDir, 'convert-to-mp4.bat');
const idPattern = /^[a-zA-Z0-9_-]{6,64}$/;
const defaultLibraryRoot = () => process.env.KARAOKE_LIBRARY_ROOT || path.join(os.homedir(), 'Karaoke', 'Songs');
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const jobFile = id => path.join(jobsDir, `${id}.json`);
const activeFile = path.join(jobsDir, 'active.json');

function json(res, code, data) {
  if (res.headersSent || res.writableEnded || res.destroyed) { try { res.end(); } catch {} return true; }
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
  return true;
}
async function writeJob(job) {
  await fsp.mkdir(jobsDir, { recursive: true });
  await fsp.writeFile(jobFile(job.id), JSON.stringify(job, null, 2), 'utf8');
}
export async function readJob(id) {
  if (!idPattern.test(id || '')) return null;
  try { return JSON.parse(await fsp.readFile(jobFile(id), 'utf8')); } catch { return null; }
}
async function activeId() {
  try { return (await fsp.readFile(activeFile, 'utf8')).trim(); } catch { return ''; }
}
function publicJob(job) {
  if (!job) return null;
  return {
    id: job.id, state: job.state, source: job.source, output: job.output,
    jobs: job.jobs, replace: job.replace, force: job.force,
    insideLibrary: job.insideLibrary, progress: job.progress || '',
    log: job.log || [], error: job.error || '', report: job.report || '',
    createdAt: job.createdAt, startedAt: job.startedAt, finishedAt: job.finishedAt
  };
}
async function currentSummary() {
  const id = await activeId();
  return id ? publicJob(await readJob(id)) : null;
}
async function readBody(req, limit = 20000) {
  let raw = '';
  for await (const chunk of req) { raw += chunk; if (raw.length > limit) throw new Error('ข้อมูลที่ส่งใหญ่เกินไป'); }
  return raw ? JSON.parse(raw) : {};
}
function absolute(value, label) {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`กรุณาระบุ${label}`);
  const resolved = path.resolve(value.trim());
  if (!path.isAbsolute(resolved)) throw new Error(`${label}ต้องเป็น path แบบเต็ม`);
  return resolved;
}
function within(parent, child) {
  const rel = path.relative(parent, child);
  return rel === '' || (!rel.startsWith('..' + path.sep) && rel !== '..' && !path.isAbsolute(rel));
}
async function realPathOrResolve(value) {
  try { return await fsp.realpath(value); } catch { return path.resolve(value); }
}

export async function handleConvert(req, res, pathname, user) {
  if (!['/api/convert/info', '/api/convert/start', '/api/convert/status', '/api/convert/open'].includes(pathname)) return false;
  if (!user || user.role !== 'admin') { json(res, 403, { error: 'เฉพาะผู้ดูแลระบบ' }); return true; }
  try {
    if (pathname === '/api/convert/info' && req.method === 'GET') {
      return json(res, 200, {
        libraryRoot: defaultLibraryRoot(), toolsDir,
        batFile: fs.existsSync(batFile) ? batFile : '',
        ffmpegReady: fs.existsSync(path.join(toolsDir, 'ffmpeg', 'bin', process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg')),
        active: await currentSummary()
      });
    }
    if (pathname === '/api/convert/status' && req.method === 'GET') {
      const id = new URL(req.url, `http://${req.headers.host}`).searchParams.get('id') || await activeId();
      const job = await readJob(id);
      if (!job) return json(res, 404, { error: 'ไม่พบงานแปลงนี้' });
      return json(res, 200, { job: publicJob(job), active: id === await activeId() });
    }
    if (pathname === '/api/convert/open' && req.method === 'POST') {
      const data = await readBody(req);
      const launch = data.launch === true;
      if (process.platform === 'win32') {
        const child = launch
          ? spawn('cmd.exe', ['/c', 'start', '', `"${batFile}"`], { cwd: toolsDir, detached: true, stdio: 'ignore', windowsHide: false })
          : spawn('explorer.exe', [toolsDir], { cwd: toolsDir, detached: true, stdio: 'ignore', windowsHide: false });
        child.unref();
      }
      return json(res, 200, { ok: true, launched: launch });
    }
    if (pathname === '/api/convert/start' && req.method === 'POST') {
      const data = await readBody(req);
      const current = await readJob(await activeId());
      if (current && ['preparing', 'running'].includes(current.state)) return json(res, 409, { error: 'มีงานแปลงกำลังทำงานอยู่ กรุณารอให้เสร็จก่อน' });

      const source = absolute(data.source, 'โฟลเดอร์ต้นทาง');
      let stat;
      try { stat = await fsp.stat(source); } catch { throw new Error('ไม่พบโฟลเดอร์ต้นทาง'); }
      if (!stat.isDirectory()) throw new Error('ต้นทางต้องเป็นโฟลเดอร์');
      const protectedDirs = [path.join(root, 'runtime'), toolsDir, root];
      if (protectedDirs.some(dir => within(dir, source))) throw new Error('ห้ามเลือกโฟลเดอร์โปรแกรมเป็นต้นทาง ให้เลือกโฟลเดอร์เพลงแทน');

      let output = '';
      if (typeof data.output === 'string' && data.output.trim()) {
        output = absolute(data.output, 'โฟลเดอร์ปลายทาง');
        if (protectedDirs.some(dir => within(dir, output))) throw new Error('ห้ามเขียนผลลัพธ์ลงในโฟลเดอร์โปรแกรม');
        if (within(output, source) || within(source, output)) throw new Error('โฟลเดอร์ปลายทางต้องไม่ซ้อนทับกับต้นทาง');
      }
      const jobs = Math.max(1, Math.min(8, Number(data.jobs) || 2));
      const insideLibrary = within(await realPathOrResolve(defaultLibraryRoot()), await realPathOrResolve(source));
      const id = `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
      const job = {
        id, state: 'queued', source, output, jobs,
        replace: data.replace === true, force: data.force === true,
        insideLibrary, serverPid: process.pid, serverEntry: process.argv[1],
        report: path.join(jobsDir, `${id}-report.json`),
        progress: '', log: [], createdAt: new Date().toISOString()
      };
      await writeJob(job);
      await fsp.mkdir(jobsDir, { recursive: true });
      await fsp.writeFile(activeFile, id, 'utf8');
      const child = spawn(process.execPath, [fileURLToPath(import.meta.url)], {
        cwd: root,
        env: { ...process.env, KARAOKE_CONVERT_WORKER: id },
        detached: true, stdio: 'ignore', windowsHide: true
      });
      child.unref();
      return json(res, 202, { ok: true, id, insideLibrary });
    }
    return json(res, 405, { error: 'วิธีเรียกใช้ไม่ถูกต้อง' });
  } catch (error) {
    return json(res, 400, { error: String(error.message || error) });
  }
}

function runCommand(executable, args, onLine) {
  return new Promise((resolve, reject) => {
    const child = spawn(executable, args, { cwd: root, windowsHide: true });
    let buffer = '';
    const handle = chunk => {
      buffer += String(chunk);
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() || '';
      for (const line of lines) if (line.trim()) onLine(line.trim());
    };
    child.stdout.on('data', handle);
    child.stderr.on('data', handle);
    child.on('error', reject);
    child.on('close', code => {
      if (buffer.trim()) onLine(buffer.trim());
      resolve(code);
    });
  });
}

async function runWorker(id) {
  const job = await readJob(id);
  if (!job) return;
  let queue = Promise.resolve();
  const update = (patch, line) => {
    Object.assign(job, patch);
    if (line) {
      job.log = [...(job.log || []), `[${new Date().toLocaleTimeString('th-TH')}] ${line}`].slice(-100);
    }
    queue = queue.then(() => writeJob(job)).catch(() => {});
    return queue;
  };
  try {
    await update({ state: 'preparing', startedAt: new Date().toISOString() }, 'เริ่มเตรียมงานแปลง');
    if (job.insideLibrary) {
      await update({}, 'แปลงคลังที่เซิร์ฟเวอร์กำลังใช้ → หยุดเซิร์ฟเวอร์ 8787 ชั่วคราว (session/คิวจะหลุด)');
      await delay(1500);
      try { process.kill(job.serverPid, 'SIGTERM'); } catch (error) { await update({}, `แจ้งหยุดเซิร์ฟเวอร์: ${error.message}`); }
      await delay(1000);
    }
    await update({ state: 'running' }, 'เรียก FFmpeg แปลงเป็น MP4 ...');
    const args = [converter, job.source, '--jobs', String(job.jobs), '--report', job.report];
    if (job.output) args.push('--output', job.output);
    if (job.replace) args.push('--replace');
    if (job.force) args.push('--force');
    const code = await runCommand(process.execPath, args, line => {
      const progress = /PROGRESS\s+(\d+)\/(\d+)/.exec(line);
      if (progress) job.progress = `${progress[1]}/${progress[2]}`;
      if (line.startsWith('SUMMARY') || line.startsWith('FAIL') || line.startsWith('ERROR') || progress) {
        queue = queue.then(() => writeJob(job)).catch(() => {});
      }
    });
    await queue;
    if (code !== 0) throw new Error(`โปรแกรมแปลงออกด้วยรหัส ${code}`);
    await update({ progress: 'เสร็จ' }, 'แปลงไฟล์เสร็จแล้ว');
    if (job.insideLibrary) {
      await update({}, 'ย้ายการอ้างอิงในเพลย์ลิสต์/สถิติไปยัง token ใหม่');
      const migrationCode = await runCommand(process.execPath, [migrator, job.report], line => { update({}, line); });
      await queue;
      if (migrationCode !== 0) throw new Error(`ย้าย token ไม่สำเร็จ (รหัส ${migrationCode})`);
    }
  } catch (error) {
    await update({ state: 'failed', error: String(error.message || error), finishedAt: new Date().toISOString() }, `ERROR: ${error.message || error}`);
  } finally {
    if (job.insideLibrary) {
      await update({}, 'เริ่มเซิร์ฟเวอร์อีกครั้ง ให้ล็อกอินใหม่แล้วกลับมาหน้านี้เพื่อดูผลลัพธ์');
      try {
        const { KARAOKE_CONVERT_WORKER, ...cleanEnv } = process.env;
        const child = spawn(process.execPath, [job.serverEntry], {
          cwd: root, env: cleanEnv, detached: true, stdio: 'ignore', windowsHide: false
        });
        child.unref();
      } catch (error) { await update({}, `restart ไม่สำเร็จ: ${error.message}`); }
    }
    if (job.state !== 'failed') await update({ state: 'done', finishedAt: new Date().toISOString() }, 'งานเสร็จเรียบร้อย');
    await queue;
  }
}

const workerId = process.env.KARAOKE_CONVERT_WORKER;
const isWorkerProcess = path.basename(process.argv[1] || '') === 'convert-jobs.mjs';
if (workerId && isWorkerProcess) runWorker(workerId).catch(error => console.error('convert worker error:', error));
