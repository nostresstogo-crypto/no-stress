import test from "node:test";
import assert from "node:assert/strict";
import { buildHomeCarousel } from "../homeCarousel.ts";

const makeAd = (id, isActive = true) => ({
  id: String(id), venueId: String(id), venueName: `Lieu ${id}`, venueCity: "Lomé",
  videoObjectPath: `/public/videos/${id}.mp4`, isActive, createdAt: "", updatedAt: "",
});
const events = [{ id: "event-1" }, { id: "event-2" }];

test("all active ads appear before event images, preserving each group's order", () => {
  const result = buildHomeCarousel(events, [makeAd(3), makeAd(2), makeAd(1)], "/api");
  assert.deepEqual(result.map((slide) => slide.id), ["venue-ad-3", "venue-ad-2", "venue-ad-1", "event-1", "event-2"]);
  assert.equal(result[0].videoUrl, "/api/storage/public/videos/3.mp4");
});

test("inactive ads are excluded", () => {
  const result = buildHomeCarousel(events, [makeAd(1, false), makeAd(2)], "/api");
  assert.deepEqual(result.map((slide) => slide.id), ["venue-ad-2", "event-1", "event-2"]);
});

test("no ad means the original event order is retained", () => {
  assert.deepEqual(buildHomeCarousel(events, [], "/api"), events);
});

test("ads remain visible without events and no slide appears without content", () => {
  assert.equal(buildHomeCarousel([], [makeAd(1)], "/api")[0].type, "venue-ad");
  assert.deepEqual(buildHomeCarousel([], [], "/api"), []);
});

test("ads are never truncated by the six-event-image limit", () => {
  const ads = Array.from({ length: 9 }, (_, i) => makeAd(i));
  const images = Array.from({ length: 10 }, (_, i) => ({ id: `event-${i}` }));
  const result = buildHomeCarousel(images, ads, "/api");
  assert.equal(result.length, 15);
  assert.ok(result.slice(0, 9).every((slide) => slide.type === "venue-ad"));
  assert.deepEqual(result.slice(9), images.slice(0, 6));
});
