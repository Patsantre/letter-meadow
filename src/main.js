import * as THREE from 'three';
import { advanceBall } from './ball-invitation.js';
import { LetterSociety, validBonds } from './society.js';
import { createSocialProps } from './social-props.js';
import { COURT_MARK_OFFSET, groundDistance, homeGlyph } from './yard-places.js';
import { PLAY_PLACES, PLAY_SPACE, playEntry, playgroundPoseAt } from './playground.js';
import { createMail, handOverMail, mailPair, mailPose, meetingPlaces } from './mail.js';
import { createMailUI } from './mail-ui.js';
import { CAMERA, GROUND_Y, PAGE, riverX } from './config.js';
import { getAlphabet, getInitialLetters } from './alphabets.js';
import { OrbitRig, DRAG_THRESHOLD_PX, isDragGesture, pointerDistance } from './controls.js';
import { disposeEnvironment, setupLighting } from './meadow.js';
import { MAX_SAND_TRACKS, SEA_BANK, SandTracks, inSea, seaX } from './beach.js';
import { ICE_GLIDE_SPEED, ICE_MAX_GLIDE, advanceSlide, canGlide, inIce } from './snow.js';
import { ARENAS, DEFAULT_ARENA, FIELD_BOUNDS, getArena } from './arenas.js';
import { GrazingLetter, MAX_SCENE_LETTERS, getGlyphMaterials, planCopy } from './letter.js';
import { selectReactors } from './personalities.js';
import { SKINS, resolveSkin, skinFrontColor } from './skins.js';
import { clamp } from './util.js';
import { resolveLetterCollisions, updateCircleTargets } from './collisions.js';
import {
  MAX_ACTIVE_SWAY,
  MAX_SCENE_OBJECTS,
  MeadowObject,
  canTriggerSway,
  clampObjectPosition,
  footprintRadius,
  letterPlatformHeight,
  obstaclesFromObjects,
  planInitialObjects,
  platformAt,
  resolveObject,
  resolveObstacleAvoidance,
  shelteringObjectIds,
} from './objects.js';
import {
  WORD_COLORS,
  bystanderTarget,
  createWordLayout,
  normalizeWord,
  scatterTarget,
  startLetterTransition,
  updateWordTransitions,
} from './words.js';
import {
  KHOROVOD_COOLDOWN,
  KHOROVOD_FIRST_DELAY,
  WORD_DANCE_COOLDOWN,

  buildKhorovod,
  buildWordDance,
  canStartKhorovod,
  canStartWordDance,
  createDanceDirector,
  isFreeSnapshot,
  khorovodPhaseAt,
  khorovodPoseAt,
  khorovodTotal,
  removeKhorovodParticipant,
  removeWordDancer,
  selectKhorovodGroup,
  wordDancePhaseAt,
  wordDancePoseAt,
  wordDanceTotal,
} from './social-dance.js';
import {
  canJoinWord,
  captureLetter,
  captureMeadow,
  composeWordText,
  createUndoStack,
  disperseParticipantIds,
  loadActiveArena,
  loadMeadow,
  loadReserve,
  moveLetters,
  pinLetters,
  pruneWord,
  removeLetters,
  saveActiveArena,
  saveMeadow,
  unpinLetters,
} from './state.js';
import { createAudioManager } from './audio.js';
import { SOUND_DEFAULTS, normalizeSoundSettings } from './audio-core.js';
import { objectPlaceEvent, sfxForEvent, shouldPlayEvent, voiceCharForTap } from './audio-events.js';
import { definePaintIcons, ICONS, objectPictogram, groupPictogram } from './ui-icons.js';

definePaintIcons(document.querySelector('#paint-symbols'));

const REDUCE_MOTION = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const container = document.querySelector('#scene');
const renderer = new THREE.WebGLRenderer({
  antialias: true,
  powerPreference: 'high-performance',
  preserveDrawingBuffer: true,
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
container.appendChild(renderer.domElement);
renderer.domElement.tabIndex = 0;
renderer.domElement.setAttribute('role', 'application');
renderer.domElement.setAttribute('aria-label', 'Интерактивный луг со строчными буквами');
renderer.domElement.setAttribute('aria-describedby', 'scene-help');
renderer.domElement.setAttribute('aria-keyshortcuts', 'ArrowLeft ArrowRight 1 2 3 4 R D P H B Delete Space Escape Control+Z');

const scene = new THREE.Scene();
scene.background = new THREE.Color(PAGE.background);
const camera = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 140);
const controls = new OrbitRig(camera, renderer.domElement, CAMERA, scheduleRender);
setupLighting(scene, renderer);

// Арена и её окружение. Переключение убирает прежнюю группу сцены, освобождает
// её ресурсы и строит новую; буквы/предметы сохраняются и восстанавливаются
// отдельно для каждой локации. Следы на песке живут только на берегу.
let currentArena = getArena(DEFAULT_ARENA);
let environment = null;
let sandTracks = null;
// Якоря последних следов гуляющих букв: след ставится не чаще шага TRACK_STEP.
const walkTrackAnchors = new Map();
// Позиция/занятие буквы на предыдущем шаге симуляции: по разнице позиций
// скольжение подхватывает скорость прогулки, вошедшей на лёд.
const icePrev = new Map();
buildEnvironmentFor(currentArena);

let nextId = 1;
let groupSeq = 1;
let currentAlphabet = 'ru';
const letters = [];
let society = new LetterSociety();
let nextGreeting = 3;
const objects = [];
let objectSeq = 1;
let selectedObject = null;
let armedVariant = null;
let activeObjectGroup = currentArena.groups[0].id;
const undoStack = createUndoStack(40);
let selection = new Set();
let primary = null;
// Облик сцены (C3): null — авто-дефолт арены, иначе выбранный override.
// Хранится в сохранении каждой арены отдельно (per-arena) и применяется ко
// всем буквам сцены; форма, ножки и расстановка от облика не зависят.
let sceneSkin = null;
let currentWord = null;
let wordMembers = new Set();
let wordBystanders = new Set();
let paused = REDUCE_MOTION;
let elapsed = 0;
let toastTimer;
let contextLost = false;
const clock = new THREE.Clock();
const STEP = 1 / 60;
let accumulator = 0;
let rafId = null;
let renderCount = 0;
const selectionBox = new THREE.Box3();
const selectionHelper = new THREE.Box3Helper(selectionBox, 0x4f7f84);
selectionHelper.material.transparent = true;
selectionHelper.material.opacity = 0.9;
selectionHelper.material.depthTest = false;
selectionHelper.renderOrder = 10;
selectionHelper.visible = false;
scene.add(selectionHelper);

// Визуальный признак закрепления: мягкое моховое кольцо под буквой («своё место»).
const pinMarkerGeometry = new THREE.RingGeometry(0.5, 0.64, 28);
pinMarkerGeometry.rotateX(-Math.PI / 2);
const pinMarkerMaterial = new THREE.MeshBasicMaterial({
  color: 0x7d9b62,
  transparent: true,
  opacity: 0.62,
  side: THREE.DoubleSide,
  depthWrite: false,
});

function updatePinMarker(letter) {
  if (letter.pinned) {
    if (!letter.pinMarker) {
      letter.pinMarker = new THREE.Mesh(pinMarkerGeometry, pinMarkerMaterial);
      letter.pinMarker.position.y = 0.02;
      letter.pinMarker.renderOrder = 1;
      letter.pinMarker.castShadow = false;
      letter.pinMarker.receiveShadow = false;
      letter.root.add(letter.pinMarker);
    }
    letter.pinMarker.scale.setScalar(clamp(letter.width * 0.8, 0.6, 1.15));
    letter.pinMarker.visible = true;
  } else if (letter.pinMarker) {
    letter.pinMarker.visible = false;
  }
}

const toolbar = document.querySelector('#selection-toolbar');
const letterName = document.querySelector('#letter-name');
const countLabel = document.querySelector('#letter-count');
const toast = document.querySelector('#toast');
const pauseButton = document.querySelector('#toggle-motion');
const wordDialog = document.querySelector('#word-dialog');
const wordOpenButton = document.querySelector('#word-open');
const wordStatus = document.querySelector('#word-status');
const currentWordLabel = document.querySelector('#current-word');
const customWordForm = document.querySelector('#custom-word-form');
const customWordInput = document.querySelector('#custom-word');
const customWordError = document.querySelector('#custom-word-error');
const menuDialog = document.querySelector('#menu-dialog');
const startDialog = document.querySelector('#start-dialog');
const startPlay = document.querySelector('#start-play');
let coverAlphabet = null;
let returningToCover = false;
const personalityLabel = document.querySelector('#letter-personality');
const duplicateButton = document.querySelector('#duplicate-letter');
const deleteButton = document.querySelector('#delete-letter');
const objectToolbar = document.querySelector('#object-toolbar');
const objectName = document.querySelector('#object-name');
const objectNote = document.querySelector('#object-note');
const rotateObjectButton = document.querySelector('#rotate-object');
const deleteObjectButton = document.querySelector('#delete-object');
const pickerOpenButton = document.querySelector('#object-picker-open');
const objectShelf = document.querySelector('#object-shelf');
const shelfGroups = document.querySelector('.shelf-groups');
const shelfVariants = document.querySelector('.shelf-variants');
const shelfHint = document.querySelector('#object-shelf-hint');
const shelfCloseButton = document.querySelector('#object-shelf-close');
const alphabetOpenButton = document.querySelector('#alphabet-open');
const alphabetShelf = document.querySelector('#alphabet-shelf');
const alphabetLetters = document.querySelector('.alphabet-letters');
const alphabetCloseButton = document.querySelector('#alphabet-shelf-close');
const skinOpenButton = document.querySelector('#skin-open');
const skinShelf = document.querySelector('#skin-shelf');
const skinOptions = document.querySelector('.skin-options');
const skinHint = document.querySelector('#skin-shelf-hint');
const skinCloseButton = document.querySelector('#skin-shelf-close');

// --- Звук (D1/D2): менеджер, настройки и привязка к событиям ---
// Настройки звука глобальны в памяти (тумблеры не сбрасываются при смене арены),
// но сохраняются в снимке каждой арены (schema 5). При старте читаются из
// активного сохранения; применение к менеджеру — сразу. Жизненный цикл
// (жест/пауза/фон/арена) и тумблеры — здесь же, маппинг событий — audio-events.js.
const audio = createAudioManager();
let soundSettings = { ...SOUND_DEFAULTS };
const soundSfxToggle = document.querySelector('#sound-sfx');
const soundMusicToggle = document.querySelector('#sound-music');
const soundVoiceToggle = document.querySelector('#sound-voice');
const soundVolumeSlider = document.querySelector('#sound-volume');

function syncSoundUI() {
  soundSfxToggle.checked = soundSettings.sfx;
  soundMusicToggle.checked = soundSettings.music;
  soundVoiceToggle.checked = soundSettings.voice;
  soundVolumeSlider.value = String(Math.round(soundSettings.volume * 100));
}

function applySoundSettings() {
  audio.applySettings(soundSettings);
  syncSoundUI();
}

soundSfxToggle.addEventListener('change', () => {
  soundSettings = { ...soundSettings, sfx: soundSfxToggle.checked };
  audio.setSfx(soundSettings.sfx);
  scheduleSave();
});
soundMusicToggle.addEventListener('change', () => {
  soundSettings = { ...soundSettings, music: soundMusicToggle.checked };
  audio.setMusic(soundSettings.music);
  scheduleSave();
});
soundVoiceToggle.addEventListener('change', () => {
  soundSettings = { ...soundSettings, voice: soundVoiceToggle.checked };
  audio.setVoice(soundSettings.voice);
  scheduleSave();
});
soundVolumeSlider.addEventListener('input', () => {
  soundSettings = { ...soundSettings, volume: Number(soundVolumeSlider.value) / 100 };
  audio.setVolume(soundSettings.volume);
  scheduleSave();
});

// Единый вход звука для игровых действий: событие → ассет (audio-events.js).
// Шину гейтит менеджер (enabled/volume/дакинг), на паузе и в фоне он молчит —
// звук не создаётся. Касание буквы дополнительно даёт голосовую подсказку,
// если голос включён; шины независимы, выключенные эффекты не глушат голос.
const soundLastAt = new Map();
function sound(event, payload = {}) {
  const name = sfxForEvent(event);
  const voiceChar = event === 'tap' ? voiceCharForTap(payload.char, currentAlphabet) : null;
  if (!name && !voiceChar) return;
  const now = performance.now() / 1000;
  if (!shouldPlayEvent(event, now, soundLastAt.get(event))) return;
  soundLastAt.set(event, now);
  if (name) audio.playSfx(name);
  if (voiceChar) audio.playVoice(voiceChar);
}

// Действие «выбрать все буквы текущего алфавита» добавляется кодом, чтобы не
// править разметку: луг всегда содержит буквы только текущего алфавита.
const selectAllButton = document.createElement('button');
selectAllButton.type = 'button';
selectAllButton.id = 'select-all';
selectAllButton.className = 'icon-button';
selectAllButton.title = 'Выбрать все буквы';
selectAllButton.setAttribute('aria-label', 'Выбрать все буквы');
selectAllButton.setAttribute('aria-pressed', 'false');
selectAllButton.innerHTML = ICONS.selectAll;
document.querySelector('.top-actions').insertBefore(selectAllButton, document.querySelector('#reset-view'));
selectAllButton.addEventListener('click', () => {
  if (letters.length && selection.size === letters.length) clearSelection();
  else selectAllLetters();
});

// Закрепление/освобождение — явное действие с визуальным признаком (кольцо под буквой).
const pinButton = document.createElement('button');
pinButton.type = 'button';
pinButton.id = 'pin-letter';
pinButton.title = 'Закрепить';
pinButton.setAttribute('aria-label', 'Закрепить');
pinButton.setAttribute('aria-pressed', 'false');
pinButton.innerHTML = ICONS.pin;
document.querySelector('.object-actions').insertBefore(pinButton, deleteButton);
pinButton.addEventListener('click', togglePinSelected);

// Закрепление в детском HUD: то же действие над выбранными, доступно без
// открытия панели. Без выбора кнопка приглушена (как «Отменить»).
const hudPinButton = document.createElement('button');
hudPinButton.type = 'button';
hudPinButton.id = 'pin-action';
hudPinButton.className = 'icon-button';
hudPinButton.title = 'Закрепить выбранное';
hudPinButton.setAttribute('aria-label', 'Закрепить выбранное');
hudPinButton.setAttribute('aria-pressed', 'false');
hudPinButton.innerHTML = ICONS.pin;
hudPinButton.disabled = true;
document.querySelector('.top-actions').insertBefore(hudPinButton, document.querySelector('#reset-view'));
hudPinButton.addEventListener('click', togglePinSelected);

// Отмена случайного изменения доступна и без выбора (например после удаления).
const undoButton = document.createElement('button');
undoButton.type = 'button';
undoButton.id = 'undo-action';
undoButton.className = 'icon-button';
undoButton.title = 'Отменить';
undoButton.setAttribute('aria-label', 'Отменить');
undoButton.innerHTML = ICONS.undo;
undoButton.disabled = true;
document.querySelector('.top-actions').insertBefore(undoButton, document.querySelector('#reset-view'));
undoButton.addEventListener('click', undo);

function syncUndoButton() {
  undoButton.disabled = !undoStack.canUndo();
  undoButton.setAttribute('aria-disabled', String(undoButton.disabled));
}

// Нижняя подсказка — полоска жестовых пиктограмм (тап/тяни/два пальца), без
// слов «колесо/мышь». Прячется после первых взаимодействий с лугом, чтобы не
// отвлекать ребёнка; при reduced motion скрытие мгновенное (transition:none).
const hint = document.querySelector('.hint');
let hintInteractions = 0;
function noteHintInteraction() {
  hintInteractions += 1;
  if (hint && hintInteractions >= 3) hint.classList.add('hint--hidden');
}

function updateCount() {
  countLabel.textContent = String(letters.length);
}

function addLetter(data, id = nextId++) {
  const letter = new GrazingLetter({ ...data, skin: effectiveSkin() }, id);
  letter.pinned = Boolean(data.pinned);
  letter.groupId = data.groupId ?? null;
  letter.onSocialEvent = (event, source) => emitSocialEvent(event, source);
  installPlatformAdapter(letter);
  installIceAdapter(letter);
  // При создании GrazingLetter применяет берега луга. На остальных аренах
  // начальную точку ограничивает их собственная геометрия.
  if (!currentArena.zones.river) {
    letter.root.position.x = data.x;
    letter.root.position.z = data.z;
  }
  applyArenaConstraint(letter);
  letters.push(letter);
  scene.add(letter.root);
  updatePinMarker(letter);
  updateCount();
  return letter;
}

function letterById(id) {
  return letters.find((letter) => letter.id === id) || null;
}

// letter.js заморожен и всегда тянет букву к GROUND_Y. Площадка-пень поднимает
// букву адаптером: applyPose оборачивается так, что вертикаль blend-ится к
// GROUND_Y + высота пня, сохраняя прыжки и покачивания. При высоте 0 — no-op.
function installPlatformAdapter(letter) {
  letter.platformHeight = 0;
  const baseApplyPose = letter.applyPose.bind(letter);
  letter.applyPose = (t, dt, immediate) => {
    const lift = letter.platformHeight;
    if (lift) letter.root.position.y -= lift;
    baseApplyPose(t, dt, immediate);
    if (lift) letter.root.position.y += lift;
  };
}

// Лёд — особое взаимодействие снега: на участке льда свободная буква скользит
// с инерцией вместо прогулки по кругу (интегрирует iceSlideStep). letter.js не
// правится: placeOnWalkCircle переопределяется на экземпляре. Вне льда и на
// других аренах обёртка прозрачна — круг прогулки работает как прежде.
function installIceAdapter(letter) {
  letter.iceSlide = null;
  const basePlaceOnWalkCircle = letter.placeOnWalkCircle.bind(letter);
  letter.placeOnWalkCircle = (angle) => {
    if (currentArena.zones.ice && canGlide(letter) && inIce(letter.root.position.x, letter.root.position.z)) return;
    letter.iceSlide = null;
    basePlaceOnWalkCircle(angle);
  };
}

// Река и берег — правило луга. В лесу буква ограничена только полем; на
// песчаном берегу — полем и кромкой моря (буквы не заходят в воду). letter.js
// не правится, поэтому constrainToLand переопределяется на экземпляре под арену.
function applyArenaConstraint(letter) {
  if (currentArena.zones.river) {
    delete letter.constrainToLand;
  } else if (currentArena.zones.sea) {
    letter.constrainToLand = () => {
      // Закреплённая группа ограничивается целиком при переносе; per-letter clamp
      // не должен двигать её участников по отдельности (A05).
      if (letter.pinned) return;
      letter.root.position.z = clamp(letter.root.position.z, -FIELD_BOUNDS.z, FIELD_BOUNDS.z);
      const bank = seaX(letter.root.position.z) + SEA_BANK;
      letter.root.position.x = clamp(Math.max(bank, letter.root.position.x), -FIELD_BOUNDS.x, FIELD_BOUNDS.x);
    };
    letter.constrainToLand();
  } else {
    letter.constrainToLand = () => {
      // Закреплённая группа ограничивается целиком при переносе; per-letter clamp
      // не должен двигать её участников по отдельности (A05).
      if (letter.pinned) return;
      letter.root.position.x = clamp(letter.root.position.x, -FIELD_BOUNDS.x, FIELD_BOUNDS.x);
      letter.root.position.z = clamp(letter.root.position.z, -FIELD_BOUNDS.z, FIELD_BOUNDS.z);
    };
  }
}

function applyArenaConstraintsAll() {
  for (const letter of letters) applyArenaConstraint(letter);
}

// Буква над пнём стоит на его верху; высота пересчитывается по позиции каждый кадр,
// поэтому сошедшая/перенесённая буква плавно возвращается на землю.
function updatePlatformHeights() {
  const snapshots = objectSnapshots();
  for (const letter of letters) {
    const { x, z } = letter.root.position;
    letter.platformHeight = letter.danceState?.kind === 'playground' ? letter.dancePose.lift
      : Math.max(letterPlatformHeight(x, z, snapshots), environment.yard ? environment.yard.layout.floorHeight(x, z) : 0);
  }
}

// Социальные реакции (Р2): событие рядом → короткие отклики соседей по характеру.
// На паузе и при reduced motion луг статичен, реакции не запускаются. Отбор
// соседей детерминирован и ограничен cooldown/лимитом — лавины ответов нет.
function emitSocialEvent(event, source) {
  if (paused || !source) return;
  const sx = source.root.position.x;
  const sz = source.root.position.z;
  const neighbors = letters.map((letter) => ({
    id: letter.id,
    x: letter.root.position.x,
    z: letter.root.position.z,
    readyAt: letter.reactionReadyAt,
    busy: letter.isDragged,
  }));
  const ids = selectReactors({ id: source.id, x: sx, z: sz, event }, neighbors, elapsed);
  for (const id of ids) {
    letterById(id)?.react(event, { x: sx, z: sz }, elapsed, false);
  }
  if (ids.length) scheduleRender();
}

function showToast(message, duration = 1600) {
  toast.textContent = message;
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), duration);
}

// Сокращение oversized-сцены при загрузке (F3): лимит 60 применён, полный
// оригинал сохранён в резервной копии арены. Уведомление длиннее обычного,
// чтобы его успели прочитать.
function notifyTruncated(result) {
  showToast(`Сцена сокращена: показано ${result.keptCount} из ${result.originalCount} букв. Полный оригинал сохранён в резервной копии`, 6000);
}

function notifyReserveFailed() {
  showToast('Резервная копия не записана: прежняя сцена оставлена нетронутой', 6000);
}

function updateSelectionBox() {
  if (!selection.size) {
    selectionHelper.visible = false;
    return;
  }
  selectionBox.makeEmpty();
  for (const letter of selection) {
    if (letters.includes(letter)) selectionBox.expandByObject(letter.root);
  }
  selectionHelper.visible = !selectionBox.isEmpty();
}

function syncSelectionUI() {
  const count = selection.size;
  toolbar.hidden = count === 0 || Boolean(selectedObject);
  objectToolbar.hidden = !selectedObject;
  if (selectedObject) {
    objectName.textContent = selectedObject.entry.variant.toUpperCase();
    objectNote.textContent = selectedObject.platform
      ? 'площадка · поставь букву сверху'
      : selectedObject.response === 'shelter'
        ? 'укрытие · буква за кустом видна и выбирается'
        : selectedObject.response === 'sway'
          ? 'касание — мягкое покачивание'
          : 'декор · можно перенести и убрать';
    objectNote.title = objectNote.textContent;
  }
  selectAllButton.setAttribute('aria-pressed', String(count > 0 && count === letters.length));
  document.querySelectorAll('[data-motion]').forEach((button) => {
    const active = primary?.motion === button.dataset.motion;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  });
  const selectedLetters = [...selection].filter((letter) => letters.includes(letter));
  const allPinned = selectedLetters.length > 0 && selectedLetters.every((letter) => letter.pinned);
  pinButton.setAttribute('aria-pressed', String(allPinned));
  const pinLabel = allPinned
    ? (selectedLetters.length > 1 ? 'Освободить выбранные буквы' : 'Освободить букву')
    : (selectedLetters.length > 1 ? 'Закрепить выбранные буквы' : 'Закрепить букву');
  pinButton.title = pinLabel;
  pinButton.setAttribute('aria-label', pinLabel);
  hudPinButton.disabled = selectedLetters.length === 0;
  hudPinButton.setAttribute('aria-disabled', String(hudPinButton.disabled));
  hudPinButton.setAttribute('aria-pressed', String(allPinned));
  hudPinButton.title = pinLabel;
  hudPinButton.setAttribute('aria-label', pinLabel);
  if (count > 1) {
    letterName.textContent = `${count} БУКВ`;
    personalityLabel.textContent = allPinned
      ? 'Группа закреплена · действия ко всем выбранным'
      : 'Действия применятся ко всем выбранным';
    personalityLabel.title = '';
    duplicateButton.title = 'Копировать выбранные буквы';
    duplicateButton.setAttribute('aria-label', 'Копировать выбранные буквы');
    deleteButton.title = 'Удалить выбранные буквы';
    deleteButton.setAttribute('aria-label', 'Удалить выбранные буквы');
  } else if (primary) {
    letterName.textContent = `БУКВА «${primary.char}»`;
    const friend = society.friendOf(primary.id, letters);
    let socialNote = '';
    if (friend) {
      const relationship = society.familiarity(primary.id, friend.id) >= 3 ? 'дружит' : 'знакома';
      socialNote = ` · ${relationship} с «${friend.char}»`;
    }
    personalityLabel.textContent = `${primary.personality.name} · ${primary.personality.description}${socialNote}${primary.pinned ? ' · закреплена' : ''}`;
    personalityLabel.title = primary.personality.description;
    duplicateButton.title = 'Копировать букву';
    duplicateButton.setAttribute('aria-label', 'Копировать букву');
    deleteButton.title = 'Удалить букву';
    deleteButton.setAttribute('aria-label', 'Удалить букву');
  }
  updateSelectionBox();
}

function setSelection(list, focus = null) {
  selection = new Set(list);
  primary = focus || list[0] || null;
  selectedObject = null;
  syncSelectionUI();
  scheduleRender();
}

function selectLetter(letter) {
  setSelection(letter ? [letter] : [], letter);
}

function clearSelection() {
  setSelection([]);
}

function selectAllLetters() {
  if (!letters.length) return;
  setSelection(letters, primary && letters.includes(primary) ? primary : letters[0]);
  showToast(`Выбраны все буквы: ${letters.length}`);
}

function selectAdjacent(direction) {
  if (!letters.length) return;
  const current = primary ? letters.indexOf(primary) : -1;
  const index = (current + direction + letters.length) % letters.length;
  selectLetter(letters[index]);
}

// --- Модель полянки: снимки, отмена, сохранение и восстановление ---
function captureCurrentMeadow() {
  return captureMeadow({
    arena: currentArena.id,
    alphabet: currentAlphabet,
    letters,
    objects,
    word: currentWord ? { text: currentWord, members: wordMembers, bystanders: wordBystanders } : null,
    residentId: environment.yard?.residentId,
    bonds: validBonds([...society.bonds.values()], new Set(letters.map(letter => letter.id))),
    settings: { paused, sound: soundSettings },
    groupSeq,
    camera: { theta: controls.theta, phi: controls.phi, radius: controls.radius },
    skin: sceneSkin,
  });
}

function pushUndo() {
  undoStack.push(captureCurrentMeadow());
  syncUndoButton();
}

let saveTimer = null;
function saveNow() {
  clearTimeout(saveTimer);
  saveTimer = null;
  saveMeadow(window.localStorage, captureCurrentMeadow());
  saveActiveArena(window.localStorage, currentArena.id);
}
function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 350);
}

function syncLetterFromRecord(letter, record) {
  letter.root.position.set(record.x, GROUND_Y, record.z);
  letter.root.rotation.y = record.heading;
  letter.root.scale.setScalar(record.scale);
  letter.heading = record.heading;
  letter.autonomous = record.autonomous;
  letter.pinned = record.pinned;
  letter.groupId = record.groupId;
  letter.inWord = record.inWord;
  letter.wordLine = record.wordLine;
  letter.wordIndex = record.wordIndex;
  letter.wordColumn = record.wordColumn;
  letter.circleTarget = record.circleTarget;
  letter.wordTransition = null;
  letter.pokeState = null;
  letter.reactionState = null;
  letter.reactionReadyAt = 0;
  letter.reactionCount = 0;
  letter.reactionTime = 0;
  clearLetterDance(letter);
  letter.playReadyAt = 0;
  letter.body.rotation.y = 0;
  letter.isDragged = false;
  letter.iceSlide = null;
  letter.landSide = record.landSide ?? letter.landSide;
  letter.setMotion(record.motion, record.motion === 'walk', false);
  letter.behaviorCountdown = 2.5 + (letter.id % 4) * 0.8;
  letter.constrainToLand();
  updatePinMarker(letter);
}

function applyLetterRecords(records) {
  cancelMail();
  const existing = new Map(letters.map((letter) => [letter.id, letter]));
  const keep = new Set();
  for (const record of records) {
    keep.add(record.id);
    let letter = existing.get(record.id) || null;
    if (letter && letter.char !== record.char) {
      scene.remove(letter.root);
      letters.splice(letters.indexOf(letter), 1);
      letter = null;
    }
    if (!letter) letter = addLetter(record, record.id);
    syncLetterFromRecord(letter, record);
  }
  for (let i = letters.length - 1; i >= 0; i -= 1) {
    if (!keep.has(letters[i].id)) {
      scene.remove(letters[i].root);
      letters.splice(i, 1);
    }
  }
  nextId = records.reduce((max, record) => Math.max(max, record.id + 1), 1);
  updateCount();
}

// --- Предметы луга (Р3b): расстановка, выбор, перенос, удаление, отклики ---
const letterCollisionRadius = (letter) => clamp(letter.width * letter.root.scale.x * 0.45, 0.28, 0.62);
const objectSnapshots = () => objects.map((object) => ({
  id: object.id, variant: object.variant, x: object.root.position.x, z: object.root.position.z,
}));

function addObject(data, id = objectSeq++) {
  const object = new MeadowObject(data, id);
  objects.push(object);
  scene.add(object.root);
  objectSeq = Math.max(objectSeq, id + 1);
  return object;
}

function syncObjectFromRecord(object, record) {
  object.setPosition(record.x, record.z);
  object.heading = record.heading;
  object.root.rotation.y = record.heading;
  object.isDragged = false;
  object.swayState = null;
  object.setSheltered(false);
}

function applyObjectRecords(records) {
  const existing = new Map(objects.map((object) => [object.id, object]));
  const keep = new Set();
  for (const record of records) {
    keep.add(record.id);
    let object = existing.get(record.id) || null;
    if (object && object.variant !== record.variant) {
      scene.remove(object.root);
      object.dispose();
      objects.splice(objects.indexOf(object), 1);
      object = null;
    }
    if (!object) object = addObject(record, record.id);
    syncObjectFromRecord(object, record);
  }
  for (let i = objects.length - 1; i >= 0; i -= 1) {
    if (!keep.has(objects[i].id)) {
      scene.remove(objects[i].root);
      objects[i].dispose();
      objects.splice(i, 1);
    }
  }
  objectSeq = records.reduce((max, record) => Math.max(max, record.id + 1), 1);
  if (selectedObject && !objects.includes(selectedObject)) selectedObject = null;
  updateShelter();
}

function placeInitialLetters() {
  const initial = getInitialLetters(currentAlphabet);
  if (currentArena.id === 'meadow') {
    // Два прежних стартовых места теперь на крыльце. Соседи начинают у тропинки.
    Object.assign(initial[0], { x: -3.35, z: -3.45 });
    Object.assign(initial[1], { x: -0.68, z: -3.10 });
  }
  const layout = environment.yard.layout;
  for (const data of initial) {
    const place = layout.placeAt(data.x, data.z, 0.30);
    if (place === 'porch' || place === 'house') data.z = layout.house.z + 3.35;
    addLetter(data);
  }
}

function placeInitialObjects() {
  applyObjectRecords(planInitialObjects(MAX_SCENE_OBJECTS, currentArena.id));
}

function activeSwayCount() {
  return objects.reduce((count, object) => count + (object.swayState ? 1 : 0), 0);
}

// Возвращает факт покачивания: звук шелеста даёт только состоявшийся отклик,
// а не каждое касание предмета (лимит активных покачиваний прежний).
function triggerObjectSway(object) {
  if (object.response !== 'sway' || !canTriggerSway(activeSwayCount())) return false;
  object.poke(elapsed, paused);
  scheduleRender();
  return true;
}

// Укрытие: куст, за которым стоит буква, становится полупрозрачным, чтобы буква
// оставалась различимой; выбор буквы при этом не блокируется (луч идёт по буквам).
function updateShelter() {
  const snapshots = objectSnapshots();
  const sheltered = new Set();
  for (const letter of letters) {
    for (const id of shelteringObjectIds(letter.root.position.x, letter.root.position.z, snapshots)) {
      sheltered.add(id);
    }
  }
  for (const object of objects) {
    if (object.response === 'shelter') object.setSheltered(sheltered.has(object.id));
  }
}

function selectObject(object) {
  setSelection([]);
  selectedObject = object;
  syncSelectionUI();
  scheduleRender();
}

function removeObject(object) {
  pushUndo();
  applyObjectRecords(objects.filter((item) => item !== object).map((item) => item.capture()));
  selectedObject = null;
  syncSelectionUI();
  scheduleSave();
  sound('delete');
  showToast(`Убрано: ${object.entry.variant}`);
}

function placeObjectAt(x, z) {
  if (!armedVariant) return false;
  const entry = resolveObject(armedVariant);
  if (!entry) return false;
  if (objects.length >= MAX_SCENE_OBJECTS) {
    showToast(`Луг полон: не больше ${MAX_SCENE_OBJECTS} предметов`);
    return false;
  }
  const spot = clampObjectPosition(x, z, currentArena);
  if (environment.yard && environment.yard.layout.placeAt(spot.x, spot.z, footprintRadius(entry))) {
    showToast('Поставь предмет на свободное место');
    return false;
  }
  pushUndo();
  const object = addObject({ variant: armedVariant, x: spot.x, z: spot.z, heading: 0.6, seed: entry.seed });
  selectObject(object);
  triggerObjectSway(object);
  scheduleSave();
  sound(objectPlaceEvent(entry.group));
  showToast(`Поставлено: ${entry.variant}`);
  return true;
}

function restoreMeadow(model, { clearUndo = true, applyCamera = true, applySettings = true } = {}) {
  cancelAllPointers();
  resetSocialDance();
  clearSandTracks();
  icePrev.clear();
  currentAlphabet = model.alphabet;
  groupSeq = model.groupSeq ?? 1;
  sceneSkin = model.skin ?? null;
  applyLetterRecords(model.letters);
  society = new LetterSociety(model.bonds);
  environment.yard?.reset(model.residentId);
  applySceneSkin();
  armedVariant = null;
  selectedObject = null;
  setAlphabetShelfOpen(false);
  applyObjectRecords(model.objects ?? []);
  currentWord = model.word ? model.word.text : null;
  wordMembers = new Set((model.word?.members ?? []).map(letterById).filter(Boolean));
  wordBystanders = new Set((model.word?.bystanders ?? []).map(letterById).filter(Boolean));
  wordStatus.hidden = !currentWord;
  if (currentWord) refreshWordStatus();
  if (applySettings) setPaused(model.settings?.paused ?? REDUCE_MOTION);
  if (applyCamera && model.camera) {
    controls.theta = model.camera.theta;
    controls.phi = model.camera.phi;
    controls.radius = model.camera.radius;
    controls.update(0);
  }
  renderPresetWords();
  renderAlphabetMenu();
  renderStartAlphabet();
  applyArenaConstraintsAll();
  updatePlatformHeights();
  clearSelection();
  if (clearUndo) {
    undoStack.clear();
    syncUndoButton();
  }
  scheduleRender();
}

function undo() {
  const snapshot = undoStack.undo();
  if (!snapshot) return;
  restoreMeadow(snapshot, { clearUndo: false, applyCamera: false, applySettings: false });
  syncUndoButton();
  scheduleSave();
  sound('undo');
  showToast('Изменение отменено');
}

function togglePinSelected() {
  const targets = [...selection].filter((letter) => letters.includes(letter));
  if (!targets.length) return;
  pushUndo();
  const ids = targets.map((letter) => letter.id);
  const records = letters.map(captureLetter);
  if (targets.every((letter) => letter.pinned)) {
    applyLetterRecords(unpinLetters(records, ids).letters);
    sound('unpin');
    showToast(targets.length > 1 ? 'Буквы освобождены' : 'Буква освобождена');
  } else {
    const result = pinLetters(records, ids, groupSeq);
    groupSeq = result.groupSeq;
    applyLetterRecords(result.letters);
    sound('pin');
    showToast(targets.length > 1 ? `Закреплена группа: ${targets.length}` : 'Буква закреплена');
  }
  syncSelectionUI();
  scheduleSave();
  scheduleRender();
}

function setMotionSelected(motion) {
  const targets = [...selection].filter((letter) => letters.includes(letter) && !letter.pinned);
  if (!targets.length) return;
  pushUndo();
  for (const letter of targets) {
    stopLetterDance(letter, false);
    releaseFromWord(letter);
    wordMembers.delete(letter);
    wordBystanders.delete(letter);
    letter.setMotion(motion, true, true);
    if (motion === 'jump') emitSocialEvent('act', letter);
  }
  if (currentWord) refreshWordStatus();
  syncSelectionUI();
  scheduleSave();
  scheduleRender();
}

function rotateSelected() {
  if (selectedObject) {
    pushUndo();
    selectedObject.rotate();
    scheduleSave();
    scheduleRender();
    return;
  }
  const targets = [...selection].filter((letter) => letters.includes(letter));
  if (!targets.length) return;
  pushUndo();
  for (const letter of targets) {
    stopLetterDance(letter, true);
    letter.rotate();
  }
  scheduleSave();
  scheduleRender();
}

function duplicateSelected() {
  const sources = [...selection].filter((letter) => letters.includes(letter));
  if (!sources.length) return;
  const { allowed, skipped } = planCopy(letters.length, sources.length);
  if (allowed === 0) {
    showToast(`Луг полон: не больше ${MAX_SCENE_LETTERS} букв`);
    return;
  }
  pushUndo();
  const copies = [];
  sources.slice(0, allowed).forEach((source, index) => {
    const offsetX = source.root.position.x > 5.7 ? -1.25 : 1.25;
    const copy = addLetter({
      char: source.char,
      color: source.color,
      x: source.root.position.x + offsetX + (index % 3) * 0.18,
      z: clamp(source.root.position.z + 0.65 + (index % 2) * 0.2, -7.1, 7.1),
      heading: source.heading,
      motion: 'idle',
      autonomous: false,
    });
    copy.poke(0.8, paused);
    copies.push(copy);
  });
  setSelection(copies, copies[0]);
  copies.forEach((copy) => emitSocialEvent('appear', copy));
  scheduleSave();
  sound('copy');
  showToast(skipped > 0
    ? `Скопировано ${allowed}, ещё ${skipped} не поместилось (лимит ${MAX_SCENE_LETTERS})`
    : `Скопировано букв: ${allowed}`);
}

function deleteSelected() {
  if (selectedObject) {
    removeObject(selectedObject);
    return;
  }
  const removed = [...selection].filter((letter) => letters.includes(letter));
  if (!removed.length) return;
  pushUndo();
  const ids = removed.map((letter) => letter.id);
  society.forget(ids);
  if (environment.yard && ids.includes(environment.yard.residentId)) environment.yard.residentId = null;
  applyLetterRecords(removeLetters(letters.map(captureLetter), ids));
  if (currentWord) {
    const pruned = pruneWord({
      text: currentWord,
      members: [...wordMembers].map((letter) => letter.id),
      bystanders: [...wordBystanders].map((letter) => letter.id),
    }, ids);
    wordMembers = new Set(pruned.members.map(letterById).filter(Boolean));
    wordBystanders = new Set(pruned.bystanders.map(letterById).filter(Boolean));
    if (!pruned.active) disperseWord(false);
    else refreshWordStatus();
  }
  clearSelection();
  updateCount();
  scheduleSave();
  sound('delete');
  showToast(removed.length > 1 ? `Удалено букв: ${removed.length}` : `Буква «${removed[0].char}» удалена`);
}

function setPaused(value, notify = false) {
  paused = value;
  pauseButton.setAttribute('aria-pressed', String(paused));
  pauseButton.title = paused ? 'Продолжить' : 'Пауза';
  pauseButton.setAttribute('aria-label', pauseButton.title);
  if (notify) showToast(paused ? 'Луг приостановлен' : 'Буквы снова движутся');
  // Пауза завершает танцы целевыми позициями: на паузе расстановка совпадает
  // с тем, что пишет снапшот (слоты слова / прогулочные), сцена спокойна.
  if (paused) settleDancesForPause();
  // Звук следует за паузой: стоп на паузе, возобновление при продолжении.
  if (paused) audio.stopAll();
  else audio.resume();
  if (!paused) {
    accumulator = 0;
    clock.getDelta();
    scheduleRender();
  }
}

function releaseFromWord(letter) {
  if (!letter) return;
  letter.wordTransition = null;
  letter.inWord = false;
  letter.circleTarget = null;
  letter.wordLine = null;
  letter.wordIndex = null;
  letter.wordColumn = null;
}

function resumeAfterFormation(letter) {
  releaseFromWord(letter);
  clearLetterDance(letter);
  if (letter.isDragged || letter.pinned) return;
  letter.autonomous = true;
  letter.setMotion('graze', true, false);
}

function refreshWordStatus() {
  if (!currentWord) return;
  const members = [...wordMembers].filter((letter) => letters.includes(letter));
  if (!members.length) {
    disperseWord(false);
    return;
  }
  currentWordLabel.textContent = `«${composeWordText(members).replace(/\n/g, ' ')}»`;
}

function formWord(word) {
  const slots = createWordLayout(word);
  // Подбор участников без создания букв: недостающие считаются ДО любых
  // изменений сцены. При переполнении прежняя сцена сохраняется целиком (A02).
  const used = new Set();
  const plan = slots.map((target) => {
    const candidates = letters
      .filter((letter) => letter.char === target.char && !used.has(letter) && canJoinWord(letter))
      .sort((a, b) => {
        const distanceA = Math.hypot(a.root.position.x - target.x, a.root.position.z - target.z);
        const distanceB = Math.hypot(b.root.position.x - target.x, b.root.position.z - target.z);
        return distanceA - distanceB;
      });
    const letter = candidates[0] || null;
    if (letter) used.add(letter);
    return { target, letter };
  });
  const missing = plan.reduce((count, item) => count + (item.letter ? 0 : 1), 0);
  if (letters.length + missing > MAX_SCENE_LETTERS) {
    showToast(`Луг полон: не больше ${MAX_SCENE_LETTERS} букв`);
    return;
  }

  pushUndo();
  cancelMail();
  cancelWordDance();
  for (const letter of letters) {
    if (letter.pinned) {
      // Закреплённые композиции не участвуют в сборке и не меняют своих мест.
      releaseFromWord(letter);
      wordMembers.delete(letter);
      wordBystanders.delete(letter);
      continue;
    }
    if (letter.wordTransition || letter.inWord || wordMembers.has(letter) || wordBystanders.has(letter)) {
      resumeAfterFormation(letter);
    }
  }

  const participants = [];
  plan.forEach(({ target, letter: existing }, index) => {
    let letter = existing;
    if (!letter) {
      const spawn = scatterTarget(nextId + index);
      letter = addLetter({
        char: target.char,
        color: WORD_COLORS[(target.char.codePointAt(0) + nextId) % WORD_COLORS.length],
        x: spawn.x,
        z: spawn.z,
        heading: spawn.heading,
        motion: 'idle',
        autonomous: false,
        scale: 0.05,
      });
    }
    used.add(letter);
    participants.push(letter);
  });

  currentWord = word;
  wordMembers = new Set(participants);
  const bystanders = letters.filter((letter) => !used.has(letter) && !letter.pinned && !restingInYard(letter));
  wordBystanders = new Set(bystanders);
  currentWordLabel.textContent = `«${word.replace(/\n/g, ' ')}»`;
  wordStatus.hidden = false;
  clearSelection();
  participants.forEach((letter, index) => {
    letter.wordLine = slots[index].line;
    letter.wordIndex = slots[index].wordIndex;
    letter.wordColumn = slots[index].column;
    startLetterTransition(letter, slots[index], elapsed, index, REDUCE_MOTION);
  });
  bystanders.forEach((letter, index) => {
    startLetterTransition(letter, bystanderTarget(index, bystanders.length), elapsed, index, REDUCE_MOTION);
  });
  if (REDUCE_MOTION) {
    setPaused(true);
    updateWordTransitions(letters, elapsed);
    // Reduced motion: статичная праздничная поза без движения (hold на пике).
    participants.forEach((letter) => letter.poke(0.9, true));
    environment.yard?.word(word, elapsed);
    renderFrame();
  } else {
    setPaused(false);
    // Танец слова стартует, когда все участники встанут в слоты (socialDanceStep).
    pendingWordDance = true;
  }
  scheduleSave();
  // После setPaused: на паузе менеджер молчит, звук сборки не должен теряться.
  sound('word');
  showToast(`Собираем «${word.replace(/\n/g, ' ')}»`);
}

function disperseWord(push = true) {
  if (push) pushUndo();
  cancelWordDance();
  const word = currentWord ? {
    text: currentWord,
    members: [...wordMembers].map((letter) => letter.id),
    bystanders: [...wordBystanders].map((letter) => letter.id),
  } : null;
  const records = letters.map(captureLetter);
  const scatterIds = new Set(disperseParticipantIds(word, records));
  const participants = [...new Set([...wordMembers, ...wordBystanders])]
    .filter((letter) => letters.includes(letter));
  currentWord = null;
  wordStatus.hidden = true;
  wordMembers = new Set();
  wordBystanders = new Set();
  let index = 0;
  participants.forEach((letter) => {
    releaseFromWord(letter);
    if (letter.pinned) return;
    if (scatterIds.has(letter.id)) {
      startLetterTransition(letter, scatterTarget(index), elapsed, index, REDUCE_MOTION);
      index += 1;
    }
  });
  if (REDUCE_MOTION) {
    updateWordTransitions(letters, elapsed);
    renderFrame();
  } else {
    setPaused(false);
  }
  scheduleSave();
  // Звук только у явного «Разойтись»: распад слова после удаления буквы
  // уже озвучен удалением, второго звука на одно действие нет.
  if (push) sound('disperse');
  showToast('Буквы возвращаются на луг');
}

// --- Социальные танцы (H1): хоровод свободных букв и круговой танец слова ---
// Расписание и выбор участников считает чистый social-dance.js; здесь позиции
// и позы применяются поверх базового движения буквы, а жесты ребёнка прерывают
// танец. Танец временный: снапшот пишет целевые позиции (danceHome), после
// восстановления он не воспроизводится. Reduced motion — статичная поза.
const drawSocialProps = createSocialProps(scene);
const socialScenes = ['camp', 'ball', 'circle'];
let nextScene = 0;
let spectatorStart = null;
const danceDirector = createDanceDirector();
let pendingWordDance = false;
let nextKhorovodCheck = 0;
let nextPlayVisit = 13;
let nextPlayPlace = 0;
let nextMailAt = 46;
let nextMailActivity = 'ball';
const mailUI = createMailUI({ choose: (activity, sender) => inviteByMail(activity, true, sender), take: takeMail,
  deliver: deliverMail, returnCard: returnMail, letterAt: letterAtScreen });

function clearLetterDance(letter) {
  letter.danceState = null;
  letter.danceHome = null;
  letter.dancePose = null;
}

function resetSocialDance() {
  cancelMail();
  society = new LetterSociety();
  environment.yard?.reset();
  nextGreeting = elapsed + 3;
  spectatorStart = null;
  nextScene = 0;
  nextPlayPlace = 0;
  nextPlayVisit = elapsed + 13;
  nextMailAt = elapsed + 46;
  nextMailActivity = 'ball';
  danceDirector.khorovod = null;
  danceDirector.wordDance = null;
  danceDirector.wordDanceReadyAt.clear();
  danceDirector.khorovodReadyAt = elapsed + KHOROVOD_FIRST_DELAY;
  pendingWordDance = false;
  nextKhorovodCheck = 0;
  for (const letter of letters) clearLetterDance(letter);
}

function cancelWordDance() {
  spectatorStart = null;
  const activity = danceDirector.wordDance;
  danceDirector.wordDance = null;
  pendingWordDance = false;
  if (!activity) return;
  for (const entry of activity.entries) {
    const letter = letterById(entry.id);
    if (letter && letter.danceState === activity) clearLetterDance(letter);
  }
}

// Пауза — явное действие ребёнка: танцы завершаются, буквы встают в целевые
// позиции (слоты слова / прогулочные home), как в снапшоте. Продолжение не
// воспроизводит прерванный танец; слово стоит собранное, свободные гуляют.
function settleDancesForPause() {
  for (const letter of letters) {
    if (!letter.wordTransition?.target.yardPlace) continue;
    letter.wordTransition.duration = 0;
    updateWordTransitions([letter], elapsed);
  }
  pendingWordDance = false;
  const word = danceDirector.wordDance;
  if (word) {
    danceDirector.wordDance = null;
    danceDirector.wordDanceReadyAt.set(word.wordKey, elapsed + WORD_DANCE_COOLDOWN);
    for (const entry of word.entries) {
      const letter = letterById(entry.id);
      if (!letter || letter.danceState !== word) continue;
      letter.root.position.x = entry.slot.x;
      letter.root.position.z = entry.slot.z;
      letter.root.rotation.y = entry.slot.heading;
      letter.heading = entry.slot.heading;
      clearLetterDance(letter);
      letter.autonomous = false;
      letter.setMotion('idle', false, false);
    }
  }
  for (const khorovod of [danceDirector.khorovod, environment.yard?.courtGame]) {
    if (!khorovod) continue;
    finishGroup(khorovod);
    for (const entry of khorovod.entries) {
      const letter = letterById(entry.id);
      if (!letter || letter.danceState !== khorovod) continue;
      letter.root.position.x = entry.home.x;
      letter.root.position.z = entry.home.z;
      letter.root.rotation.y = entry.home.heading;
      letter.heading = entry.home.heading;
      clearLetterDance(letter);
      letter.khorovodReadyAt = elapsed + KHOROVOD_COOLDOWN;
      letter.autonomous = entry.home.autonomous;
      letter.setMotion(entry.home.motion, true, false);
    }
  }
}

// Прерывание танца одной буквы. returnHome=true — вернуть в слот слова/домой
// (касание танцора слова, поворот); false — буква продолжает жизнь с текущего
// места (перенос, смена занятия, касание участника хоровода). Остальные
// участники хоровода доходят круг; меньше двух — расходятся все.
function stopLetterDance(letter, returnHome) {
  const activity = letter.danceState;
  if (!activity) return;
  if (activity.kind === 'mail') {
    cancelMail(returnHome ? null : letter);
    return;
  }
  if (activity.kind === 'playground') {
    finishPlayVisit(letter, returnHome);
    return;
  }
  if (activity.kind === 'khorovod') {
    const entry = activity.entries.find((item) => item.id === letter.id);
    clearLetterDance(letter);
    letter.khorovodReadyAt = elapsed + KHOROVOD_COOLDOWN;
    const rest = removeKhorovodParticipant(activity, letter.id);
    if (rest) {
      // Объект активности тот же: остальные участники ссылаются на него.
      activity.entries = rest.entries;
    } else {
      finishGroup(activity);
      for (const item of activity.entries) {
        if (item.id === letter.id) continue;
        const other = letterById(item.id);
        if (other && other.danceState === activity) stopLetterDance(other, false);
      }
    }
    if (returnHome && entry) {
      letter.root.position.x = entry.home.x;
      letter.root.position.z = entry.home.z;
      letter.root.rotation.y = entry.home.heading;
      letter.heading = entry.home.heading;
      letter.autonomous = entry.home.autonomous;
      letter.setMotion(entry.home.motion, true, false);
    } else {
      letter.autonomous = true;
      letter.setMotion('graze', true, false);
    }
  } else {
    const entry = activity.entries.find((item) => item.id === letter.id);
    clearLetterDance(letter);
    const rest = removeWordDancer(activity, letter.id);
    if (rest) activity.entries = rest.entries;
    else danceDirector.wordDance = null;
    if (returnHome && entry) {
      letter.root.position.x = entry.slot.x;
      letter.root.position.z = entry.slot.z;
      letter.root.rotation.y = entry.slot.heading;
      letter.heading = entry.slot.heading;
      letter.autonomous = false;
      letter.setMotion('idle', false, false);
    }
  }
}

function finishGroup(activity) {
  if (environment.yard?.courtGame === activity) environment.yard.courtGame = null;
  if (danceDirector.khorovod === activity) {
    danceDirector.khorovod = null;
    danceDirector.khorovodReadyAt = elapsed + KHOROVOD_COOLDOWN;
  }
}

function startKhorovodActivity(group, homes) {
  const entries = group.ids.map((id) => {
    const letter = letterById(id);
    return {
      id,
      x: letter.root.position.x,
      z: letter.root.position.z,
      heading: letter.root.rotation.y,
      motion: letter.motion,
      personality: letter.personality.id,
      autonomous: letter.autonomous,
      scale: letter.root.scale.x,
    };
  });
  // Отводим место всей компании. Если каждый танцор упрётся в край
  // отдельно, несколько слотов спроецируются в одну точку на берегу.
  const margin = group.radius + (group.scene !== 'circle' && entries.length >= 4 ? 0.85 : 0);
  if (environment.yard && !group.court) {
    for (const pad of Object.values(environment.yard.layout.pads)) {
      const rx = pad.rx + margin + 0.12, rz = pad.rz + margin + 0.12;
      if (Math.hypot((group.center.x - pad.x) / rx, (group.center.z - pad.z) / rz) >= 1) continue;
      // Сдвигаем всю компанию к середине поля вместе с местом зрителя.
      if (Math.abs(pad.x) > Math.abs(pad.z)) group.center.x = pad.x - Math.sign(pad.x) * rx;
      else group.center.z = pad.z - Math.sign(pad.z) * rz;
    }
  }
  group.center.z = clamp(group.center.z, -FIELD_BOUNDS.z + margin, FIELD_BOUNDS.z - margin);
  let left = -FIELD_BOUNDS.x;
  let right = FIELD_BOUNDS.x;
  const side = letterById(entries[0].id).landSide;
  for (let z = group.center.z - margin; z <= group.center.z + margin + 0.1; z += 0.1) {
    if (currentArena.zones.sea) left = Math.max(left, seaX(z) + SEA_BANK + 0.05);
    if (currentArena.zones.river && side > 0) left = Math.max(left, riverX(z) + 0.93);
    if (currentArena.zones.river && side < 0) right = Math.min(right, riverX(z) - 0.93);
  }
  if (right - left < 2 * margin) return false;
  group.center.x = clamp(group.center.x, left + margin, right - margin);
  if (!group.court && environment.yard?.layout.padAt(group.center.x, group.center.z, margin)) return false;
  const activity = buildKhorovod(group, entries, elapsed);
  if (activity.clearance < 0.95) return false;
  if (group.court) {
    const blocked = activity.entries.some(entry => letters.some(other => !group.ids.includes(other.id)
      && (other.pinned || other.inWord || other.circleTarget || restingInYard(other))
      && groundDistance(entry.slot, other.root.position) < 1.3));
    if (blocked) return false;
    activity.gather = Math.max(activity.gather, ...activity.entries.map(e => groundDistance(e.from, e.slot) / 2.6));
    environment.yard.courtGame = activity;
  } else {
    danceDirector.khorovod = activity;
  }
  for (const entry of activity.entries) {
    if (homes) entry.home = homes.get(entry.id);
    joinGroup(letterById(entry.id), activity, entry);
  }
  return true;
}

function residentGlyph() {
  const { residentId } = environment.yard;
  return residentId === undefined ? homeGlyph(currentAlphabet) : letterById(residentId)?.char ?? '+';
}

function updateYard() {
  const yard = environment.yard;
  if (yard) {
    const rider = letters.find(l => l.danceState?.place === 'swing');
    yard.swingAngle = rider?.dancePose?.angle ?? 0;
    yard.update(elapsed, paused || REDUCE_MOTION, residentGlyph(), letterById(yard.residentId), letterById);
    drawMail(yard);
  }
}

function restingInYard(letter) {
  if (!environment.yard || letter.autonomous || letter.motion !== 'idle' || letter.danceState || letter.inWord) return null;
  const { x, z } = letter.root.position;
  const place = environment.yard.layout.fixtureAt(x, z);
  return place === 'house' || place === 'porch' || place === 'bench' ? place : null;
}

function freeForYard(letter) {
  return !letter.pinned && !letter.isDragged && !letter.inWord && !letter.wordTransition
    && !letter.circleTarget && !letter.danceState && (!currentArena.zones.river || letter.landSide > 0);
}

function stepToYardPlace(letter, spot, face) {
  const heading = Math.atan2(face.x - spot.x, face.z - spot.z);
  const still = paused || REDUCE_MOTION;
  startLetterTransition(letter, {
    ...spot, yardPlace: true, y: GROUND_Y + environment.yard.layout.floorHeight(spot.x, spot.z), heading, scale: letter.root.scale.x,
    motion: 'idle', autonomous: false, inWord: false,
  }, elapsed, 0, still);
  if (still) updateWordTransitions([letter], elapsed);
}

// Пока буква подходит, её место тоже занято: два быстрых переноса не сажают гостей друг на друга.
function vacantPlace(places, actor) {
  return places.find(spot => letters.every(other => other === actor
    || groundDistance(other.wordTransition?.target ?? other.root.position, spot) >= Math.max(1.20, letterCollisionRadius(actor) + letterCollisionRadius(other) + 0.24)));
}

function residentForKnock() {
  const yard = environment.yard;
  const { room } = yard.layout;
  if (yard.residentId !== undefined) return letterById(yard.residentId);
  const char = homeGlyph(currentAlphabet);
  let owner = letters.find(letter => letter.char === char);
  if (!owner && letters.length < MAX_SCENE_LETTERS) {
    owner = addLetter({ char, color: 0x6f9e94, ...room, heading: 0.45, motion: 'idle', autonomous: false });
  }
  if (owner) yard.residentId = owner.id;
  return owner;
}

function knockOnHouse(visitor, origin) {
  const yard = environment.yard;
  const { room, host, guest, fixtureAt } = yard.layout;
  const owner = residentForKnock();
  const wasOpen = yard.open;
  yard.open = true;
  if (visitor && visitor !== owner) {
    const spot = vacantPlace([guest, { x: host.x + 1.22, z: host.z + 0.57 },
      { x: guest.x - 0.5, z: guest.z + 1.08 }], visitor);
    if (spot) stepToYardPlace(visitor, spot, host);
    else {
      stepToYardPlace(visitor, origin, host);
      showToast('Крыльцо занято. Освободи место для гостя');
      return;
    }
  }
  if (!owner) {
    showToast('Домик свободен. Перенеси букву внутрь');
    return;
  }
  const target = owner.wordTransition?.target;
  const atDoor = !owner.inWord && !owner.danceState && !owner.circleTarget
    && (!target || target.yardPlace)
    && ['house', 'porch'].includes(fixtureAt((target ?? owner.root.position).x, (target ?? owner.root.position).z));
  if (!atDoor) {
    yard.guide(elapsed);
    showToast('«' + owner.char + '» ушла из дома. Иди по следам!');
    return;
  }
  yard.stopGuide();
  const canAnswer = freeForYard(owner) || target?.yardPlace && !owner.pinned && !owner.isDragged;
  if (!visitor && wasOpen) {
    if (canAnswer) stepToYardPlace(owner, room, host);
    yard.open = false;
    showToast('Дверь закрылась. Постучи ещё раз');
    return;
  }
  const welcome = vacantPlace([host, { x: host.x + 0.55, z: host.z + 0.38 }, room], owner);
  if (canAnswer && welcome) stepToYardPlace(owner, welcome, visitor ? guest : { x: host.x + 0.3, z: host.z + 1 });
  if (visitor && visitor !== owner) {
    society.meet(owner.id, visitor.id);
    owner.react('greet', visitor.root.position, elapsed, paused || REDUCE_MOTION);
    visitor.react('greet', owner.root.position, elapsed, paused || REDUCE_MOTION);
    syncSelectionUI();
    showToast('«' + owner.char + '» встречает «' + visitor.char + '» на крыльце');
  } else {
    sound('tap', { char: owner.char });
    showToast('Дома «' + owner.char + '». Приведи гостя на крыльцо');
  }
}

function settleResident(letter, origin) {
  const yard = environment.yard;
  const { room, host, guest, placeAt } = yard.layout;
  const old = letterById(yard.residentId);
  const oldTarget = old?.wordTransition?.target;
  const oldPlace = oldTarget?.yardPlace ? placeAt(oldTarget.x, oldTarget.z) : old && restingInYard(old);
  if (old && old !== letter && oldPlace === 'house') {
    const outside = vacantPlace([host, guest], old);
    if (!outside || old.pinned || (!freeForYard(old) && !oldTarget?.yardPlace)) {
      stepToYardPlace(letter, origin, host);
      showToast('В домике занято. Перенеси жильца на крыльцо');
      return;
    }
    stepToYardPlace(old, outside, guest);
  }
  yard.residentId = letter.id;
  yard.stopGuide();
  stepToYardPlace(letter, room, host);
  sound('tap', { char: letter.char });
  showToast('Теперь здесь живёт «' + letter.char + '»');
}

function beginCourtPair(players, homes) {
  const yard = environment.yard;
  const { court } = yard.layout;
  if (players.length !== 2 || !startKhorovodActivity({
    ids: players.map(letter => letter.id), center: { x: court.x, z: court.z },
    radius: COURT_MARK_OFFSET, laps: 1, scene: 'ball', court: true,
  }, homes)) return false;
  if (homes && (paused || REDUCE_MOTION)) {
    yard.courtGame.gather = 0;
    advanceKhorovod(yard.courtGame);
  }
  return true;
}

function startCourtGame(anchor, announce = true) {
  const yard = environment.yard;
  const { court } = yard.layout;
  if (yard.mail?.activity === 'ball') {
    if (announce) showToast('Эта игра ждёт двух друзей с открыткой');
    return false;
  }
  if (yard.courtGame) {
    if (anchor) offerBallToDroppedLetter(anchor, yard.courtGame);
    return true;
  }
  if (announce) yard.bounce(elapsed);
  if (paused || REDUCE_MOTION) {
    showToast(paused && !REDUCE_MOTION ? 'Мяч готов. Сними паузу для игры' : 'Мяч на площадке');
    return;
  }
  const nearby = letters.filter(letter => freeForYard(letter) && !restingInYard(letter)
    && (announce || letter.khorovodReadyAt <= elapsed)
    && groundDistance(letter.root.position, court) <= 7.2);
  nearby.sort((a, b) => groundDistance(a.root.position, court) - groundDistance(b.root.position, court));
  const players = (anchor ? [anchor, ...nearby.filter(letter => letter !== anchor)] : nearby).slice(0, 2);
  if (beginCourtPair(players)) {
    if (announce) showToast('«' + players[0].char + '» и «' + players[1].char + '» играют в мяч');
    return true;
  }
  if (announce) showToast('Приведи на площадку ещё одну букву');
  return false;
}

const playAction = { slide: 'катается с горки', swing: 'качается на качелях', sandbox: 'строит замок' };
const playFull = { slide: 'Горка занята', swing: 'Качели заняты', sandbox: 'В песочнице уже двое' };

function finishPlayVisit(letter, returnHome) {
  const { home } = letter.danceState;
  if (returnHome) {
    letter.root.position.set(home.x, GROUND_Y, home.z);
    letter.root.rotation.y = letter.heading = home.heading;
  } else {
    letter.root.position.y = GROUND_Y;
  }
  clearLetterDance(letter);
  letter.platformHeight = 0;
  letter.playReadyAt = elapsed + 18;
  letter.autonomous = home.autonomous;
  letter.setMotion(home.motion, true, false);
}

function posePlayVisitor(letter) {
  const visit = letter.danceState;
  const site = environment.yard.layout.playground[visit.place];
  const pose = playgroundPoseAt(visit, site, elapsed);
  if (pose.phase === 'done') {
    finishPlayVisit(letter, true);
    return;
  }
  letter.dancePose = pose;
  letter.root.position.set(pose.x, GROUND_Y + pose.lift, pose.z);
  letter.root.rotation.y = letter.heading = pose.heading;
  letter.platformHeight = pose.lift;
}

function startPlayVisit(place, anchor, origin, automatic = false) {
  const yard = environment.yard;
  if (place === 'sandbox' && yard.mail?.activity === 'sandbox') {
    if (!automatic) showToast('Песочница ждёт двух друзей с открыткой');
    return false;
  }
  const site = yard.layout.playground[place];
  const visitors = letters.filter(l => l.danceState?.place === place);
  const slots = Array.from({ length: PLAY_SPACE[place].slots }, (_, i) => i)
    .filter(i => !visitors.some(l => l.danceState.slot === i));
  if (!slots.length) {
    if (!automatic) showToast(playFull[place] + '. Подожди, пока освободится место');
    return false;
  }
  let letter = anchor;
  if (!letter) {
    const nearby = letters.filter(l => freeForYard(l) && !restingInYard(l)
      && (!automatic || l.autonomous && !selection.has(l) && (l.playReadyAt ?? 0) <= elapsed));
    nearby.sort((a, b) => groundDistance(a.root.position, site) - groundDistance(b.root.position, site));
    letter = nearby[0];
  }
  if (!letter || !freeForYard(letter)) {
    if (!automatic) showToast('Перенеси сюда свободную букву');
    return false;
  }
  slots.sort((a, b) => groundDistance(letter.root.position, playEntry(place, site, a))
    - groundDistance(letter.root.position, playEntry(place, site, b)));
  const slot = slots.find(i => vacantPlace([playEntry(place, site, i)], letter));
  if (slot === undefined) {
    if (!automatic) showToast('Здесь уже стоит буква. Освободи место для игры');
    return false;
  }
  seatPlayVisitor(place, letter, origin, slot, !visitors.length);
  if (!automatic) {
    showToast('«' + letter.char + '» ' + playAction[place]);
    sound(place === 'slide' ? 'slide' : 'tap');
  }
  return true;
}

function seatPlayVisitor(place, letter, origin, slot, first) {
  const yard = environment.yard;
  const site = yard.layout.playground[place];
  const from = { x: letter.root.position.x, z: letter.root.position.z };
  const home = { x: origin?.x ?? from.x, z: origin?.z ?? from.z, heading: origin?.heading ?? letter.root.rotation.y,
    scale: letter.root.scale.x, motion: origin?.motion ?? letter.motion, autonomous: origin?.autonomous ?? letter.autonomous, inWord: false };
  const entry = playEntry(place, site, slot);
  const still = paused || REDUCE_MOTION;
  const approach = still ? 0 : Math.max(0.45, groundDistance(from, entry) / 3.15);
  // На паузе и при reduced motion касание сразу показывает букву за занятием.
  const start = still ? elapsed - (place === 'slide' ? 2.25 : 0) : elapsed;
  letter.danceState = { kind: 'playground', place, slot, from, home, start, approach };
  letter.danceHome = home;
  letter.iceSlide = null;
  letter.autonomous = false;
  letter.setMotion('idle', false, false);
  if (place === 'sandbox' && first) yard.sandBuilt = still ? 0.52 : 0;
  posePlayVisitor(letter);
  if (still) updateSandboxCompany(0);
}

function updateSandboxCompany(dt) {
  const workers = letters.filter(l => l.danceState?.place === 'sandbox' && l.dancePose?.phase === 'play');
  const yard = environment.yard;
  yard.sandBuilt = Math.min(1, yard.sandBuilt + workers.length * dt / 7);
  if (workers.length !== 2) return;
  const [a, b] = workers;
  if (a.danceState.partner === b.id && b.danceState.partner === a.id) return;
  a.danceState.partner = b.id;
  b.danceState.partner = a.id;
  society.meet(a.id, b.id);
  if (primary) syncSelectionUI();
  scheduleSave();
}

function playgroundStep() {
  if (!currentWord && elapsed >= nextPlayVisit) {
    nextPlayVisit = elapsed + 9;
    const place = PLAY_PLACES[nextPlayPlace];
    nextPlayPlace = (nextPlayPlace + 1) % PLAY_PLACES.length;
    if (startPlayVisit(place, null, null, true) && place === 'sandbox') startPlayVisit(place, null, null, true);
  }
  for (const letter of letters) {
    if (letter.danceState?.kind === 'playground') posePlayVisitor(letter);
  }
  updateSandboxCompany(STEP);
}

function roomForMailGame(activity, pair) {
  const yard = environment.yard;
  const { court, playground } = yard.layout;
  if (activity === 'ball' && yard.courtGame) return false;
  if (activity === 'sandbox' && letters.some(l => l.danceState?.place === 'sandbox')) return false;
  const places = activity === 'ball' ? [-1, 1].map(side => ({ x: court.x + side * COURT_MARK_OFFSET, z: court.z }))
    : [playEntry('sandbox', playground.sandbox, 0), playEntry('sandbox', playground.sandbox, 1)];
  return places.every(p => letters.every(l => pair.includes(l) || !(l.pinned || l.inWord || l.isDragged
    || l.wordTransition || l.circleTarget || restingInYard(l) || l.danceState)
    || groundDistance(p, l.wordTransition?.target ?? l.root.position) >= 1.32));
}

function inviteByMail(activity, announce, requestedSender = null) {
  const yard = environment.yard;
  if (yard.mail) return false;
  const { mailbox, host, placeAt } = yard.layout;
  const candidates = letters.filter(l => freeForYard(l) && (announce || !selection.has(l))
    && (!restingInYard(l) || l.id === requestedSender || l.id === yard.residentId && restingInYard(l) !== 'bench'));
  const ids = !currentWord && mailPair(candidates.map(l => ({ id: l.id, x: l.root.position.x, z: l.root.position.z,
    atHome: Boolean(restingInYard(l)) })), requestedSender ?? yard.residentId, mailbox, (a, b) => society.familiarity(a, b));
  if (!ids || requestedSender !== null && ids[0] !== requestedSender) {
    if (announce) showToast('Для открытки нужны две свободные буквы');
    return false;
  }
  const pair = ids.map(letterById);
  const [sender, recipient] = pair;
  if (!roomForMailGame(activity, pair)) {
    if (announce) showToast(activity === 'ball' ? 'Площадка занята. Выбери открытку с ведёрком' : 'Песочница занята. Выбери открытку с мячом');
    return false;
  }
  const post = vacantPlace([{ x: mailbox.x - 0.55, z: mailbox.z + 0.98 }, host,
    { x: mailbox.x + 0.65, z: mailbox.z + 1.05 }], sender);
  const meeting = post && meetingPlaces(recipient.root.position, post).find(p => {
    if (Math.abs(p.x) > FIELD_BOUNDS.x || Math.abs(p.z) > FIELD_BOUNDS.z || placeAt(p.x, p.z, 0.12)) return false;
    if (currentArena.zones.river && p.x < riverX(p.z) + 0.93 || currentArena.zones.sea && p.x < seaX(p.z) + SEA_BANK) return false;
    return letters.every(l => pair.includes(l) || groundDistance(l.wordTransition?.target ?? l.root.position, p) >= 1.12);
  });
  if (!meeting) {
    if (announce) showToast('Около друзей тесно. Освободи немного места');
    return false;
  }
  const mail = createMail(activity, sender, recipient, post, meeting, paused || REDUCE_MOTION);
  yard.mail = mail;
  if (restingInYard(sender) === 'house') yard.open = true;
  for (const l of pair) {
    l.danceHome = captureLetter(l);
    l.danceState = mail;
    l.iceSlide = null;
    l.autonomous = false;
    l.setMotion('idle', false, false);
  }
  poseMailSender(mail, sender, recipient);
  if (announce) showToast('Открытка для «' + mail.glyph + '». Коснись её, чтобы отнести', 2600);
  scheduleRender();
  return true;
}

// Снимок каждой буквы хранит место до приглашения. Оно же станет местом
// возврата после матча или песочницы. При ручном переносе буква остаётся в руке.
function cancelMail(keepHere) {
  const yard = environment?.yard, mail = yard?.mail;
  if (!mail) return;
  yard.mail = null;
  for (const id of [mail.senderId, mail.recipientId]) {
    const l = letterById(id);
    if (!l || l.danceState !== mail) continue;
    const home = l.danceHome;
    if (keepHere !== true && keepHere !== l) {
      l.root.position.set(home.x, GROUND_Y, home.z);
      l.root.rotation.y = l.heading = home.heading;
    }
    clearLetterDance(l);
    l.autonomous = home.autonomous;
    l.setMotion(home.motion, true, false);
  }
  nextMailAt = elapsed + 36;
  mailUI.update(null);
}

function poseMailSender(mail, sender, recipient) {
  const pose = mailPose(mail);
  const face = pose.phase === 'writing' ? environment.yard.layout.mailbox : recipient.root.position;
  sender.root.position.x = pose.x;
  sender.root.position.z = pose.z;
  sender.constrainToLand();
  sender.heading = sender.root.rotation.y = pose.walking ? pose.heading : Math.atan2(face.x - pose.x, face.z - pose.z);
  sender.dancePose = {
    legSwing: pose.walking && !mail.held ? Math.sin(mail.age * 11) * 0.42 : 0,
    tiltX: pose.phase === 'writing' ? 0.11 + Math.sin((mail.age - mail.toBox) * 4) * 0.035 : 0,
  };
  recipient.root.rotation.y = Math.atan2(pose.x - recipient.root.position.x, pose.z - recipient.root.position.z);
  return pose.phase;
}

function startInvitedGame(mail, sender, recipient) {
  const pair = [sender, recipient];
  if (!roomForMailGame(mail.activity, pair)) {
    cancelMail();
    showToast('Место занято. Друзья вернулись домой');
    return;
  }
  const homes = new Map(pair.map(l => [l.id, l.danceHome]));
  cancelMail(true);
  if (mail.activity === 'ball') {
    if (!beginCourtPair(pair, homes)) {
      for (const l of pair) {
        const home = homes.get(l.id);
        l.root.position.set(home.x, GROUND_Y, home.z);
        l.root.rotation.y = l.heading = home.heading;
        l.setMotion(home.motion, true, false);
      }
      showToast('Друзьям тесно на подходе к мячу');
      return;
    }
  } else {
    pair.sort((a, b) => a.root.position.x - b.root.position.x);
    pair.forEach((l, slot) => seatPlayVisitor('sandbox', l, homes.get(l.id), slot, slot === 0));
  }
  showToast('«' + sender.char + '» и «' + recipient.char + '» ' + (mail.activity === 'ball' ? 'играют в мяч' : 'строят общий замок'));
  scheduleSave();
  scheduleRender();
}

function takeMail() {
  const mail = environment.yard.mail;
  if (!mail || mail.delivered) return;
  mail.held = true;
  drawMail(environment.yard);
  showToast('Вручи открытку букве «' + mail.glyph + '» в колечке', 2600);
  scheduleRender();
}
function returnMail() {
  const mail = environment.yard.mail;
  if (!mail || !mail.held) return;
  mail.held = false;
  drawMail(environment.yard);
  showToast('Открытка у отправителя');
  scheduleRender();
}
function deliverMail(id) {
  const mail = environment.yard.mail;
  if (!mail || mail.delivered) return;
  if (id !== mail.recipientId) {
    showToast('Эта открытка для «' + mail.glyph + '». Поищи букву в колечке');
    scheduleRender();
    return;
  }
  const sender = letterById(mail.senderId), recipient = letterById(id);
  const still = paused || REDUCE_MOTION;
  handOverMail(mail, sender.root.position, still);
  society.meet(sender.id, recipient.id);
  recipient.react('greet', sender.root.position, elapsed, still);
  if (primary) syncSelectionUI();
  showToast('«' + recipient.char + '» принимает приглашение');
  scheduleSave();
  if (poseMailSender(mail, sender, recipient) === 'together') startInvitedGame(mail, sender, recipient);
  scheduleRender();
}

function mailStep() {
  const yard = environment.yard;
  if (!yard.mail) {
    if (elapsed < nextMailAt || currentWord || startDialog.open || mailUI.choosing) return;
    const other = nextMailActivity === 'ball' ? 'sandbox' : 'ball';
    if (inviteByMail(nextMailActivity, false) || inviteByMail(other, false)) {
      nextMailActivity = yard.mail.activity === 'ball' ? 'sandbox' : 'ball';
    } else nextMailAt = elapsed + 4;
    return;
  }
  const mail = yard.mail, sender = letterById(mail.senderId), recipient = letterById(mail.recipientId);
  if (sender?.danceState !== mail || recipient?.danceState !== mail) { cancelMail(); return; }
  if (!mail.held) mail.age += STEP;
  const phase = poseMailSender(mail, sender, recipient);
  if (phase === 'arrived' && !mail.held) deliverMail(recipient.id);
  if (phase === 'together') startInvitedGame(mail, sender, recipient);
}

const mailProjection = new THREE.Vector3();
function mailScreenPoint(p, y) {
  const v = mailProjection.set(p.x, y, p.z).project(camera);
  return { x: (v.x + 1) * renderer.domElement.clientWidth / 2, y: (1 - v.y) * renderer.domElement.clientHeight / 2 };
}
function drawMail(yard) {
  const mail = yard.mail;
  if (!mail || mail.delivered) { mailUI.update(null); return; }
  const sender = letterById(mail.senderId), recipient = letterById(mail.recipientId);
  if (sender?.danceState !== mail || recipient?.danceState !== mail) { cancelMail(); return; }
  const atBox = mail.age <= mail.toBox + 3.5;
  const card = mailScreenPoint(atBox ? yard.layout.mailbox : sender.root.position,
    atBox ? GROUND_Y + 1.86 : sender.root.position.y + sender.height * sender.root.scale.x + 0.65);
  card.y -= 21;
  mailUI.update(mail, card, mailScreenPoint(recipient.root.position, recipient.root.position.y + 0.55));
}

function seatSpectator(letter, origin) {
  const { bench, court } = environment.yard.layout;
  if (vacantPlace([bench], letter)) {
    if (!origin) pushUndo();
    stepToYardPlace(letter, bench, court);
    showToast('«' + letter.char + '» смотрит игру');
    scheduleSave();
  } else if (origin) {
    const inward = Math.sign(court.x - bench.x);
    const beside = vacantPlace([{ x: bench.x + inward * 0.35, z: bench.z + 1.32 },
      { x: bench.x + inward * 0.90, z: bench.z + 2 }], letter);
    stepToYardPlace(letter, beside ?? origin, court);
    showToast('Скамейка занята. Можно поболеть рядом');
  } else showToast('На скамейке уже сидит зритель');
}

function tapYard(place) {
  if (place === 'mailbox') {
    const mail = environment.yard.mail;
    if (!mail) mailUI.open();
    else if (!mail.delivered) mail.held ? returnMail() : takeMail();
  } else if (PLAY_PLACES.includes(place)) {
    const invited = selection.size === 1 && freeForYard(primary) ? primary : null;
    startPlayVisit(place, invited);
  } else if (place === 'house' || place === 'porch') {
    pushUndo();
    knockOnHouse();
    scheduleSave();
  } else if (place === 'court') {
    startCourtGame(selection.size === 1 && primary && freeForYard(primary) && restingInYard(primary) !== 'bench' ? primary : null);
  } else if (place === 'bench') {
    const { bench } = environment.yard.layout;
    const spectator = selection.size === 1 && freeForYard(primary) ? primary
      : letters.filter(l => freeForYard(l) && !restingInYard(l))
        .sort((a, b) => groundDistance(a.root.position, bench) - groundDistance(b.root.position, bench))[0];
    if (spectator) seatSpectator(spectator);
    else showToast('Перенеси свободную букву на скамейку');
  }
  scheduleRender();
}

function handleYardDrop(record) {
  if (!environment.yard || !freeForYard(record.letter)) return false;
  const letter = record.letter;
  const origin = record.anchors[0];
  const { x, z } = letter.root.position;
  setRayFromEvent({ clientX: record.x, clientY: record.y });
  const { court, placeAt } = environment.yard.layout;
  const place = placeAt(x, z) ?? environment.yard.hit(raycaster)?.place;
  if (place === 'mailbox' || PLAY_PLACES.includes(place)) {
    const home = record.playHome ?? origin;
    if (place !== 'mailbox' && startPlayVisit(place, letter, home)) return true;
    letter.root.position.set(home.x, GROUND_Y + environment.yard.layout.floorHeight(home.x, home.z), home.z);
    if (letter.motion === 'walk') letter.resetWalkOrigin();
    if (place === 'mailbox') {
      if (environment.yard.mail) showToast('Открытка уже в пути');
      else mailUI.open(letter.id);
    }
  } else if (place === 'house' && environment.yard.open) settleResident(letter, origin);
  else if (place === 'porch' || place === 'house') knockOnHouse(letter, origin);
  else if (place === 'court') {
    const game = environment.yard.courtGame;
    if (environment.yard.mail?.activity === 'ball') {
      stepToYardPlace(letter, origin, court);
      showToast('На площадку уже идут двое с открыткой');
    } else if (game?.entries.some(entry => groundDistance(entry.slot, letter.root.position) < 1.45)) {
      const edges = [court.z + court.radius, court.z - court.radius]
        .filter(z => Math.abs(z) <= FIELD_BOUNDS.z).map(z => ({ x: court.x, z }));
      const edge = vacantPlace(edges, letter);
      stepToYardPlace(letter, edge ?? origin, court);
      showToast('На отметке уже игрок. Здесь видно, кому полетит мяч');
    } else startCourtGame(letter);
  } else if (place === 'bench') {
    seatSpectator(letter, origin);
  } else return false;
  return true;
}

function joinGroup(letter, activity, entry) {
  letter.danceState = activity;
  letter.danceHome = { ...entry.home, inWord: false, circle: false };
  letter.autonomous = false;
  letter.setMotion('idle', false, false);
}

function startWordDanceActivity() {
  const members = [...wordMembers].filter((letter) => letters.includes(letter));
  if (!members.length) return;
  const activity = buildWordDance(currentWord, members.map((letter) => ({
    id: letter.id,
    pinned: letter.pinned,
    x: letter.root.position.x,
    z: letter.root.position.z,
    heading: letter.root.rotation.y,
    scale: letter.root.scale.x,
  })), elapsed);
  if (!activity || !canStartWordDance(danceDirector, currentWord, elapsed)) return;
  danceDirector.wordDance = activity;
  for (const entry of activity.entries) {
    const letter = letterById(entry.id);
    letter.danceState = activity;
    letter.danceHome = {
      x: entry.slot.x,
      z: entry.slot.z,
      heading: entry.slot.heading,
      scale: entry.slot.scale,
      motion: 'idle',
      autonomous: false,
      inWord: true,
      circle: false,
    };
    letter.autonomous = false;
    letter.setMotion('idle', false, false);
  }
}

function advanceKhorovod(activity) {
  // Самолечение: буква, покинувшая танец (перенос/закрепление/правка/восстановление),
  // выпадает из расписания; остальные доходят круг или расходятся.
  activity.entries = activity.entries.filter((entry) => {
    const letter = letterById(entry.id);
    return letter && letter.danceState === activity && !letter.isDragged
      && !letter.pinned && !letter.inWord && !letter.wordTransition;
  });
  if (activity.entries.length < 2) {
    finishGroup(activity);
    for (const entry of activity.entries) {
      const letter = letterById(entry.id);
      if (letter) stopLetterDance(letter, false);
    }
    return;
  }
  const age = elapsed - activity.startTime - activity.gather;
  if (age >= 0 && !activity.met) {
    activity.met = true;
    society.sharedActivity(activity.entries.map(entry => entry.id), elapsed);
    if (primary) syncSelectionUI();
    scheduleSave();
  }
  const pass = activity.scene === 'ball' && age >= 0 && age < activity.circle
    ? advanceBall(activity, elapsed, id => letterById(id)?.root.position, (a, b) => society.familiarity(a, b), (a, b) => {
      society.meet(a, b);
      if (environment.yard?.courtGame === activity) {
        const watcher = letters.find(letter => restingInYard(letter) === 'bench');
        watcher?.react('greet', letterById(b)?.root.position, elapsed);
      }
      if (primary) syncSelectionUI();
      scheduleSave();
    })
    : null;
  let allDone = true;
  for (const entry of activity.entries) {
    const letter = letterById(entry.id);
    const pose = khorovodPoseAt(activity, entry, elapsed, pass);
    letter.root.position.x = pose.x;
    letter.root.position.z = pose.z;
    const delta = pose.heading - letter.root.rotation.y;
    const turn = Math.atan2(Math.sin(delta), Math.cos(delta));
    letter.heading = pass ? letter.root.rotation.y + clamp(turn, -5 * STEP, 5 * STEP) : pose.heading;
    letter.root.rotation.y = letter.heading;
    letter.dancePose = pose;
    letter.constrainToLand();
    if (!pose.done) allDone = false;
  }
  if (allDone) {
    finishGroup(activity);
    for (const entry of activity.entries) {
      const letter = letterById(entry.id);
      if (!letter || letter.danceState !== activity) continue;
      letter.root.position.x = entry.home.x;
      letter.root.position.z = entry.home.z;
      letter.root.rotation.y = entry.home.heading;
      letter.heading = entry.home.heading;
      clearLetterDance(letter);
      letter.khorovodReadyAt = elapsed + KHOROVOD_COOLDOWN;
      letter.autonomous = entry.home.autonomous;
      letter.setMotion(entry.home.motion, true, false);
    }
  }
}

function advanceWordDance() {
  const activity = danceDirector.wordDance;
  activity.entries = activity.entries.filter((entry) => {
    const letter = letterById(entry.id);
    return letter && letter.danceState === activity && !letter.isDragged
      && !letter.wordTransition && letter.inWord;
  });
  if (!activity.entries.length) {
    danceDirector.wordDance = null;
    return;
  }
  let allDone = true;
  for (const entry of activity.entries) {
    const letter = letterById(entry.id);
    const pose = wordDancePoseAt(activity, entry, elapsed);
    letter.root.position.x = pose.x;
    letter.root.position.z = pose.z;
    letter.root.rotation.y = pose.heading;
    letter.heading = pose.heading;
    letter.dancePose = pose;
    if (!pose.done) allDone = false;
  }
  if (allDone) {
    danceDirector.wordDance = null;
    danceDirector.wordDanceReadyAt.set(activity.wordKey, elapsed + WORD_DANCE_COOLDOWN);
    for (const entry of activity.entries) {
      const letter = letterById(entry.id);
      if (!letter || letter.danceState !== activity) continue;
      letter.root.position.x = entry.slot.x;
      letter.root.position.z = entry.slot.z;
      letter.root.rotation.y = entry.slot.heading;
      letter.heading = entry.slot.heading;
      clearLetterDance(letter);
      letter.autonomous = false;
      letter.setMotion('idle', false, false);
    }
  }
}

function socialDanceStep() {
  if (REDUCE_MOTION) return;
  // Танец слова — один раз после завершённой сборки, не после восстановления.
  if (pendingWordDance && currentWord && !letters.some((letter) => letter.wordTransition)) {
    pendingWordDance = false;
    spectatorStart = elapsed;
    environment.yard?.word(currentWord, elapsed);
    startWordDanceActivity();
  }
  const groupDue = canStartKhorovod(danceDirector, elapsed) && elapsed >= nextKhorovodCheck;
  if (groupDue || elapsed >= nextGreeting) {
    const snapshots = letters.map((letter) => ({
      id: letter.id,
      x: letter.root.position.x,
      z: letter.root.position.z,
      pinned: letter.pinned,
      inWord: letter.inWord,
      dragged: letter.isDragged,
      busy: Boolean(letter.wordTransition || letter.circleTarget || restingInYard(letter)),
      dancing: Boolean(letter.danceState),
      personality: letter.personality.id,
      canGreet: !letter.reactionState && !letter.pokeState && elapsed >= letter.reactionReadyAt,
      bank: currentArena.zones.river ? letter.landSide : 0,
      readyAt: letter.khorovodReadyAt,
    }));
    if (elapsed >= nextGreeting) {
      nextGreeting = elapsed + 2.5;
      const free = snapshots.filter(s => isFreeSnapshot(s) && s.canGreet);
      const pairs = society.greetings(free, elapsed);
      for (const [a, b] of pairs) {
        const first = letterById(a);
        const second = letterById(b);
        first.react('greet', second.root.position, elapsed);
        second.react('greet', first.root.position, elapsed);
      }
      if (pairs.length) {
        if (primary) syncSelectionUI();
        scheduleSave();
      }
    }
    if (groupDue) {
      nextKhorovodCheck = elapsed + 0.5;
      const sceneName = socialScenes[nextScene];
      const useCourt = sceneName === 'ball' && environment.yard && !currentWord
        && (environment.yard.courtGame || society.lastGroup.size > 0 && startCourtGame(null, false));
      if (useCourt) {
        nextScene = (nextScene + 1) % socialScenes.length;
        danceDirector.khorovodReadyAt = elapsed + KHOROVOD_COOLDOWN;
      } else {
        const group = selectKhorovodGroup(snapshots, elapsed, {
          max: sceneName === 'circle' ? undefined : 4, society,
        });
        if (group) {
          group.scene = sceneName;
          if (startKhorovodActivity(group)) nextScene = (nextScene + 1) % socialScenes.length;
        }
      }
    }
  }
  if (danceDirector.khorovod) advanceKhorovod(danceDirector.khorovod);
  if (environment.yard?.courtGame) advanceKhorovod(environment.yard.courtGame);
  if (danceDirector.wordDance) advanceWordDance();
  playgroundStep();
  mailStep();
}

function clearCustomWordError() {
  customWordError.textContent = '';
  customWordInput.setAttribute('aria-invalid', 'false');
}

function renderPresetWords() {
  const container = document.querySelector('#preset-words');
  container.replaceChildren();
  getAlphabet(currentAlphabet).presets.forEach((word) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.word = word;
    button.textContent = word;
    button.addEventListener('click', () => {
      formWord(word);
      wordDialog.close();
    });
    container.appendChild(button);
  });
  customWordInput.placeholder = getAlphabet(currentAlphabet).placeholder;
}

function renderAlphabetMenu() {
  document.querySelectorAll('[data-alphabet]').forEach((button) => {
    const active = button.dataset.alphabet === currentAlphabet;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  });
}

function renderStartAlphabet() {
  const choice = coverAlphabet ?? currentAlphabet;
  document.querySelectorAll('[data-start-alphabet]').forEach((button) => {
    const active = button.dataset.startAlphabet === choice;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  });
  const resume = returningToCover && choice === currentAlphabet;
  startPlay.querySelector('span').textContent = resume ? 'Продолжить' : 'Играть';
  startPlay.setAttribute('aria-label', resume ? 'Продолжить игру' : 'Начать игру');
  document.querySelector('#cover-change-note').hidden = !returningToCover || choice === currentAlphabet;
}

function openCover(returning) {
  returningToCover = returning;
  coverAlphabet = currentAlphabet;
  renderStartAlphabet();
  startDialog.showModal();
  stopRender();
  startDialog.scrollTop = 0;
  startPlay.focus({ preventScroll: true });
}

// --- Полка предметов: компактный выбор, не перекрывает луг постоянно ---
// Группы и варианты берутся из текущей арены: луг — базовый каталог T5,
// лес — тематический набор. Масштаб и стиль единые.
const hex = (color) => `#${color.toString(16).padStart(6, '0')}`;

function renderShelfGroups() {
  shelfGroups.replaceChildren();
  for (const group of currentArena.groups) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.objectGroup = group.id;
    button.title = group.name;
    button.setAttribute('aria-label', group.name);
    button.classList.toggle('active', group.id === activeObjectGroup);
    button.setAttribute('aria-pressed', String(group.id === activeObjectGroup));
    const picture = document.createElement('span');
    picture.className = 'group-picture';
    picture.innerHTML = groupPictogram(group.id);
    const label = document.createElement('span');
    label.textContent = group.name;
    button.append(picture, label);
    button.addEventListener('click', () => {
      activeObjectGroup = group.id;
      renderShelfGroups();
      renderShelfVariants();
    });
    shelfGroups.appendChild(button);
  }
}

function renderShelfVariants() {
  shelfVariants.replaceChildren();
  const group = currentArena.groups.find((item) => item.id === activeObjectGroup) || currentArena.groups[0];
  for (const variantId of group.variants) {
    const entry = resolveObject(variantId);
    if (!entry) continue;
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.objectVariant = entry.id;
    button.classList.toggle('active', entry.id === armedVariant);
    button.setAttribute('aria-pressed', String(entry.id === armedVariant));
    button.title = entry.variant;
    button.setAttribute('aria-label', entry.variant);
    // Ребёнок выбирает картинкой; название и цветная точка — мелкие подсказки
    // для взрослого (цвет точки совпадает с цветом группы).
    const picture = document.createElement('span');
    picture.className = 'variant-picture';
    picture.innerHTML = objectPictogram(entry.id);
    const label = document.createElement('span');
    label.className = 'variant-name';
    label.textContent = entry.variant;
    const dot = document.createElement('i');
    dot.className = 'variant-dot';
    dot.style.background = hex(group.dot);
    button.append(picture, label, dot);
    button.addEventListener('click', () => {
      armedVariant = entry.id;
      renderShelfVariants();
      updateShelfHint();
      scheduleRender();
    });
    shelfVariants.appendChild(button);
  }
}

function updateShelfHint() {
  shelfHint.textContent = armedVariant
    ? `Коснись свободного места, чтобы поставить: ${resolveObject(armedVariant).variant}. Escape — готово.`
    : 'Выбери предмет, затем коснись свободного места.';
}

function setShelfOpen(open) {
  objectShelf.hidden = !open;
  pickerOpenButton.setAttribute('aria-expanded', String(open));
  pickerOpenButton.setAttribute('aria-pressed', String(open));
  if (open) {
    setAlphabetShelfOpen(false);
    setSkinShelfOpen(false);
    clearSelection();
    renderShelfGroups();
    renderShelfVariants();
  } else {
    armedVariant = null;
  }
  updateShelfHint();
  scheduleRender();
}

// --- Полка алфавита (A11): непосредственный доступ к любой букве ---
// Компактная панель скрыта по умолчанию и не перекрывает луг постоянно.
// Касание буквы ставит её на сцену тем же путём, что копирование: общий лимит
// MAX_SCENE_LETTERS, отмена и сохранение.
function renderAlphabetShelf() {
  alphabetLetters.replaceChildren();
  for (const char of getAlphabet(currentAlphabet).letters) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.addLetter = char;
    button.textContent = char;
    button.title = `Добавить букву «${char}»`;
    button.setAttribute('aria-label', `Добавить букву «${char}»`);
    button.addEventListener('click', () => addLetterFromShelf(char));
    alphabetLetters.appendChild(button);
  }
}

function setAlphabetShelfOpen(open) {
  alphabetShelf.hidden = !open;
  alphabetOpenButton.setAttribute('aria-expanded', String(open));
  alphabetOpenButton.setAttribute('aria-pressed', String(open));
  if (open) {
    setShelfOpen(false);
    setSkinShelfOpen(false);
    clearSelection();
    renderAlphabetShelf();
  }
  scheduleRender();
}

// --- Полка обликов (C3): авто по арене + выбираемый облик сцены ---
// Облик применяется ко ВСЕМ буквам сцены (не к выбранным): полка открывается
// без выбора, а переодевание — свойство сцены, как её арена. Override хранится
// в сохранении каждой арены отдельно; «Авто» возвращает облик локации.
const effectiveSkin = () => sceneSkin ?? currentArena.defaultSkin;

function applySceneSkin() {
  const skin = effectiveSkin();
  for (const letter of letters) letter.setSkin(skin);
  scheduleRender();
}

function setSceneSkin(choice) {
  const next = choice === null ? null : resolveSkin(choice).id;
  if (next === sceneSkin) return;
  pushUndo();
  sceneSkin = next;
  applySceneSkin();
  renderSkinShelf();
  scheduleSave();
  showToast(next === null
    ? `Авто-облик локации: ${resolveSkin(currentArena.defaultSkin).name.toLowerCase()}`
    : `Облик букв: ${resolveSkin(next).name.toLowerCase()}`);
}

// Превью облика — цвет первой буквы алфавита, обработанный тем же смешением,
// что и материалы букв: точка на полке совпадает с видом переодевания.
const SKIN_PREVIEW_BASE = 0xe98978;

function renderSkinShelf() {
  skinOptions.replaceChildren();
  const autoSkin = resolveSkin(currentArena.defaultSkin);
  const options = [
    { id: 'auto', name: 'Авто', skin: autoSkin },
    ...SKINS.map((skin) => ({ id: skin.id, name: skin.name, skin })),
  ];
  for (const option of options) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.skin = option.id;
    const active = option.id === 'auto' ? sceneSkin === null : sceneSkin === option.id;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
    button.title = option.id === 'auto' ? `Облик локации: ${autoSkin.name}` : `Облик: ${option.name}`;
    button.setAttribute('aria-label', button.title);
    const preview = document.createElement('i');
    preview.className = 'skin-preview';
    preview.style.backgroundColor = hex(skinFrontColor(option.skin.id, SKIN_PREVIEW_BASE));
    if (option.skin.id === 'spotted') preview.classList.add('spotted');
    const mark = document.createElement('span');
    mark.className = 'skin-preview-letter';
    mark.textContent = getAlphabet(currentAlphabet).letters[0];
    preview.appendChild(mark);
    const label = document.createElement('span');
    label.className = 'skin-name';
    label.textContent = option.name;
    button.append(preview, label);
    button.addEventListener('click', () => setSceneSkin(option.id === 'auto' ? null : option.id));
    skinOptions.appendChild(button);
  }
  skinHint.textContent = `Выбери облик — все буквы сцены переоденутся. «Авто» — облик локации (${autoSkin.name.toLowerCase()}).`;
}

function setSkinShelfOpen(open) {
  skinShelf.hidden = !open;
  skinOpenButton.setAttribute('aria-expanded', String(open));
  skinOpenButton.setAttribute('aria-pressed', String(open));
  if (open) {
    setShelfOpen(false);
    setAlphabetShelfOpen(false);
    clearSelection();
    renderSkinShelf();
  }
  scheduleRender();
}

// Свободное место для новой буквы: кольцо кандидатов вокруг центра, первое
// достаточно далёкое от жителей и предметов, чтобы постановка была заметной.
function letterSpawnSpot() {
  const snapshots = objectSnapshots();
  let fallback = null;
  for (let i = 0; i < 30; i += 1) {
    const target = scatterTarget(letters.length * 3 + i);
    const spot = {
      x: clamp(target.x, -FIELD_BOUNDS.x + 0.8, FIELD_BOUNDS.x - 0.8),
      z: clamp(target.z, -FIELD_BOUNDS.z + 0.8, FIELD_BOUNDS.z - 0.8),
      heading: target.heading,
    };
    fallback = spot;
    const clearOfLetters = letters.every((letter) => Math.hypot(letter.root.position.x - spot.x, letter.root.position.z - spot.z) > 1.15);
    const clearOfObjects = snapshots.every((object) => Math.hypot(object.x - spot.x, object.z - spot.z) > 0.9);
    if (clearOfLetters && clearOfObjects && !(environment.yard && environment.yard.layout.placeAt(spot.x, spot.z))) return spot;
  }
  return fallback;
}

function addLetterFromShelf(char) {
  if (letters.length >= MAX_SCENE_LETTERS) {
    showToast(`Луг полон: не больше ${MAX_SCENE_LETTERS} букв`);
    return;
  }
  pushUndo();
  const spot = letterSpawnSpot();
  const letter = addLetter({
    char,
    color: WORD_COLORS[(char.codePointAt(0) + letters.length) % WORD_COLORS.length],
    x: spot.x,
    z: spot.z,
    heading: spot.heading,
    motion: 'idle',
    autonomous: false,
  });
  letter.poke(0.8, paused);
  selectLetter(letter);
  emitSocialEvent('appear', letter);
  setAlphabetShelfOpen(false);
  scheduleSave();
  sound('place');
}

// --- Арены (Р4): переключение, окружение и отдельная сцена каждой локации ---
function updateArenaLabels() {
  const eyebrow = document.querySelector('.scene-title span');
  if (eyebrow) eyebrow.textContent = currentArena.eyebrow;
  const pill = document.querySelector('.live-pill');
  if (pill) pill.lastChild.textContent = ` ЖИВОЙ ${currentArena.short.toUpperCase()}`;
}

function buildEnvironmentFor(arena) {
  if (environment) {
    cancelMail();
    scene.remove(environment.group);
    disposeEnvironment(environment.group);
  }
  // Следы принадлежат берегу: при уходе пул освобождается целиком, общие
  // кеши букв/предметов не затрагиваются (S3).
  if (sandTracks) {
    sandTracks.dispose();
    sandTracks = null;
  }
  walkTrackAnchors.clear();
  environment = arena.buildEnvironment(scene);
  if (arena.zones.sea) sandTracks = new SandTracks(scene);
  scene.background.set(arena.background);
  updateArenaLabels();
}

// Крупные карточки выбора арены: картинка + имя, свободный доступ без заданий.
function renderArenaPicker() {
  const container = document.querySelector('#arena-cards');
  if (!container) return;
  container.replaceChildren();
  for (const arena of ARENAS) {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'arena-card';
    card.dataset.arena = arena.id;
    card.classList.toggle('active', arena.id === currentArena.id);
    card.setAttribute('aria-pressed', String(arena.id === currentArena.id));
    const picture = document.createElement('span');
    picture.className = 'arena-picture';
    picture.innerHTML = arena.picture;
    const name = document.createElement('strong');
    name.textContent = arena.name;
    const tagline = document.createElement('small');
    tagline.textContent = arena.tagline;
    card.append(picture, name, tagline);
    card.addEventListener('click', () => {
      switchArena(arena.id);
      document.querySelector('#arena-dialog')?.close();
    });
    container.appendChild(card);
  }
}

// Свежая локация: начальные буквы и предметы арены, без сохранённой сцены.
function initFreshArena() {
  cancelAllPointers();
  for (const letter of letters) scene.remove(letter.root);
  letters.length = 0;
  for (const object of objects) {
    scene.remove(object.root);
    object.dispose();
  }
  objects.length = 0;
  objectSeq = 1;
  nextId = 1;
  groupSeq = 1;
  sceneSkin = null;
  selectedObject = null;
  armedVariant = null;
  setAlphabetShelfOpen(false);
  setSkinShelfOpen(false);
  currentWord = null;
  wordMembers = new Set();
  wordBystanders = new Set();
  wordStatus.hidden = true;
  undoStack.clear();
  syncUndoButton();
  elapsed = 0;
  accumulator = 0;
  resetSocialDance();
  clearSandTracks();
  icePrev.clear();
  controls.reset();
  clearSelection();
  placeInitialLetters();
  placeInitialObjects();
  applyArenaConstraintsAll();
  updatePlatformHeights();
  setPaused(REDUCE_MOTION);
  saveNow();
}

// Переключение сохраняет текущую расстановку и восстанавливает выбранную локацию.
function switchArena(arenaId) {
  if (arenaId === currentArena.id) return;
  saveNow();
  currentArena = getArena(arenaId);
  buildEnvironmentFor(currentArena);
  audio.setArena(currentArena.id);
  activeObjectGroup = currentArena.groups[0].id;
  setShelfOpen(false);
  setSkinShelfOpen(false);
  const saved = loadMeadow(window.localStorage, currentArena.id);
  if (saved.ok) restoreMeadow(saved.meadow);
  else initFreshArena();
  saveActiveArena(window.localStorage, currentArena.id);
  renderArenaPicker();
  scheduleRender();
  showToast(`Локация: ${currentArena.name}`);
  if (saved.ok && saved.truncated) notifyTruncated(saved);
  else if (saved.error === 'reserve-failed') notifyReserveFailed();
}

function resetAlphabet(id, notify = true) {
  currentAlphabet = id;
  cancelAllPointers();
  for (const letter of letters) scene.remove(letter.root);
  letters.length = 0;
  for (const object of objects) {
    scene.remove(object.root);
    object.dispose();
  }
  objects.length = 0;
  objectSeq = 1;
  sceneSkin = null;
  selectedObject = null;
  armedVariant = null;
  setShelfOpen(false);
  setAlphabetShelfOpen(false);
  setSkinShelfOpen(false);
  currentWord = null;
  wordMembers = new Set();
  wordBystanders = new Set();
  wordStatus.hidden = true;
  nextId = 1;
  groupSeq = 1;
  undoStack.clear();
  syncUndoButton();
  elapsed = 0;
  accumulator = 0;
  resetSocialDance();
  clearSandTracks();
  icePrev.clear();
  controls.enabled = true;
  controls.reset();
  renderer.domElement.style.cursor = '';
  clearSelection();
  customWordInput.value = '';
  clearCustomWordError();
  renderPresetWords();
  renderAlphabetMenu();
  renderStartAlphabet();
  placeInitialLetters();
  placeInitialObjects();
  setPaused(REDUCE_MOTION);
  saveNow();
  if (notify) showToast(`${getAlphabet(currentAlphabet).name} алфавит`);
}

renderPresetWords();
renderAlphabetMenu();
renderStartAlphabet();
renderArenaPicker();

const arenaDialog = document.querySelector('#arena-dialog');
document.querySelector('#arena-open').addEventListener('click', () => {
  renderArenaPicker();
  arenaDialog.showModal();
  arenaDialog.querySelector(`[data-arena="${currentArena.id}"]`)?.focus();
});
document.querySelector('#arena-close').addEventListener('click', () => arenaDialog.close());
arenaDialog.addEventListener('click', (event) => {
  if (event.target !== arenaDialog) return;
  const box = arenaDialog.getBoundingClientRect();
  const inside = event.clientX >= box.left && event.clientX <= box.right
    && event.clientY >= box.top && event.clientY <= box.bottom;
  if (!inside) arenaDialog.close();
});

document.querySelector('#menu-open').addEventListener('click', () => {
  renderAlphabetMenu();
  menuDialog.showModal();
  menuDialog.querySelector('.menu-columns').scrollTop = 0;
  document.querySelector('#menu-close').focus({ preventScroll: true });
});
document.querySelector('#menu-close').addEventListener('click', () => menuDialog.close());
document.querySelectorAll('[data-menu-target]').forEach(button => button.addEventListener('click', () => {
  const target = document.getElementById(button.dataset.menuTarget);
  menuDialog.close();
  target.focus({ preventScroll: true });
  if (target.getAttribute('aria-expanded') !== 'true') target.click();
}));
document.querySelector('#menu-mail').addEventListener('click', () => {
  menuDialog.close();
  renderer.domElement.focus();
  tapYard('mailbox');
});
document.querySelector('#menu-cover').addEventListener('click', () => {
  menuDialog.close();
  openCover(true);
});
document.querySelector('#menu-reset').addEventListener('click', () => {
  resetAlphabet(currentAlphabet);
  menuDialog.close();
});
document.querySelectorAll('[data-alphabet]').forEach((button) => {
  button.addEventListener('click', () => {
    const nextAlphabet = button.dataset.alphabet;
    if (nextAlphabet !== currentAlphabet) resetAlphabet(nextAlphabet);
    menuDialog.close();
  });
});
menuDialog.addEventListener('click', (event) => {
  if (event.target !== menuDialog) return;
  const box = menuDialog.getBoundingClientRect();
  const inside = event.clientX >= box.left && event.clientX <= box.right
    && event.clientY >= box.top && event.clientY <= box.bottom;
  if (!inside) menuDialog.close();
});

wordOpenButton.addEventListener('click', () => {
  clearCustomWordError();
  wordDialog.showModal();
  wordDialog.querySelector('[data-word]')?.focus();
});

document.querySelector('#word-close').addEventListener('click', () => wordDialog.close());
document.querySelector('#disperse-word').addEventListener('click', () => disperseWord());
customWordInput.addEventListener('input', clearCustomWordError);
customWordInput.addEventListener('keydown', (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
    event.preventDefault();
    customWordForm.requestSubmit();
  }
});
customWordForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const { word, error } = normalizeWord(customWordInput.value, currentAlphabet);
  if (error) {
    customWordError.textContent = error;
    customWordInput.setAttribute('aria-invalid', 'true');
    customWordInput.focus();
    return;
  }
  clearCustomWordError();
  formWord(word);
  wordDialog.close();
});

wordDialog.addEventListener('click', (event) => {
  if (event.target !== wordDialog) return;
  const box = wordDialog.getBoundingClientRect();
  const inside = event.clientX >= box.left && event.clientX <= box.right
    && event.clientY >= box.top && event.clientY <= box.bottom;
  if (!inside) wordDialog.close();
});

document.querySelectorAll('[data-start-alphabet]').forEach((button) => {
  button.addEventListener('click', () => {
    coverAlphabet = button.dataset.startAlphabet;
    renderStartAlphabet();
  });
});
startPlay.addEventListener('click', () => {
  if (coverAlphabet && coverAlphabet !== currentAlphabet) resetAlphabet(coverAlphabet, false);
  startDialog.close();
  if (environment.yard) showToast('В красном ящике у домика — приглашения играть');
  renderer.domElement.focus();
  audio.unlock();
});
startDialog.addEventListener('close', () => {
  clock.getDelta();
  scheduleRender();
});
// Возврат без стартового диалога: звук запускается первым касанием сцены (жест).
renderer.domElement.addEventListener('pointerdown', () => audio.unlock(), { once: true });

// --- Маршрутизатор указателей: тап / перенос / камера / мультитач ---
const raycaster = new THREE.Raycaster();
const pointerNDC = new THREE.Vector2();
const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -GROUND_Y);
const dragPoint = new THREE.Vector3();
const activePointers = new Map();

function setRayFromEvent(event) {
  const rect = renderer.domElement.getBoundingClientRect();
  pointerNDC.set(
    (event.clientX - rect.left) / rect.width * 2 - 1,
    -(event.clientY - rect.top) / rect.height * 2 + 1,
  );
  raycaster.setFromCamera(pointerNDC, camera);
}

function findLetter(object) {
  let current = object;
  while (current) {
    if (current.userData.letter) return current.userData.letter;
    current = current.parent;
  }
  return null;
}

function letterAtEvent(event) {
  setRayFromEvent(event);
  const hits = raycaster.intersectObjects(letters.map((letter) => letter.root), true);
  if (!hits.length || environment.yard?.hit(raycaster)?.distance < hits[0].distance) return null;
  return findLetter(hits[0].object);
}

function letterAtScreen(x, y) {
  return letterAtEvent({ clientX: x, clientY: y });
}

function findObject(object) {
  let current = object;
  while (current) {
    if (current.userData.object) return current.userData.object;
    current = current.parent;
  }
  return null;
}

// Буквы проверяются первыми (letterAtEvent), поэтому буква за кустом всегда
// остаётся доступной для выбора, даже когда куст даёт ей укрытие.
function objectAtEvent(event) {
  setRayFromEvent(event);
  const hits = raycaster.intersectObjects(objects.map((object) => object.root), true);
  if (!hits.length || environment.yard?.hit(raycaster)?.distance < hits[0].distance) return null;
  return findObject(hits[0].object);
}

function objectAtScreen(x, y) {
  return objectAtEvent({ clientX: x, clientY: y });
}

function dragCompanions(letter) {
  // Закреплённая группа переносится целиком, сохраняя места и порядок.
  if (letter.pinned && letter.groupId) {
    return letters.filter((other) => other.groupId === letter.groupId && other.pinned);
  }
  if (selection.has(letter) && selection.size > 1) {
    return [...selection].filter((other) => letters.includes(other));
  }
  return [letter];
}

function beginLetterDrag(record, event) {
  const letter = record.letter;
  record.mode = 'drag';
  const companions = dragCompanions(letter);
  pushUndo();
  record.dragLetters = companions;
  record.liveById = new Map(companions.map((item) => [item.id, item]));
  if (companions.length === 1 && letter.danceState?.kind === 'playground') record.playHome = letter.danceHome;
  if (letter.danceState?.scene === 'ball') record.previousBallGame = letter.danceState;
  record.anchors = companions.map((item) => ({
    id: item.id, x: item.root.position.x, z: item.root.position.z, landSide: item.landSide,
  }));
  record.lastNotice = { x: letter.root.position.x, z: letter.root.position.z };
  record.trackAnchors = new Map(companions.map((item) => [item.id, { x: item.root.position.x, z: item.root.position.z }]));
  record.formationIds = new Set(companions
    .filter((item) => item.inWord || wordMembers.has(item) || wordBystanders.has(item))
    .map((item) => item.id));
  for (const item of companions) {
    stopLetterDance(item, false);
    releaseFromWord(item);
    wordMembers.delete(item);
    wordBystanders.delete(item);
    item.isDragged = true;
  }
  if (currentWord) refreshWordStatus();
  setRayFromEvent(event);
  if (raycaster.ray.intersectPlane(groundPlane, dragPoint)) {
    record.groundStartX = dragPoint.x;
    record.groundStartZ = dragPoint.z;
  } else {
    record.groundStartX = letter.root.position.x;
    record.groundStartZ = letter.root.position.z;
  }
  if (companions.length > 1) setSelection(companions, letter);
  else selectLetter(letter);
  renderer.domElement.style.cursor = 'move';
  scheduleRender();
}

function moveDraggedLetter(record, event) {
  setRayFromEvent(event);
  if (!raycaster.ray.intersectPlane(groundPlane, dragPoint)) return;
  const dx = dragPoint.x - record.groundStartX;
  const dz = dragPoint.z - record.groundStartZ;
  const moved = moveLetters(record.anchors, record.dragLetters.map((item) => item.id), dx, dz, currentArena);
  for (const position of moved) {
    const item = record.liveById.get(position.id);
    if (!item) continue;
    item.root.position.x = position.x;
    item.root.position.z = position.z;
  }
  const here = record.letter.root.position;
  if (!paused && !REDUCE_MOTION && Math.hypot(here.x - record.lastNotice.x, here.z - record.lastNotice.z) >= 1.1) {
    record.lastNotice = { x: here.x, z: here.z };
    emitSocialEvent('passing', record.letter);
  }
  // Перенос по песку оставляет борозду: след через каждые TRACK_STEP пути.
  if (sandTracks && !paused && !REDUCE_MOTION) {
    for (const position of moved) {
      const item = record.liveById.get(position.id);
      if (!item || inSea(position.x, position.z)) continue;
      const anchor = record.trackAnchors.get(position.id);
      if (anchor && Math.hypot(position.x - anchor.x, position.z - anchor.z) < TRACK_STEP) continue;
      const heading = anchor
        ? Math.atan2(position.x - anchor.x, position.z - anchor.z)
        : item.root.rotation.y;
      sandTracks.add(position.x, position.z, heading, elapsed, trackSizeFor(item));
      record.trackAnchors.set(position.id, { x: position.x, z: position.z });
    }
  }
  scheduleRender();
}

// Гость играет с места, куда его поставил ребёнок. Только одно гостевое
// место за игру; следим и за дистанцией до зрителей.
function offerBallToDroppedLetter(letter, game = danceDirector.khorovod) {
  if (paused || REDUCE_MOTION || game?.scene !== 'ball' || khorovodPhaseAt(game, elapsed) !== 'circle') return;
  if (letter.pinned || letter.inWord || letter.wordTransition || letter.circleTarget || letter.danceState || game.guestJoined) return;
  const { x, z } = letter.root.position;
  const neighbors = game.entries.map(entry => ({
    entry, distance: Math.hypot(entry.slot.x - x, entry.slot.z - z),
  }));
  if (neighbors.some(n => n.distance < 1.45) || !neighbors.some(n => !n.entry.watching && n.distance <= 3.4)) return;
  if (currentArena.zones.river && letter.landSide !== letterById(game.entries[0].id)?.landSide) return;
  const heading = letter.root.rotation.y;
  const entry = {
    id: letter.id, guest: true, watching: false, personality: letter.personality.id,
    angle: Math.atan2(z - game.center.z, x - game.center.x), slot: { x, z }, from: { x, z, heading },
    home: { x, z, heading, motion: letter.motion, autonomous: letter.autonomous, scale: letter.root.scale.x },
  };
  game.entries.push(entry);
  game.guestJoined = true;
  game.invitedGuest = letter.id;
  game.circle = Math.max(game.circle, elapsed - game.startTime - game.gather + 6);
  letter.iceSlide = null;
  joinGroup(letter, game, entry);
}

function endLetterDrag(record, react) {
  for (const item of record.dragLetters) {
    item.isDragged = false;
    if (item.motion === 'walk') item.resetWalkOrigin();
    if (record.formationIds.has(item.id) && !item.pinned) resumeAfterFormation(item);
    if (react) item.poke(0.6, paused);
  }
  // Особое взаимодействие леса: одиночную букву, опущенную на пень, ставим в центр
  // площадки и оставляем в покое — так устраивают компании на разных площадках.
  if (react && record.dragLetters.length === 1) {
    const item = record.dragLetters[0];
    const platform = platformAt(item.root.position.x, item.root.position.z, objectSnapshots());
    if (platform) {
      item.root.position.x = platform.x;
      item.root.position.z = platform.z;
      item.autonomous = false;
      item.setMotion('idle', false, false);
    }
  }
  if (react) sound('place');
  // Снег: опущенная на лёд свободная буква получает мягкий импульс и немного
  // скользит; тап останавливает, закреплённые не скользят (A05). На паузе и
  // при reduced motion импульса нет — буква остаётся где поставили.
  if (react && currentArena.zones.ice && !paused && !REDUCE_MOTION) {
    for (const item of record.dragLetters) {
      if (!canGlide(item) || !inIce(item.root.position.x, item.root.position.z)) continue;
      item.iceSlide = {
        vx: Math.sin(item.root.rotation.y) * ICE_GLIDE_SPEED,
        vz: Math.cos(item.root.rotation.y) * ICE_GLIDE_SPEED,
      };
      sound('slide');
    }
  }
  if (react && record.dragLetters.length === 1 && !handleYardDrop(record)
    && danceDirector.khorovod !== record.previousBallGame) offerBallToDroppedLetter(record.letter);
  if (react) emitSocialEvent('neighbor', record.letter);
  if (currentWord) refreshWordStatus();
  scheduleSave();
  scheduleRender();
}

function beginObjectDrag(record, event) {
  const object = record.object;
  // Крупные предметы (валун, известняк, куст) не переносятся: жест отдаём камере.
  if (!object.movable) {
    record.mode = 'camera';
    record.object = null;
    controls.pointerDown(record.id, record.x, record.y);
    return;
  }
  record.mode = 'drag';
  pushUndo();
  object.isDragged = true;
  record.anchorX = object.root.position.x;
  record.anchorZ = object.root.position.z;
  setRayFromEvent(event);
  if (raycaster.ray.intersectPlane(groundPlane, dragPoint)) {
    record.groundStartX = dragPoint.x;
    record.groundStartZ = dragPoint.z;
  } else {
    record.groundStartX = record.anchorX;
    record.groundStartZ = record.anchorZ;
  }
  selectObject(object);
  renderer.domElement.style.cursor = 'move';
  scheduleRender();
}

function moveObjectDrag(record, event) {
  setRayFromEvent(event);
  if (!raycaster.ray.intersectPlane(groundPlane, dragPoint)) return;
  const dx = dragPoint.x - record.groundStartX;
  const dz = dragPoint.z - record.groundStartZ;
  const spot = clampObjectPosition(record.anchorX + dx, record.anchorZ + dz, currentArena);
  if (environment.yard && environment.yard.layout.placeAt(spot.x, spot.z, footprintRadius(record.object.entry))) return;
  record.object.setPosition(spot.x, spot.z);
  updateShelter();
  scheduleRender();
}

function endObjectDrag(record, react) {
  const object = record.object;
  if (!object) return;
  object.isDragged = false;
  if (react) triggerObjectSway(object);
  updateShelter();
  scheduleSave();
  if (react) sound(objectPlaceEvent(object.group));
  scheduleRender();
}

function onPointerDown(event) {
  if (event.button !== 0) return;
  noteHintInteraction();
  const id = event.pointerId;
  if (activePointers.has(id)) return;
  const x = event.clientX;
  const y = event.clientY;
  const hit = letterAtEvent(event);
  const objectHit = hit ? null : objectAtEvent(event);
  const record = {
    id, mode: 'camera', letter: null, object: null,
    startX: x, startY: y, x, y,
  };
  const solePointer = activePointers.size === 0;
  if (solePointer && !hit && !objectHit) record.yardPlace = yardAtPointer();
  if (hit && solePointer && !hit.isDragged) {
    record.mode = 'pending';
    record.letter = hit;
  } else if (objectHit && solePointer && !objectHit.isDragged) {
    record.mode = 'pending';
    record.object = objectHit;
  } else {
    // Второй палец или пустое поле: ещё не начатые переносы отдаём камере,
    // чтобы pinch не захватывал букву/предмет и не оставлял их «застрявшими».
    for (const other of activePointers.values()) {
      other.yardPlace = null;
      if (other.mode === 'pending') {
        other.mode = 'camera';
        other.letter = null;
        other.object = null;
        controls.pointerDown(other.id, other.x, other.y);
      }
    }
    record.mode = 'camera';
  }
  activePointers.set(id, record);
  if (record.mode === 'camera') controls.pointerDown(id, x, y);
  renderer.domElement.setPointerCapture(id);
  event.preventDefault();
  scheduleRender();
}

function onPointerMove(event) {
  const record = activePointers.get(event.pointerId);
  if (!record) return;
  record.x = event.clientX;
  record.y = event.clientY;
  if (record.mode === 'pending') {
    if (isDragGesture(record.startX, record.startY, record.x, record.y)) {
      if (record.letter) beginLetterDrag(record, event);
      else beginObjectDrag(record, event);
    } else {
      event.preventDefault();
      return;
    }
  }
  if (record.mode === 'drag') {
    if (record.letter) moveDraggedLetter(record, event);
    else moveObjectDrag(record, event);
  } else if (record.mode === 'camera') {
    controls.pointerMove(record.id, record.x, record.y);
    scheduleRender();
  }
  event.preventDefault();
}

function onPointerUp(event) {
  const record = activePointers.get(event.pointerId);
  if (!record) return;
  activePointers.delete(event.pointerId);
  if (record.mode === 'pending' && record.letter) {
    if (environment.yard?.mail?.held) {
      deliverMail(record.letter.id);
      if (!activePointers.size) renderer.domElement.style.cursor = '';
      return;
    }
    // Тап: выбор и короткая реакция по характеру; буква остаётся в слове.
    // Повторный тап по выбранной букве снимает выбор — так собирается компания.
    const letter = record.letter;
    const already = selection.has(letter);
    const next = already ? [...selection].filter((item) => item !== letter) : [...selection, letter];
    setSelection(next, already ? (next[next.length - 1] ?? null) : letter);
    // Касание прерывает танец: танцор слова возвращается в слот, участник
    // хоровода продолжает жизнь с текущего места; остальные не затрагиваются.
    if (letter.danceState) stopLetterDance(letter, letter.danceState.kind !== 'khorovod');
    letter.poke(1, paused);
    sound('tap', { char: letter.char });
    // Касание останавливает скольжение на льду: буква замирает на месте.
    if (currentArena.zones.ice) {
      letter.iceSlide = null;
      icePrev.set(letter.id, { x: letter.root.position.x, z: letter.root.position.z, motion: letter.motion });
    }
    armedVariant = null;
    updateShelfHint();
    scheduleRender();
  } else if (record.mode === 'pending' && record.object) {
    // Тап по предмету: выбор и отклик (покачивание), постановка больше не armed.
    selectObject(record.object);
    if (triggerObjectSway(record.object)) sound('sway');
    armedVariant = null;
    updateShelfHint();
    scheduleRender();
  } else if (record.mode === 'drag') {
    if (record.letter) endLetterDrag(record, true);
    else endObjectDrag(record, true);
  } else {
    controls.pointerUp(record.id);
    const travel = pointerDistance(record.startX, record.startY, record.x, record.y);
    if (travel < DRAG_THRESHOLD_PX && activePointers.size === 0) {
      if (armedVariant) {
        setRayFromEvent(event);
        if (raycaster.ray.intersectPlane(groundPlane, dragPoint)) {
          placeObjectAt(dragPoint.x, dragPoint.z);
        }
      } else if (record.yardPlace) {
        tapYard(record.yardPlace);
      } else {
        selectLetter(letterAtEvent(event));
      }
    }
    scheduleRender();
  }
  if (activePointers.size === 0) renderer.domElement.style.cursor = '';
  event.preventDefault();
}

function onPointerCancel(event) {
  const record = activePointers.get(event.pointerId);
  if (!record) return;
  activePointers.delete(event.pointerId);
  if (record.mode === 'drag') {
    if (record.letter) endLetterDrag(record, false);
    else endObjectDrag(record, false);
  } else if (record.mode === 'camera') controls.pointerUp(record.id);
  if (activePointers.size === 0) renderer.domElement.style.cursor = '';
  scheduleRender();
}

function cancelAllPointers() {
  for (const record of activePointers.values()) {
    if (record.mode === 'drag') {
      if (record.letter) endLetterDrag(record, false);
      else endObjectDrag(record, false);
    }
  }
  activePointers.clear();
  controls.clearPointers();
  renderer.domElement.style.cursor = '';
}

renderer.domElement.addEventListener('pointerdown', onPointerDown, { capture: true });
renderer.domElement.addEventListener('pointermove', onPointerMove);
renderer.domElement.addEventListener('pointerup', onPointerUp);
renderer.domElement.addEventListener('pointercancel', onPointerCancel);
renderer.domElement.addEventListener('lostpointercapture', (event) => {
  if (activePointers.has(event.pointerId)) onPointerCancel(event);
});

document.querySelectorAll('[data-motion]').forEach((button) => {
  button.setAttribute('aria-pressed', 'false');
  button.addEventListener('click', () => setMotionSelected(button.dataset.motion));
});

document.querySelector('#rotate-letter').addEventListener('click', rotateSelected);
duplicateButton.addEventListener('click', duplicateSelected);
deleteButton.addEventListener('click', deleteSelected);
rotateObjectButton.addEventListener('click', rotateSelected);
deleteObjectButton.addEventListener('click', deleteSelected);
pickerOpenButton.addEventListener('click', () => setShelfOpen(objectShelf.hidden));
shelfCloseButton.addEventListener('click', () => setShelfOpen(false));
alphabetOpenButton.addEventListener('click', () => setAlphabetShelfOpen(alphabetShelf.hidden));
alphabetCloseButton.addEventListener('click', () => setAlphabetShelfOpen(false));
skinOpenButton.addEventListener('click', () => setSkinShelfOpen(skinShelf.hidden));
skinCloseButton.addEventListener('click', () => setSkinShelfOpen(false));

document.querySelector('#reset-view').addEventListener('click', () => {
  controls.reset();
  showToast('Вид на луг восстановлен');
  scheduleRender();
});

pauseButton.addEventListener('click', () => setPaused(!paused, true));

renderer.domElement.addEventListener('keydown', (event) => {
  const motions = { 1: 'idle', 2: 'graze', 3: 'walk', 4: 'jump' };
  const yardKeys = { KeyH: 'house', KeyB: 'court', KeyM: 'mailbox', 5: 'slide', 6: 'sandbox', 7: 'swing' };
  const yardPlace = yardKeys[event.code] ?? yardKeys[event.key];
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a') {
    selectAllLetters();
  } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
    undo();
  } else if (environment.yard && yardPlace) {
    tapYard(yardPlace);
  } else if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
    selectAdjacent(event.key === 'ArrowRight' ? 1 : -1);
  } else if (motions[event.key] && selection.size) {
    setMotionSelected(motions[event.key]);
  } else if (event.key.toLowerCase() === 'r') {
    rotateSelected();
  } else if (event.key.toLowerCase() === 'd') {
    duplicateSelected();
  } else if (event.key.toLowerCase() === 'p') {
    togglePinSelected();
  } else if (event.key === 'Delete' || event.key === 'Backspace') {
    deleteSelected();
  } else if (event.key === ' ') {
    setPaused(!paused, true);
  } else if (event.key === 'Escape' && environment.yard?.mail?.held) {
    returnMail();
  } else if (event.key === 'Escape') {
    clearSelection();
    armedVariant = null;
    setShelfOpen(false);
    setAlphabetShelfOpen(false);
    setSkinShelfOpen(false);
  } else {
    return;
  }
  event.preventDefault();
});

function resize() {
  const width = container.clientWidth;
  const height = container.clientHeight;
  const aspect = width / height;
  const viewHeight = Math.max(PAGE.viewHeight, 23 / aspect);
  camera.left = -viewHeight * aspect / 2;
  camera.right = viewHeight * aspect / 2;
  camera.top = viewHeight / 2;
  camera.bottom = -viewHeight / 2;
  camera.updateProjectionMatrix();
  renderer.setSize(width, height);
  if (paused) renderFrame();
}
window.addEventListener('resize', resize);
resize();

// Гуляющие буквы обходят крупные предметы; закреплённые композиции не трогаются.
function avoidObstaclesStep() {
  const obstacles = obstaclesFromObjects(objectSnapshots());
  if (environment.yard) {
    const { house, mailbox, playground } = environment.yard.layout;
    obstacles.push({ ...house, radius: 1.22 }, { ...mailbox, radius: 0.46 });
    for (const place of PLAY_PLACES) {
      const site = playground[place];
      obstacles.push({ ...site, radius: 1.18 });
    }
  }
  if (!obstacles.length) return;
  const snapshots = letters.map((letter) => ({
    id: letter.id,
    x: letter.root.position.x,
    z: letter.root.position.z,
    radius: letterCollisionRadius(letter),
    pinned: letter.pinned,
    motion: letter.motion,
    isDragged: letter.isDragged,
    inWord: letter.inWord,
    wordTransition: letter.wordTransition,
  }));
  const corrections = resolveObstacleAvoidance(snapshots, obstacles);
  for (const [id, position] of corrections) {
    const letter = letterById(id);
    if (!letter) continue;
    letter.root.position.x = position.x;
    letter.root.position.z = position.z;
    letter.resetWalkOrigin();
    letter.constrainToLand();
  }
}

// --- Следы на песке (берег): временные отпечатки прогулки и переноса ---
// След не участвует в выборе/переносе (луч идёт только по буквам и предметам)
// и не влияет на расстановку. На паузе и при reduced motion новые не создаются.
const TRACK_STEP = 0.34;
const trackSizeFor = (letter) => clamp(letter.width * letter.root.scale.x * 0.6, 0.5, 1.3);

function clearSandTracks() {
  if (sandTracks) sandTracks.clear();
  walkTrackAnchors.clear();
}

function emitWalkTracks() {
  if (!sandTracks || paused || REDUCE_MOTION) return;
  for (const letter of letters) {
    if (letter.motion !== 'walk' || letter.isDragged || letter.pinned || letter.wordTransition) continue;
    const x = letter.root.position.x;
    const z = letter.root.position.z;
    if (inSea(x, z)) continue;
    const anchor = walkTrackAnchors.get(letter.id);
    if (anchor && Math.hypot(x - anchor.x, z - anchor.z) < TRACK_STEP) continue;
    sandTracks.add(x, z, letter.root.rotation.y, elapsed, trackSizeFor(letter));
    walkTrackAnchors.set(letter.id, { x, z });
  }
}

// --- Скольжение на льду (снег): инерция и низкое трение в ограниченном участке ---
// Скользят только свободные буквы; закреплённые группы и участники сборки не
// трогаются (A05/A06). advanceSlide удерживает букву внутри льда и гасит скорость.
// На паузе симуляция стоит — скольжение статично; reduced motion стартует на паузе.
function iceSlideStep(dt) {
  for (const letter of letters) {
    const x = letter.root.position.x;
    const z = letter.root.position.z;
    const prev = icePrev.get(letter.id);
    if (!canGlide(letter) || !inIce(x, z)) {
      letter.iceSlide = null;
      icePrev.set(letter.id, { x, z, motion: letter.motion });
      continue;
    }
    if (!letter.iceSlide && prev && letter.motion === 'walk') {
      let vx = 0;
      let vz = 0;
      const speed = Math.hypot(x - prev.x, z - prev.z) / dt;
      if (speed > 0.05) {
        // Прогулка привела букву на лёд: подхватываем её скорость как инерцию.
        vx = (x - prev.x) / dt;
        vz = (z - prev.z) / dt;
      } else if (prev.motion !== 'walk') {
        // Буква только что пошла гулять, стоя на льду: мягкий толчок по heading.
        const push = ICE_GLIDE_SPEED * 0.6;
        vx = Math.sin(letter.root.rotation.y) * push;
        vz = Math.cos(letter.root.rotation.y) * push;
      }
      if (vx || vz) {
        const speedNow = Math.hypot(vx, vz);
        if (speedNow > ICE_MAX_GLIDE) {
          vx *= ICE_MAX_GLIDE / speedNow;
          vz *= ICE_MAX_GLIDE / speedNow;
        }
        letter.iceSlide = { vx, vz };
        sound('slide');
      }
    }
    if (letter.iceSlide) {
      const result = advanceSlide(x, z, letter.iceSlide.vx, letter.iceSlide.vz, dt);
      letter.root.position.x = result.x;
      letter.root.position.z = result.z;
      if (result.speed > 0.03) {
        letter.root.rotation.y = Math.atan2(result.vx, result.vz);
        letter.heading = letter.root.rotation.y;
      }
      letter.iceSlide = result.stopped ? null : { vx: result.vx, vz: result.vz };
    }
    icePrev.set(letter.id, { x: letter.root.position.x, z: letter.root.position.z, motion: letter.motion });
  }
}

// --- Рендер по требованию: на паузе неизменная сцена не перерисовывается ---
// На паузе симуляция стоит, но действия (тап, перенос, постановка на пень,
// восстановление) меняют состояние. Статичная поза применяется сразу в этом
// единичном кадре: виден и hold-отклик, и высота площадки (A08).
function applyStaticLetterPoses() {
  for (const letter of letters) letter.applyPose(letter.time, 0, true);
}

function renderFrame() {
  controls.update(0);
  environment.update(elapsed);
  for (const object of objects) object.update(elapsed);
  if (sandTracks) sandTracks.update(elapsed);
  updatePlatformHeights();
  if (paused) applyStaticLetterPoses();
  updateShelter();
  updateSelectionBox();
  updateYard();
  drawSocialProps(danceDirector.khorovod, elapsed, letterById, danceDirector.wordDance);
  renderer.render(scene, camera);
  renderCount += 1;
}

function frame() {
  rafId = null;
  if (document.hidden || contextLost || startDialog.open) return;
  const dt = Math.min(clock.getDelta(), 0.05);
  controls.update(dt);
  updatePlatformHeights();
  if (!paused) {
    accumulator += dt;
    while (accumulator >= STEP) {
      elapsed += STEP;
      letters.forEach((letter) => letter.update(STEP, false));
      updateWordTransitions(letters, elapsed);
      const lap = spectatorStart === null ? 0 : Math.min(1, (elapsed - spectatorStart) / 16);
      updateCircleTargets(letters, STEP, 2 * Math.PI * lap * lap * (3 - 2 * lap));
      if (lap === 1) spectatorStart = null;
      avoidObstaclesStep();
      if (currentArena.zones.ice) iceSlideStep(STEP);
      socialDanceStep();
      resolveLetterCollisions(letters, restingInYard);
      accumulator -= STEP;
    }
    emitWalkTracks();
  }
  environment.update(elapsed);
  for (const object of objects) object.update(elapsed);
  if (sandTracks) sandTracks.update(elapsed);
  updatePlatformHeights();
  if (paused) applyStaticLetterPoses();
  updateShelter();
  updateSelectionBox();
  updateYard();
  drawSocialProps(danceDirector.khorovod, elapsed, letterById, danceDirector.wordDance);
  renderer.render(scene, camera);
  renderCount += 1;
  if (!paused || controls.isActive()) scheduleRender();
}

function scheduleRender() {
  if (rafId === null && !document.hidden && !contextLost) {
    rafId = requestAnimationFrame(frame);
  }
}

function stopRender() {
  if (rafId !== null) {
    cancelAnimationFrame(rafId);
    rafId = null;
  }
}

// --- Фон и потеря WebGL-контекста ---
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    cancelAllPointers();
    saveNow();
    stopRender();
    audio.stopAll();
  } else {
    clock.getDelta();
    if (!paused) { scheduleRender(); audio.resume(); }
    else renderFrame();
  }
});
window.addEventListener('pagehide', () => { saveNow(); audio.stopAll(); });

renderer.domElement.addEventListener('webglcontextlost', (event) => {
  event.preventDefault();
  contextLost = true;
  stopRender();
  showToast('Луг восстанавливается…');
});

renderer.domElement.addEventListener('webglcontextrestored', () => {
  contextLost = false;
  clock.getDelta();
  renderFrame();
  if (!paused) scheduleRender();
  showToast('Луг снова живой');
});

window.__seek = (value) => {
  const numeric = Number(value);
  elapsed = Number.isFinite(numeric) && numeric > 0 ? numeric : 0;
  accumulator = 0;
  setPaused(true);
  letters.forEach((letter) => letter.seek(elapsed));
  updateWordTransitions(letters, elapsed);
  renderFrame();
};

window.__play = () => setPaused(false);

window.__letterAtScreen = (x, y) => letterAtScreen(x, y)?.char || null;

window.__objectAtScreen = (x, y) => objectAtScreen(x, y)?.variant || null;

// Экранная точка на уровне земли для мировых x/z — точный перенос буквы на площадку.
window.__groundScreen = (x, z) => {
  const projected = new THREE.Vector3(x, GROUND_Y, z).project(camera);
  return {
    x: (projected.x + 1) * renderer.domElement.clientWidth / 2,
    y: (1 - projected.y) * renderer.domElement.clientHeight / 2,
  };
};

// Мировая точка на земле под экранным пикселем (обратная проекция): перенос
// буквы считается по дельте наземных точек, а хват приподнят над землёй.
window.__groundAtScreen = (x, y) => {
  setRayFromEvent({ clientX: x, clientY: y });
  const point = new THREE.Vector3();
  return raycaster.ray.intersectPlane(groundPlane, point) ? { x: point.x, z: point.z } : null;
};

function yardAtPointer() {
  const yard = environment.yard;
  const hit = yard?.hit(raycaster);
  if (hit) return hit.place;
  if (!yard || !raycaster.ray.intersectPlane(groundPlane, dragPoint)) return null;
  return yard.layout.placeAt(dragPoint.x, dragPoint.z);
}
window.__yardAtScreen = (x, y) => {
  setRayFromEvent({ clientX: x, clientY: y });
  return yardAtPointer();
};
window.__saveNow = () => saveNow();

// Проверка H1: очередной хоровод без ожидания cooldown (только для тестов).
window.__khorovodNow = (sceneName = 'circle') => {
  nextScene = Math.max(0, socialScenes.indexOf(sceneName));
  danceDirector.khorovodReadyAt = 0;
  nextKhorovodCheck = 0;
  for (const letter of letters) letter.khorovodReadyAt = 0;
};

// Менеджер звука для D2/проверок: playSfx/playVoice/setArena/stopAll/resume и debugState().
window.__AUDIO__ = audio;

// Путь восстановления полного оригинала oversized-сцены (F3): резерв арены
// читается без усечения. Консоль: window.__loadReserve() — текущая арена,
// window.__loadReserve('forest') — другая; данные можно скопировать целиком.
window.__loadReserve = (arenaId = currentArena.id) => loadReserve(window.localStorage, arenaId);

window.__MEADOW_STATE__ = () => ({
  count: letters.length,
  arena: currentArena.id,
  arenaName: currentArena.name,
  yard: environment.yard ? {
    open: environment.yard.open,
    residentId: environment.yard.residentId ?? null,
    glyph: residentGlyph(),
    trailCount: environment.yard.trailCount,
    windowLit: environment.yard.windowLit,
    ballHeight: environment.yard.ballPosition.y,
    players: environment.yard.courtGame?.entries.map(e => e.id) ?? [],
    pass: environment.yard.courtGame?.pass?.phase ?? null,
    mail: environment.yard.mail && {
      activity: environment.yard.mail.activity, sender: environment.yard.mail.senderId, recipient: environment.yard.mail.recipientId,
      glyph: environment.yard.mail.glyph, phase: mailPose(environment.yard.mail).phase, held: environment.yard.mail.held,
    },
    swingAngle: environment.yard.swingAngle,
    sandBuilt: environment.yard.sandBuilt,
    visits: letters.filter(l => l.danceState?.kind === 'playground').map(l => ({
      id: l.id, place: l.danceState.place, slot: l.danceState.slot, phase: l.dancePose.phase,
    })),
  } : null,
  arenaCount: ARENAS.length,
  alphabet: currentAlphabet,
  alphabetName: getAlphabet(currentAlphabet).name,
  selected: primary?.char || null,
  selectedCount: selection.size,
  selectedMotion: primary?.motion || null,
  selectedPersonality: primary?.personality.id || null,
  startMenuOpen: startDialog.open,
  word: currentWord,
  wordLetters: composeWordText([...wordMembers].filter((letter) => letters.includes(letter))).replace(/\n/g, ' '),
  wordLineCount: currentWord ? new Set([...wordMembers].map((letter) => letter.wordLine)).size : 0,
  bystanderCount: wordBystanders.size,
  forming: letters.some((letter) => Boolean(letter.wordTransition)),
  undoDepth: undoStack.size(),
  groupSeq,
  paused,
  elapsed,
  contextLost,
  renderCount,
  maxLetters: MAX_SCENE_LETTERS,
  objectCount: objects.length,
  maxObjects: MAX_SCENE_OBJECTS,
  sandTracks: sandTracks ? sandTracks.activeCount : 0,
  maxSandTracks: MAX_SAND_TRACKS,
  iceSliding: letters.reduce((count, letter) => count + (letter.iceSlide ? 1 : 0), 0),
  selectedObject: selectedObject?.variant ?? null,
  armedVariant,
  skin: sceneSkin,
  effectiveSkin: effectiveSkin(),
  defaultSkin: currentArena.defaultSkin,
  skinShelfOpen: !skinShelf.hidden,
  objectSeq,
  bonds: [...society.bonds.values()],
  socialDance: {
    khorovod: danceDirector.khorovod ? {
      scene: danceDirector.khorovod.scene,
      pass: danceDirector.khorovod.pass ?? null,
      ids: danceDirector.khorovod.entries.map((entry) => entry.id),
      center: danceDirector.khorovod.center,
      radius: danceDirector.khorovod.radius,
      laps: danceDirector.khorovod.laps,
      phase: khorovodPhaseAt(danceDirector.khorovod, elapsed),
      remaining: Math.max(0, khorovodTotal(danceDirector.khorovod) - (elapsed - danceDirector.khorovod.startTime)),
    } : null,
    wordDance: danceDirector.wordDance ? {
      ids: danceDirector.wordDance.entries.map((entry) => entry.id),
      mode: danceDirector.wordDance.mode,
      phase: wordDancePhaseAt(danceDirector.wordDance, elapsed),
      remaining: Math.max(0, wordDanceTotal(danceDirector.wordDance) - (elapsed - danceDirector.wordDance.startTime)),
    } : null,
    khorovodReadyAt: danceDirector.khorovodReadyAt,
  },
  cameraRadius: controls.radius,
  cameraTheta: controls.theta,
  cameraPhi: controls.phi,
  drawCalls: renderer.info.render.calls,
  triangles: renderer.info.render.triangles,
  geometries: renderer.info.memory.geometries,
  textures: renderer.info.memory.textures,
  letters: letters.map((letter) => {
    const projected = new THREE.Vector3(
      letter.root.position.x,
      letter.root.position.y + 0.55,
      letter.root.position.z,
    ).project(camera);
    return {
      id: letter.id,
      char: letter.char,
      personality: letter.personality.id,
      animationSpeed: letter.personality.animationSpeed,
      walkSpeed: letter.personality.walkSpeed,
      walkRadius: letter.walkRadius,
      motion: letter.motion,
      autonomous: Boolean(letter.autonomous),
      inWord: letter.inWord,
      pinned: Boolean(letter.pinned),
      groupId: letter.groupId ?? null,
      isDragged: letter.isDragged,
      dancing: ['word', 'khorovod'].includes(letter.danceState?.kind) ? letter.danceState.kind : null,
      poking: Boolean(letter.pokeState),
      reacting: Boolean(letter.reactionState),
      reactionStyle: letter.reactionState?.style ?? null,
      reactionCount: letter.reactionCount,
      isBystander: wordBystanders.has(letter),
      wordLine: letter.wordLine ?? null,
      wordIndex: letter.wordIndex ?? null,
      wordColumn: letter.wordColumn ?? null,
      scale: letter.root.scale.x,
      skin: letter.skin,
      skinColor: getGlyphMaterials(letter.color, letter.skin)[0].color.getHex(),
      platformHeight: letter.platformHeight ?? 0,
      sliding: Boolean(letter.iceSlide),
      x: letter.root.position.x,
      y: letter.root.position.y,
      z: letter.root.position.z,
      heading: letter.root.rotation.y,
      screenX: (projected.x + 1) * renderer.domElement.clientWidth / 2,
      screenY: (1 - projected.y) * renderer.domElement.clientHeight / 2,
    };
  }),
  objects: objects.map((object) => {
    const projected = new THREE.Vector3(
      object.root.position.x,
      object.root.position.y + 0.4,
      object.root.position.z,
    ).project(camera);
    return {
      id: object.id,
      variant: object.variant,
      group: object.group,
      response: object.response,
      movable: object.movable,
      platform: object.platform,
      platformHeight: object.platformHeight,
      x: object.root.position.x,
      z: object.root.position.z,
      heading: object.root.rotation.y,
      sheltered: object.sheltered,
      swaying: Boolean(object.swayState),
      isDragged: object.isDragged,
      screenX: (projected.x + 1) * renderer.domElement.clientWidth / 2,
      screenY: (1 - projected.y) * renderer.domElement.clientHeight / 2,
    };
  }),
});

const launchParams = new URLSearchParams(location.search);
const timeParam = launchParams.get('t');
// После перезапуска открывается та же арена; её сцена восстанавливается отдельно.
currentArena = getArena(loadActiveArena(window.localStorage));
buildEnvironmentFor(currentArena);
audio.setArena(currentArena.id);
activeObjectGroup = currentArena.groups[0].id;
renderArenaPicker();
const savedMeadow = loadMeadow(window.localStorage, currentArena.id);
let restoredFromSave = false;
if (savedMeadow.ok) {
  restoreMeadow(savedMeadow.meadow);
  restoredFromSave = true;
  soundSettings = normalizeSoundSettings(savedMeadow.meadow.settings?.sound);
} else {
  placeInitialLetters();
  placeInitialObjects();
  applyArenaConstraintsAll();
  updatePlatformHeights();
  setPaused(paused);
}
applySoundSettings();
renderFrame();
document.querySelector('#loading').classList.add('done');
if (timeParam !== null) window.__seek(timeParam);
else if (!paused) scheduleRender();
window.__SCENE_READY__ = true;
if (restoredFromSave) {
  if (savedMeadow.truncated) notifyTruncated(savedMeadow);
  else showToast('Полянка восстановлена');
} else if (savedMeadow.error === 'reserve-failed') {
  notifyReserveFailed();
}
if (timeParam === null && (!restoredFromSave || launchParams.has('cover') || window.Capacitor?.isNativePlatform?.())) {
  openCover(restoredFromSave);
}
