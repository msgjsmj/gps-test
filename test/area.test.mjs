import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { centroid, headingGap, pointInPolygon } from '../src/geo.js';
import { JUDGE_DEFAULTS, judge } from '../src/judge.js';
import { withZones } from '../src/zones.js';
import { buildRegions } from '../src/regions.js';

const area = JSON.parse(readFileSync(new URL('../data/deoksugung.json', import.meta.url)));
const buildings = withZones(area.buildings);
const regions = buildRegions(buildings, area.boundary);

test('area data has unique ids and usable footprints', () => {
  assert.equal(new Set(buildings.map((b) => b.id)).size, buildings.length);
  for (const b of buildings) assert.ok(b.footprint.length >= 3 && b.facing.length >= 1, b.id);
});

for (const accuracy of [5, 10, 20]) {
  test(`every building wins at the middle of its viewing zones, where the virtual move puts the visitor (accuracy ${accuracy} m)`, () => {
    for (const b of buildings) {
      for (const zone of b.zones) {
        // 대한문's street-side zone lies outside the palace, where no building opens (decided 2026-12-18).
        if (!pointInPolygon(centroid(zone), area.boundary)) continue;
        const r = judge({ buildings, regions, position: centroid(zone), accuracy });
        assert.equal(r.best, b.id, `${b.name}: ${JSON.stringify(r.ranked)}`);
      }
    }
  });
}

test('every building has a viewing zone on its own ground, for the virtual move', () => {
  for (const b of buildings) assert.ok(b.zones.some((z) => regions.ownerAt(centroid(z)) === b.id), b.id);
});

test('only 대한문 has a viewing zone outside the palace', () => {
  const outside = buildings.flatMap((b) => b.zones.filter((z) => !pointInPolygon(centroid(z), area.boundary)).map(() => b.id));
  assert.deepEqual(outside, ['daehanmun']);
});

test('heading gap takes the shorter way round next to a wall', () => {
  // 0.12 m outside 석어당: the arc is lopsided around the centroid bearing (found in review).
  const b = buildings.find((x) => x.id === 'seogeodang');
  const gap = headingGap([0.8, -2.6], b.footprint, 251);
  assert.ok(gap < 40, `gap ${gap}`);
});

test('default sampling agrees with dense sampling on real data', () => {
  const dense = { ...JUDGE_DEFAULTS, sampleStep: 0.5 };
  const cases = [[[10, -20], 40], [[-4, 20], 15], [[60, -20], 25], [[0, -50], 8]];
  for (const [position, accuracy] of cases) {
    for (const heading of [null, 200]) {
      const fast = judge({ buildings, regions, position, accuracy, heading });
      const ref = judge({ buildings, regions, position, accuracy, heading, params: dense });
      for (const r of ref.ranked) {
        const p = fast.ranked.find((x) => x.id === r.id)?.p ?? 0;
        assert.ok(Math.abs(p - r.p) <= 0.03, `${position} ±${accuracy} h=${heading} ${r.id}: ${p.toFixed(3)} vs ${r.p.toFixed(3)}`);
      }
    }
  }
});
