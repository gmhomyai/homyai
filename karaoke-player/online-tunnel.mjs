// Cloudflare Quick Tunnel launcher for HOMYAI PLAYER.
// Opens a temporary HTTPS link to the local server and keeps one Discord message updated.
// The link changes every time cloudflared restarts, so that same message is edited with the new link.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const configPath = path.join(root, 'online-config.json');
const statePath = path.join(root, 'online-tunnel-state.json');
const config = fs.existsSync(configPath) ? JSON.parse(fs.readFileSync(configPath, 'utf8')) : {};
const webhook = String(config.discordWebhook || process.env.DISCORD_WEBHOOK_URL || '').trim();
const port = Number(process.env.PORT || 8787);
const cloudflared = process.env.CLOUDFLARED_PATH || 'C:\\Program Files (x86)\\cloudflared\\cloudflared.exe';
const target = `http://127.0.0.1:${port}`;
const publicPath = '/karaoke-player/';

if (!webhook.startsWith('https://discord.com/api/webhooks/')) {
  console.error('Missing or invalid Discord webhook in online-config.json');
  process.exit(1);
}
if (!fs.existsSync(cloudflared)) {
  console.error(`cloudflared not found: ${cloudflared}`);
  process.exit(1);
}

function readState() {
  try { return JSON.parse(fs.readFileSync(statePath, 'utf8')); } catch { return {}; }
}
function saveState(state) {
  try { fs.writeFileSync(statePath, JSON.stringify(state, null, 2), 'utf8'); } catch (error) { console.error(`Cannot save tunnel state: ${error.message}`); }
}

const state = readState();
let currentChild = null;

async function announce(url) {
  const link = `${url.replace(/\/+$/, '')}${publicPath}`;
  const content = `🎵 HOMYAI PLAYER ออนไลน์แล้ว\n[HOMYAI PLAYER](${link})\nลิงก์ชั่วคราว จะเปลี่ยนทุกครั้งที่รีสตาร์ท`;
  const body = JSON.stringify({ content });
  const headers = { 'Content-Type': 'application/json' };
  try {
    if (state.messageId) {
      const edit = await fetch(`${webhook}/messages/${state.messageId}`, { method: 'PATCH', headers, body });
      if (edit.ok || ![401, 403, 404].includes(edit.status)) {
        console.log(`[${new Date().toISOString()}] Discord updated ${edit.status} -> ${link}`);
        return;
      }
      console.warn(`[${new Date().toISOString()}] Discord edit failed (${edit.status}), creating a new message`);
    }
    const response = await fetch(`${webhook}?wait=true`, { method: 'POST', headers, body });
    const data = await response.json().catch(() => null);
    if (response.ok && data?.id) {
      state.messageId = data.id;
      saveState(state);
      console.log(`[${new Date().toISOString()}] Discord created ${response.status} -> ${link}`);
    } else {
      console.error(`[${new Date().toISOString()}] Discord create failed ${response.status}: ${JSON.stringify(data)}`);
    }
  } catch (error) {
    console.error(`[${new Date().toISOString()}] Discord notify failed: ${error.message}`);
  }
}

function stripAnsi(text) {
  return text.replace(/\x1B\[[0-9;]*[A-Za-z]/g, '').replace(/\r/g, '');
}

function run() {
  console.log(`[${new Date().toISOString()}] Starting tunnel to ${target}`);
  const child = spawn(cloudflared, ['tunnel', '--no-autoupdate', '--url', target], {
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true
  });
  currentChild = child;
  let announcedUrl = '';
  let buffered = '';
  const consume = (chunk) => {
    const text = stripAnsi(chunk.toString());
    process.stdout.write(text);
    buffered = (buffered + text).slice(-8000);
    if (!announcedUrl) {
      const match = buffered.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/i);
      if (match) {
        announcedUrl = match[0];
        announce(match[0]);
      }
    }
  };
  child.stdout.on('data', consume);
  child.stderr.on('data', consume);
  child.on('error', (error) => console.error(`[${new Date().toISOString()}] cloudflared error: ${error.message}`));
  child.on('exit', (code) => {
    if (currentChild !== child) return;
    currentChild = null;
    console.error(`[${new Date().toISOString()}] cloudflared exited (${code}), retrying in 5s`);
    setTimeout(run, 5000);
  });
}

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    try { currentChild?.kill(); } catch {}
    process.exit(0);
  });
}

run();
