// Менеджер звука (D1): WebAudio-граф с тремя шинами (sfx/music/voice), ленивая
// инициализация только после жеста пользователя, дакинг музыки на время SFX,
// кроссфейд эмбиента при смене арены, стоп на паузе/фоне и возобновление.
// Чистые правила (гейтинг/дакинг/кроссфейд/дефолты) — в audio-core.js,
// маппинг игровых событий на ассеты — в audio-events.js (D2).
// Все ассеты локальные (import.meta.glob → URL бандла), ноль внешних запросов.
import {
  AMBIENT_REL_GAIN,
  CROSSFADE_SEC,
  MUSIC_REL_GAIN,
  SOUND_DEFAULTS,
  ambienceForArena,
  busEnabled,
  busGain,
  duckSchedule,
  normalizeSoundSettings,
} from './audio-core.js';

// URL ассетов из бандла. Верхний уровень — music (Higgsfield)/amb_*/sfx_*; голос — ru/*.m4a.
const assetUrls = import.meta.glob('./assets/audio/*.m4a', { eager: true, query: '?url', import: 'default' });
const voiceUrls = import.meta.glob('./assets/audio/voice/ru/*.m4a', { eager: true, query: '?url', import: 'default' });
const baseName = (path) => path.split('/').pop().replace(/\.m4a$/, '');
const URLS = Object.fromEntries(Object.entries(assetUrls).map(([path, url]) => [baseName(path), url]));
const VOICE_URLS = Object.fromEntries(Object.entries(voiceUrls).map(([path, url]) => [baseName(path), url]));

const clamp01 = (value) => Math.min(1, Math.max(0, value));

export function createAudioManager() {
  let settings = { ...SOUND_DEFAULTS };
  let ctx = null;
  let master = null;
  let sfxBus = null;
  let musicBus = null;
  let voiceBus = null;
  let duckGain = null;
  let musicLoopGain = null;
  let ambBus = null;
  let unlocked = false;
  let stopped = false;
  let currentArenaId = null;
  let musicSource = null;
  let voiceSource = null;
  const ambientEntries = new Set();
  const activeSfx = new Set();
  const bufferCache = new Map();
  // Наблюдаемость для регрессий D2: короткие SFX успевают закончиться до
  // проверки, поэтому считаем старты источников, а не только активные.
  const playCounts = { sfx: 0, music: 0, ambient: 0, voice: 0 };
  let voiceInterrupts = 0;
  let lastSfx = null;
  let lastVoice = null;

  const ready = () => unlocked && !stopped && ctx && ctx.state !== 'closed';

  function applyBusGains() {
    if (!ctx) return;
    sfxBus.gain.value = busGain('sfx', settings);
    musicBus.gain.value = busGain('music', settings);
    voiceBus.gain.value = busGain('voice', settings);
  }

  // Граф создаётся один раз в жесте; шины переиспользуются, узлы источников
  // освобождаются по окончании/остановке (не течёт).
  function ensureContext() {
    if (ctx) return true;
    const AudioCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtor) return false;
    ctx = new AudioCtor();
    master = ctx.createGain();
    master.connect(ctx.destination);
    sfxBus = ctx.createGain();
    sfxBus.connect(master);
    musicBus = ctx.createGain();
    musicBus.connect(master);
    voiceBus = ctx.createGain();
    voiceBus.connect(master);
    duckGain = ctx.createGain();
    duckGain.gain.value = 1;
    duckGain.connect(musicBus);
    musicLoopGain = ctx.createGain();
    musicLoopGain.gain.value = MUSIC_REL_GAIN;
    musicLoopGain.connect(duckGain);
    ambBus = ctx.createGain();
    ambBus.gain.value = AMBIENT_REL_GAIN;
    ambBus.connect(duckGain);
    applyBusGains();
    return true;
  }

  function loadBuffer(url) {
    if (!url || !ctx) return Promise.resolve(null);
    if (bufferCache.has(url)) return bufferCache.get(url);
    const pending = fetch(url)
      .then((response) => response.arrayBuffer())
      .then((bytes) => ctx.decodeAudioData(bytes))
      .catch(() => null);
    bufferCache.set(url, pending);
    return pending;
  }

  function stopSource(source) {
    if (!source) return;
    try { source.stop(); } catch { /* уже остановлен */ }
    source.disconnect();
  }

  // --- Музыкальный луп ---
  function startMusic() {
    if (!ready() || !settings.music || musicSource) return;
    loadBuffer(URLS.music).then((buffer) => {
      if (!buffer || !ready() || !settings.music || musicSource) return;
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      source.connect(musicLoopGain);
      source.start();
      musicSource = source;
      playCounts.music += 1;
    });
  }

  function stopMusic() {
    stopSource(musicSource);
    musicSource = null;
  }

  // --- Эмбиент арены с кроссфейдом ---
  function removeAmbient(entry) {
    if (entry.timer) clearTimeout(entry.timer);
    stopSource(entry.source);
    entry.gain.disconnect();
    ambientEntries.delete(entry);
  }

  function fadeOutAmbient(entry) {
    if (entry.fadingOut) return;
    entry.fadingOut = true;
    const t = ctx.currentTime;
    entry.gain.gain.cancelScheduledValues(t);
    entry.gain.gain.setValueAtTime(entry.gain.gain.value, t);
    entry.gain.gain.linearRampToValueAtTime(0, t + CROSSFADE_SEC);
    entry.timer = setTimeout(() => removeAmbient(entry), CROSSFADE_SEC * 1000 + 60);
  }

  function startAmbient(name, id, fade) {
    loadBuffer(URLS[name]).then((buffer) => {
      if (!buffer || !ready() || !settings.music) return;
      // Повторный запрос той же арены, пока новый эмбиент ещё грузился, — не плодим дубль.
      if ([...ambientEntries].some((entry) => entry.id === id && !entry.fadingOut)) return;
      const gain = ctx.createGain();
      gain.connect(ambBus);
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      source.connect(gain);
      const entry = { id, source, gain, timer: null, fadingOut: false };
      ambientEntries.add(entry);
      const t = ctx.currentTime;
      if (fade) {
        gain.gain.setValueAtTime(0, t);
        gain.gain.linearRampToValueAtTime(1, t + CROSSFADE_SEC);
      } else {
        gain.gain.setValueAtTime(1, t);
      }
      source.start();
      playCounts.ambient += 1;
    });
  }

  function crossfadeTo(id) {
    for (const entry of ambientEntries) fadeOutAmbient(entry);
    const name = ambienceForArena(id);
    if (name) startAmbient(name, id, true);
  }

  function ensureAmbient(id) {
    if ([...ambientEntries].some((entry) => entry.id === id && !entry.fadingOut)) return;
    crossfadeTo(id);
  }

  function stopAllAmbient() {
    for (const entry of [...ambientEntries]) removeAmbient(entry);
  }

  function reconcileBackground() {
    if (!ready()) return;
    if (settings.music) {
      startMusic();
      if (currentArenaId) ensureAmbient(currentArenaId);
    } else {
      stopMusic();
      stopAllAmbient();
    }
  }

  // --- Дакинг музыки на время SFX ---
  function applyDuck(duration) {
    if (!ctx || !settings.music) return;
    const t = ctx.currentTime;
    const schedule = duckSchedule(duration);
    const gain = duckGain.gain;
    gain.cancelScheduledValues(t);
    gain.setValueAtTime(gain.value, t);
    gain.linearRampToValueAtTime(schedule.depth, t + schedule.attackEnd);
    gain.setValueAtTime(schedule.depth, t + schedule.holdEnd);
    gain.linearRampToValueAtTime(1, t + schedule.releaseEnd);
  }

  // --- Публичный API ---
  function unlock() {
    if (!ensureContext()) return;
    unlocked = true;
    if (ctx.state === 'suspended') ctx.resume();
    if (!stopped) reconcileBackground();
  }

  function playSfx(name) {
    if (!ready() || !settings.sfx) return;
    const url = URLS[`sfx_${name}`];
    if (!url) return;
    loadBuffer(url).then((buffer) => {
      if (!buffer || !ready() || !settings.sfx) return;
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(sfxBus);
      const entry = { source };
      activeSfx.add(entry);
      source.onended = () => { source.disconnect(); activeSfx.delete(entry); };
      source.start();
      playCounts.sfx += 1;
      lastSfx = name;
      applyDuck(buffer.duration);
    });
  }

  function playVoice(char) {
    if (!ready() || !settings.voice) return;
    const url = VOICE_URLS[char];
    if (!url) return;
    loadBuffer(url).then((buffer) => {
      if (!buffer || !ready() || !settings.voice) return;
      // Новое касание прерывает предыдущую подсказку: голос не наслаивается.
      if (voiceSource) voiceInterrupts += 1;
      stopSource(voiceSource);
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(voiceBus);
      source.onended = () => { source.disconnect(); if (voiceSource === source) voiceSource = null; };
      source.start();
      voiceSource = source;
      playCounts.voice += 1;
      lastVoice = char;
    });
  }

  function stopAll() {
    stopped = true;
    stopMusic();
    stopAllAmbient();
    for (const entry of [...activeSfx]) { stopSource(entry.source); activeSfx.delete(entry); }
    stopSource(voiceSource);
    voiceSource = null;
    if (ctx && ctx.state === 'running') ctx.suspend();
  }

  function resume() {
    if (!unlocked || !ctx) return;
    stopped = false;
    if (ctx.state === 'suspended') ctx.resume();
    applyBusGains();
    reconcileBackground();
  }

  function setArena(id) {
    currentArenaId = id;
    if (ready() && settings.music) crossfadeTo(id);
  }

  function applySettings(next) {
    settings = normalizeSoundSettings(next);
    applyBusGains();
    if (!settings.voice) { stopSource(voiceSource); voiceSource = null; }
    reconcileBackground();
  }

  return {
    unlock,
    playSfx,
    playVoice,
    setSfx(on) { settings.sfx = Boolean(on); applyBusGains(); },
    setMusic(on) { settings.music = Boolean(on); applyBusGains(); reconcileBackground(); },
    setVoice(on) { settings.voice = Boolean(on); applyBusGains(); if (!settings.voice) { stopSource(voiceSource); voiceSource = null; } },
    setVolume(value) { settings.volume = clamp01(Number.isFinite(value) ? value : SOUND_DEFAULTS.volume); applyBusGains(); },
    setArena,
    stopAll,
    resume,
    applySettings,
    isEnabled(bus) { return busEnabled(bus, settings); },
    getSettings() { return { ...settings }; },
    // Наблюдаемость для D2/проверок: активные источники, состояние графа,
    // счётчики стартов/последние события и уровни шин (mute = нулевой gain).
    debugState() {
      return {
        unlocked, stopped, ctxState: ctx?.state ?? null, currentArenaId,
        musicPlaying: Boolean(musicSource),
        ambientCount: ambientEntries.size,
        sfxCount: activeSfx.size,
        voicePlaying: Boolean(voiceSource),
        settings: { ...settings },
        plays: { ...playCounts },
        voiceInterrupts,
        lastSfx,
        lastVoice,
        ambients: [...ambientEntries].map((entry) => ({ id: entry.id, fadingOut: entry.fadingOut })),
        gains: {
          sfx: sfxBus?.gain.value ?? null,
          music: musicBus?.gain.value ?? null,
          voice: voiceBus?.gain.value ?? null,
        },
      };
    },
  };
}
