import test from "node:test";
import assert from "node:assert/strict";
import { distanceKm, nearbyEvents, validCoordinates } from "../eventDistance.ts";

const position = { latitude: 6.13, longitude: 1.22 };

test("coordinates reject null, NaN and out-of-range values but accept zero", () => {
  assert.equal(validCoordinates({ latitude: 0, longitude: 0 }), true);
  for (const value of [
    { latitude: null, longitude: 1 }, { latitude: 1 }, { latitude: NaN, longitude: 1 },
    { latitude: 91, longitude: 1 }, { latitude: 1, longitude: -181 },
  ]) assert.equal(validCoordinates(value), false);
});

test("great-circle distance returns zero and a known distance in kilometres", () => {
  assert.equal(distanceKm(position, position), 0);
  assert.ok(Math.abs(distanceKm({ latitude: 0, longitude: 0 }, { latitude: 0, longitude: 1 }) - 111.195) < 0.01);
});

test("nearby events are sorted nearest-first and restricted to the chosen radius", () => {
  const events = [
    { id: "far", latitude: 6.6, longitude: 1.22 },
    { id: "near", latitude: 6.14, longitude: 1.22 },
    { id: "here", ...position },
  ];
  assert.deepEqual(nearbyEvents(events, [], position, 5).map((e) => e.id), ["here", "near"]);
  assert.equal(nearbyEvents(events, [], position, 5)[0].distanceKm, 0);
  assert.equal(nearbyEvents(events, [], position, 60).length, 3);
});

test("missing event coordinates use the associated venue, never the city centre", () => {
  const events = [{ id: "linked", venueId: "1" }, { id: "unknown", city: "Lomé" }];
  const venues = [{ id: 1, ...position }];
  assert.deepEqual(nearbyEvents(events, venues, position, 10).map((e) => e.id), ["linked"]);
});

test("event coordinates take priority, while invalid event coordinates fall back to the venue", () => {
  const venues = [{ id: 1, ...position }];
  const events = [
    { id: "elsewhere", venueId: 1, latitude: 10, longitude: 2 },
    { id: "fallback", venueId: "api_1", latitude: null, longitude: null },
  ];
  assert.deepEqual(nearbyEvents(events, venues, position, 10).map((e) => e.id), ["fallback"]);
});

test("invalid position or radius never produces fictitious nearby results", () => {
  const events = [{ id: "near", ...position }];
  assert.deepEqual(nearbyEvents(events, [], { latitude: NaN, longitude: 1 }, 10), []);
  for (const radius of [0, -1, NaN]) assert.deepEqual(nearbyEvents(events, [], position, radius), []);
});
