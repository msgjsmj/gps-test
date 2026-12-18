// Areas a visitor unlocks by walking: one per place description that has buildings in the
// layout (e.g. 즉조당 일원 = 즉조당·석어당·준명당). An area's chance in a judgment is the sum
// of its buildings' chances. Position, weighted by the phone's heading, says which building the
// visitor is at; it opens after a dwell, which runs faster while the heading agrees. Pure functions only.

export const AREA_DEFAULTS = {
  // Position-only judgments spread their weight (samples outside every zone vote for nothing), so
  // the bar is lower than for aimed ones. Field test 2026-10-20 replayed: p ≥ 0.3 opens 32/35 viewing
  // spots, 78% of them right; p ≥ 0.5 opened only 22/35 (77% right).
  minProbability: 0.3,
  dwellMs: 3000, // in an area by position: GPS jitter at its edge must not open it
  aimProbability: 0.5, // the position+heading judgment must lead the same area this clearly to count as aiming
  aimedSpeedup: 2, // aiming runs the dwell this many times faster: 1.5 s
  // Each position chance is weighted by (headingFloor + heading chance). The floor keeps position in
  // charge: a compass pointing at B overturns a position lead of A only while P_A < P_B x (1 + floor) / floor,
  // 5x at 0.25. Field test 2026-10-20 replayed (35 blind shots): floors 0.1 to 0.25 pick the right
  // building 22/35 against 18/35 for position alone; 0.3 and above drop to 21/35.
  headingFloor: 0.25,
};

// Areas in the guide's order; places with no building here (e.g. 중명전, outside the walls) are left out.
export function buildAreas(places, buildingPlace, buildings) {
  return places
    .map((place) => ({ key: place.key, name: place.name, place, buildingIds: buildings.filter((b) => buildingPlace[b.id] === place.key).map((b) => b.id) }))
    .filter((a) => a.buildingIds.length);
}

// { key, p } of the area with the largest summed chance in a judgment result, or null.
export function leadingArea(result, buildingPlace) {
  const sum = new Map();
  for (const { id, p } of result?.ranked ?? []) {
    const key = buildingPlace[id];
    if (key) sum.set(key, (sum.get(key) ?? 0) + p);
  }
  let best = null;
  for (const [key, p] of sum) if (!best || p > best.p) best = { key, p };
  return best;
}

// update(key, now, rate) returns the key once, when the same key has led without a break for dwellMs
// of clock time; the clock runs at `rate` (as given at the start of each interval). A different key
// (or null) starts over.
export function createDwell(dwellMs) {
  let key = null, last = 0, rate = 1, elapsed = 0, fired = false;
  return {
    update(next, now, nextRate = 1) {
      if (next !== key) [key, elapsed, fired] = [next, 0, false];
      else if (key !== null) elapsed += (now - last) * rate;
      [last, rate] = [now, nextRate];
      if (key === null || fired || elapsed < dwellMs) return null;
      fired = true;
      return key;
    },
    remaining: () => (key === null || fired ? 0 : Math.max(0, (dwellMs - elapsed) / rate)), // wall time at the current rate
  };
}

// Position proposes the candidates; the heading reorders them within what position allows. The combined
// chances are renormalized over the position candidates and keep position's share of the palace, so the
// minProbability bar means the same with or without a compass. Without a heading, position alone decides.
export function locateBuilding({ position, heading }) {
  const ranked = heading ? weighByHeading(position.ranked, heading.ranked) : position.ranked;
  const lead = ranked[0];
  const current = lead?.p >= AREA_DEFAULTS.minProbability ? lead.id : null;
  const aim = heading?.ranked[0];
  return {
    current,
    p: lead?.p ?? 0,
    aimed: !!current && aim?.id === current && aim.p >= AREA_DEFAULTS.aimProbability,
  };
}

function weighByHeading(positionRanked, headingRanked) {
  const toward = new Map(headingRanked.map(({ id, p }) => [id, p]));
  const weighed = positionRanked.map(({ id, p }) => ({ id, w: p * (AREA_DEFAULTS.headingFloor + (toward.get(id) ?? 0)) }));
  const total = weighed.reduce((s, { w }) => s + w, 0);
  const share = positionRanked.reduce((s, { p }) => s + p, 0);
  return weighed.map(({ id, w }) => ({ id, p: total ? (w / total) * share : 0 })).sort((a, b) => b.p - a.p);
}
