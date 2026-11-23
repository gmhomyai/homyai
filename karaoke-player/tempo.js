// Lightweight tempo estimation for auto-play. Runs in the browser so no FFmpeg or server analysis is needed.
(function (global) {
  const CACHE_KEY = 'karaoke-tempo-v1';
  const CHUNK = 2_000_000;
  const readCache = () => { try { return JSON.parse(global.localStorage?.getItem(CACHE_KEY) || '{}'); } catch { return {}; } };
  const getCached = id => (id ? readCache()[id] ?? null : null);
  function setCached(id, bpm) {
    if (!id || !Number.isFinite(bpm)) return;
    const cache = readCache(); cache[id] = Math.round(bpm);
    try { global.localStorage?.setItem(CACHE_KEY, JSON.stringify(cache)); } catch {}
  }
  function estimateBpmFromBuffer(audio) {
    if (!audio || !audio.sampleRate || !audio.length) return null;
    const rate = audio.sampleRate, frame = 1024, fps = rate / frame;
    const frames = Math.floor(Math.min(audio.length, Math.floor(rate * 30)) / frame);
    if (frames < 20) return null;
    const left = audio.getChannelData(0);
    const right = audio.numberOfChannels > 1 ? audio.getChannelData(1) : null;
    const rms = new Float32Array(frames);
    for (let f = 0; f < frames; f++) {
      let sum = 0, count = 0;
      for (let i = f * frame; i < (f + 1) * frame; i += 2) {
        const value = right ? (left[i] + right[i]) / 2 : left[i];
        sum += value * value; count++;
      }
      rms[f] = Math.sqrt(sum / Math.max(1, count));
    }
    const onset = new Float32Array(frames);
    let mean = 0;
    for (let f = 1; f < frames; f++) { onset[f] = Math.max(0, rms[f] - rms[f - 1]); mean += onset[f]; }
    mean /= Math.max(1, frames - 1);
    if (mean <= 0) return null;
    for (let f = 1; f < frames; f++) onset[f] = Math.max(0, onset[f] - mean * 0.6);
    const minLag = Math.max(2, Math.floor(fps * 60 / 180));
    const maxLag = Math.min(Math.floor(frames / 2), Math.ceil(fps * 60 / 60));
    let bestLag = 0, bestScore = -Infinity;
    for (let lag = minLag; lag <= maxLag; lag++) {
      let score = 0, norm = 0;
      for (let f = lag; f < frames; f++) { score += onset[f] * onset[f - lag]; norm += onset[f - lag] * onset[f - lag]; }
      if (norm > 0) score /= norm;
      if (score > bestScore) { bestScore = score; bestLag = lag; }
    }
    if (!bestLag || bestScore < 0.01) return null;
    let bpm = 60 * fps / bestLag;
    while (bpm < 70) bpm *= 2;
    while (bpm > 180) bpm /= 2;
    return Math.round(bpm);
  }
  async function decodeBpm(buffer) {
    if (!buffer || !buffer.byteLength) return null;
    const Context = global.AudioContext || global.webkitAudioContext;
    if (!Context) return null;
    const context = new Context();
    try {
      const audio = await context.decodeAudioData(buffer);
      return estimateBpmFromBuffer(audio);
    } catch { return null; } finally { try { await context.close(); } catch {} }
  }
  async function readAudio(song, full) {
    if (song.file && typeof song.file.slice === 'function' && song.file.size) {
      return await (full ? song.file.arrayBuffer() : song.file.slice(0, Math.min(CHUNK, song.file.size)).arrayBuffer());
    }
    if (!song.url) return null;
    const options = full ? {} : { headers: { Range: `bytes=0-${CHUNK - 1}` } };
    const response = await fetch(song.url, options);
    if (!response.ok && response.status !== 206) return null;
    return await response.arrayBuffer();
  }
  async function estimateTempo(song, allowFull = true) {
    if (!song || song.source === 'youtube' || !song.id) return null;
    const cached = getCached(song.id);
    if (cached) return cached;
    try {
      let bpm = await decodeBpm(await readAudio(song, false));
      if (!bpm && allowFull) bpm = await decodeBpm(await readAudio(song, true));
      if (bpm) { setCached(song.id, bpm); return bpm; }
    } catch {}
    return null;
  }
  async function chooseNext(pool, current, recentIds = [], estimate = estimateTempo, limit = 6) {
    const candidates = (pool || []).filter(s => s && s.id && s.id !== current?.id && !recentIds.includes(s.id));
    if (!candidates.length) return null;
    const fallback = candidates[0];
    if (!current) return fallback;
    const currentBpm = await estimate(current);
    if (!currentBpm) return fallback;
    const sampled = candidates.slice(0, Math.max(1, limit));
    const tempos = [];
    for (let i = 0; i < sampled.length; i += 2) {
      const batch = await Promise.all(sampled.slice(i, i + 2).map(s => Promise.resolve(estimate(s)).catch(() => null)));
      tempos.push(...batch);
    }
    let best = null, difference = Infinity;
    for (let i = 0; i < sampled.length; i++) {
      if (!tempos[i]) continue;
      const distance = Math.abs(tempos[i] - currentBpm);
      if (distance < difference) { difference = distance; best = sampled[i]; }
    }
    return best || fallback;
  }
  const api = { estimateTempo, chooseNext, estimateBpmFromBuffer, getCached };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.KaraokeTempo = api;
})(typeof window !== 'undefined' ? window : globalThis);
