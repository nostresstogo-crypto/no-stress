import test from "node:test";
import assert from "node:assert/strict";
import { buildHomeCarousel } from "../homeCarousel.ts";

const makeAd = (id, isActive = true) => ({
  id: String(id), venueId: String(id), venueName: `Lieu ${id}`, venueCity: "Lomé",
  videoObjectPath: `/public/videos/${id}.mp4`, isActive, createdAt: "", updatedAt: "",
});
test("the header contains only active video ads in their original order", () => {
  const result = buildHomeCarousel([makeAd(3), makeAd(2), makeAd(1)], "/api");
  assert.deepEqual(result.map((slide) => slide.id), ["venue-ad-3", "venue-ad-2", "venue-ad-1"]);
  assert.ok(result.every((slide) => slide.type === "venue-ad"));
  assert.equal(result[0].videoUrl, "/api/storage/public/videos/3.mp4");
});

test("inactive ads are excluded", () => {
  const result = buildHomeCarousel([makeAd(1, false), makeAd(2)], "/api");
  assert.deepEqual(result.map((slide) => slide.id), ["venue-ad-2"]);
});

test("no ads means no header slides, not event-image fallbacks", () => {
  assert.deepEqual(buildHomeCarousel([], "/api"), []);
  assert.deepEqual(buildHomeCarousel([makeAd(1, false)], "/api"), []);
});

test("ads remain visible without events and no slide appears without content", () => {
  assert.equal(buildHomeCarousel([makeAd(1)], "/api")[0].type, "venue-ad");
  assert.deepEqual(buildHomeCarousel([], "/api"), []);
});

test("all video ads remain available without a six-slide limit", () => {
  const ads = Array.from({ length: 9 }, (_, i) => makeAd(i));
  const result = buildHomeCarousel(ads, "/api");
  assert.equal(result.length, 9);
  assert.ok(result.every((slide) => slide.type === "venue-ad"));
});
