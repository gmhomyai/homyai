// Loudness leveling for HOMYAI PLAYER.
// Local/server clips: measure the signal that is already flowing through the Web Audio graph,
// then apply a cached per-song gain before EQ and volume. The gain only attenuates (0 dB at most),
// so quiet songs are never boosted; the target RMS is deliberately conservative.
// YouTube clips: the iframe is cross-origin, so the audio cannot be measured. Instead we keep
// a per-video volume offset that the user sets once and is remembered afterwards.
(function (global) {
  const CACHE_KEY = 'karaoke-loudness-v2';
  const YT_KEY = 'karaoke-youtube-volume-v1';
  const TARGET_RMS = 0.10;
  const PEAK_LIMIT = 0.9;
  const MAX_DB = 12;
  const MIN_GAIN = Math.pow(10, -MAX_DB / 20);
  const MAX_GAIN = 1; // leveling only turns loud songs down, never amplifies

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
    let gain = Math.min(1, TARGET_RMS / rms);
    if (Number.isFinite(peak) && peak > 0 && peak * gain > PEAK_LIMIT) {
      gain = Math.max(MIN_GAIN, Math.min(gain, PEAK_LIMIT / peak));
    }
    return clampGain(gain);
  }
  function formatGain(gain) {
    if (!Number.isFinite(gain) || gain <= 0) return '—';
    const db = 20 * Math.log10(gain);
    if (Math.abs(db) < 0.05) return 'ปกติ';
    return `${db > 0 ? '+' : ''}${db.toFixed(1)} dB`;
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
  global.KaraokeNormalization = api;
})(typeof window !== 'undefined' ? window : globalThis);


// Shared audio settings for HOMYAI PLAYER control page and separate player window.
// Keeps 7-band EQ, environment presets, vocal dB, output trim dB and song key.
(function (global) {
  'use strict';
  const STORAGE_KEY = 'karaoke-audio-settings-v1';
  const CUSTOM_KEY = 'karaoke-audio-custom-presets-v1';
  const LEGACY_KEY = 'karaoke-eq-preset';
  const MIN_DB = -12, MAX_DB = 12, MIN_KEY = -12, MAX_KEY = 12;
  const YOUTUBE_RATES = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2];

  const BANDS = [
    {id: 'sub', label: 'ซับ', freq: 60, type: 'lowshelf'},
    {id: 'low', label: 'ทุ้ม', freq: 180, type: 'peaking', q: 0.9},
    {id: 'lowMid', label: 'ทุ้มกลาง', freq: 350, type: 'peaking', q: 1},
    {id: 'mid', label: 'กลาง', freq: 1000, type: 'peaking', q: 0.8},
    {id: 'highMid', label: 'กลางแหลม', freq: 3500, type: 'peaking', q: 0.9},
    {id: 'high', label: 'แหลม', freq: 8000, type: 'peaking', q: 0.9},
    {id: 'air', label: 'ปลายแหลม', freq: 14000, type: 'highshelf'}
  ];
  const VOCAL_BAND = {id: 'vocalDb', label: 'เสียงร้อง', freq: 2500, type: 'peaking', q: 0.9};

  const PRESETS = [
    {id: 'flat', name: 'แม่แบบ: Flat · ปกติ', bands: {sub:0,low:0,lowMid:0,mid:0,highMid:0,high:0,air:0}, vocalDb:0, trimDb:0},
    {id: 'karaoke', name: 'แม่แบบ: Karaoke · ร้องง่าย', bands: {sub:-2,low:-1,lowMid:1,mid:3,highMid:4,high:3,air:1}, vocalDb:2, trimDb:0},
    {id: 'vocal', name: 'แม่แบบ: Vocal · เสียงร้องชัด', bands: {sub:-4,low:-2,lowMid:0,mid:4,highMid:5,high:3,air:1}, vocalDb:4, trimDb:0},
    {id: 'bass', name: 'แม่แบบ: Bass · ทุ้มหนัก', bands: {sub:7,low:5,lowMid:2,mid:-1,highMid:-1,high:0,air:0}, vocalDb:0, trimDb:0},
    {id: 'living', name: 'โหมด: ห้องนั่งเล่น', bands: {sub:3,low:2,lowMid:0,mid:0,highMid:-1,high:-2,air:-3}, vocalDb:1, trimDb:0},
    {id: 'outdoor', name: 'โหมด: กลางแจ้ง', bands: {sub:4,low:3,lowMid:1,mid:2,highMid:4,high:5,air:4}, vocalDb:3, trimDb:2},
    {id: 'yard', name: 'โหมด: ลานกว้าง / งานกลางคืน', bands: {sub:6,low:4,lowMid:2,mid:1,highMid:3,high:5,air:5}, vocalDb:3, trimDb:3},
    {id: 'small', name: 'โหมด: ห้องเล็ก / อพาร์ตเมนต์', bands: {sub:-3,low:-2,lowMid:-1,mid:0,highMid:-1,high:-3,air:-4}, vocalDb:1, trimDb:-1},
    {id: 'meeting', name: 'โหมด: ห้องประชุม / พูดชัด', bands: {sub:0,low:-1,lowMid:1,mid:4,highMid:3,high:1,air:0}, vocalDb:3, trimDb:0},
    {id: 'car', name: 'โหมด: ในรถ', bands: {sub:2,low:1,lowMid:0,mid:1,highMid:3,high:4,air:3}, vocalDb:2, trimDb:1},
    {id: 'speaker', name: 'โหมด: ลำโพงเล็ก / บลูทูธ', bands: {sub:5,low:4,lowMid:1,mid:0,highMid:2,high:3,air:4}, vocalDb:2, trimDb:1},
    {id: 'stage', name: 'โหมด: เวที / ปาร์ตี้', bands: {sub:5,low:3,lowMid:0,mid:-1,highMid:1,high:3,air:3}, vocalDb:2, trimDb:2},
    {id: 'theater', name: 'โหมด: โรงหนัง / ดูภาพยนตร์', bands: {sub:4,low:2,lowMid:0,mid:-1,highMid:1,high:2,air:2}, vocalDb:0, trimDb:0},
    {id: 'night', name: 'โหมด: กลางคืน / เสียงเบา', bands: {sub:1,low:1,lowMid:0,mid:-1,highMid:-2,high:-3,air:-4}, vocalDb:1, trimDb:-2},
    {id: 'acoustic', name: 'โหมด: อะคูสติก / เสียงสด', bands: {sub:0,low:1,lowMid:1,mid:2,highMid:2,high:1,air:1}, vocalDb:2, trimDb:0},
    {id: 'custom', name: 'แม่แบบ: กำหนดเอง', bands: null, vocalDb: null, trimDb: null}
  ];

  const clamp = (value, min, max, fallback = 0) => Number.isFinite(Number(value)) ? Math.min(max, Math.max(min, Number(value))) : fallback;
  const clampDb = value => clamp(value, MIN_DB, MAX_DB);
  const clampKey = value => Math.trunc(clamp(value, MIN_KEY, MAX_KEY));

  function readStore(key, fallback) {
    try {
      const value = JSON.parse(global.localStorage?.getItem(key) || 'null');
      return value && typeof value === 'object' ? value : fallback;
    } catch { return fallback; }
  }
  function writeStore(key, value) {
    try { global.localStorage?.setItem(key, JSON.stringify(value)); } catch {}
  }
  function customPresets() {
    const raw = readStore(CUSTOM_KEY, []);
    return Array.isArray(raw) ? raw.filter(item => item && typeof item.id === 'string' && typeof item.name === 'string') : [];
  }
  function listPresets() { return [...PRESETS, ...customPresets()]; }
  function findPreset(id) { return listPresets().find(item => item.id === id) || null; }

  function normalize(input) {
    const source = input && typeof input === 'object' ? input : {};
    const preset = findPreset(source.preset);
    const base = preset?.bands || {};
    const bands = {};
    for (const band of BANDS) bands[band.id] = clampDb(source.bands?.[band.id] ?? base[band.id] ?? 0);
    return {
      preset: preset ? source.preset : 'custom',
      bands,
      vocalDb: clampDb(source.vocalDb ?? preset?.vocalDb ?? 0),
      trimDb: clampDb(source.trimDb ?? preset?.trimDb ?? 0),
      key: clampKey(source.key ?? 0)
    };
  }
  function presetSettings(id) {
    const preset = findPreset(id);
    if (!preset || !preset.bands) return null;
    return normalize({preset: preset.id, bands: preset.bands, vocalDb: preset.vocalDb, trimDb: preset.trimDb});
  }
  function load() {
    const saved = readStore(STORAGE_KEY, null);
    if (saved) return normalize(saved);
    const legacy = readStore(LEGACY_KEY, null);
    if (legacy) return normalize({bands: {low: legacy.low, mid: legacy.mid, high: legacy.high}, vocalDb: 0, trimDb: 0, key: 0, preset: 'custom'});
    return normalize(null);
  }
  function save(settings) { const clean = normalize(settings); writeStore(STORAGE_KEY, clean); return clean; }
  function saveCustomPreset(settings, name) {
    const clean = normalize(settings), label = String(name || '').trim().slice(0, 40);
    if (!label) return clean;
    const id = `my-${Date.now().toString(36)}`;
    const list = customPresets();
    list.push({id, name: label, bands: clean.bands, vocalDb: clean.vocalDb, trimDb: clean.trimDb});
    writeStore(CUSTOM_KEY, list.slice(-30));
    return save({...clean, preset: id});
  }
  function dbToGain(db) { return Math.pow(10, clampDb(db) / 20); }
  function keyToRate(key) { return Math.pow(2, clampKey(key) / 12); }
  function keyToYouTubeRate(key) {
    const rate = keyToRate(key);
    return YOUTUBE_RATES.reduce((best, candidate) => Math.abs(candidate - rate) < Math.abs(best - rate) ? candidate : best, 1);
  }
  function formatDb(db) { const value = clampDb(db); return `${value > 0 ? '+' : ''}${value.toFixed(1)} dB`; }
  function formatKey(key) { const value = clampKey(key); return value === 0 ? 'ปกติ' : `${value > 0 ? '+' : ''}${value}`; }

  function applyToMedia(media, settings) {
    if (!media || !('playbackRate' in media)) return;
    try { media.playbackRate = keyToRate(settings?.key); } catch {}
  }

  function createChain(context, input, settings) {
    const filters = BANDS.map(band => {
      const filter = context.createBiquadFilter();
      filter.type = band.type; filter.frequency.value = band.freq; filter.Q.value = band.q || 0.7;
      return filter;
    });
    const vocal = context.createBiquadFilter();
    vocal.type = VOCAL_BAND.type; vocal.frequency.value = VOCAL_BAND.freq; vocal.Q.value = VOCAL_BAND.q;
    const trim = context.createGain();
    let cursor = input;
    for (const filter of filters) { cursor.connect(filter); cursor = filter; }
    cursor.connect(vocal); vocal.connect(trim);
    const chain = {
      filters, vocal, trim, output: trim,
      update(next) {
        const clean = normalize(next);
        for (let i = 0; i < filters.length; i++) filters[i].gain.value = clean.bands[BANDS[i].id];
        vocal.gain.value = clean.vocalDb;
        trim.gain.value = dbToGain(clean.trimDb);
      }
    };
    chain.update(settings);
    return chain;
  }

  function mountControls(ids, onChange) {
    const doc = global.document;
    if (!doc) return null;
    const presetSelect = doc.getElementById(ids.presetId);
    const bandBox = doc.getElementById(ids.bandsId);
    const trimInput = doc.getElementById(ids.trimId);
    const keyInput = doc.getElementById(ids.keyId);
    if (!presetSelect || !bandBox || !trimInput || !keyInput) return null;
    const controls = [...BANDS, VOCAL_BAND], sliders = {}, outputs = {};

    bandBox.replaceChildren();
    for (const band of controls) {
      const label = doc.createElement('label'); label.className = 'eq-band';
      const text = doc.createElement('span'); text.textContent = `${band.label} · ${band.freq >= 1000 ? `${band.freq / 1000}k` : band.freq}Hz`;
      const slider = doc.createElement('input');
      slider.type = 'range'; slider.min = String(MIN_DB); slider.max = String(MAX_DB); slider.step = '1'; slider.value = '0';
      slider.id = `eq-${band.id}`; slider.setAttribute('aria-label', `${band.label} dB`);
      const output = doc.createElement('output'); output.textContent = '0.0 dB';
      label.append(text, slider, output); bandBox.append(label);
      sliders[band.id] = slider; outputs[band.id] = output;
    }
    const trimOutput = doc.getElementById(ids.trimValueId), keyOutput = doc.getElementById(ids.keyValueId);

    function populatePresets() {
      presetSelect.replaceChildren();
      for (const preset of listPresets()) {
        const option = doc.createElement('option');
        option.value = preset.id; option.textContent = preset.name; presetSelect.append(option);
      }
    }
    function refresh(settings) {
      const clean = normalize(settings);
      populatePresets();
      presetSelect.value = clean.preset;
      for (const band of controls) {
        const value = band.id === 'vocalDb' ? clean.vocalDb : clean.bands[band.id];
        sliders[band.id].value = String(value);
        outputs[band.id].textContent = formatDb(value);
      }
      trimInput.value = String(clean.trimDb);
      keyInput.value = String(clean.key);
      if (trimOutput) trimOutput.textContent = formatDb(clean.trimDb);
      if (keyOutput) keyOutput.textContent = `${formatKey(clean.key)} · ${(keyToRate(clean.key) * 100).toFixed(0)}%`;
      return clean;
    }
    function collect() {
      const preset = findPreset(presetSelect.value);
      const bands = {};
      for (const band of BANDS) bands[band.id] = clampDb(sliders[band.id].value);
      return save({
        preset: presetSelect.value,
        bands,
        vocalDb: clampDb(sliders.vocalDb.value),
        trimDb: clampDb(trimInput.value),
        key: clampKey(keyInput.value)
      });
    }
    function emit() { const clean = collect(); refresh(clean); onChange?.(clean); }

    for (const band of controls) sliders[band.id].addEventListener('input', () => {
      presetSelect.value = 'custom'; emit();
    });
    trimInput.addEventListener('input', emit);
    keyInput.addEventListener('input', emit);
    presetSelect.addEventListener('change', () => {
      const chosen = presetSettings(presetSelect.value);
      if (chosen) refresh(chosen);
      emit();
    });
    return {refresh, collect, emit};
  }

  const api = {
    STORAGE_KEY, MIN_DB, MAX_DB, MIN_KEY, MAX_KEY, BANDS, VOCAL_BAND, PRESETS, YOUTUBE_RATES,
    normalize, load, save, listPresets, findPreset, presetSettings, saveCustomPreset,
    dbToGain, keyToRate, keyToYouTubeRate, formatDb, formatKey, applyToMedia, createChain, mountControls
  };
  global.KaraokeAudioSettings = api;
})(typeof window !== 'undefined' ? window : globalThis);


if (typeof module !== 'undefined' && module.exports) module.exports = { ...global.KaraokeNormalization, audioSettings: global.KaraokeAudioSettings };
