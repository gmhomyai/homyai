// Cloudflare Quick Tunnel launcher for HOMYAI PLAYER.
// Opens a temporary HTTPS link to the local server and posts it to a Discord webhook.
// The link changes every time cloudflared restarts, so members get a fresh one automatically.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const configPath = path.join(root, 'online-config.json');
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

let announcedUrl = '';
let currentChild = null;

async function announce(url) {
  if (announcedUrl === url) return;
  announcedUrl = url;
  const link = `${url.replace(/\/+$/, '')}${publicPath}`;
  const content = `🎵 HOMYAI PLAYER ออนไลน์แล้ว\n${link}\nลิงก์ชั่วคราว จะเปลี่ยนทุกครั้งที่รีสตาร์ท`;
  try {
    const response = await fetch(webhook, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content })
    });
    console.log(`[${new Date().toISOString()}] Discord ${response.status} -> ${link}`);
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
  let buffered = '';
  const consume = (chunk) => {
    const text = stripAnsi(chunk.toString());
    process.stdout.write(text);
    buffered = (buffered + text).slice(-8000);
    if (!announcedUrl) {
      const match = buffered.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/i);
      if (match) announce(match[0]);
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
