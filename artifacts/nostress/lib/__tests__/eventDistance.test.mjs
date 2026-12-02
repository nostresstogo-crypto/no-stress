import test from "node:test";
import assert from "node:assert/strict";
import { distanceKm, nearbyEvents, nearbyVenues, validCoordinates } from "../eventDistance.ts";

const position = { latitude: 6.13, longitude: 1.22 };

test("nearby venues include places without events, sorted by distance within the selected radius", () => {
  const venues = [
    { id: "far", latitude: 6.6, longitude: 1.22 },
    { id: "near", name: "Lieu sans événement", latitude: 6.14, longitude: 1.22 },
    { id: "here", ...position },
    { id: "unknown", latitude: null, longitude: null },
    { id: "invalid", latitude: 91, longitude: 1 },
  ];
  const result = nearbyVenues(venues, position, 5);
  assert.deepEqual(result.map(v => v.id), ["here", "near"]);
  assert.equal(result[0].distanceKm, 0);
  assert.equal(result[1].name, "Lieu sans événement");
  assert.equal(nearbyVenues(venues, position, 60).length, 3);
  assert.equal(venues[1].distanceKm, undefined);
});

test("nearby venues reject invalid GPS and radii and include the exact radius boundary", () => {
  const venue = { id: "1", latitude: 6.14, longitude: 1.22 };
  const boundary = distanceKm(position, venue);
  assert.equal(nearbyVenues([venue], position, boundary).length, 1);
  assert.equal(nearbyVenues([venue], position, boundary - 0.001).length, 0);
  for (const radius of [0, -1, NaN, Infinity]) {
    assert.deepEqual(nearbyVenues([venue], position, radius), []);
  }
  assert.deepEqual(nearbyVenues([venue], { latitude: NaN, longitude: 1 }, 10), []);
});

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
    { id: "far", venueId: 1 },
    { id: "near", venueId: 2 },
    { id: "here", venueId: 3 },
  ];
  const venues = [
    { id: 1, latitude: 6.6, longitude: 1.22 },
    { id: 2, latitude: 6.14, longitude: 1.22 },
    { id: 3, ...position },
  ];
  assert.deepEqual(nearbyEvents(events, venues, position, 5).map((e) => e.id), ["here", "near"]);
  assert.equal(nearbyEvents(events, venues, position, 5)[0].distanceKm, 0);
  assert.equal(nearbyEvents(events, venues, position, 60).length, 3);
});

test("missing event coordinates use the associated venue, never the city centre", () => {
  const events = [{ id: "linked", venueId: "1" }, { id: "unknown", city: "Lomé" }];
  const venues = [{ id: 1, ...position }];
  assert.deepEqual(nearbyEvents(events, venues, position, 10).map((e) => e.id), ["linked"]);
});

test("the linked venue wins even when event coordinates are different or missing", () => {
  const venues = [{ id: 1, ...position }];
  const events = [
    { id: "elsewhere", venueId: 1, latitude: 10, longitude: 2 },
    { id: "fallback", venueId: "api_1", latitude: null, longitude: null },
  ];
  const result = nearbyEvents(events, venues, position, 10);
  assert.deepEqual(result.map((e) => e.id), ["elsewhere", "fallback"]);
  assert.ok(result.every((event) => event.distanceKm === 0));
});

test("invalid position or radius never produces fictitious nearby results", () => {
  const events = [{ id: "near", venueId: 1 }];
  const venues = [{ id: 1, ...position }];
  assert.deepEqual(nearbyEvents(events, venues, { latitude: NaN, longitude: 1 }, 10), []);
  for (const radius of [0, -1, NaN]) assert.deepEqual(nearbyEvents(events, venues, position, radius), []);
});

test("a nearby event point cannot include an event whose actual venue is outside the radius", () => {
  const events = [{ id: "wrong-point", venueId: 1, ...position }];
  const venues = [{ id: 1, latitude: 10, longitude: 2 }];
  assert.deepEqual(nearbyEvents(events, venues, position, 10), []);
});

test("missing or invalid venue positions cannot fall back to event coordinates", () => {
  const events = [
    { id: "no-link", ...position },
    { id: "missing-venue", venueId: "missing", ...position },
    { id: "no-gps", venueId: 1, ...position },
    { id: "invalid-gps", venueId: 2, ...position },
  ];
  const venues = [
    { id: 1, latitude: null, longitude: null },
    { id: 2, latitude: 91, longitude: 0 },
  ];
  assert.deepEqual(nearbyEvents(events, venues, position, 10), []);
});

test("venue coordinate updates immediately change eligibility and displayed distance", () => {
  const events = [{ id: "linked", venueId: 1, ...position }];
  assert.equal(nearbyEvents(events, [{ id: 1, ...position }], position, 10)[0].distanceKm, 0);
  assert.deepEqual(nearbyEvents(events, [{ id: 1, latitude: 10, longitude: 2 }], position, 10), []);
});

test("events exactly on the radius boundary are included and those beyond it are excluded", () => {
  const events = [{ id: "linked", venueId: 1 }];
  const venue = { id: 1, latitude: 6.14, longitude: 1.22 };
  const boundary = distanceKm(position, venue);
  assert.equal(nearbyEvents(events, [venue], position, boundary).length, 1);
  assert.equal(nearbyEvents(events, [venue], position, boundary - 0.001).length, 0);
});
