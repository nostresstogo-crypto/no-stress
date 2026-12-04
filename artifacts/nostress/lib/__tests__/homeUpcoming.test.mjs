import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { parseDateLocal } from "../formatDate.ts";

// Evaluate the real selector without changing Metro's extensionless imports.
const source = readFileSync(new URL("../homeUpcoming.ts", import.meta.url), "utf8");
const js = stripTypeScriptTypes(source)
  .replace(/^import .*;$/m, "")
  .replaceAll("export ", "");
const { selectHomeUpcoming } = new Function("parseDateLocal", `${js}\nreturn { selectHomeUpcoming };`)(parseDateLocal);
const now = new Date(2026, 11, 4, 17);

test("the home list contains at most 20 events, nearest first", () => {
  const events = Array.from({ length: 30 }, (_, i) => ({
    id: i, date: `2026-12-${String(i + 1).padStart(2, "0")}`,
  })).reverse();
  const before = [...events];
  const result = selectHomeUpcoming(events, now);
  assert.equal(result.length, 20);
  assert.equal(result[0].date, "2026-12-04");
  assert.equal(result.at(-1).date, "2026-12-23");
  assert.deepEqual(events, before);
});

test("today remains eligible; past, missing and invalid dates are excluded", () => {
  const events = [
    { date: "2026-12-03" }, { date: "invalid" }, { date: null }, {},
    { date: "2026-12-05" }, { date: "2026-12-04" },
  ];
  assert.deepEqual(selectHomeUpcoming(events, now).map(e => e.date), ["2026-12-04", "2026-12-05"]);
  assert.deepEqual(selectHomeUpcoming([], now), []);
});

test("upcoming cards are not re-truncated in low-data mode and follow trending venues", () => {
  const home = readFileSync(new URL("../../app/(tabs)/index.tsx", import.meta.url), "utf8");
  assert.ok(home.indexOf('title={lang === "fr" ? "Lieux tendance"') < home.indexOf('title={lang === "fr" ? "Événements à venir"'));
  assert.match(home, /upcomingEvents\.map\(/);
  assert.doesNotMatch(home, /upcomingEvents\.slice\(/);
  assert.match(home, /variant="homeUpcoming"/);
});

test("the video carousel shows neighboring card edges without a numbered control", () => {
  const carousel = readFileSync(new URL("../../components/home/PremiumHeroCarousel.tsx", import.meta.url), "utf8");
  assert.match(carousel, /contentFit="cover"/);
  assert.match(carousel, /width \* 0\.88/);
  assert.match(carousel, /const CARD_GAP = 6/);
  assert.match(carousel, /cardWidth \+ CARD_GAP/);
  assert.match(carousel, /ItemSeparatorComponent=.*width: CARD_GAP/);
  assert.doesNotMatch(carousel, /CARD_OVERLAP|marginRight:.*-/);
  // Slides stay separate throughout a swipe, while neighbors remain visible.
  for (const width of [320, 375, 390, 430]) {
    const cardWidth = width * 0.88;
    const stride = cardWidth + 6;
    const peek = (width - cardWidth) / 2 - 6 - cardWidth * 0.01;
    assert.ok(peek >= 10);
    for (const offset of [0, stride / 4, stride / 2, stride]) {
      const currentRight = cardWidth - offset;
      const nextLeft = stride - offset;
      assert.ok(nextLeft - currentRight >= 6 - Number.EPSILON * width);
    }
  }
  assert.match(carousel, /opacity: scrollX\.interpolate/);
  assert.match(carousel, /previewVenueName/);
  assert.doesNotMatch(carousel, /selectedIndex \+ 1\} \/ \{events\.length/);
  assert.doesNotMatch(carousel, /styles\.pagination/);
});

test("fullscreen keeps native exit controls and trending venue cards are larger", () => {
  const carousel = readFileSync(new URL("../../components/home/PremiumHeroCarousel.tsx", import.meta.url), "utf8");
  assert.match(carousel, /nativeControls=\{isFullscreen\}/);
  assert.match(carousel, /setIsFullscreen\(true\)/);
  assert.match(carousel, /setIsFullscreen\(false\)/);
  assert.match(carousel, /<LinearGradient/);
  assert.match(carousel, /style={styles\.adContent}/);
  assert.match(carousel, /showsTimecodes/);
  assert.match(carousel, /requiresLinearPlayback=\{false\}/);
  assert.match(carousel, /fullscreenOptions=\{\{ enable: true/);
  for (const id of ["venue-ad-play-control", "venue-ad-audio-control", "venue-ad-fullscreen-control"]) {
    assert.ok(carousel.includes(`testID="${id}"`));
  }
  assert.match(carousel, /scrollEnabled=\{!fullscreen/);
  const venueCard = readFileSync(new URL("../../components/VenueCard.tsx", import.meta.url), "utf8");
  assert.match(venueCard, /width: 238, height: 238/);
  assert.match(venueCard, /fontSize: FontSize\.md, color: "#fff"/);
});
