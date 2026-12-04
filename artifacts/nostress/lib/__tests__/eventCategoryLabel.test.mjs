import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { eventCategoryLabel } from "../eventCategoryLabel.ts";

const categories = [
  { key: "concerts", labelFr: "Concerts renommés", labelEn: "Live concerts" },
  { key: "nouvelle-categorie", labelFr: "Rencontres professionnelles", labelEn: "Networking" },
];

test("custom admin categories have labels without a bundled translation", () => {
  assert.equal(eventCategoryLabel(categories, "nouvelle-categorie", "fr"), "Rencontres professionnelles");
  assert.equal(eventCategoryLabel(categories, "nouvelle-categorie", "en"), "Networking");
});

test("renaming a built-in category uses its admin label, not the old translation", () => {
  assert.equal(eventCategoryLabel(categories, "concerts", "fr"), "Concerts renommés");
  assert.equal(eventCategoryLabel(categories, "concerts", "en"), "Live concerts");
});

test("languages without admin translations use French", () => {
  for (const lang of ["ewe", "kab"]) {
    assert.equal(eventCategoryLabel(categories, "nouvelle-categorie", lang), "Rencontres professionnelles");
  }
});

test("missing or empty labels fall back without rendering a blank category", () => {
  const rows = [{ key: "custom", labelFr: "  ", labelEn: " Custom " }];
  assert.equal(eventCategoryLabel(rows, "custom", "fr"), "Custom");
  assert.equal(eventCategoryLabel([], "ancienne-categorie", "fr"), "ancienne-categorie");
  assert.equal(eventCategoryLabel([], "", "fr"), "");
});

test("a refreshed admin label is reflected without changing the stored category key", () => {
  const updated = categories.map((cat) => cat.key === "nouvelle-categorie"
    ? { ...cat, labelFr: "Rencontres et échanges" } : cat);
  assert.equal(eventCategoryLabel(updated, "nouvelle-categorie", "fr"), "Rencontres et échanges");
  assert.equal(categories[1].key, "nouvelle-categorie");
});

const source = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");

test("home categories use draft selection, apply, reset and active filter counts", () => {
  const home = source("app/(tabs)/index.tsx");
  assert.match(home, /configEventCategories\.map\(\(category\)/);
  assert.match(home, /setDraftCategory\(selectedCategory\)/);
  assert.match(home, /setDraftCategory\(category\.key\)/);
  assert.match(home, /setSelectedCategory\(configEventCategories\.some/);
  assert.match(home, /const resetFilters = .*setDraftCategory\(""\)/);
  assert.match(home, /if \(selectedCategory\) n\+\+/);
  assert.match(home, /category: selectedCategory/);
  assert.match(home, /venueVideoAdsQuery\.refetch\(\), refreshConfig\(\)/);
});

test("creation, browsing and display all use the dynamic admin catalog", () => {
  const form = source("app/create-event.tsx");
  assert.match(form, /category: string;/);
  assert.match(form, /category: form\.category/);
  assert.match(form, /eventCategoryLabel\(configEventCategories, cat\.key, lang\)/);
  assert.doesNotMatch(form, /t\(cat\.key/);
  const allEvents = source("app/all-events.tsx");
  assert.match(allEvents, /configEventCategories\.map/);
  assert.doesNotMatch(allEvents, /CATEGORIES\.map/);
  for (const path of ["components/EventCard.tsx", "app/event/[id].tsx"]) {
    assert.match(source(path), /eventCategoryLabel\(configEventCategories, event\.category/);
  }
});

test("configuration refreshes on resume and accepts deletions including an empty catalog", () => {
  const context = source("context/AppContext.tsx");
  assert.match(context, /nextState === "active" && prev !== "active"\) \{\s+void refreshConfig\(\)/);
  assert.match(context, /loadCollection<ConfigEventCategory>/);
  assert.match(context, /setConfigEventCategories\(items\)/);
  assert.match(context, /setSelectedCategory\(\(current\) => items\.some/);
  for (const path of ["app/create-event.tsx", "app/all-events.tsx"]) {
    assert.match(source(path), /void refreshConfig\(\)/);
  }
});
