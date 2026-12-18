// Controller: holds state, turns sensor readings into judgments, opens building guides and records visits.

import { AREA_DEFAULTS, createDwell, locateBuilding } from './areas.js';
import { centroid, dist, normDeg, toGeo, toLocal } from './geo.js';
import { JUDGE_DEFAULTS, PARAMS_VERSION, judge } from './judge.js';
import { createMapView } from './map-view.js';
import { requestHeadingPermission, watchHeading, watchPosition } from './sensors.js';
import { exportPayload, isRealPlacement, statsByTest, testContext } from './stats.js';
import { clearAll, loadSetting, loadVisits, requestPersistence, saveSetting, saveVisit } from './store.js';
import { ZONE_DEFAULTS, withZones } from './zones.js';
import { createStorySheet } from './story-sheet.js';

const $ = (sel) => document.querySelector(sel);
const params = new URLSearchParams(location.search);
const preview = params.get('preview') === '1';
const fieldTest = !preview && params.get('field') === '1';
const languageCopy = {
  ko: {
    brand: '덕수궁 쉬운 안내', map: '덕수궁 지도', locate: '내 위치',
    locationIntro: '건물에 가까워지면 이야기가 화면에 나타나요. 한 번 열린 이야기는 지도에서 다시 눌러 읽을 수 있어요.',
    mapOnly: '지도만 보기',
    museum: '국립현대미술관 덕수궁', storyEntry: '덕수궁 이야기', settings: '체험 설정',
    language: '🇰🇷 한국어', nearby: '가까이 가면 사진과 설명을 볼 수 있어요.',
    photo: '사진', loadingPhoto: '사진을 불러오는 중이에요.', noPhoto: '사진을 불러오지 못했어요.', retryPhoto: '사진 다시 불러오기',
    denied: '위치를 허용하면 내 위치와 가까운 건물 안내를 볼 수 있어요.',
    noFix: '위치를 확인하는 중이에요. 잠시 뒤 다시 눌러 주세요.',
    tryHere: '이 건물 앞에 가상으로 이동', loadError: '안내를 불러오지 못했어요. 새로고침해 주세요.',
  },
  en: {
    brand: 'Deoksugung Easy Guide', map: 'Deoksugung Palace map', locate: 'My location',
    locationIntro: 'A story appears when you get close to a building. You can tap it on the map to read it again.',
    mapOnly: 'View map only',
    museum: 'MMCA Deoksugung', settings: 'Preview settings',
    language: '🇬🇧 English', nearby: 'Get closer to see photos and read the guide.',
    photo: 'Photo', loadingPhoto: 'Loading photo…', noPhoto: 'The photo could not be loaded.', retryPhoto: 'Reload photo',
    denied: 'Allow location access to see where you are and get guides to nearby buildings.',
    noFix: 'Finding your location. Try again in a moment.',
    tryHere: 'Try walking up to this building', loadError: 'The guide could not load. Please refresh.',
  },
};
let language = loadSetting('language', null);
if (!Object.hasOwn(languageCopy, language)) language = navigator.language?.startsWith('ko') ? 'ko' : 'en';
const copy = () => languageCopy[language];

// Readings older than this are treated as missing rather than silently reused.
const MAX_FIX_AGE = 30_000;
const MAX_HEADING_AGE = 3_000;

const state = {
  area: null,
  mapDetails: null,
  areaHash: '',
  buildings: [],
  buildingGuide: {},
  englishGuide: {},
  photos: null, // null until loaded, including when a request failed
  placement: null,
  mode: 'sim',
  sim: { point: null, accuracy: 10 }, // no heading: simulation judges by position only
  gps: { fix: null, error: null, stop: null, centered: false, lastAt: 0, staleBefore: 0, droppedCached: false, watchedAt: 0, lastFixAt: 0 },
  compass: { reading: null, stop: null, denied: false, startedAt: 0 },
  placing: false, // the placement bar is open: map taps move the layout
  visits: [], // records: area openings (and shots from before 2026-10-20), metadata only
};

let dwell = createDwell(AREA_DEFAULTS.dwellMs);
// A new test (mode or placement) or a reset starts the wait over, so standing still re-opens nothing stale.
const rearm = () => (dwell = createDwell(AREA_DEFAULTS.dwellMs));

let selectedBuilding = null;
let activeGuide = null;
let returnToCompactGuide = false;
let returnToCompactStory = false;
let returnStoryFocus = false;
let locationEntry = null;
const storySheet = createStorySheet($('#palace-story'), {
  expandOnContentTap: true,
  onExpand: () => showStory(),
  onCollapse: () => leaveStory({ compact: true }),
  onDismiss: (event) => leaveStory({ keyboard: event.type !== 'click' || event.detail === 0 }),
});
const guideSheet = createStorySheet($('#card'), {
  building: true,
  expandOnContentTap: true,
  onExpand: () => {
    guideSheet.expand();
    history.pushState({ guide: activeGuide, compactGuide: true }, '');
  },
  onCollapse: () => {
    returnToCompactGuide = true;
    history.back();
  },
  onDismiss: leaveGuide,
  label: (text) => language === 'en' ? ({
    '자세히 보기': 'Read more',
    '건물 안내 줄이기': 'Collapse building guide',
    '닫고 지도 보기': 'Close and return to map',
  })[text] ?? text : text,
});

const view = createMapView($('#map'), {
  onMapClick: tapMap,
  onBuildingClick: selectBuilding,
  onLocate() {
    const obs = observe();
    if (obs) return view.panTo(obs.point, undefined, storySheet.inset() + guideSheet.inset());
    if (state.mode === 'gps') requestLocation();
    else showLocationEntry('intro');
  },
});

function tapMap(point) {
  if (state.placing) return placeAt(toGeo(state.placement, point));
  if (locationEntry) return;
  if (storySheet.stage() === 'compact') storySheet.close();
  if (activeGuide) closeGuide();
  selectedBuilding = null;
  view.select(null);
  if (state.mode === 'sim') state.sim.point = point;
  refresh();
}

function selectBuilding(id, point) {
  if (state.placing) return tapMap(point);
  if (locationEntry) showLocationEntry(null);
  if (storySheet.stage() === 'compact') storySheet.close();
  if (openedKeys().has(id)) return showGuide(id);
  if (activeGuide) closeGuide();
  selectedBuilding = id;
  view.select(id);
  refresh();
}

// Preview mode can place a simulated visitor at the building's normal viewing spot.
function stepInto(id) {
  state.sim.point = centroid(state.buildings.find((b) => b.id === id).zones[0]);
  refresh();
}

// ---- placement: where the layout sits on the ground ---------------------------

const placementKey = () => `placement:${state.area.id}`;
const realPlacement = () => ({ anchor: { ...state.area.anchor }, rotationDeg: 0 });
const isReal = (p) => isRealPlacement(p, state.area.anchor);
const validPlacement = (p) => Number.isFinite(p?.anchor?.lat) && Number.isFinite(p?.anchor?.lng) && Number.isFinite(p?.rotationDeg);

// The local frame moves with the layout: a simulated point stays at the same spot in the palace.
function setPlacement(next, { save = true } = {}) {
  state.placement = next;
  if (save) saveSetting(placementKey(), next);
  view.setArea(state.area, state.mapDetails, state.buildings, next);
  view.setLanguage(buildingName, copy());
  view.select(selectedBuilding);
  $('#rotation').value = next.rotationDeg;
  $('#rotation-out').textContent = next.rotationDeg;
  const offKm = dist(toLocal(realPlacement(), next.anchor), [0, 0]) / 1000;
  $('#placement-status').textContent = isReal(next)
    ? `실제 위치 (${state.area.name})`
    : `옮김 · 실제 위치에서 ${offKm.toFixed(1)}km · 회전 ${next.rotationDeg}°`;
  rearm();
  refresh();
}

// Placing happens on the map itself (a bar over it), so the layout stays visible while it moves.
const fitUnderBar = () => view.fit({
  top: state.placing ? $('#place-bar').offsetHeight : 0,
  bottom: storySheet.inset(),
});

function startPlacing() {
  $('#settings').close();
  state.placing = true;
  document.body.classList.add('placing');
  $('#place-bar').hidden = false;
  view.map.doubleClickZoom.disable(); // every tap places; a double tap must not also zoom
  // First placement in a park: the layout is still kilometres away, so start where the tester is.
  const obs = state.mode === 'gps' && observe();
  if (obs && dist(obs.point, [0, 0]) > 500) view.panTo(obs.point, 17);
  else fitUnderBar();
  refresh();
}

function stopPlacing() {
  if (!state.placing) return;
  state.placing = false;
  document.body.classList.remove('placing');
  $('#place-bar').hidden = true;
  view.map.doubleClickZoom.enable();
  saveSetting(placementKey(), state.placement);
  refresh();
}

// A tapped spot is already in view; only a jump to the GPS position refits the map.
function placeAt({ lat, lng }, { fit = false } = {}) {
  setPlacement({ anchor: { lat, lng }, rotationDeg: state.placement.rotationDeg });
  if (fit) fitUnderBar();
  toast(`${state.area.name} 중심을 옮겼어요 — 다 맞추면 완료`, true);
}

// The placement bar's "내 위치를 중심으로" and the preview's one-tap action both land here.
function placeOnMe() {
  const fix = state.gps.fix;
  if (!fix || Date.now() - fix.receivedAt > MAX_FIX_AGE) return toast(copy().noFix);
  if (fix.accuracy > PLACE_MAX_ACCURACY) {
    view.panTo(toLocal(state.placement, fix), 17);
    return toast(`위치 오차가 커요(±${Math.round(fix.accuracy)}m) — 지도를 내 위치(파란 점)로 옮겼어요. 내가 선 곳을 탭하거나, 오차가 줄면 다시 누르세요`);
  }
  placeAt(fix, { fit: true });
}

// Settings and the preview's action (offered near the real palace) both land here.
function resetPlacement() {
  if (isReal(state.placement)) return toast(`이미 ${state.area.name} 실제 위치예요`);
  if (!confirm(`건물 배치를 ${state.area.name} 실제 위치로 되돌릴까요? 지금 옮긴 배치는 사라져요.`)) return;
  setPlacement(realPlacement());
  view.fit();
  toast(`${state.area.name} 실제 위치로 되돌렸어요`);
}

// ---- observation: what the sensors say right now -------------------------

// Raw world values plus their local-frame form, or null without a usable position.
// heading.value is a TRUE-north bearing (magnetic readings are corrected by the
// area's declination); simulation has none, so it judges by position only.
function observe() {
  if (state.mode === 'map') return null;
  const now = Date.now();
  let fix;
  if (state.mode === 'sim') {
    if (!state.sim.point) return null;
    const g = toGeo(state.placement, state.sim.point);
    fix = { lat: g.lat, lng: g.lng, accuracy: state.sim.accuracy, at: now, receivedAt: now };
  } else {
    fix = state.gps.fix;
    if (!fix || now - fix.receivedAt > MAX_FIX_AGE) return null;
  }
  let heading = null;
  if (state.mode === 'gps') {
    const r = state.compass.reading;
    if (r && now - r.at <= MAX_HEADING_AGE) heading = r;
  }
  return {
    fix,
    heading,
    point: toLocal(state.placement, fix),
    localHeading: heading ? normDeg(heading.value - (state.placement.rotationDeg || 0)) : null,
    at: now,
  };
}

// Both judgments every time: position alone picks the area (see locate), position+heading (when
// there is a heading) only speeds its opening up; both are recorded so they can be compared later.
// The live check reuses results while inputs are unchanged (heading in 2° steps); an opening is
// recorded with an exact judgment.
const cache = { position: { key: '', result: null }, heading: { key: '', result: null } };
function cached(slot, key, compute) {
  if (cache[slot].key !== key) cache[slot] = { key, result: compute() };
  return cache[slot].result;
}

function judgeBoth(obs, { preview = false } = {}) {
  const input = { buildings: state.buildings, position: obs.point, accuracy: obs.fix.accuracy };
  const posKey = `${obs.point.map((v) => v.toFixed(1))}|${obs.fix.accuracy.toFixed(1)}`;
  const position = preview ? cached('position', posKey, () => judge(input)) : judge(input);
  let heading = null;
  if (obs.localHeading !== null) {
    if (preview) {
      const h = Math.round(obs.localHeading / 2) * 2;
      heading = cached('heading', `${posKey}|${h}`, () => judge({ ...input, heading: h }));
    } else {
      heading = judge({ ...input, heading: obs.localHeading });
    }
  }
  return { position, heading };
}

// Location wins the building; heading can only shorten that building's wait.
const currentTest = () => testContext({ mode: state.mode === 'map' ? 'gps' : state.mode, placement: state.placement, blind: false }, state.area.anchor);
const currentOpenings = () => state.visits.filter((v) => v.kind === 'open' && testContext(v, state.area.anchor) === currentTest());
const visitedBuilding = (v) => state.buildingGuide[v.buildingId] ? v.buildingId : null;
function openedKeys() {
  const opened = new Set(currentOpenings().map(visitedBuilding).filter(Boolean));
  // The field QR is handed out inside the gate, so its guide is available without a GPS reading.
  if (fieldTest) opened.add('daehanmun');
  return opened;
}

let previewAction = null;

function renderMapSheet(obs) {
  if (activeGuide || locationEntry) {
    $('#map-sheet').hidden = true;
    previewAction = null;
    return;
  }
  let main = '';
  let sub = '';
  let action = null;
  const buildingSelected = Boolean(selectedBuilding && !state.placing);
  if (buildingSelected) {
    main = buildingName(selectedBuilding);
    sub = copy().nearby;
    if (preview && state.mode === 'sim') action = { label: copy().tryHere, run: () => stepInto(selectedBuilding) };
  } else if (state.gps.denied && state.mode === 'gps') {
    main = copy().denied;
  } else if (preview && state.mode === 'gps' && obs && !state.placing) {
    const far = farFromLayout(obs);
    if (far) [main, sub, action] = far;
  }
  $('#map-sheet').hidden = !main;
  $('#map-sheet').classList.toggle('building-preview', buildingSelected);
  $('#preview-close').hidden = !buildingSelected;
  if ($('#preview-main').textContent !== main) $('#preview-main').textContent = main;
  if ($('#preview-sub').textContent !== sub) $('#preview-sub').textContent = sub;
  $('#preview-sub').hidden = !sub;
  $('#preview-action').hidden = !action;
  previewAction = action?.run ?? null;
  if (action && $('#preview-action').textContent !== action.label) $('#preview-action').textContent = action.label;
}

function closeBuildingPreview(event) {
  const building = selectedBuilding;
  selectedBuilding = null;
  view.select(null);
  renderMapSheet(observe());
  if (event.type === 'keydown' || event.detail === 0) {
    document.querySelector(`.building-label[data-building="${building}"]`)?.focus({ preventScroll: true });
  }
}

function refresh() {
  const obs = observe();
  if (locationEntry === 'pending') {
    if (state.gps.denied) showLocationEntry('denied');
    else if (state.gps.error || (obs && obs.fix.accuracy > POOR_ACCURACY)) showLocationEntry('failed');
    else if (obs) showLocationEntry(null);
  }
  if (locationEntry === 'failed' && obs?.fix.accuracy <= POOR_ACCURACY) showLocationEntry(null);
  const usable = obs && !activeGuide && !state.placing && !document.hidden && !$('#map').inert &&
    !document.querySelector('dialog[open]:not([data-stage="compact"])') &&
    obs.fix.accuracy <= POOR_ACCURACY && !farFromLayout(obs);
  const { current, p, aimed } = usable ? locateBuilding(judgeBoth(obs, { preview: true })) : { current: null, p: 0, aimed: false };
  const ready = dwell.update(current, Date.now(), aimed ? AREA_DEFAULTS.aimedSpeedup : 1);
  const opened = openedKeys();
  view.setVisited(opened);
  view.setPosition(obs && { point: obs.point, accuracy: obs.fix.accuracy });
  renderMapSheet(obs);
  if (ready && !opened.has(ready)) openBuilding(ready, obs, p, aimed);
}

// Sensor events arrive many times a second; redraw at most ~5 times a second.
let refreshQueued = false, lastRefresh = 0;
function scheduleRefresh() {
  if (refreshQueued) return;
  refreshQueued = true;
  setTimeout(() => {
    refreshQueued = false;
    lastRefresh = performance.now();
    refresh();
  }, Math.max(0, 200 - (performance.now() - lastRefresh)));
}
// The dwell, ages and staleness move on even without sensor events (a still visitor, a simulated point).
setInterval(() => state.area && scheduleRefresh(), 500);

// ---- sensors ----------------------------------------------------------------

const GPS_ERRORS = { 1: '위치 권한이 거부됐어요 — 안내대로 허용한 뒤 새로고침해 주세요', 2: '위치를 확인할 수 없어요', 3: '위치 응답이 늦어요 — 계속 시도 중' };
const POOR_ACCURACY = 50; // meters; beyond this no building can be told apart
const FAR_FROM_LAYOUT = 500; // meters from the layout centre; beyond this nothing opens
const CACHED_FIX_AGE = 120_000; // ms by the fix's own clock; generous for clock skew
const GPS_RETRIED = '위치를 다시 요청했어요 — 잠시 기다려 주세요';
const PLACE_MAX_ACCURACY = 30; // meters; centering the layout on a worse fix misplaces it

function startGps() {
  if (state.gps.stop) return;
  if (!window.isSecureContext) {
    state.gps.error = 'HTTPS 주소에서만 위치를 쓸 수 있어요';
    return;
  }
  state.gps.watchedAt = Date.now();
  state.gps.stop = watchPosition(
    (fix) => {
      if (document.hidden) return;
      // After the page was hidden, a fix stamped no later than the last one seen before
      // hiding is a cached pre-lock position (iOS replays it on resume): ignore it.
      if (fix.at <= state.gps.staleBefore) return;
      // A first fix stamped minutes ago is a cached position handed over at start-up. Drop it
      // once only, so a phone with a wrong clock still gets positions after that.
      if (!state.gps.lastAt && !state.gps.droppedCached && Date.now() - fix.at > CACHED_FIX_AGE) {
        state.gps.droppedCached = true;
        state.gps.staleBefore = Math.max(state.gps.staleBefore, fix.at); // a restarted watch may hand it over again
        return;
      }
      state.gps.lastAt = fix.at;
      state.gps.lastFixAt = fix.receivedAt;
      state.gps.fix = fix;
      state.gps.error = null;
      state.gps.denied = false;
      if (!state.gps.centered) {
        state.gps.centered = true;
        const point = toLocal(state.placement, fix);
        if (dist(point, [0, 0]) < 2000 && !locationEntry && storySheet.stage() !== 'compact') view.panTo(point);
      }
      scheduleRefresh();
    },
    (err) => {
      state.gps.error = GPS_ERRORS[err.code] ?? err.message;
      if (err.code === 1) {
        // denied: the watch is dead; a later tap on ◎ or a mode switch retries
        state.gps.stop?.();
        state.gps.stop = null;
        state.gps.denied = true;
      }
      scheduleRefresh();
    },
  );
}

function stopGps() {
  state.gps.stop?.();
  Object.assign(state.gps, { stop: null, fix: null, error: null, denied: false, centered: false, lastAt: 0, staleBefore: 0, droppedCached: false, watchedAt: 0, lastFixAt: 0 });
}

// A watch can go quiet without any error (e.g. after the page sat in the background). Restart one
// that has delivered nothing for MAX_FIX_AGE. A new watch first hands over the last known position
// with its old timestamp (as on resume), so everything up to the last fix seen counts as stale.
function restartQuietGps() {
  if (!state.gps.stop || Date.now() - Math.max(state.gps.lastFixAt, state.gps.watchedAt) <= MAX_FIX_AGE) return false;
  state.gps.stop();
  state.gps.stop = null;
  state.gps.staleBefore = Math.max(state.gps.staleBefore, state.gps.lastAt);
  state.gps.error = null; // a new attempt: an old "응답이 늦어요" no longer describes it
  startGps();
  return true;
}

// Must be called synchronously inside a tap handler (iOS permission prompt).
function startCompass() {
  if (state.compass.stop) return;
  requestHeadingPermission().then((perm) => {
    if (state.mode !== 'gps') return;
    if (perm !== 'granted') {
      state.compass.denied = true;
      return scheduleRefresh();
    }
    state.compass.denied = false;
    state.compass.startedAt ||= Date.now();
    state.compass.stop ??= watchHeading((h) => {
      const declination = state.area.declination ?? 0;
      state.compass.reading = { ...h, magnetic: h.value, value: normDeg(h.value + declination), declination, at: Date.now() };
      scheduleRefresh();
    });
  });
}

function stopCompass() {
  state.compass.stop?.();
  Object.assign(state.compass, { stop: null, reading: null, startedAt: 0 });
}

function setMode(mode) {
  state.mode = mode;
  document.body.classList.toggle('mode-gps', mode === 'gps');
  for (const option of document.querySelectorAll('input[name="mode"]')) option.checked = option.value === mode;
  if (mode === 'gps') {
    startCompass();
    startGps();
  } else {
    stopGps();
    stopCompass();
  }
  rearm();
  refresh();
}

const locationCopy = {
  ko: {
    intro: ['발길 가는 대로 둘러보세요', '가까이 있는 건물의 이야기를 보여드리기 위해 현재 위치가 필요해요.', '현재 위치 사용하기'],
    pending: ['현재 위치를 확인하고 있어요', '잠시만 기다려 주세요.'],
    failed: ['현재 위치를 찾지 못했어요', '하늘이 트인 곳에서 다시 시도해 보세요.', '위치 다시 확인하기'],
    denied: ['위치 사용이 꺼져 있어요', '브라우저의 사이트 설정에서 위치를 허용한 뒤 다시 시도해 주세요.', '위치 다시 확인하기'],
  },
  en: {
    intro: ['Explore at your own pace', 'Use your current location to see stories about nearby buildings.', 'Use my location'],
    pending: ['Finding your location', 'This may take a moment.'],
    failed: ['We couldn’t find your location', 'Try again somewhere with a clearer view of the sky.', 'Try again'],
    denied: ['Location access is off', 'Allow location access in your browser’s site settings, then try again.', 'Try again'],
  },
};

function showLocationEntry(stage) {
  locationEntry = stage;
  $('#location-entry').hidden = !stage;
  if (!stage) return;
  const [title, message, action] = locationCopy[language][stage];
  $('#location-entry-title').textContent = title;
  $('#location-entry-message').textContent = message;
  $('#location-entry-intro').hidden = stage !== 'intro';
  $('#location-entry-action').hidden = !action;
  if (action) $('#location-entry-action').textContent = action;
  renderMapSheet(observe());
}

function requestLocation() {
  if (locationEntry === 'pending') return;
  if (storySheet.stage() === 'compact') storySheet.close();
  if (activeGuide) closeGuide();
  selectedBuilding = null;
  view.select(null);
  stopGps();
  showLocationEntry('pending');
  setMode('gps');
}

// ---- opening an area -------------------------------------------------------

const makeId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const summarize = (r) => r && { best: r.best, ranked: r.ranked, margin: r.margin, sigma: r.sigma };

// FNV-1a of the building data: ties each record to the exact geometry it was judged on.
function hashText(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(16).padStart(8, '0');
}

// Records the moment a building opens (raw position and heading, both judgments, every parameter —
// enough to re-judge offline later), redraws, and shows its card.
function openBuilding(key, obs, p, aimed) {
  const j = judgeBoth(obs);
  const record = {
    id: makeId(),
    kind: 'open',
    at: new Date(obs.at).toISOString(),
    mode: state.mode,
    fix: { ...obs.fix, ageMs: obs.at - obs.fix.receivedAt },
    heading: obs.heading && { ...obs.heading, ageMs: obs.at - obs.heading.at },
    placement: structuredClone(state.placement),
    area: { id: state.area.id, hash: state.areaHash },
    paramsVersion: PARAMS_VERSION,
    params: structuredClone(JUDGE_DEFAULTS),
    zoneParams: structuredClone(ZONE_DEFAULTS),
    areaParams: structuredClone(AREA_DEFAULTS),
    judgments: { position: summarize(j.position), heading: summarize(j.heading) },
    used: 'position', // which judgment picked the building
    aimed, // the heading agreed at that moment, so the dwell ran faster
    buildingId: key,
    placeId: key,
    placeP: p, // the building's position-only chance in the live judgment that opened it
    blind: false,
  };
  state.visits.push(record);
  view.setVisited(openedKeys());
  persist(record);
  navigator.vibrate?.(80);
  showGuide(key);
}

// ---- persistence ---------------------------------------------------------------

// Writes queue here and leave only after a successful save; failures retry on
// the next write or when the page comes back. The count shows in the status line.
const unsaved = new Map(); // record id → snapshot
let flushing = false, flushAgain = false, warnedStorage = false, persistenceAsked = false;
const unsavedCount = () => unsaved.size;

function persist(record) {
  unsaved.set(record.id, { ...record }); // snapshot: a later edit queues a newer one
  flush();
}

let resetGeneration = 0; // a reset stops a flush that is still working through old items

async function flush() {
  if (flushing) return (flushAgain = true);
  flushing = true;
  const generation = resetGeneration;
  if (!persistenceAsked) {
    persistenceAsked = true;
    requestPersistence();
  }
  for (const [id, snap] of [...unsaved]) {
    if (generation !== resetGeneration) break;
    try {
      await saveVisit(snap);
      if (unsaved.get(id) === snap) unsaved.delete(id);
    } catch {}
  }
  flushing = false;
  if (flushAgain) {
    flushAgain = false;
    return flush();
  }
  if (unsavedCount() && !warnedStorage) {
    warnedStorage = true;
    toast(language === 'en' ? 'Your visit has not been saved yet.' : '방문 기록을 아직 저장하지 못했어요.');
  }
  scheduleRefresh();
  if ($('#records').open) renderStats(); // its unsaved warning must not outlive the save
}

const localStamp = (d = new Date()) => {
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`;
};

// Storage must never block the app: openings recorded before this resolves are merged in. A failed
// load is retried when the page comes back, and export says when stored records are missing.
let visitsLoaded = false;
function loadStoredVisits() {
  const loadedFor = resetGeneration;
  return loadVisits()
    .then((loaded) => {
      if (loadedFor !== resetGeneration) return; // reset while loading: the old records are gone
      const fresh = new Set(state.visits.map((v) => v.id));
      state.visits = [...loaded.filter((v) => !fresh.has(v.id)), ...state.visits];
      visitsLoaded = true;
      refresh();
    })
    .catch(() => toast('저장된 기록을 불러오지 못했어요 — 다시 시도할게요. 이 브라우저에서는 저장이 안 될 수 있어요'));
}

// Share sheet on phones (AirDrop, Files, messengers); plain download elsewhere.
function exportVisits() {
  if (!visitsLoaded) {
    loadStoredVisits();
    if (!state.visits.length) return toast('저장된 기록을 아직 못 불러왔어요 — 잠시 뒤 다시 눌러 주세요');
    toast('저장된 이전 기록을 못 불러와서 이번 세션 기록만 내보내요');
  }
  if (!state.visits.length) return toast('내보낼 기록이 없어요');
  const payload = exportPayload(state.area, state.visits);
  const file = new File([JSON.stringify(payload, null, 1)], `gps-test-${state.area.id}-${localStamp()}.json`, { type: 'application/json' });
  if (navigator.canShare?.({ files: [file] })) {
    return navigator.share({ files: [file], title: file.name }).catch((e) => {
      if (e.name === 'AbortError') return; // user closed the share sheet
      toast('공유하지 못해 파일로 내려받아요');
      download(file);
    });
  }
  download(file);
}

function download(file) {
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(file), download: file.name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

// [headline, how to fix, one-tap action] when the visitor is nowhere near the layout, else null.
// Nothing opens there: it would be judged against a layout kilometres away.
function farFromLayout(obs) {
  const away = dist(obs.point, [0, 0]);
  if (away <= FAR_FROM_LAYOUT) return null;
  const headline = `${isReal(state.placement) ? state.area.name : '옮긴 배치'}에서 ${(away / 1000).toFixed(1)}km 떨어져 있어요`;
  if (state.mode === 'sim') return [headline, '건물 가까이를 탭하세요'];
  // At the real palace with a park layout still set: offer the way back, not another move.
  if (!isReal(state.placement) && dist(toLocal(realPlacement(), obs.fix), [0, 0]) <= FAR_FROM_LAYOUT) {
    return [headline, `지금 ${state.area.name} 근처예요 — 배치를 실제 위치로 되돌리세요`, { label: `${state.area.name} 실제 위치로 되돌리기`, run: resetPlacement }];
  }
  const fix = isReal(state.placement) ? '동네에서 체험하려면 건물 배치를 내 주변으로 옮기세요' : '여기서 체험하려면 배치를 내 주변으로 다시 옮기세요';
  return [headline, fix, { label: '내 주변으로 건물 배치 옮기기', run: moveLayoutHere }];
}

// One tap from "far from the layout" to a usable layout: open the bar and centre it on the visitor.
function moveLayoutHere() {
  startPlacing();
  placeOnMe();
}

const paragraph = (text) => Object.assign(document.createElement('p'), { textContent: text });
const buildingName = (id) => language === 'en' ? state.englishGuide[id].name : state.buildings.find((b) => b.id === id).name;
const externalLink = (href, textContent) => Object.assign(document.createElement('a'), { href, textContent, target: '_blank', rel: 'noopener' });

function renderGuide(id) {
  const entry = language === 'en' ? state.englishGuide[id] : state.buildingGuide[id];
  const photoContainer = $('#card-photo');
  const figure = document.createElement('figure');
  const credit = $('#card-photo-credit');
  credit.replaceChildren();
  credit.hidden = true;
  photoContainer.replaceChildren(figure);
  const retryPhoto = () => {
    credit.hidden = true;
    const retry = Object.assign(document.createElement('button'), {
      className: 'secondary', type: 'button', textContent: copy().retryPhoto,
    });
    retry.addEventListener('click', () => requestPhoto(true));
    figure.replaceChildren(paragraph(copy().noPhoto), retry);
  };
  const showPhoto = (catalog, retry = false) => {
    if (photoContainer.firstElementChild !== figure) return;
    const photo = catalog?.[id];
    if (!photo) return retryPhoto();
    const image = Object.assign(document.createElement('img'), { alt: buildingName(id) });
    image.addEventListener('error', () => {
      if (photoContainer.firstElementChild !== figure) return;
      retryPhoto();
    }, { once: true });
    credit.replaceChildren(`${copy().photo}: `, externalLink(photo.page, photo.author), ' · ', photo.licenseUrl ? externalLink(photo.licenseUrl, photo.license) : photo.license);
    credit.hidden = false;
    const url = new URL(`../${photo.file}`, import.meta.url);
    if (retry) url.searchParams.set('retry', Date.now());
    image.src = url.href;
    figure.replaceChildren(image);
  };
  function requestPhoto(retry = false) {
    if (state.photos?.[id]) return showPhoto(state.photos, retry);
    figure.replaceChildren(paragraph(copy().loadingPhoto));
    loadPhotoCatalog().then((catalog) => showPhoto(catalog, retry));
  }
  requestPhoto();
  $('#card-name').textContent = buildingName(id);
  $('#card-summary').textContent = entry.summary;
  $('#card-body').replaceChildren(...entry.paragraphs.map(paragraph));
}

function showGuide(id, { expanded = false, addHistory = true, compactGuide = false } = {}) {
  if (storySheet.stage() === 'compact') storySheet.close();
  if (activeGuide !== id) renderGuide(id);
  activeGuide = id;
  selectedBuilding = id;
  view.select(id);
  rearm();
  if (expanded) {
    guideSheet.expand({ hideGrip: !compactGuide });
    if (addHistory) history.pushState({ guide: id, compactGuide }, '');
  } else {
    guideSheet.compact();
    $('#card-name').focus({ preventScroll: true });
  }
  renderMapSheet(observe());
}

function leaveGuide() {
  if (guideSheet.stage() === 'expanded' && history.state?.guide) history.back();
  else closeGuide();
}

function closeGuide() {
  activeGuide = null;
  selectedBuilding = null;
  view.select(null);
  rearm();
  guideSheet.close();
  refresh();
}

function showStory({ addHistory = true } = {}) {
  if (!copy().storyEntry || storySheet.stage() === 'expanded') return;
  rearm();
  storySheet.expand();
  if (addHistory) history.pushState({ story: true }, '');
}

function leaveStory({ compact = false, keyboard = false } = {}) {
  if (storySheet.stage() === 'closing') return;
  if (history.state?.story) {
    returnToCompactStory = compact;
    returnStoryFocus = keyboard;
    history.back();
  } else {
    closeStory(keyboard);
  }
}

function closeStory(keyboard = false) {
  storySheet.close({ animate: true }).then(() => {
    if (keyboard && storySheet.stage() === 'closed' && !activeGuide) {
      $('.story-map-btn').focus({ preventScroll: true });
    }
    rearm();
    refresh();
  });
}

function updateLanguage() {
  const strings = copy();
  document.documentElement.lang = language;
  document.title = strings.brand;
  for (const el of document.querySelectorAll('[data-copy]')) el.textContent = strings[el.dataset.copy];
  $('#map').setAttribute('aria-label', strings.map);
  $('#language-current').textContent = strings.language;
  $('#open-settings').setAttribute('aria-label', strings.settings);
  $('.story-map-btn').hidden = !strings.storyEntry;
  $('#preview-close').setAttribute('aria-label', language === 'en' ? 'Close building selection' : '건물 선택 닫기');
  if (!strings.storyEntry && storySheet.stage() === 'compact') storySheet.close();
  if (locationEntry) showLocationEntry(locationEntry);
  for (const button of document.querySelectorAll('[data-language]')) {
    button.setAttribute('aria-pressed', String(button.dataset.language === language));
  }
  if (state.area) {
    view.setLanguage(buildingName, strings);
    if (activeGuide) {
      renderGuide(activeGuide);
      guideSheet.updateLabels();
    }
    renderMapSheet(observe());
  }
}

// ---- toast and records ------------------------------------------------------

let toastTimer;
function toast(text, ok = false) {
  const el = $('#toast');
  // An open modal dialog sits in the top layer above any z-index: show the toast inside it.
  const host = document.querySelector('dialog[open]:not([data-stage="compact"])') ?? document.body;
  if (el.parentElement !== host) host.append(el);
  el.textContent = text;
  el.className = ok ? 'toast ok' : 'toast';
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), 2500);
}

const testLabel = ({ mode, realPlacement, blind }) =>
  `${mode === 'gps' ? '현장 GPS' : '시뮬레이션'} · ${realPlacement ? '실제 위치' : '옮긴 배치'}${blind ? ' · 촬영 테스트(이전 방식)' : ''}`;

function renderStats() {
  const byTest = statsByTest(state.visits, state.area.anchor);
  const current = currentTest();
  const line = (text, strong = false) => Object.assign(document.createElement(strong ? 'strong' : 'p'), { textContent: text });
  const here = { mode: state.mode, realPlacement: isReal(state.placement), blind: false };
  const lines = [line(`이번 체험(${testLabel(here)}) — 열린 곳 ${openedKeys().size} / ${state.buildings.length}`, true)];
  // Earlier runs (e.g. the park before the palace, or photo shots from before) stay readable here.
  const others = Object.entries(byTest).filter(([key]) => key !== current);
  if (others.length) lines.push(line('다른 체험', true));
  for (const [, t] of others) {
    const since = new Date(t.firstAt).toLocaleString([], { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    lines.push(line(`${testLabel(t)} (${since}부터) — ${[t.opened.length && `열린 곳 ${t.opened.length}`, t.shots && `촬영 ${t.shots}장`].filter(Boolean).join(' · ')}`));
  }
  if (unsavedCount()) lines.push(line(`⚠︎ 아직 저장되지 않은 항목 ${unsavedCount()}건 — 내보내기로 보관하세요`));
  $('#stats').replaceChildren(...lines);
}

function renderRecords() {
  renderStats();
  const firstOpen = new Map();
  for (const v of currentOpenings()) {
    const id = visitedBuilding(v);
    if (id && !firstOpen.has(id)) firstOpen.set(id, v);
  }
  $('#record-list').replaceChildren(...[...firstOpen].map(([id, entry]) => {
    const li = document.createElement('li');
    const time = new Date(entry.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const button = Object.assign(document.createElement('button'), { type: 'button', textContent: `${buildingName(id)} · ${time}` });
    button.addEventListener('click', () => {
      $('#records').close();
      showGuide(id, { expanded: true });
    });
    li.append(button);
    return li;
  }));
}

function enterMap() {
  $('#map').inert = false;
  $('body > .bar').inert = false;
  showLocationEntry('intro');
  view.fit({ bottom: $('#location-entry').offsetHeight });
  setMode(preview ? 'sim' : 'map');
  $('#start-note').hidden = true;
}

function bindControls() {
  const picker = $('#language');
  $('body > .bar .language-slot').append(picker);
  picker.hidden = false;
  $('#open-settings').hidden = !preview;
  for (const button of picker.querySelectorAll('[data-language]')) {
    button.addEventListener('click', () => {
      language = button.dataset.language;
      saveSetting('language', language);
      updateLanguage();
      picker.open = false;
      picker.querySelector('summary').focus();
    });
  }
  document.addEventListener('click', (event) => {
    if (!picker.contains(event.target)) picker.open = false;
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && picker.open) {
      picker.open = false;
      picker.querySelector('summary').focus();
    }
  });
  $('#location-entry-action').addEventListener('click', requestLocation);
  $('#location-entry-map-only').addEventListener('click', () => {
    showLocationEntry(null);
    setMode(preview ? 'sim' : 'map');
  });
  $('.story-map-btn').addEventListener('click', () => storySheet.compact());
  $('#preview-action').addEventListener('click', () => previewAction?.());
  $('#preview-close').addEventListener('click', closeBuildingPreview);
  $('#map-sheet').addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || $('#preview-close').hidden) return;
    event.preventDefault();
    closeBuildingPreview(event);
  });
  new ResizeObserver(() => {
    document.body.style.setProperty('--sheet-height', `${$('#map-sheet').offsetHeight}px`);
  }).observe($('#map-sheet'));
  new ResizeObserver(() => {
    document.body.style.setProperty('--entry-height', `${$('#location-entry').offsetHeight}px`);
  }).observe($('#location-entry'));
  window.addEventListener('popstate', (event) => {
    if (storySheet.stage() === 'expanded' && !event.state?.story) {
      if (returnToCompactStory) storySheet.compact();
      else closeStory(returnStoryFocus);
      returnToCompactStory = false;
      returnStoryFocus = false;
    }
    if (returnToCompactGuide && activeGuide && !event.state?.guide) {
      returnToCompactGuide = false;
      guideSheet.compact();
    } else if (event.state?.guide && !$('#map').inert && openedKeys().has(event.state.guide)) {
      showGuide(event.state.guide, { expanded: true, addHistory: false, compactGuide: event.state.compactGuide });
    } else if (activeGuide) {
      closeGuide();
    }
    if (event.state?.story && !$('#map').inert) showStory({ addHistory: false });
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) rearm();
    if (document.hidden && state.gps.fix) {
      // The visitor may walk while the screen is off; never judge with the pre-lock position.
      state.gps.staleBefore = state.gps.lastAt;
      state.gps.fix = null;
    }
    if (!document.hidden && state.mode === 'gps') restartQuietGps(); // a denied (dead) watch waits for ◎
    if (!document.hidden && unsavedCount()) flush(); // iOS may have dropped the storage connection
    if (!document.hidden && !visitsLoaded) loadStoredVisits();
  });
  $('#open-settings').addEventListener('click', () => {
    if (activeGuide) closeGuide();
    stopPlacing();
    $('#settings').showModal();
  });
  $('#progress').addEventListener('click', () => {
    $('#settings').close();
    renderRecords();
    $('#records').showModal();
  });
  for (const radio of document.querySelectorAll('input[name="mode"]')) {
    radio.addEventListener('change', (e) => setMode(e.target.value));
  }
  $('#accuracy').addEventListener('input', (e) => {
    state.sim.accuracy = Number(e.target.value);
    $('#accuracy-out').textContent = e.target.value;
    refresh();
  });
  $('#place-start').addEventListener('click', startPlacing);
  $('#place-done').addEventListener('click', stopPlacing);
  $('#place-here').addEventListener('click', placeOnMe);
  // Dragging the slider redraws at most once per frame and saves when released.
  let rotateFrame = 0;
  $('#rotation').addEventListener('input', (e) => {
    state.placement = { ...state.placement, rotationDeg: Number(e.target.value) };
    $('#rotation-out').textContent = e.target.value;
    rotateFrame ||= requestAnimationFrame(() => {
      rotateFrame = 0;
      setPlacement(state.placement, { save: false });
    });
  });
  $('#rotation').addEventListener('change', () => saveSetting(placementKey(), state.placement));
  $('#place-reset').addEventListener('click', resetPlacement);
  $('#export').addEventListener('click', exportVisits);
  $('#reset').addEventListener('click', () => {
    if (!confirm('열린 곳과 기록을 모두 지울까요? 내보내지 않은 기록은 되돌릴 수 없어요.')) return;
    state.visits = [];
    resetGeneration++;
    unsaved.clear();
    clearAll().catch(() => toast('저장된 기록을 지우지 못했어요'));
    rearm();
    refresh();
  });
}

async function fetchJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url} ${res.status}`);
  return res.json();
}

let photoCatalogRequest;
function loadPhotoCatalog() {
  // Keep the last successful list. A network error must not suppress photos for the visit.
  photoCatalogRequest ??= fetchJson('data/building-photos.json')
    .then((catalog) => (state.photos = catalog))
    .catch(() => null)
    .finally(() => { photoCatalogRequest = null; });
  return photoCatalogRequest;
}

async function start() {
  bindControls();
  updateLanguage();
  if (history.state?.guide || history.state?.story) history.replaceState(null, '');
  let area, mapDetails, buildingGuide, englishGuide;
  try {
    [area, mapDetails, buildingGuide, englishGuide] = await Promise.all([
      fetchJson('data/deoksugung.json'),
      fetchJson('data/deoksugung-map.json'),
      fetchJson('data/building-guide.json'),
      fetchJson('data/building-guide-en.json'),
      loadPhotoCatalog(),
    ]);
  } catch {
    $('#start-note').textContent = copy().loadError;
    $('#start-note').dataset.error = 'true'; // the slow-start watchdog keeps this specific message
    return;
  }
  state.area = area;
  state.mapDetails = mapDetails;
  state.areaHash = hashText(JSON.stringify(area.buildings));
  state.buildings = withZones(area.buildings);
  state.buildingGuide = buildingGuide;
  state.englishGuide = englishGuide;
  loadStoredVisits();
  const saved = loadSetting(placementKey(), null);
  setPlacement(validPlacement(saved) ? saved : realPlacement());
  enterMap();
}

// Any start-up failure (e.g. a cached old page mixed with new code right after a deploy)
// leaves a visible recovery message.
start().catch((e) => {
  console.error(e);
  // Most often a mix of new and stale cached files right after a deploy: refetch and reload once
  // (index.html's gpsTestSelfHeal). If that already happened, show the error instead.
  if (window.gpsTestSelfHeal?.()) return;
  $('#start-note').textContent = copy().loadError;
  $('#start-note').dataset.error = 'true'; // the slow-start watchdog keeps this specific message
});
