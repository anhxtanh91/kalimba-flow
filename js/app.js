import {
  KALIMBA_MODEL_LIST,
  KALIMBA_THEMES,
  MARKER_STYLES,
  getKalimbaModel,
  getTineDisplayLabel,
} from './kalimba-layout.js';
import { KalimbaAudioEngine } from './audio-engine.js';
import {
  BUILTIN_SONG_DEFS,
  SONG_CATEGORIES,
  estimateSongDurationSec,
  compileSongForModel,
  loadCustomSongDefs,
  parseCustomTabDef,
  saveCustomSongRecord,
  deleteCustomSongRecord,
} from './songs.js';
import { WaterfallRenderer } from './waterfall.js';

const APP_VERSION = 'v1.22';
const PREFS_KEY = 'kalimba_flow_prefs_v3';
const audio = new KalimbaAudioEngine();

function loadPrefs() {
  try {
    return JSON.parse(localStorage.getItem(PREFS_KEY) || '{}');
  } catch {
    return {};
  }
}

const savedPrefs = loadPrefs();

// ==================== TRẠNG THÁI ỨNG DỤNG ====================
const state = {
  view: 'home', // 'home' | 'play'
  keyCount: [8, 10, 15, 17, 21].includes(Number(savedPrefs.keyCount)) ? Number(savedPrefs.keyCount) : 17,

  songDefs: [...loadCustomSongDefs(), ...BUILTIN_SONG_DEFS],
  currentSongDef: null,
  currentSong: null,
  freePlay: false,

  isPlaying: false,
  currentTime: 0,
  playbackRate: 1.0,
  lastFrameTs: 0,

  // Giao diện & Căn đàn thật
  themeId: savedPrefs.themeId || 'mahogany',
  markerStyle: savedPrefs.markerStyle || 'classic',
  alignWidthPct: Number(savedPrefs.alignWidthPct) || 100,
  notationMode: savedPrefs.notationMode || 'both',
  lookAheadSec: Number(savedPrefs.lookAheadSec) || 3.2,
  countdownOn: savedPrefs.countdownOn !== undefined ? Boolean(savedPrefs.countdownOn) : true,
  hapticOn: savedPrefs.hapticOn !== undefined ? Boolean(savedPrefs.hapticOn) : true,
  volumePct: savedPrefs.volumePct !== undefined ? Number(savedPrefs.volumePct) : 85,

  // Tập luyện
  waitMode: false,
  waitingTines: new Set(),
  waitingNoteTime: null,
  sampleAudioOn: true,
  metronomeOn: false,
  countdownActive: false,

  // Lặp đoạn A-B
  loopA: null,
  loopB: null,

  lastTriggerTime: -1,
  lastBeatIndex: -1,

  selectedCategory: 'Tất cả',
  collapsedCategories: new Set(),
  searchQuery: '',
  deferredInstallPrompt: null,
};

function getCurrentModel() {
  return getKalimbaModel(state.keyCount);
}

let savePrefsTimer = null;
function savePrefs() {
  clearTimeout(savePrefsTimer);
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify({
      keyCount: state.keyCount,
      themeId: state.themeId,
      markerStyle: state.markerStyle,
      alignWidthPct: state.alignWidthPct,
      notationMode: state.notationMode,
      lookAheadSec: state.lookAheadSec,
      countdownOn: state.countdownOn,
      hapticOn: state.hapticOn,
      volumePct: state.volumePct,
    }));
  } catch {
    // Bỏ qua nếu bộ nhớ đầy
  }
}

function scheduleSavePrefs() {
  clearTimeout(savePrefsTimer);
  savePrefsTimer = setTimeout(savePrefs, 220);
}

// ==================== DOM ELEMENTS ====================
const el = {
  homeView: document.getElementById('homeView'),
  playView: document.getElementById('playView'),

  homeContinueBtn: document.getElementById('homeContinueBtn'),
  homeContinueSongName: document.getElementById('homeContinueSongName'),
  menuSongsBtn: document.getElementById('menuSongsBtn'),
  menuSongsDesc: document.getElementById('menuSongsDesc'),
  menuThemeBtn: document.getElementById('menuThemeBtn'),
  menuCurrentThemeDesc: document.getElementById('menuCurrentThemeDesc'),
  menuTabBtn: document.getElementById('menuTabBtn'),
  menuFreePlayBtn: document.getElementById('menuFreePlayBtn'),
  menuFreePlayDesc: document.getElementById('menuFreePlayDesc'),
  menuSettingsBtn: document.getElementById('menuSettingsBtn'),
  menuCurrentModelDesc: document.getElementById('menuCurrentModelDesc'),
  menuInstallBtn: document.getElementById('menuInstallBtn'),
  homeQuickSongs: document.getElementById('homeQuickSongs'),

  backHomeBtn: document.getElementById('backHomeBtn'),
  currentSongTitle: document.getElementById('currentSongTitle'),
  currentSongMeta: document.getElementById('currentSongMeta'),
  openSongsBtn: document.getElementById('openSongsBtn'),
  toggleFocusModeBtn: document.getElementById('toggleFocusModeBtn'),
  exitFocusModeBtn: document.getElementById('exitFocusModeBtn'),
  focusPlayPauseBtn: document.getElementById('focusPlayPauseBtn'),
  focusRewindBtn: document.getElementById('focusRewindBtn'),
  openThemeModalBtn: document.getElementById('openThemeModalBtn'),
  openSettingsBtn: document.getElementById('openSettingsBtn'),

  alignStageFrame: document.getElementById('alignStageFrame'),
  waterfallContainer: document.getElementById('waterfallContainer'),
  waterfallCanvas: document.getElementById('waterfallCanvas'),
  stageStatusPill: document.getElementById('stageStatusPill'),
  countdownOverlay: document.getElementById('countdownOverlay'),
  countdownNumber: document.getElementById('countdownNumber'),

  kalimbaDeck: document.getElementById('kalimbaDeck'),
  kalimbaTines: document.getElementById('kalimbaTines'),

  currentTimeLabel: document.getElementById('currentTimeLabel'),
  totalTimeLabel: document.getElementById('totalTimeLabel'),
  timelineScrubber: document.getElementById('timelineScrubber'),
  loopHighlight: document.getElementById('loopHighlight'),

  restartBtn: document.getElementById('restartBtn'),
  rewindBtn: document.getElementById('rewindBtn'),
  playPauseBtn: document.getElementById('playPauseBtn'),
  playIcon: document.getElementById('playIcon'),
  pauseIcon: document.getElementById('pauseIcon'),
  forwardBtn: document.getElementById('forwardBtn'),
  loopAbBtn: document.getElementById('loopAbBtn'),
  loopAbLabel: document.getElementById('loopAbLabel'),

  speedBadge: document.getElementById('speedBadge'),
  speedSlider: document.getElementById('speedSlider'),
  speedPresetBtns: Array.from(document.querySelectorAll('.chip-btn[data-speed]')),

  toggleWaitModeBtn: document.getElementById('toggleWaitModeBtn'),
  toggleSampleAudioBtn: document.getElementById('toggleSampleAudioBtn'),
  toggleMetronomeBtn: document.getElementById('toggleMetronomeBtn'),

  songsModal: document.getElementById('songsModal'),
  songSearchInput: document.getElementById('songSearchInput'),
  categoryPills: document.getElementById('categoryPills'),
  songListContainer: document.getElementById('songListContainer'),

  themeModal: document.getElementById('themeModal'),
  miniKalimbaPreview: document.getElementById('miniKalimbaPreview'),
  themeGrid: document.getElementById('themeGrid'),
  markerSegmented: document.getElementById('markerSegmented'),

  tabModal: document.getElementById('tabModal'),
  customSongTitle: document.getElementById('customSongTitle'),
  customSongBpm: document.getElementById('customSongBpm'),
  customTabInput: document.getElementById('customTabInput'),
  loadSampleTabBtn: document.getElementById('loadSampleTabBtn'),
  saveCustomTabBtn: document.getElementById('saveCustomTabBtn'),

  settingsModal: document.getElementById('settingsModal'),
  modelPickerGrid: document.getElementById('modelPickerGrid'),
  modelPickerHint: document.getElementById('modelPickerHint'),
  alignWidthSlider: document.getElementById('alignWidthSlider'),
  alignWidthLabel: document.getElementById('alignWidthLabel'),
  notationSegmented: document.getElementById('notationSegmented'),
  fallSpeedSegmented: document.getElementById('fallSpeedSegmented'),
  countdownToggle: document.getElementById('countdownToggle'),
  volumeSlider: document.getElementById('volumeSlider'),
  volumePercent: document.getElementById('volumePercent'),
  hapticToggle: document.getElementById('hapticToggle'),

  installModal: document.getElementById('installModal'),
  nativeInstallBox: document.getElementById('nativeInstallBox'),
  triggerNativeInstallBtn: document.getElementById('triggerNativeInstallBtn'),

  toast: document.getElementById('toast'),
};

const renderer = new WaterfallRenderer(el.waterfallCanvas, getCurrentModel().tines);
const tineElements = [];
let tineTimers = [];
let toastTimer = null;
let countdownTimer = null;
let rafId = null;
let needsRender = true;
let lastDisplayedSec = -1;
let lastScrubberUpdateTs = 0;
let wakeLockSentinel = null;

function requestRender() {
  needsRender = true;
  if (state.view === 'play' && rafId === null) {
    state.lastFrameTs = performance.now();
    rafId = requestAnimationFrame(tick);
  }
}

async function acquireWakeLock() {
  if (!('wakeLock' in navigator) || wakeLockSentinel) return;
  try {
    wakeLockSentinel = await navigator.wakeLock.request('screen');
    wakeLockSentinel.addEventListener('release', () => {
      wakeLockSentinel = null;
    });
  } catch {
    // Trình duyệt không cho phép hoặc tab đang ẩn
  }
}

function releaseWakeLock() {
  if (!wakeLockSentinel) return;
  const sentinel = wakeLockSentinel;
  wakeLockSentinel = null;
  sentinel.release().catch(() => {});
}

// ==================== TIỆN ÍCH ====================
function formatTime(sec) {
  const safe = Math.max(0, Math.floor(sec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function updateCurrentTimeLabel(sec) {
  const whole = Math.max(0, Math.floor(sec));
  if (whole !== lastDisplayedSec) {
    lastDisplayedSec = whole;
    el.currentTimeLabel.textContent = formatTime(whole);
  }
}

function escapeHtml(str) {
  return String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function showToast(msg, duration = 2400) {
  el.toast.textContent = msg;
  el.toast.classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.toast.classList.remove('visible');
  }, duration);
}

function showStageStatus(text) {
  if (!text) {
    el.stageStatusPill.classList.remove('visible');
    return;
  }
  el.stageStatusPill.textContent = text;
  el.stageStatusPill.classList.add('visible');
}

function openModal(id) {
  const modal = document.getElementById(id);
  if (modal) modal.classList.add('open');
}

function closeModal(id) {
  const modal = document.getElementById(id);
  if (modal) modal.classList.remove('open');
}

function hasOpenModal() {
  return Boolean(document.querySelector('.modal-backdrop.open'));
}

function closeAllModals() {
  document.querySelectorAll('.modal-backdrop.open').forEach((m) => m.classList.remove('open'));
}

// ==================== CHUYỂN MÀN HÌNH ====================
function showView(viewName) {
  state.view = viewName;
  if (viewName === 'home') {
    setPlaying(false, { silent: true });
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    el.playView.classList.remove('active-view');
    el.homeView.classList.add('active-view');
    updateHomeSummary();
  } else {
    el.homeView.classList.remove('active-view');
    el.playView.classList.add('active-view');
    requestAnimationFrame(() => {
      renderer.resize();
      requestRender();
    });
  }
}

function updateHomeSummary() {
  if (state.currentSongDef) {
    el.homeContinueSongName.textContent = state.currentSongDef.title;
  }
  const theme = KALIMBA_THEMES.find((t) => t.id === state.themeId) || KALIMBA_THEMES[0];
  const marker = MARKER_STYLES.find((m) => m.id === state.markerStyle) || MARKER_STYLES[0];
  const model = getCurrentModel();
  el.menuCurrentThemeDesc.textContent = `${theme.name} • ${marker.name.split(' ')[0] === 'Thép' ? 'Thép tối' : marker.name}`;
  if (el.menuCurrentModelDesc) {
    el.menuCurrentModelDesc.textContent = `Đàn ${model.keyCount} phím (${model.rangeLabel}) • Căn độ rộng`;
  }
  if (el.menuFreePlayDesc) {
    el.menuFreePlayDesc.textContent = `Gảy trực tiếp ${model.keyCount} phím trên màn hình`;
  }
  if (el.menuSongsDesc) {
    const activeCatCount = new Set(state.songDefs.map((s) => s.category)).size;
    el.menuSongsDesc.textContent = `${state.songDefs.length} bài hát chia theo ${activeCatCount} chủ đề`;
  }
}

// ==================== CHỌN LOẠI ĐÀN (8 / 10 / 15 / 17 / 21 PHÍM) ====================
function renderModelPicker() {
  const current = getCurrentModel();
  el.modelPickerHint.textContent = `${current.name} • ${current.rangeLabel} — ${current.desc}`;

  el.modelPickerGrid.innerHTML = '';
  for (const model of KALIMBA_MODEL_LIST) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `model-btn${model.keyCount === state.keyCount ? ' active' : ''}`;
    btn.dataset.keycount = String(model.keyCount);
    btn.innerHTML = `
      <span class="model-btn-num">${model.keyCount}</span>
      <span class="model-btn-sub">phím</span>
    `;
    btn.addEventListener('click', () => {
      if (state.keyCount === model.keyCount) return;
      setKalimbaKeyCount(model.keyCount);
    });
    el.modelPickerGrid.appendChild(btn);
  }
}

function setKalimbaKeyCount(keyCount) {
  const model = getKalimbaModel(keyCount);
  state.keyCount = model.keyCount;
  clearWaitingState();

  // Cập nhật số phím cho đàn thật & khung xem trước màu đàn
  document.documentElement.style.setProperty('--tine-count', String(model.keyCount));
  buildKalimbaTines();
  buildMiniKalimbaPreview();
  renderer.setTines(model.tines);

  // Biên dịch lại bài hát hiện tại cho khớp đúng vị trí phím của loại đàn mới
  if (state.currentSongDef) {
    const keepTime = state.currentTime;
    state.currentSong = compileSongForModel(state.currentSongDef, model);
    seekTo(Math.min(keepTime, state.currentSong.totalSec));
    el.timelineScrubber.max = String(state.currentSong.totalSec.toFixed(2));
    el.totalTimeLabel.textContent = formatTime(state.currentSong.totalSec);
    updateHeaderMeta();
  } else if (state.freePlay) {
    el.currentSongMeta.textContent = `${model.keyCount} phím (${model.rangeLabel}) • Chạm hoặc lướt phím`;
  }

  applyVisualPreferences();
  savePrefs();

  const noteHint = state.currentSong?.adaptedOctaveNotes > 0
    ? ' (đã tự dịch quãng nốt cho vừa tầm đàn)'
    : '';
  showToast(`Đã đổi sang đàn ${model.name} (${model.rangeLabel})${noteHint}`);
}

// ==================== ÁP DỤNG MÀU ĐÀN, TEM DÁN & CĂN ĐỘ RỘNG ====================
function applyVisualPreferences() {
  const model = getCurrentModel();
  const themeClasses = KALIMBA_THEMES.map((t) => `theme-${t.id}`);
  const markerClasses = MARKER_STYLES.map((m) => `marker-${m.id}`);
  const keyClasses = KALIMBA_MODEL_LIST.map((m) => `keys-${m.keyCount}`);

  document.documentElement.style.setProperty('--tine-count', String(model.keyCount));
  document.documentElement.style.setProperty('--align-width', `${state.alignWidthPct}%`);

  el.kalimbaDeck.classList.remove(...themeClasses, ...markerClasses, ...keyClasses, 'notation-number', 'notation-letter', 'notation-both');
  el.kalimbaDeck.classList.add(
    `theme-${state.themeId}`,
    `marker-${state.markerStyle}`,
    `keys-${model.keyCount}`,
    `notation-${state.notationMode}`
  );
  el.kalimbaDeck.setAttribute('aria-label', `Đàn Kalimba ${model.keyCount} phím`);

  el.miniKalimbaPreview.classList.remove(...themeClasses, ...markerClasses);
  el.miniKalimbaPreview.classList.add(`theme-${state.themeId}`, `marker-${state.markerStyle}`);

  el.alignWidthSlider.value = String(state.alignWidthPct);
  el.alignWidthLabel.textContent = `${state.alignWidthPct}% — Kéo nhỏ lại nếu đàn thật hẹp hơn màn hình`;

  el.notationSegmented.querySelectorAll('.seg-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.notation === state.notationMode);
  });
  el.fallSpeedSegmented.querySelectorAll('.seg-btn').forEach((b) => {
    b.classList.toggle('active', Math.abs(Number(b.dataset.lookahead) - state.lookAheadSec) < 0.05);
  });
  el.markerSegmented.querySelectorAll('.seg-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.marker === state.markerStyle);
  });

  el.countdownToggle.checked = state.countdownOn;
  el.hapticToggle.checked = state.hapticOn;
  el.volumeSlider.value = String(state.volumePct);
  el.volumePercent.textContent = `${state.volumePct}%`;
  audio.setVolume(state.volumePct / 100);

  renderer.setNotationMode(state.notationMode);
  renderer.setLookAhead(state.lookAheadSec);

  renderModelPicker();
  renderThemeGrid();
  updateHomeSummary();

  requestAnimationFrame(() => {
    renderer.resize();
    requestRender();
  });
  setTimeout(() => {
    renderer.resize();
    requestRender();
  }, 200);
}

function buildMiniKalimbaPreview() {
  const model = getCurrentModel();
  el.miniKalimbaPreview.innerHTML = '';
  for (const tine of model.tines) {
    const div = document.createElement('div');
    div.className = `preview-tine${tine.isMarked ? ' marked' : ''}${tine.isRedMarker ? ' red' : ''}`;
    div.style.height = `${Math.round(tine.lengthRatio * 78)}px`;
    el.miniKalimbaPreview.appendChild(div);
  }
}

function renderThemeGrid() {
  el.themeGrid.innerHTML = '';
  for (const theme of KALIMBA_THEMES) {
    const btn = document.createElement('button');
    btn.className = `theme-card${state.themeId === theme.id ? ' active' : ''}`;
    btn.innerHTML = `
      <span class="theme-swatch" style="background:${theme.swatch}"></span>
      <div>
        <div class="theme-name">${escapeHtml(theme.name)}</div>
        <div class="theme-desc">${escapeHtml(theme.desc)}</div>
      </div>
    `;
    btn.addEventListener('click', () => {
      state.themeId = theme.id;
      applyVisualPreferences();
      savePrefs();
      showToast(`Đã đổi màu đàn: ${theme.name}`);
    });
    el.themeGrid.appendChild(btn);
  }
}

// ==================== DỰNG PHÍM ĐÀN ĐỘNG THEO LOẠI ĐÀN ====================
function buildKalimbaTines() {
  const model = getCurrentModel();
  el.kalimbaTines.innerHTML = '';
  tineElements.length = 0;
  for (const t of tineTimers) clearTimeout(t);
  tineTimers = new Array(model.tines.length).fill(null);

  for (const tine of model.tines) {
    const slot = document.createElement('div');
    slot.className = `tine-slot hand-${tine.hand}${tine.isMarked ? ' marked' : ''}${tine.isRedMarker ? ' red-marker' : ''}`;
    slot.dataset.index = String(tine.index);
    slot.setAttribute('role', 'button');
    slot.setAttribute('aria-label', `Phím ${tine.numberLabel} (${tine.note})`);

    const metal = document.createElement('div');
    metal.className = 'tine-metal';
    metal.style.setProperty('--tine-len', String(tine.lengthRatio));

    const numSpan = document.createElement('span');
    numSpan.className = 'tine-num';
    numSpan.textContent = tine.numberLabel;

    const letterSpan = document.createElement('span');
    letterSpan.className = 'tine-letter';
    letterSpan.textContent = tine.letterLabel;

    metal.appendChild(numSpan);
    metal.appendChild(letterSpan);
    slot.appendChild(metal);
    el.kalimbaTines.appendChild(slot);
    tineElements.push(slot);
  }
}

function activateTine(tineIndex, { playSound = true, fromUser = false, velocity = 0.85, duration = 1.6 } = {}) {
  const model = getCurrentModel();
  const tine = model.tines[tineIndex];
  const slot = tineElements[tineIndex];
  if (!tine || !slot) return;

  if (playSound) {
    audio.pluck(tine, model.tines.length, velocity, duration);
  }

  renderer.triggerHit(tineIndex);
  requestRender();

  if (fromUser && state.hapticOn && typeof navigator.vibrate === 'function') {
    navigator.vibrate(10);
  }

  slot.classList.add('active');

  clearTimeout(tineTimers[tineIndex]);
  tineTimers[tineIndex] = setTimeout(() => {
    slot.classList.remove('active');
  }, 170);

  if (fromUser && state.waitMode && state.waitingTines.size > 0) {
    if (state.waitingTines.has(tineIndex)) {
      state.waitingTines.delete(tineIndex);
      slot.classList.remove('waiting');
      if (state.waitingTines.size === 0) {
        state.lastTriggerTime = state.waitingNoteTime + 0.002;
        state.waitingNoteTime = null;
        showStageStatus('');
      } else {
        updateWaitPrompt();
      }
      requestRender();
    }
  }
}

function clearWaitingState() {
  for (const idx of state.waitingTines) {
    tineElements[idx]?.classList.remove('waiting');
  }
  state.waitingTines.clear();
  state.waitingNoteTime = null;
  showStageStatus('');
}

function updateWaitPrompt() {
  if (state.waitingTines.size === 0) {
    showStageStatus('');
    return;
  }
  const model = getCurrentModel();
  const labels = Array.from(state.waitingTines)
    .sort((a, b) => a - b)
    .filter((idx) => model.tines[idx])
    .map((idx) => getTineDisplayLabel(model.tines[idx], state.notationMode));
  showStageStatus(`Chạm phím: ${labels.join(' + ')}`);
}

// ==================== CẢM ỨNG ĐA ĐIỂM & VUỐT TUA THỜI GIAN ====================
function setupKalimbaPointerEvents() {
  const activePointers = new Map();

  function getTineIndexAt(clientX, clientY) {
    const count = getCurrentModel().tines.length;
    const rect = el.kalimbaTines.getBoundingClientRect();
    if (clientY < rect.top - 10 || clientY > rect.bottom + 10) return -1;
    const relX = (clientX - rect.left) / rect.width;
    if (relX < 0 || relX >= 1) return -1;
    return Math.min(count - 1, Math.max(0, Math.floor(relX * count)));
  }

  el.kalimbaDeck.addEventListener('pointerdown', (e) => {
    audio.unlock();
    const idx = getTineIndexAt(e.clientX, e.clientY);
    if (idx >= 0) {
      el.kalimbaDeck.setPointerCapture?.(e.pointerId);
      activePointers.set(e.pointerId, idx);
      activateTine(idx, { playSound: true, fromUser: true, velocity: 0.92 });
    }
  });

  el.kalimbaDeck.addEventListener('pointermove', (e) => {
    if (!activePointers.has(e.pointerId)) return;
    const prevIdx = activePointers.get(e.pointerId);
    const nextIdx = getTineIndexAt(e.clientX, e.clientY);
    if (nextIdx >= 0 && nextIdx !== prevIdx) {
      activePointers.set(e.pointerId, nextIdx);
      activateTine(nextIdx, { playSound: true, fromUser: true, velocity: 0.8 });
    }
  });

  const endPointer = (e) => activePointers.delete(e.pointerId);
  el.kalimbaDeck.addEventListener('pointerup', endPointer);
  el.kalimbaDeck.addEventListener('pointercancel', endPointer);
}

function setupWaterfallScrubbing() {
  let dragging = false;
  let startY = 0;
  let startTime = 0;
  let wasPlaying = false;

  el.waterfallContainer.addEventListener('pointerdown', (e) => {
    if (state.freePlay || !state.currentSong) return;
    audio.unlock();
    cancelCountdown();
    dragging = true;
    startY = e.clientY;
    startTime = state.currentTime;
    wasPlaying = state.isPlaying;
    if (wasPlaying) setPlaying(false, { silent: true });
    el.waterfallContainer.setPointerCapture?.(e.pointerId);
  });

  el.waterfallContainer.addEventListener('pointermove', (e) => {
    if (!dragging || !state.currentSong) return;
    const deltaY = e.clientY - startY;
    const pxPerSec = renderer.getPxPerSec();
    seekTo(startTime + deltaY / pxPerSec);
    showStageStatus(`Tua thời gian: ${formatTime(state.currentTime)} / ${formatTime(state.currentSong.totalSec)}`);
  });

  const stopDrag = () => {
    if (!dragging) return;
    dragging = false;
    showStageStatus('');
    if (wasPlaying) setPlaying(true, { skipCountdown: true });
  };

  el.waterfallContainer.addEventListener('pointerup', stopDrag);
  el.waterfallContainer.addEventListener('pointercancel', stopDrag);

  el.waterfallContainer.addEventListener('wheel', (e) => {
    if (state.freePlay || !state.currentSong) return;
    e.preventDefault();
    cancelCountdown();
    seekTo(state.currentTime + (e.deltaY > 0 ? 0.55 : -0.55));
  }, { passive: false });
}

// ==================== CHỌN BÀI & ĐIỀU KHIỂN PHÁT ====================
function selectSong(songDef, { openPlay = false, autoPlay = false } = {}) {
  cancelCountdown();
  clearWaitingState();
  state.freePlay = false;
  state.currentSongDef = songDef;
  state.currentSong = compileSongForModel(songDef, getCurrentModel());
  state.loopA = null;
  state.loopB = null;
  state.currentTime = 0;
  state.lastTriggerTime = -1;
  state.lastBeatIndex = -1;

  setPlaying(false, { silent: true });

  el.currentSongTitle.textContent = songDef.title;
  updateHeaderMeta();
  updateHomeSummary();

  el.timelineScrubber.max = String(state.currentSong.totalSec.toFixed(2));
  el.timelineScrubber.value = '0';
  lastDisplayedSec = 0;
  el.currentTimeLabel.textContent = '0:00';
  el.totalTimeLabel.textContent = formatTime(state.currentSong.totalSec);

  updateLoopUI();
  if (el.songsModal.classList.contains('open')) {
    renderSongList();
  }

  if (openPlay) showView('play');
  else requestRender();
  if (autoPlay) setPlaying(true);
}

function enterFreePlay() {
  const model = getCurrentModel();
  cancelCountdown();
  clearWaitingState();
  setPlaying(false, { silent: true });
  state.freePlay = true;
  el.currentSongTitle.textContent = 'Chơi Tự Do';
  el.currentSongMeta.textContent = `${model.keyCount} phím (${model.rangeLabel}) • Chạm hoặc lướt phím`;
  closeModal('songsModal');
  showView('play');
  requestRender();
  showToast(`Đã mở Chơi Tự Do (${model.keyCount} phím)`);
}

function updateHeaderMeta() {
  if (state.freePlay || !state.currentSong) return;
  const effectiveBpm = Math.round(state.currentSong.bpm * state.playbackRate);
  el.currentSongMeta.textContent = `${state.keyCount} phím • ${effectiveBpm} BPM • Chọn bài ▾`;
}

function seekTo(timeSec) {
  if (!state.currentSong) return;
  clearWaitingState();
  const clamped = Math.max(0, Math.min(state.currentSong.totalSec, timeSec));
  state.currentTime = clamped;
  state.lastTriggerTime = clamped - 0.001;
  state.lastBeatIndex = Math.floor((clamped - state.currentSong.leadInSec) / state.currentSong.secPerBeat);

  el.timelineScrubber.value = String(clamped.toFixed(2));
  updateCurrentTimeLabel(clamped);
  requestRender();
}

function cancelCountdown() {
  clearTimeout(countdownTimer);
  if (state.countdownActive) {
    state.countdownActive = false;
    el.countdownOverlay.classList.remove('visible');
    updatePlayButtonUI();
  } else {
    el.countdownOverlay.classList.remove('visible');
  }
}

function startCountdownThenPlay() {
  cancelCountdown();
  state.countdownActive = true;
  updatePlayButtonUI();
  acquireWakeLock();
  let count = 3;

  const step = () => {
    if (!state.countdownActive) return;
    el.countdownNumber.textContent = String(count);
    el.countdownNumber.style.animation = 'none';
    void el.countdownNumber.offsetWidth;
    el.countdownNumber.style.animation = '';
    el.countdownOverlay.classList.add('visible');
    audio.playMetronomeClick(count === 1);

    if (count > 1) {
      count--;
      countdownTimer = setTimeout(step, 520);
    } else {
      countdownTimer = setTimeout(() => {
        el.countdownOverlay.classList.remove('visible');
        state.countdownActive = false;
        state.isPlaying = true;
        state.lastFrameTs = performance.now();
        updatePlayButtonUI();
        requestRender();
      }, 520);
    }
  };
  step();
}

function setPlaying(play, { skipCountdown = false, silent = false } = {}) {
  if (play) {
    if (state.freePlay) {
      state.freePlay = false;
      if (state.currentSong) {
        el.currentSongTitle.textContent = state.currentSong.title;
        updateHeaderMeta();
      }
    }
    if (!state.currentSong) return;

    audio.unlock();

    if (state.currentTime >= state.currentSong.totalSec - 0.15) {
      seekTo(0);
    }

    if (state.countdownOn && !skipCountdown && state.currentTime < 0.25) {
      startCountdownThenPlay();
      return;
    }

    state.isPlaying = true;
    state.lastFrameTs = performance.now();
    updatePlayButtonUI();
    acquireWakeLock();
    requestRender();
  } else {
    cancelCountdown();
    state.isPlaying = false;
    updatePlayButtonUI();
    releaseWakeLock();
    if (!silent) showStageStatus('');
  }
}

function updatePlayButtonUI() {
  const active = state.isPlaying || state.countdownActive;
  el.playIcon.style.display = active ? 'none' : 'block';
  el.pauseIcon.style.display = active ? 'block' : 'none';
  el.playView.classList.toggle('is-playing', active);
  if (el.focusPlayPauseBtn) {
    el.focusPlayPauseBtn.textContent = active ? 'Tạm dừng' : 'Phát';
  }
}

function setFocusMode(enabled) {
  el.playView.classList.toggle('play-focus-mode', enabled);
  requestAnimationFrame(() => {
    renderer.resize();
    requestRender();
  });
  setTimeout(() => {
    renderer.resize();
    requestRender();
  }, 120);
}

function setPlaybackRate(rate) {
  const clamped = Math.max(0.25, Math.min(1.75, Math.round(rate * 20) / 20));
  state.playbackRate = clamped;
  el.speedSlider.value = String(clamped);
  el.speedBadge.textContent = `${clamped.toFixed(2)}×`;

  for (const btn of el.speedPresetBtns) {
    btn.classList.toggle('active', Math.abs(Number(btn.dataset.speed) - clamped) < 0.01);
  }
  updateHeaderMeta();
}

function cycleLoopAB() {
  if (!state.currentSong || state.freePlay) return;
  const total = state.currentSong.totalSec;

  if (state.loopA === null) {
    state.loopA = Math.max(0, Math.min(Math.max(0, total - 0.8), state.currentTime));
    showToast(`Đã đặt điểm A (${formatTime(state.loopA)}) — Bấm lần nữa để chọn điểm B`);
  } else if (state.loopB === null) {
    const minB = Math.min(total, state.loopA + 0.6);
    state.loopB = state.currentTime <= state.loopA + 0.6
      ? Math.min(total, Math.max(minB, state.loopA + 4.0))
      : Math.min(total, state.currentTime);
    if (state.loopB - state.loopA < 0.4) {
      state.loopA = Math.max(0, state.loopB - 2.0);
    }
    showToast(`Đang lặp đoạn ${formatTime(state.loopA)} → ${formatTime(state.loopB)}`);
    seekTo(state.loopA);
  } else {
    state.loopA = null;
    state.loopB = null;
    showToast('Đã tắt lặp đoạn A-B');
  }
  updateLoopUI();
  requestRender();
}

function updateLoopUI() {
  if (!state.currentSong || state.loopA === null) {
    el.loopAbBtn.classList.remove('active', 'teal-active');
    el.loopAbLabel.textContent = 'A-B';
    el.loopHighlight.style.display = 'none';
    return;
  }

  const total = Math.max(1, state.currentSong.totalSec);
  const leftPct = (state.loopA / total) * 100;

  if (state.loopB === null) {
    el.loopAbBtn.classList.add('active');
    el.loopAbBtn.classList.remove('teal-active');
    el.loopAbLabel.textContent = 'Đặt B';
    el.loopHighlight.style.display = 'block';
    el.loopHighlight.style.left = `${leftPct}%`;
    el.loopHighlight.style.width = '2px';
  } else {
    const rightPct = (state.loopB / total) * 100;
    el.loopAbBtn.classList.remove('active');
    el.loopAbBtn.classList.add('teal-active');
    el.loopAbLabel.textContent = 'Hủy A-B';
    el.loopHighlight.style.display = 'block';
    el.loopHighlight.style.left = `${leftPct}%`;
    el.loopHighlight.style.width = `${Math.max(1, rightPct - leftPct)}%`;
  }
}

function findFirstNoteAfter(notes, timeSec) {
  let lo = 0;
  let hi = notes.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (notes[mid].startSec <= timeSec) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

// ==================== VÒNG LẶP 60FPS THÔNG MINH (TỰ NGHỈ KHI TĨNH) ====================
function tick(now) {
  rafId = null;

  const rawDt = state.lastFrameTs ? Math.min(0.06, (now - state.lastFrameTs) / 1000) : 0.016;
  state.lastFrameTs = now;

  if (state.view !== 'play') return;

  needsRender = false;

  if (state.isPlaying && state.currentSong && !state.freePlay) {
    const song = state.currentSong;

    if (state.waitMode && state.waitingTines.size > 0) {
      renderer.render({
        song,
        currentTime: state.currentTime,
        freePlay: false,
        loopA: state.loopA,
        loopB: state.loopB,
        waitingTines: state.waitingTines,
        dt: rawDt,
      });
      rafId = requestAnimationFrame(tick);
      return;
    }

    const prevTime = state.currentTime;
    const nextTime = prevTime + rawDt * state.playbackRate;
    const notes = song.notes;
    const startIdx = findFirstNoteAfter(notes, state.lastTriggerTime);

    if (state.waitMode) {
      const candidate = notes[startIdx];
      if (candidate && candidate.startSec <= nextTime) {
        const earliestNoteSec = candidate.startSec;
        state.currentTime = earliestNoteSec;
        state.waitingNoteTime = earliestNoteSec;
        state.waitingTines.clear();
        for (let i = startIdx; i < notes.length; i++) {
          const note = notes[i];
          if (note.startSec - earliestNoteSec >= 0.01) break;
          state.waitingTines.add(note.tineIndex);
          tineElements[note.tineIndex]?.classList.add('waiting');
        }
        updateWaitPrompt();
        el.timelineScrubber.value = String(state.currentTime.toFixed(2));
        updateCurrentTimeLabel(state.currentTime);
        renderer.render({
          song,
          currentTime: state.currentTime,
          freePlay: false,
          loopA: state.loopA,
          loopB: state.loopB,
          waitingTines: state.waitingTines,
          dt: rawDt,
        });
        rafId = requestAnimationFrame(tick);
        return;
      }
    } else {
      for (let i = startIdx; i < notes.length; i++) {
        const note = notes[i];
        if (note.startSec > nextTime) break;
        activateTine(note.tineIndex, {
          playSound: state.sampleAudioOn,
          fromUser: false,
          velocity: 0.82,
          duration: note.durationSec / state.playbackRate,
        });
      }
      state.lastTriggerTime = nextTime;
    }

    if (state.metronomeOn && nextTime >= song.leadInSec - 0.01) {
      const beatIdx = Math.floor((nextTime - song.leadInSec) / song.secPerBeat);
      if (beatIdx > state.lastBeatIndex && beatIdx >= 0) {
        state.lastBeatIndex = beatIdx;
        audio.playMetronomeClick(beatIdx % (song.beatsPerMeasure || 4) === 0);
      }
    }

    state.currentTime = nextTime;

    if (state.loopA !== null && state.loopB !== null && state.currentTime >= state.loopB) {
      seekTo(state.loopA);
    } else if (state.currentTime >= song.totalSec) {
      state.currentTime = song.totalSec;
      setPlaying(false, { silent: true });
      showToast('Hoàn thành bài hát! Bấm Phát để chơi lại');
    }

    if (now - lastScrubberUpdateTs >= 80) {
      lastScrubberUpdateTs = now;
      el.timelineScrubber.value = String(state.currentTime.toFixed(2));
    }
    updateCurrentTimeLabel(state.currentTime);
  }

  renderer.render({
    song: state.currentSong,
    currentTime: state.currentTime,
    freePlay: state.freePlay,
    loopA: state.loopA,
    loopB: state.loopB,
    waitingTines: state.waitingTines,
    dt: rawDt,
  });

  if (state.isPlaying || state.waitingTines.size > 0 || renderer.hasActiveEffects() || needsRender) {
    rafId = requestAnimationFrame(tick);
  }
}

// ==================== THƯ VIỆN BÀI HÁT ====================
function renderHomeQuickSongs() {
  const featuredIds = ['always-with-me', 'canon-in-c', 'beo-dat-may-troi', 'sadness-and-sorrow'];
  const featured = featuredIds
    .map((id) => state.songDefs.find((s) => s.id === id))
    .filter(Boolean);

  el.homeQuickSongs.innerHTML = '';
  for (const songDef of featured) {
    const card = document.createElement('button');
    card.className = 'song-card';
    const diffClass = songDef.difficulty === 'Dễ' ? 'easy' : 'medium';
    const durSec = estimateSongDurationSec(songDef);
    card.innerHTML = `
      <div class="song-card-main">
        <div class="song-card-title">${escapeHtml(songDef.title)}</div>
        <div class="song-card-sub">${escapeHtml(songDef.subtitle || songDef.category)}</div>
      </div>
      <div class="song-card-badges">
        <span class="badge ${diffClass}">${escapeHtml(songDef.difficulty)}</span>
        <span class="badge bpm">${formatTime(durSec)} • ${songDef.bpm} BPM</span>
      </div>
    `;
    card.addEventListener('click', () => {
      selectSong(songDef, { openPlay: true });
      showToast(`Đã chọn: ${songDef.title}`);
    });
    el.homeQuickSongs.appendChild(card);
  }
}

function getOrderedCategories() {
  const counts = new Map();
  for (const s of state.songDefs) {
    counts.set(s.category, (counts.get(s.category) || 0) + 1);
  }
  const ordered = [];
  for (const meta of SONG_CATEGORIES) {
    const count = counts.get(meta.id) || 0;
    if (count > 0) {
      ordered.push({ ...meta, count });
      counts.delete(meta.id);
    }
  }
  // Bất kỳ chủ đề phát sinh khác (nếu có)
  for (const [id, count] of counts.entries()) {
    ordered.push({ id, label: id, desc: '', accent: '#fbbf24', count });
  }
  return ordered;
}

function renderCategories() {
  const cats = getOrderedCategories();
  el.categoryPills.innerHTML = '';

  const allBtn = document.createElement('button');
  allBtn.className = `cat-pill${state.selectedCategory === 'Tất cả' ? ' active' : ''}`;
  allBtn.innerHTML = `<span>Tất cả</span><span class="cat-pill-count">(${state.songDefs.length})</span>`;
  allBtn.addEventListener('click', () => {
    state.selectedCategory = 'Tất cả';
    renderCategories();
    renderSongList();
  });
  el.categoryPills.appendChild(allBtn);

  for (const cat of cats) {
    const btn = document.createElement('button');
    btn.className = `cat-pill${state.selectedCategory === cat.id ? ' active' : ''}`;
    btn.dataset.category = cat.id;
    btn.innerHTML = `
      <span class="cat-pill-dot" style="background:${cat.accent}"></span>
      <span>${escapeHtml(cat.label)}</span>
      <span class="cat-pill-count">(${cat.count})</span>
    `;
    btn.addEventListener('click', () => {
      state.selectedCategory = cat.id;
      state.collapsedCategories.delete(cat.id);
      renderCategories();
      renderSongList();
    });
    el.categoryPills.appendChild(btn);
  }
}

function createSongCardElement(songDef) {
  const card = document.createElement('div');
  const isSelected = !state.freePlay && state.currentSongDef?.id === songDef.id;
  card.className = `song-card${isSelected ? ' selected' : ''}`;
  card.setAttribute('role', 'button');
  card.tabIndex = 0;

  const diffClass = songDef.isCustom ? 'custom' : songDef.difficulty === 'Dễ' ? 'easy' : 'medium';
  const durSec = estimateSongDurationSec(songDef);
  const isLong = durSec >= 60;
  card.innerHTML = `
    <div class="song-card-main">
      <div class="song-card-title">${escapeHtml(songDef.title)}</div>
      <div class="song-card-sub">${escapeHtml(songDef.subtitle || songDef.category)}</div>
      <div class="song-card-desc">${escapeHtml(songDef.description || '')}</div>
    </div>
    <div class="song-card-badges">
      <div class="badge-row">
        ${isLong ? '<span class="badge long">Bản dài</span>' : ''}
        <span class="badge ${diffClass}">${escapeHtml(songDef.difficulty)}</span>
      </div>
      <span class="badge bpm">${formatTime(durSec)} • ${songDef.bpm} BPM</span>
    </div>
  `;

  if (songDef.isCustom) {
    const delBtn = document.createElement('button');
    delBtn.className = 'delete-custom-btn';
    delBtn.textContent = 'Xóa';
    delBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      deleteCustomSongRecord(songDef.id);
      state.songDefs = state.songDefs.filter((s) => s.id !== songDef.id);
      if (state.currentSongDef?.id === songDef.id && state.songDefs.length > 0) {
        selectSong(state.songDefs[0]);
      }
      if (state.selectedCategory === 'Của tôi' && !state.songDefs.some((s) => s.category === 'Của tôi')) {
        state.selectedCategory = 'Tất cả';
      }
      updateHomeSummary();
      renderCategories();
      renderSongList();
      showToast('Đã xóa bài tự nhập');
    });
    card.querySelector('.song-card-badges').appendChild(delBtn);
  }

  const pick = () => {
    selectSong(songDef, { openPlay: true });
    closeModal('songsModal');
    showToast(`Đã chọn: ${songDef.title}`);
  };
  card.addEventListener('click', pick);
  card.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      pick();
    }
  });
  return card;
}

function renderSongList() {
  const q = state.searchQuery.trim().toLowerCase();
  const orderedCats = getOrderedCategories();
  const visibleCats = state.selectedCategory === 'Tất cả'
    ? orderedCats
    : orderedCats.filter((c) => c.id === state.selectedCategory);

  el.songListContainer.innerHTML = '';
  let renderedTotal = 0;

  for (const cat of visibleCats) {
    const songsInCat = state.songDefs.filter((song) => {
      if (song.category !== cat.id) return false;
      if (!q) return true;
      return (
        song.title.toLowerCase().includes(q) ||
        (song.subtitle || '').toLowerCase().includes(q) ||
        (song.category || '').toLowerCase().includes(q) ||
        (song.description || '').toLowerCase().includes(q)
      );
    });

    if (songsInCat.length === 0) continue;
    renderedTotal += songsInCat.length;

    const group = document.createElement('section');
    const isCollapsed = !q && state.selectedCategory === 'Tất cả' && state.collapsedCategories.has(cat.id);
    group.className = `song-topic-group${isCollapsed ? ' collapsed' : ''}`;
    group.style.setProperty('--topic-accent', cat.accent);

    const header = document.createElement('button');
    header.type = 'button';
    header.className = 'song-topic-header';
    header.innerHTML = `
      <div class="song-topic-title-wrap">
        <div class="song-topic-name">
          <span>${escapeHtml(cat.label)}</span>
          <span class="song-topic-count">${songsInCat.length} bài</span>
        </div>
        ${cat.desc ? `<div class="song-topic-desc">${escapeHtml(cat.desc)}</div>` : ''}
      </div>
      <span class="song-topic-chevron" aria-hidden="true">▾</span>
    `;

    header.addEventListener('click', () => {
      if (state.collapsedCategories.has(cat.id)) {
        state.collapsedCategories.delete(cat.id);
        group.classList.remove('collapsed');
      } else {
        state.collapsedCategories.add(cat.id);
        group.classList.add('collapsed');
      }
    });

    const itemsWrap = document.createElement('div');
    itemsWrap.className = 'song-topic-items';
    for (const songDef of songsInCat) {
      itemsWrap.appendChild(createSongCardElement(songDef));
    }

    group.appendChild(header);
    group.appendChild(itemsWrap);
    el.songListContainer.appendChild(group);
  }

  if (renderedTotal === 0) {
    el.songListContainer.innerHTML = '<div style="text-align:center;color:var(--text-muted);padding:24px 0;font-size:13px;">Không tìm thấy bài hát phù hợp.</div>';
  }
}

// ==================== GẮN SỰ KIỆN GIAO DIỆN ====================
function bindUIEvents() {
  el.homeContinueBtn.addEventListener('click', () => {
    audio.unlock();
    showView('play');
  });

  el.menuSongsBtn.addEventListener('click', () => {
    renderCategories();
    renderSongList();
    openModal('songsModal');
  });
  el.menuThemeBtn.addEventListener('click', () => openModal('themeModal'));
  el.menuTabBtn.addEventListener('click', () => openModal('tabModal'));
  el.menuFreePlayBtn.addEventListener('click', enterFreePlay);
  el.menuSettingsBtn.addEventListener('click', () => openModal('settingsModal'));
  el.menuInstallBtn.addEventListener('click', () => openModal('installModal'));

  el.backHomeBtn.addEventListener('click', () => showView('home'));
  el.openSongsBtn.addEventListener('click', () => {
    renderCategories();
    renderSongList();
    openModal('songsModal');
  });
  el.openThemeModalBtn.addEventListener('click', () => openModal('themeModal'));
  el.openSettingsBtn.addEventListener('click', () => openModal('settingsModal'));

  el.toggleFocusModeBtn?.addEventListener('click', () => {
    setFocusMode(true);
    showToast('Chế độ Gọn — Bấm "Hiện điều khiển" ở góc phải để mở lại');
  });
  el.exitFocusModeBtn?.addEventListener('click', () => setFocusMode(false));
  el.focusPlayPauseBtn?.addEventListener('click', () => {
    if (state.isPlaying || state.countdownActive) setPlaying(false);
    else setPlaying(true);
  });
  el.focusRewindBtn?.addEventListener('click', () => {
    cancelCountdown();
    seekTo(state.currentTime - 3);
  });

  document.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => closeModal(btn.dataset.closeModal));
  });
  document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) backdrop.classList.remove('open');
    });
  });

  el.songSearchInput.addEventListener('input', (e) => {
    state.searchQuery = e.target.value;
    renderSongList();
  });

  el.markerSegmented.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-marker]');
    if (!btn) return;
    state.markerStyle = btn.dataset.marker;
    applyVisualPreferences();
    savePrefs();
  });

  el.playPauseBtn.addEventListener('click', () => {
    if (state.isPlaying || state.countdownActive) setPlaying(false);
    else setPlaying(true);
  });

  el.restartBtn.addEventListener('click', () => {
    cancelCountdown();
    seekTo(state.loopA !== null ? state.loopA : 0);
    showToast('Đã quay về đầu');
  });

  el.rewindBtn.addEventListener('click', () => {
    cancelCountdown();
    seekTo(state.currentTime - 3);
  });

  el.forwardBtn.addEventListener('click', () => {
    cancelCountdown();
    seekTo(state.currentTime + 3);
  });

  el.loopAbBtn.addEventListener('click', cycleLoopAB);

  el.timelineScrubber.addEventListener('input', (e) => {
    cancelCountdown();
    seekTo(Number(e.target.value));
  });

  el.speedSlider.addEventListener('input', (e) => setPlaybackRate(Number(e.target.value)));
  for (const btn of el.speedPresetBtns) {
    btn.addEventListener('click', () => {
      setPlaybackRate(Number(btn.dataset.speed));
      showToast(`Tốc độ: ${Number(btn.dataset.speed)}×`);
    });
  }

  el.toggleWaitModeBtn.addEventListener('click', () => {
    state.waitMode = !state.waitMode;
    el.toggleWaitModeBtn.classList.toggle('amber-on', state.waitMode);
    if (!state.waitMode) clearWaitingState();
    showToast(
      state.waitMode
        ? 'Chế độ Chờ chạm: Nốt dừng đợi bạn chạm đúng phím'
        : 'Chế độ Đàn thật: Nốt rơi liên tục theo nhịp'
    );
  });

  el.toggleSampleAudioBtn.addEventListener('click', () => {
    state.sampleAudioOn = !state.sampleAudioOn;
    el.toggleSampleAudioBtn.classList.toggle('active', state.sampleAudioOn);
    showToast(state.sampleAudioOn ? 'Đã bật âm thanh mẫu' : 'Đã tắt âm mẫu (chỉ nghe đàn thật của bạn)');
  });

  el.toggleMetronomeBtn.addEventListener('click', () => {
    state.metronomeOn = !state.metronomeOn;
    el.toggleMetronomeBtn.classList.toggle('active', state.metronomeOn);
    showToast(state.metronomeOn ? 'Đã bật tiếng gõ nhịp' : 'Đã tắt tiếng gõ nhịp');
  });

  document.querySelectorAll('[data-insert-token]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const token = btn.dataset.insertToken;
      const input = el.customTabInput;
      const start = input.selectionStart ?? input.value.length;
      const end = input.selectionEnd ?? input.value.length;
      input.value = input.value.slice(0, start) + token + input.value.slice(end);
      input.focus();
      input.setSelectionRange(start + token.length, start + token.length);
    });
  });

  el.loadSampleTabBtn.addEventListener('click', () => {
    el.customSongTitle.value = 'Giai Điệu Mẫu Tự Tạo';
    el.customSongBpm.value = '94';
    el.customTabInput.value = '(1 3) 5 1° 3° 2° 1° 6 -\n(4 6) 1° 2° 3° 2° 1° 5 -\n(1 5) 3° 2° 1° 6 5 (1 3 5)';
  });

  el.saveCustomTabBtn.addEventListener('click', () => {
    const parsed = parseCustomTabDef(el.customTabInput.value, {
      title: el.customSongTitle.value,
      bpm: Number(el.customSongBpm.value),
    });
    if (!parsed) {
      showToast('Chưa nhận diện được nốt hợp lệ. Hãy nhập số 1-7 hoặc chữ C-B nhé!');
      return;
    }
    saveCustomSongRecord(parsed);
    state.songDefs.unshift(parsed);
    selectSong(parsed, { openPlay: true });
    closeModal('tabModal');
    showToast(`Đã lưu & mở bài "${parsed.title}"!`);
  });

  el.alignWidthSlider.addEventListener('input', (e) => {
    state.alignWidthPct = Number(e.target.value);
    document.documentElement.style.setProperty('--align-width', `${state.alignWidthPct}%`);
    el.alignWidthLabel.textContent = `${state.alignWidthPct}% — Kéo nhỏ lại nếu đàn thật hẹp hơn màn hình`;
    requestAnimationFrame(() => {
      renderer.resize();
      requestRender();
    });
    scheduleSavePrefs();
  });

  el.notationSegmented.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-notation]');
    if (!btn) return;
    state.notationMode = btn.dataset.notation;
    applyVisualPreferences();
    savePrefs();
  });

  el.fallSpeedSegmented.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-lookahead]');
    if (!btn) return;
    state.lookAheadSec = Number(btn.dataset.lookahead);
    applyVisualPreferences();
    savePrefs();
  });

  el.countdownToggle.addEventListener('change', (e) => {
    state.countdownOn = e.target.checked;
    savePrefs();
  });

  el.volumeSlider.addEventListener('input', (e) => {
    state.volumePct = Number(e.target.value);
    el.volumePercent.textContent = `${state.volumePct}%`;
    audio.setVolume(state.volumePct / 100);
    scheduleSavePrefs();
  });

  el.hapticToggle.addEventListener('change', (e) => {
    state.hapticOn = e.target.checked;
    savePrefs();
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && hasOpenModal()) {
      e.preventDefault();
      closeAllModals();
      return;
    }
    if (state.view !== 'play' || hasOpenModal() || e.target.matches('input, textarea')) return;
    if (e.key === ' ') {
      e.preventDefault();
      if (state.isPlaying || state.countdownActive) setPlaying(false);
      else setPlaying(true);
      return;
    }
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      cancelCountdown();
      seekTo(state.currentTime - 2.5);
      return;
    }
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      cancelCountdown();
      seekTo(state.currentTime + 2.5);
      return;
    }
  });

  const handleResize = () => {
    renderer.resize();
    requestRender();
  };
  window.addEventListener('resize', handleResize);
  window.addEventListener('orientationchange', () => setTimeout(handleResize, 180));
  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(handleResize);
    ro.observe(el.waterfallContainer);
  }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && (state.isPlaying || state.countdownActive)) {
      acquireWakeLock();
    } else if (document.visibilityState === 'hidden') {
      releaseWakeLock();
    }
  });
}

// ==================== PWA ====================
function setupPWA() {
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
  }

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    state.deferredInstallPrompt = e;
    el.nativeInstallBox.style.display = 'flex';
  });

  el.triggerNativeInstallBtn.addEventListener('click', async () => {
    if (!state.deferredInstallPrompt) return;
    state.deferredInstallPrompt.prompt();
    const { outcome } = await state.deferredInstallPrompt.userChoice;
    state.deferredInstallPrompt = null;
    el.nativeInstallBox.style.display = 'none';
    closeModal('installModal');
    if (outcome === 'accepted') {
      showToast('Đang cài đặt Kalimba Flow lên máy của bạn!');
    }
  });
}

// ==================== KHỞI TẠO ====================
function init() {
  const versionBadge = document.getElementById('appVersionBadge');
  if (versionBadge) versionBadge.textContent = APP_VERSION;

  buildKalimbaTines();
  buildMiniKalimbaPreview();
  setupKalimbaPointerEvents();
  setupWaterfallScrubbing();
  bindUIEvents();
  setupPWA();

  const defaultSong = state.songDefs.find((s) => s.id === 'always-with-me') || state.songDefs[0];
  if (defaultSong) {
    selectSong(defaultSong, { openPlay: false });
  }

  renderHomeQuickSongs();
  applyVisualPreferences();
  showView('home');
}

init();
