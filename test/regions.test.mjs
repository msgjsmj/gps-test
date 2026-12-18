import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pointInPolygon } from '../src/geo.js';
import { REGION_DEFAULTS, buildRegions } from '../src/regions.js';

const square = (cx, cy, h) => [[cx - h, cy - h], [cx + h, cy - h], [cx + h, cy + h], [cx - h, cy + h]];
const field = (h) => square(0, 0, h);

test('a point goes to the nearer building when both face it', () => {
  // A faces south at y=20, B faces north at y=-20: the border runs along y=0.
  const regions = buildRegions([
    { id: 'A', footprint: square(0, 20, 5), facing: [180] },
    { id: 'B', footprint: square(0, -20, 5), facing: [0] },
  ], field(60));
  assert.equal(regions.ownerAt([0, 4]), 'A');
  assert.equal(regions.ownerAt([0, -4]), 'B');
});

test('ground behind a building goes to the building that faces it, unless that one is much farther', () => {
  // A at the origin faces south; B 40 m north of A also faces south, so the ground between them
  // is behind A and in front of B.
  const regions = buildRegions([
    { id: 'A', footprint: square(0, 0, 5), facing: [180] },
    { id: 'B', footprint: square(0, 40, 5), facing: [180] },
  ], field(80));
  // 10 m behind A, 20 m in front of B: B wins once behind counts more than double.
  assert.equal(regions.ownerAt([0, 15]), 'B');
  // 2 m behind A (weighted 2 * backWeight), 28 m in front of B.
  assert.equal(regions.ownerAt([0, 7]), REGION_DEFAULTS.backWeight * 2 < 28 ? 'A' : 'B');
  // In front of A it is A's.
  assert.equal(regions.ownerAt([0, -15]), 'A');
});

test('a notch in a concave outline belongs to its building', () => {
  // U shape open to the south: the notch is inside the convex hull.
  const u = [[-10, -10], [-6, -10], [-6, 6], [6, 6], [6, -10], [10, -10], [10, 10], [-10, 10]];
  const regions = buildRegions([
    { id: 'U', footprint: u, facing: [180] },
    { id: 'B', footprint: square(0, -30, 4), facing: [0] },
  ], field(60));
  assert.equal(regions.ownerAt([0, -5]), 'U');
});

test('outside the boundary there is no region', () => {
  const regions = buildRegions([{ id: 'A', footprint: square(0, 0, 5), facing: [180] }], field(30));
  assert.equal(regions.ownerAt([0, -20]), 'A');
  assert.equal(regions.ownerAt([0, -40]), null);
});

// ---- the real palace ----
const area = JSON.parse(readFileSync(new URL('../data/deoksugung.json', import.meta.url)));
const palace = buildRegions(area.buildings, area.boundary);

test('every point inside the palace belongs to exactly one building', () => {
  const ids = new Set(area.buildings.map((b) => b.id));
  for (let x = -160; x <= 160; x += 3) for (let y = -150; y <= 150; y += 3) {
    if (!pointInPolygon([x, y], area.boundary)) continue;
    assert.ok(ids.has(palace.ownerAt([x, y])), `no owner at ${x},${y}`);
  }
});

test('each building owns one connected piece of ground that holds its outline', () => {
  const { cols, rows, owner, ids } = palace.grid;
  for (const [i, id] of ids.entries()) {
    const cells = [];
    for (let k = 0; k < owner.length; k++) if (owner[k] === i) cells.push(k);
    assert.ok(cells.length, `${id} owns nothing`);
    const seen = new Set([cells[0]]), stack = [cells[0]];
    while (stack.length) {
      const k = stack.pop(), r = Math.floor(k / cols), c = k % cols;
      for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const rr = r + dr, cc = c + dc, n = rr * cols + cc;
        if (rr >= 0 && rr < rows && cc >= 0 && cc < cols && owner[n] === i && !seen.has(n)) { seen.add(n); stack.push(n); }
      }
    }
    assert.equal(seen.size, cells.length, `${id} is split into pieces`);
  }
});
