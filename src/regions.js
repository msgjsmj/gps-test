// Regions: the palace ground split among its buildings, so a position names exactly one building.
// Derived at start-up from the same footprint/facing data as the viewing zones (no stored copy).
//
// A grid cell goes to the building with the lowest weighted distance: distance to the building's
// convex hull, times 1 straight in front of its facing, rising to backWeight straight behind.
// The hull, not the outline, because on a concave outline the nearest point jumps between edges
// and the weight with it, which makes borders zigzag. Regions grow outward from each building
// (seeded region growing), so each stays one connected piece even where a far building's front
// would beat a near building's back. Pure functions only.

import { pointInPolygon } from './geo.js';
import { alignedFacing } from './zones.js';

export const REGION_DEFAULTS = {
  backWeight: 5, // straight behind counts this many times farther; beside, (1 + backWeight) / 2
  cellSize: 1, // meters
};

const DEG = Math.PI / 180;

export function convexHull(points) {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list) => {
    const h = [];
    for (const p of list) {
      while (h.length >= 2 && cross(h[h.length - 2], h[h.length - 1], p) <= 0) h.pop();
      h.push(p);
    }
    h.pop();
    return h;
  };
  return [...half(sorted), ...half(sorted.reverse())];
}

// [distance, unit vector from the hull's nearest point toward p]; [0, null] inside.
function fromHull(p, hull) {
  if (pointInPolygon(p, hull)) return [0, null];
  let best = Infinity, dir = null;
  for (let i = 0, j = hull.length - 1; i < hull.length; j = i++) {
    const [ax, ay] = hull[j], [bx, by] = hull[i];
    const dx = bx - ax, dy = by - ay;
    const t = Math.max(0, Math.min(1, ((p[0] - ax) * dx + (p[1] - ay) * dy) / (dx * dx + dy * dy || 1)));
    const vx = p[0] - ax - t * dx, vy = p[1] - ay - t * dy, d = Math.hypot(vx, vy);
    if (d < best) [best, dir] = [d, [vx / d, vy / d]];
  }
  return [best, dir];
}

// Min-heap of [score, cell, building].
function createHeap() {
  const a = [];
  return {
    get size() { return a.length; },
    push(e) {
      a.push(e);
      for (let i = a.length - 1; i > 0;) {
        const j = (i - 1) >> 1;
        if (a[j][0] <= a[i][0]) break;
        [a[i], a[j]] = [a[j], a[i]];
        i = j;
      }
    },
    pop() {
      const top = a[0], last = a.pop();
      if (a.length) {
        a[0] = last;
        for (let i = 0; ;) {
          const l = 2 * i + 1, r = l + 1;
          let m = i;
          if (l < a.length && a[l][0] < a[m][0]) m = l;
          if (r < a.length && a[r][0] < a[m][0]) m = r;
          if (m === i) break;
          [a[i], a[m]] = [a[m], a[i]];
          i = m;
        }
      }
      return top;
    },
  };
}

// buildings: [{ id, footprint, facing }] and boundary in local meters.
// Returns ownerAt([x, y]) → building id, or null outside the boundary.
export function buildRegions(buildings, boundary, params = REGION_DEFAULTS) {
  const { cellSize: s, backWeight } = params;
  const xs = boundary.map((p) => p[0]), ys = boundary.map((p) => p[1]);
  const minX = Math.min(...xs), maxY = Math.max(...ys);
  const cols = Math.ceil((Math.max(...xs) - minX) / s), rows = Math.ceil((maxY - Math.min(...ys)) / s);
  const center = (k) => [minX + ((k % cols) + 0.5) * s, maxY - (Math.floor(k / cols) + 0.5) * s];
  // A cell counts when the boundary covers its center or any corner, so every point inside the
  // boundary falls in a cell that has an owner.
  const inside = new Uint8Array(cols * rows);
  const h = s / 2;
  for (let k = 0; k < inside.length; k++) {
    const [x, y] = center(k);
    inside[k] = [[x, y], [x - h, y - h], [x + h, y - h], [x + h, y + h], [x - h, y + h]].some((p) => pointInPolygon(p, boundary)) ? 1 : 0;
  }

  const hulls = buildings.map((b) => convexHull(b.footprint));
  const forwards = buildings.map((b) => b.facing.map((f) => {
    const a = alignedFacing(b.footprint, f) * DEG;
    return [Math.sin(a), Math.cos(a)];
  }));
  const score = (k, i) => {
    const [d, dir] = fromHull(center(k), hulls[i]);
    if (!dir) return 0;
    const front = Math.max(...forwards[i].map(([fx, fy]) => dir[0] * fx + dir[1] * fy));
    return d * (1 + ((backWeight - 1) * (1 - front)) / 2);
  };

  // Seeds: the cells under each building's hull (looked up in the hull's bounding box only), or the
  // building's best cell when no cell under it lies inside the boundary.
  const heap = createHeap();
  buildings.forEach((b, i) => {
    const hx = hulls[i].map((p) => p[0]), hy = hulls[i].map((p) => p[1]);
    const c0 = Math.max(0, Math.floor((Math.min(...hx) - minX) / s)), c1 = Math.min(cols - 1, Math.floor((Math.max(...hx) - minX) / s));
    const r0 = Math.max(0, Math.floor((maxY - Math.max(...hy)) / s)), r1 = Math.min(rows - 1, Math.floor((maxY - Math.min(...hy)) / s));
    let seeded = false;
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
      const k = r * cols + c;
      if (inside[k] && pointInPolygon(center(k), hulls[i])) { heap.push([0, k, i]); seeded = true; }
    }
    if (seeded) return;
    let best = -1, bestScore = Infinity;
    for (let k = 0; k < inside.length; k++) {
      const sc = inside[k] ? score(k, i) : Infinity;
      if (sc < bestScore) [best, bestScore] = [k, sc];
    }
    if (best >= 0) heap.push([bestScore, best, i]);
  });

  const owner = new Int8Array(cols * rows).fill(-1);
  while (heap.size) {
    const [, k, i] = heap.pop();
    if (owner[k] >= 0) continue;
    owner[k] = i;
    const r = Math.floor(k / cols), c = k % cols;
    for (const [rr, cc] of [[r + 1, c], [r - 1, c], [r, c + 1], [r, c - 1]]) {
      if (rr < 0 || rr >= rows || cc < 0 || cc >= cols) continue;
      const n = rr * cols + cc;
      if (inside[n] && owner[n] < 0) heap.push([score(n, i), n, i]);
    }
  }

  const ids = buildings.map((b) => b.id);
  return {
    params,
    grid: { cols, rows, owner, ids, minX, maxY, cellSize: s },
    ownerAt([x, y]) {
      const c = Math.floor((x - minX) / s), r = Math.floor((maxY - y) / s);
      if (c < 0 || c >= cols || r < 0 || r >= rows) return null;
      const o = owner[r * cols + c];
      return o < 0 ? null : ids[o];
    },
  };
}
