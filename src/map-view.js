// Leaflet display. Geometry stays in the placement's local metre coordinates.
import { centroid, pointInPolygon, rotate } from './geo.js';
import { fromView, screenBearing, toView, turnFor } from './camera.js';

const L = window.L;
const blue = '#1657c6';
const footprint = { color: '#a7967f', weight: 1, fillColor: '#d0c4ae', fillOpacity: 1 };
const palaceGround = { color: '#a9b9a4', weight: 1, fillColor: '#e0e9d9', fillOpacity: 1, interactive: false };
const plaza = { color: '#eee2c9', weight: 0.6, fillColor: '#f9efda', fillOpacity: 1, interactive: false };
const water = { ...plaza, fillColor: '#bfd9d8' };
const planting = { ...plaza, color: '#b7caac', fillColor: '#c6d7ba' };
const walkway = { color: '#fcf3df', weight: 5.5, interactive: false };
const passage = { ...walkway, weight: 3.6 };
const gardenFence = { color: '#a1b098', weight: 1, interactive: false };
const leaderStyle = { color: '#637467', weight: 1, interactive: false };
const selectedFootprint = { color: blue, weight: 2, fillColor: blue, fillOpacity: 0.42 };
const visitedFootprint = { opacity: 0, fillOpacity: 0 };
// Heading-up eases toward the compass every frame instead of jumping at each reading.
const TURN_EASE_MS = 140; // time constant: about two thirds of a change shows within this time
const TURN_START = 1.5; // degrees: a settled map ignores smaller compass wobble
const TURN_SETTLE = 0.2; // degrees: close enough to stop easing
const signedGap = (to, from) => ((to - from + 540) % 360) - 180;
const crs = L.extend({}, L.CRS.Simple, {
  scale: (zoom) => 2 ** (zoom - 17),
  zoom: (scale) => Math.log2(scale) + 17,
});

const labelSides = {
  seokjojeon: [-19, -1], junmyeongdang: [-17, -1], jeukjodang: [12, -1],
  seogeodang: [0, 1], jeonggwanheon: [15, -1], deokhongjeon: [1, 0],
  hamnyeongjeon: [17, 1], junghwajeon: [-12, 1], 'junghwajeon-haenggak': [9, 1],
  junghwamun: [-15, 1], gwangmyeongmun: [12, 1], daehanmun: [0, 1], dondeokjeon: [0, -1],
  'mmca-deoksugung': [0, 1],
};

function rectangleFits(center, halfSize, polygon) {
  const { x, y } = halfSize;
  return [-x, 0, x].every((dx) => [-y, 0, y].every((dy) =>
    pointInPolygon([center.x + dx, center.y + dy], polygon)));
}

function interiorLabelCenter(anchor, bounds, size, polygon) {
  const half = size.divideBy(2).add([1, 1]);
  if (bounds.getSize().x < 2 * half.x || bounds.getSize().y < 2 * half.y) return null;
  const middle = bounds.getCenter();
  const candidates = [anchor, middle];
  const sample = (min, max) => [0.5, 0.25, 0.75, 0, 1].map((fraction) => min + (max - min) * fraction);
  for (const x of sample(bounds.min.x + half.x, bounds.max.x - half.x)) {
    for (const y of sample(bounds.min.y + half.y, bounds.max.y - half.y)) {
      candidates.push(L.point(x, y));
    }
  }
  const points = polygon.map(({ x, y }) => [x, y]);
  return candidates.find((point) => rectangleFits(point, half, points)) ?? null;
}

function outerLabelPositions(anchor, edge, half, [offsetX, vertical]) {
  const preferred = vertical ? [0, vertical] : [Math.sign(offsetX), 0];
  const directions = [preferred, [-preferred[1], preferred[0]], [preferred[1], -preferred[0]], [-preferred[0], -preferred[1]]];
  const middle = edge.getCenter();
  const candidates = [];
  for (const [rank, [dx, dy]] of directions.entries()) {
    for (const gap of [5, 11, 20, 32]) {
      for (const shift of [0, -9, 9, -18, 18, -30, 30, -46, 46]) {
        const center = dy
          ? L.point(anchor.x + (rank === 0 ? offsetX : 0) + shift, (dy < 0 ? edge.min.y : edge.max.y) + dy * (gap + half.y))
          : L.point((dx < 0 ? edge.min.x : edge.max.x) + dx * (gap + half.x), middle.y + shift);
        candidates.push({ center, rank, gap, shift });
      }
    }
  }
  return candidates.sort((a, b) => (a.rank * 6 + a.gap + Math.abs(a.shift) / 2) - (b.rank * 6 + b.gap + Math.abs(b.shift) / 2));
}

function labelLeader(edge, label, center) {
  const closest = (bounds, point) => L.point(
    Math.max(bounds.min.x, Math.min(bounds.max.x, point.x)),
    Math.max(bounds.min.y, Math.min(bounds.max.y, point.y)),
  );
  const from = closest(edge, center);
  return [from, closest(label, from)];
}

const IDLE_RETURN_MS = 4000; // after the visitor stops moving the map by hand, it goes back to its home view

export function createMapView(el, { onMapClick, onBuildingClick, onLocate, onTurn, onIdle }) {
  const map = L.map(el, { crs, zoomControl: false, minZoom: 14, maxZoom: 21, zoomSnap: 0.05 });
  map.attributionControl.setPrefix(false);
  map.attributionControl.addAttribution('© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors');
  const heritageCredit = (name) => `<a href="https://royal.khs.go.kr/ROYAL/contents/R701000000.do?schGroupCode=dsg">${name}</a>`;
  let heritageName = null;

  // The north arrow doubles as the north-up / heading-up toggle, enabled while there is a compass.
  const north = L.control({ position: 'topright' });
  north.onAdd = () => {
    const button = L.DomUtil.create('button', 'map-north');
    button.type = 'button';
    button.textContent = 'N';
    button.disabled = true;
    button.setAttribute('aria-pressed', 'false');
    L.DomEvent.disableClickPropagation(button);
    L.DomEvent.on(button, 'click', onTurn);
    return button;
  };
  north.addTo(map);
  const northButton = north.getContainer();

  const locate = L.control({ position: 'bottomleft' });
  locate.onAdd = () => {
    const button = L.DomUtil.create('button', 'locate-btn');
    button.type = 'button';
    L.DomEvent.disableClickPropagation(button);
    L.DomEvent.on(button, 'click', onLocate);
    return button;
  };
  locate.addTo(map);
  const locateButton = locate.getContainer();
  new ResizeObserver(() => map.invalidateSize({ pan: false })).observe(el);

  const buildingsLayer = L.layerGroup().addTo(map);
  const illustrationsPane = map.createPane('visitIllustrations');
  illustrationsPane.style.zIndex = 550; // Above footprints, below building labels.
  const illustrationsLayer = L.layerGroup().addTo(map);
  map.createPane('visitorHeading').style.zIndex = 574; // the facing beam, just under the dot
  map.createPane('visitorPosition').style.zIndex = 575;
  const positionLayer = L.layerGroup().addTo(map);
  const beam = L.marker([0, 0], {
    pane: 'visitorHeading', interactive: false, keyboard: false,
    icon: L.divIcon({ className: 'visitor-heading', iconSize: [88, 88], html: `<svg viewBox="-44 -44 88 88" aria-hidden="true">
      <defs><radialGradient id="visitor-beam" cx="0" cy="0" r="44" gradientUnits="userSpaceOnUse">
        <stop offset="0.2" stop-color="${blue}" stop-opacity="0.7"/><stop offset="1" stop-color="${blue}" stop-opacity="0.05"/></radialGradient></defs>
      <path d="M0 0 L-22 -38.1 A44 44 0 0 1 22 -38.1 Z" fill="url(#visitor-beam)"/></svg>` }),
  });
  const dot = L.circleMarker([0, 0], { pane: 'visitorPosition', radius: 7, color: '#fff', weight: 2, fillColor: blue, fillOpacity: 1, interactive: false });
  let placement, boundary, buildings = new Map(), selected = null, fix = null;
  let home = null; // { zoom, center } the view the map returns to after the visitor looks around
  let facing = null; // true bearing the visitor faces while the compass is fresh, else null
  let turn = 0; // degrees the ground is turned before the camera: 0 north-up, turnFor(heading) heading-up
  let target = 0; // the turn the map eases toward
  let easing = null; // requestAnimationFrame id while easing
  let moving = false; // a drag, zoom or pan is running: turning now would fight it
  let shown = false; // the map has a view to turn
  map.whenReady(() => { shown = true; });
  const reprojections = []; // redraws every layer from its local coordinates after a turn

  const ll = (p) => toView(rotate(p, placement.rotationDeg), turn);
  const local = (latlng) => rotate(fromView(latlng, turn), -placement.rotationDeg);
  const draw = (update) => { reprojections.push(update); update(); };
  map.on('click', (event) => onMapClick(local(event.latlng)));
  map.on('movestart', () => { moving = true; });
  map.on('moveend', () => { moving = false; });

  // A hand-made move (drag, pinch, wheel) starts a quiet timer once the hand is off the map and the
  // map has stopped; any new touch restarts it. Moves the app makes itself never arm it.
  let touching = false, handMoved = false, idleTimer = null;
  const armIdle = () => {
    clearTimeout(idleTimer);
    if (handMoved && !touching && !moving) idleTimer = setTimeout(() => { handMoved = false; onIdle(); }, IDLE_RETURN_MS);
  };
  el.addEventListener('pointerdown', () => { touching = true; clearTimeout(idleTimer); });
  for (const type of ['pointerup', 'pointercancel']) window.addEventListener(type, () => { touching = false; armIdle(); }, true);
  el.addEventListener('wheel', () => { handMoved = true; clearTimeout(idleTimer); }, { passive: true });
  map.on('dragstart zoomstart', () => { if (touching) handMoved = true; });
  map.on('moveend', armIdle);
  const showNorth = () => northButton.style.setProperty('--north-angle', `${screenBearing(0, turn)}deg`);
  showNorth();

  // Redraws every layer at a new turn. The visitor's dot, when on screen, keeps its screen spot.
  function turnTo(next) {
    const onScreen = fix && map.getBounds().contains(ll(fix.point));
    const pivot = onScreen ? fix.point : local(map.getCenter());
    const before = map.latLngToContainerPoint(ll(pivot));
    turn = next;
    for (const update of reprojections) update();
    drawPosition();
    map.panBy(map.latLngToContainerPoint(ll(pivot)).subtract(before), { animate: false });
    showNorth();
    layoutLabels();
  }

  function layoutLabels() {
    if (!boundary || !Number.isFinite(map.getZoom())) return;
    const project = (latlng) => map.latLngToLayerPoint(latlng);
    const entries = [...buildings.values()].map((entry) => {
      const anchor = project(entry.center);
      const polygon = entry.latlngs.map(project);
      const { offsetWidth, offsetHeight } = entry.button;
      const size = L.point(offsetWidth, offsetHeight);
      const textSize = size.subtract([8, 4]);
      const footprintBounds = L.bounds(polygon);
      const interior = entry.visited ? null : interiorLabelCenter(anchor, footprintBounds, textSize, polygon);
      const art = entry.visited && entry.illustration?.getBounds();
      const edge = art
        ? L.bounds(project(art.getNorthWest()), project(art.getSouthEast()))
        : footprintBounds;
      return { entry, anchor, edge, interior, size };
    });

    const placed = [];
    const ordered = [...entries].sort((a, b) =>
      Number(Boolean(b.interior)) - Number(Boolean(a.interior)) || b.size.x - a.size.x);
    const palace = L.bounds(project(boundary.getBounds().getNorthWest()), project(boundary.getBounds().getSouthEast()));
    for (const item of ordered) {
      const { entry, anchor, edge, interior, size } = item;
      const half = size.divideBy(2);
      const boundsAt = (point) => L.bounds(point.subtract(half), point.add(half));
      const fits = (point, allowOwnFootprint = false) => {
        const bounds = boundsAt(point);
        return !placed.some((other) => bounds.overlaps(other)) &&
          !entries.some((other) => (other !== item || !allowOwnFootprint) && bounds.overlaps(other.edge));
      };
      const inside = interior && fits(interior, true);
      let center = interior;
      if (!inside) {
        const band = Math.max(palace.getSize().x / 2 + 5, half.x);
        const middleX = palace.getCenter().x;
        const keepWithinMap = (point) => L.point(
          Math.max(middleX - band + half.x, Math.min(middleX + band - half.x, point.x)),
          point.y,
        );
        center = outerLabelPositions(anchor, edge, half, entry.side)
          .map(({ center }) => keepWithinMap(center)).find((candidate) => fits(candidate))
          ?? keepWithinMap(L.point(anchor.x, edge.max.y + half.y + 5));
        while (!fits(center)) center = center.add([0, size.y + 3]);
      }
      const label = boundsAt(center);
      placed.push(label);
      const offset = center.subtract(anchor);
      entry.button.style.setProperty('--label-x', `${offset.x}px`);
      entry.button.style.setProperty('--label-y', `${offset.y}px`);
      entry.button.classList.toggle('on-building', Boolean(inside));
      entry.leader.setLatLngs(inside ? [] : labelLeader(edge, label, center).map((point) => map.layerPointToLatLng(point)));
    }
  }
  map.on('load', () => requestAnimationFrame(layoutLabels));
  map.on('zoomend', layoutLabels);

  function styleBuilding(id, entry) {
    entry.shape.setStyle({
      ...footprint,
      ...(id === selected ? selectedFootprint : {}),
      ...(entry.visited ? visitedFootprint : { opacity: 1 }),
    });
    entry.button.classList.toggle('selected', id === selected);
  }

  return {
    map,
    fit({ top = 0, bottom = 0 } = {}) {
      map.invalidateSize({ pan: false });
      if (boundary) map.fitBounds(boundary.getBounds(), {
        paddingTopLeft: [16, 33 + top],
        paddingBottomRight: [16, 63 + bottom],
        ...(bottom ? { animate: false } : {}),
      });
    },
    // Zooms in by `scale` around the visitor when on screen, else around the centre, and keeps that
    // zoom as home: the view goHome() comes back to.
    startHome(scale, point) {
      const zoom = map.getZoom() + Math.log2(scale);
      home = { zoom, center: local(map.getCenter()) };
      const at = point && ll(point);
      if (at && map.getBounds().contains(at)) map.setZoomAround(at, zoom);
      else map.setZoom(zoom);
    },
    // Back to the home zoom, on the visitor (centred above a bottom panel `bottom` px tall) or else
    // on the home centre.
    goHome(point, bottom = 0) {
      if (!home) return;
      const center = point ? map.unproject(map.project(ll(point), home.zoom).add([0, bottom / 2]), home.zoom) : ll(home.center);
      map.setView(center, home.zoom, { animate: true });
    },
    panTo(point, zoom, bottom = 0) {
      map.setView(ll(point), zoom ?? Math.max(map.getZoom(), 18));
      if (bottom) map.panBy([0, bottom / 2], { animate: false });
    },
    setArea(area, details, list, nextPlacement) {
      placement = nextPlacement;
      buildingsLayer.clearLayers();
      illustrationsLayer.clearLayers();
      buildings = new Map();
      selected = null;
      reprojections.length = 0;
      const line = (points) => points.map(ll);
      const polygons = (list) => list.map((points) => [line(points)]);
      const lines = (list) => list.map(line);
      const ground = (make, style, latlngs) => {
        const layer = make([], style).addTo(buildingsLayer);
        draw(() => layer.setLatLngs(latlngs()));
        return layer;
      };
      boundary = ground(L.polygon, palaceGround, () => line(details.displayBoundary ?? area.boundary));
      ground(L.polygon, plaza, () => polygons(details.plazas));
      ground(L.polyline, walkway, () => lines(details.paths));
      ground(L.polyline, passage, () => lines(details.passages));
      ground(L.polygon, planting, () => polygons(details.planting));
      ground(L.polygon, water, () => polygons(details.water));
      ground(L.polyline, gardenFence, () => lines(details.fences));
      for (const b of list) {
        const center = centroid(b.footprint);
        const shape = L.polygon([], footprint)
          .on('click', (event) => {
            L.DomEvent.stopPropagation(event);
            onBuildingClick(b.id, local(event.latlng));
          }).addTo(buildingsLayer);
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'building-label';
        button.dataset.building = b.id;
        L.DomEvent.disableClickPropagation(button);
        button.addEventListener('click', () => onBuildingClick(b.id, center));
        const pin = L.marker([0, 0], { keyboard: false, icon: L.divIcon({ html: button, className: 'label-pin', iconSize: [0, 0] }) }).addTo(buildingsLayer);
        // Buildings keep the shape and facing they have in the north-up map when the map turns, as do
        // their labels and illustrations: only their places turn, around the building's centre.
        let illustration = null;
        const artBounds = details.illustrationBounds?.[b.id];
        const artAt = ([lat, lng]) => {
          const [left, top, right, bottom] = artBounds;
          return [[lat - bottom, lng + left], [lat - top, lng + right]];
        };
        if (artBounds) {
          illustration = L.imageOverlay(new URL(`../assets/map/${b.id}.svg`, import.meta.url).href,
            artAt([0, 0]), {
              pane: 'visitIllustrations', className: `visit-illustration visit-illustration-${b.id}`,
              alt: '', interactive: true, bubblingMouseEvents: false,
            }).on('click', (event) => onBuildingClick(b.id, local(event.latlng)));
        }
        const entry = {
          shape, button, illustration, visited: false, center: null, latlngs: null,
          side: labelSides[b.id] ?? [0, -1], leader: L.polyline([], leaderStyle).addTo(buildingsLayer),
        };
        const upright = ([lat, lng]) => ([x, y]) => {
          const [dLat, dLng] = toView(rotate([x - center[0], y - center[1]], placement.rotationDeg));
          return [lat + dLat, lng + dLng];
        };
        draw(() => {
          entry.center = ll(center);
          entry.latlngs = b.footprint.map(upright(entry.center));
          shape.setLatLngs(entry.latlngs);
          pin.setLatLng(entry.center);
          illustration?.setBounds(L.latLngBounds(artAt(entry.center)));
        });
        buildings.set(b.id, entry);
      }
    },
    // Heading-up turns the ground so `bearing` (true north degrees) points straight up; north-up
    // (or no compass) turns it back. The map eases there frame by frame.
    setOrientation({ available, headingUp, bearing }) {
      northButton.disabled = !available;
      northButton.setAttribute('aria-pressed', String(available && headingUp));
      facing = available ? bearing : null;
      drawPosition();
      target = available && headingUp ? turnFor(bearing) : 0;
      if (easing || !placement || !shown) return;
      if (target === turn || (target !== 0 && Math.abs(signedGap(target, turn)) < TURN_START)) return;
      let last = performance.now();
      const step = (now) => {
        const gap = signedGap(target, turn);
        const settled = Math.abs(gap) < TURN_SETTLE;
        if (!moving) turnTo(settled ? target : turn + gap * (1 - Math.exp(-(now - last) / TURN_EASE_MS)));
        last = now;
        easing = settled && !moving ? null : requestAnimationFrame(step);
      };
      easing = requestAnimationFrame(step);
    },
    setVisited(ids) {
      let changed = false;
      for (const [id, entry] of buildings) {
        const visited = ids.has(id);
        if (!entry.illustration || visited === entry.visited) continue;
        entry.visited = visited;
        changed = true;
        if (visited) illustrationsLayer.addLayer(entry.illustration);
        else illustrationsLayer.removeLayer(entry.illustration);
        styleBuilding(id, entry);
      }
      if (changed) layoutLabels();
    },
    setLanguage(name, { locate, museum, heritageCredit: credit, headingUp }) {
      northButton.setAttribute('aria-label', headingUp);
      if (heritageName) map.attributionControl.removeAttribution(heritageCredit(heritageName));
      map.attributionControl.addAttribution(heritageCredit(credit));
      heritageName = credit;
      locateButton.textContent = locate;
      for (const [id, { button }] of buildings) button.textContent = id === 'mmca-deoksugung' ? museum : name(id);
      layoutLabels();
    },
    select(id) {
      if (selected === id) return;
      const previous = selected;
      selected = id;
      for (const key of [previous, selected]) {
        const item = buildings.get(key);
        if (item) styleBuilding(key, item);
      }
    },
    setPosition(next) {
      fix = next;
      drawPosition();
    },
  };

  // The dot alone, without an accuracy ring; a beam behind it shows the way the visitor faces.
  function drawPosition() {
    if (!fix) return positionLayer.clearLayers();
    if (!positionLayer.hasLayer(dot)) dot.addTo(positionLayer);
    dot.setLatLng(ll(fix.point));
    if (facing == null) return positionLayer.removeLayer(beam);
    beam.setLatLng(ll(fix.point)).addTo(positionLayer);
    beam.getElement().firstElementChild.style.transform = `rotate(${screenBearing(facing, turn)}deg)`;
  }
}
