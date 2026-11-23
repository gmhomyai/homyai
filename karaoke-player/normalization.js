// Loudness leveling for HOMYAI PLAYER.
// Local/server clips: measure the signal that is already flowing through the Web Audio graph,
// then apply a cached per-song gain (clamped to +/-12 dB) before EQ and volume.
// YouTube clips: the iframe is cross-origin, so the audio cannot be measured. Instead we keep
// a per-video volume offset that the user sets once and is remembered afterwards.
(function (global) {
  const CACHE_KEY = 'karaoke-loudness-v1';
  const YT_KEY = 'karaoke-youtube-volume-v1';
  const TARGET_RMS = 0.15;
  const PEAK_LIMIT = 0.9;
  const MAX_DB = 12;
  const MIN_GAIN = Math.pow(10, -MAX_DB / 20);
  const MAX_GAIN = Math.pow(10, MAX_DB / 20);

  function readStore(key) {
    try { return JSON.parse(global.localStorage?.getItem(key) || '{}'); } catch { return {}; }
  }
  function writeStore(key, value) {
    try { global.localStorage?.setItem(key, JSON.stringify(value)); } catch {}
  }
  function clampGain(gain) {
    return Math.max(MIN_GAIN, Math.min(MAX_GAIN, gain));
  }
  function getCached(id) {
    if (!id) return null;
    const value = readStore(CACHE_KEY)[id];
    return Number.isFinite(value) && value > 0 ? clampGain(value) : null;
  }
  function setCached(id, gain) {
    if (!id || !Number.isFinite(gain) || gain <= 0) return;
    const store = readStore(CACHE_KEY);
    store[id] = clampGain(gain);
    writeStore(CACHE_KEY, store);
  }
  function gainFromLevels(rms, peak) {
    if (!Number.isFinite(rms) || rms <= 0.002) return null;
    let gain = clampGain(TARGET_RMS / rms);
    if (Number.isFinite(peak) && peak > 0 && peak * gain > PEAK_LIMIT) {
      gain = Math.max(MIN_GAIN, Math.min(gain, PEAK_LIMIT / peak));
    }
    return gain;
  }
  function formatGain(gain) {
    if (!Number.isFinite(gain) || gain <= 0) return '—';
    const db = 20 * Math.log10(gain);
    return `${db >= 0 ? '+' : ''}${db.toFixed(1)} dB`;
  }

  // Measure the live signal before the gain node, converge once, cache the result.
  // Returns a cancel function so changing songs stops the old measurement.
  function trackLoudness({ context, analyser, gainNode, song, onUpdate = null }) {
    if (!context || !analyser || !gainNode || !song || song.source === 'youtube' || !song.id) return () => {};
    const cached = getCached(song.id);
    if (cached) {
      gainNode.gain.value = cached;
      onUpdate?.(cached, true);
      return () => {};
    }
    gainNode.gain.value = 1;
    onUpdate?.(null, false);
    const buffer = new Float32Array(analyser.fftSize);
    const levels = [];
    let peak = 0;
    const started = Date.now();
    let frame = 0;
    let done = false;
    const tick = () => {
      if (done) return;
      try {
        analyser.getFloatTimeDomainData(buffer);
        let sum = 0, localPeak = 0;
        for (let i = 0; i < buffer.length; i++) {
          const value = buffer[i];
          sum += value * value;
          const absolute = Math.abs(value);
          if (absolute > localPeak) localPeak = absolute;
        }
        const rms = Math.sqrt(sum / buffer.length);
        if (rms > 0.002 && localPeak < 0.999) {
          levels.push(rms);
          if (localPeak > peak) peak = localPeak;
        }
        const elapsed = Date.now() - started;
        if (levels.length >= 12 && elapsed >= 1800) {
          const sorted = [...levels].sort((a, b) => a - b);
          const gain = gainFromLevels(sorted[Math.floor(sorted.length / 2)], peak);
          if (gain) {
            setCached(song.id, gain);
            gainNode.gain.setTargetAtTime(gain, context.currentTime, 0.35);
            onUpdate?.(gain, false);
          }
          done = true;
          return;
        }
        if (elapsed < 12000) frame = global.requestAnimationFrame(tick);
        else { done = true; onUpdate?.(null, false); }
      } catch { done = true; }
    };
    if (typeof global.requestAnimationFrame === 'function') frame = global.requestAnimationFrame(tick);
    return () => { done = true; if (frame && typeof global.cancelAnimationFrame === 'function') global.cancelAnimationFrame(frame); };
  }

  function getYouTubeVolume(id) {
    if (!id) return 100;
    const value = readStore(YT_KEY)[id];
    return Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : 100;
  }
  function setYouTubeVolume(id, value) {
    if (!id || !Number.isFinite(value)) return 100;
    const next = Math.max(0, Math.min(100, Math.round(value)));
    const store = readStore(YT_KEY);
    store[id] = next;
    writeStore(YT_KEY, store);
    return next;
  }
  function youtubeEmbedSrc(id) {
    const params = new URLSearchParams({ autoplay: '1', enablejsapi: '1' });
    if (global.location && /^https?:$/.test(global.location.protocol)) params.set('origin', global.location.origin);
    return `https://www.youtube.com/embed/${id}?${params}`;
  }
  function youtubeCommand(frame, func, args) {
    try {
      frame?.contentWindow?.postMessage(JSON.stringify({ event: 'command', func, args }), '*');
      return true;
    } catch { return false; }
  }
  function applyYouTubeVolume(frame, id) {
    if (!id) return;
    youtubeCommand(frame, 'setVolume', [getYouTubeVolume(id)]);
  }
  function attachYouTubeVolume(frame, id) {
    if (!frame || !id) return () => {};
    const apply = () => applyYouTubeVolume(frame, id);
    frame.addEventListener?.('load', () => { apply(); [250, 800, 1800].forEach(delay => setTimeout(apply, delay)); });
    const onMessage = event => {
      if (event.source !== frame.contentWindow) return;
      try {
        const data = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
        if (data?.event === 'onReady' || data?.event === 'infoDelivery') apply();
      } catch {}
    };
    global.addEventListener?.('message', onMessage);
    return () => global.removeEventListener?.('message', onMessage);
  }

  const api = {
    CACHE_KEY, YT_KEY, MAX_DB, MIN_GAIN, MAX_GAIN,
    clampGain, gainFromLevels, formatGain, getCached, setCached,
    trackLoudness, getYouTubeVolume, setYouTubeVolume,
    youtubeEmbedSrc, youtubeCommand, applyYouTubeVolume, attachYouTubeVolume
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.KaraokeNormalization = api;
})(typeof window !== 'undefined' ? window : globalThis);
