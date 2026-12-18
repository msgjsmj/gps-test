// The map's oblique camera: an affine view of true-north metre coordinates, so paths, position and
// rectangular illustrations share Leaflet's zoom and pan. `turn` rotates the ground before the camera
// (degrees added to every bearing): 0 is north-up; turnFor(heading) is heading-up.
import { rotate } from './geo.js';

export const camera = { shear: 0.30, tilt: 0.17, depth: 0.56 };
const DEG = 180 / Math.PI;

// [east, north] metres (true north) → [lat, lng] in Leaflet's simple CRS.
export function toView([east, north], turn = 0) {
  const [x, y] = rotate([east, north], turn);
  return [camera.depth * y - camera.tilt * x, x + camera.shear * y];
}

export function fromView({ lat, lng }, turn = 0) {
  const y = (lat + camera.tilt * lng) / (camera.depth + camera.tilt * camera.shear);
  return rotate([lng - camera.shear * y, y], -turn);
}

// Screen direction (degrees clockwise from up) of a true bearing under a turn.
export function screenBearing(bearing, turn) {
  const [lat, lng] = toView([Math.sin(bearing / DEG), Math.cos(bearing / DEG)], turn);
  return Math.atan2(lng, lat) * DEG;
}

// The camera's shear leans ground bearings right, so the ground bearing that shows straight up is
// not 0 but atan2(-shear, 1); heading-up turns the facing direction onto it.
const straightUp = Math.atan2(-camera.shear, 1) * DEG;
export const turnFor = (heading) => straightUp - heading;
