import test from 'node:test';
import assert from 'node:assert/strict';
import { screenBearing, turnFor } from '../src/camera.js';

const near = (actual, expected, tol = 1e-9) => {
  const gap = ((actual - expected + 540) % 360) - 180;
  assert.ok(Math.abs(gap) < tol, `${actual} != ${expected}`);
};

test('north-up keeps the oblique view: true north leans right on screen', () => {
  near(screenBearing(0, 0), Math.atan2(0.30, 0.56) * 180 / Math.PI);
});

test('heading-up turns the map so the facing direction points straight up', () => {
  for (const heading of [0, 37, 90, 181, 300]) near(screenBearing(heading, turnFor(heading)), 0);
});

test('heading-up shows north opposite to where the visitor faces when facing south', () => {
  const up = screenBearing(180, turnFor(180));
  const north = screenBearing(0, turnFor(180));
  near(up, 0);
  assert.ok(Math.abs(((north - 180 + 540) % 360) - 180) < 40, `north at ${north}`); // roughly down
});
