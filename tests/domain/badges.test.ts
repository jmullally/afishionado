// SPEC domain §3 (badges)
import { describe, expect, it } from "vitest";
import { ALL_BADGES, badgesUnlockedBy, earnedBadges } from "@/lib/badges";
import type { Checkin } from "@/lib/types";
import { makeCheckin, many } from "./fixtures";

const ids = (c: Checkin[]) => earnedBadges(c).map((b) => b.id);
const has = (c: Checkin[], id: string) => ids(c).includes(id);

/** Asserts `id` is not earned with n-1 check-ins built by f, and is earned with n. */
function threshold(id: string, n: number, f: Parameters<typeof many>[1]) {
  expect(has(many(n - 1, f), id)).toBe(false);
  expect(has(many(n, f), id)).toBe(true);
}

describe("§3 badges", () => {
  it("DOM-3.1 there are 23 badges, each with a unique id, an icon, a name and a description, in a fixed order", () => {
    expect(ALL_BADGES.map((b) => b.id)).toEqual([
      "first-tin", "regular", "devotee", "afishionado", "centurion", "explorer", "collector", "school",
      "sardine", "mackerel", "anchovy", "shellfish", "tentacles", "ink", "spicy", "smoked", "passport",
      "globetrotter", "brands", "photographer", "perfect", "critic", "loyal",
    ]);
    for (const b of ALL_BADGES) {
      expect(Object.keys(b).sort()).toEqual(["description", "icon", "id", "name"]);
      expect(b.icon && b.name && b.description).toBeTruthy();
    }
    expect(ALL_BADGES.find((b) => b.id === "afishionado")).toMatchObject({ name: "True Afishionado", description: "50 check-ins" });
  });

  it("DOM-3.2 an empty diary earns no badges", () => {
    expect(earnedBadges([])).toEqual([]);
  });

  it("DOM-3.3 check-in count badges: First Tin 1, Regular 10, Devotee 25, True Afishionado 50, Centurion 100", () => {
    const same = () => ({ product_id: "same" });
    threshold("first-tin", 1, same);
    threshold("regular", 10, same);
    threshold("devotee", 25, same);
    threshold("afishionado", 50, same);
    threshold("centurion", 100, same);
  });

  it("DOM-3.4 different-tin badges count distinct product ids: Explorer 10, Collector 25", () => {
    threshold("explorer", 10, () => ({}));
    threshold("collector", 25, () => ({}));
    expect(has(many(30, (i) => ({ product_id: `p${i % 9}` })), "explorer")).toBe(false);
  });

  it("DOM-3.5 School of Fish needs 5 distinct species", () => {
    const sp = ["sardines", "tuna", "mackerel", "squid", "salmon"];
    threshold("school", 5, (i) => ({ product: { species: sp[i] } }));
    expect(has(many(10, () => ({ product: { species: "tuna" } })), "school")).toBe(false);
  });

  it("DOM-3.6 species badges need 5 check-ins of sardines, mackerel or anchovies respectively", () => {
    threshold("sardine", 5, () => ({ product: { species: "sardines" } }));
    threshold("mackerel", 5, () => ({ product: { species: "mackerel" } }));
    threshold("anchovy", 5, () => ({ product: { species: "anchovies" } }));
  });

  it("DOM-3.7 Shell Game needs one of mussels, clams, cockles or oysters; Eight Arms one of octopus or squid", () => {
    for (const s of ["mussels", "clams", "cockles", "oysters"]) expect(has([makeCheckin({ product: { species: s } })], "shellfish")).toBe(true);
    expect(has([makeCheckin({ product: { species: "tuna" } })], "shellfish")).toBe(false);
    for (const s of ["octopus", "squid"]) expect(has([makeCheckin({ product: { species: s } })], "tentacles")).toBe(true);
    expect(has([makeCheckin({ product: { species: "mussels" } })], "tentacles")).toBe(false);
  });

  it("DOM-3.8 packed-in badges: Ink Blot 1 ink tin, Feeling Hot 3 spicy, Smoke Signals 3 smoked (any position in packings)", () => {
    expect(has([makeCheckin({ product: { packings: ["olive oil", "ink"] } })], "ink")).toBe(true);
    expect(has([makeCheckin({ product: { packings: ["olive oil"] } })], "ink")).toBe(false);
    threshold("spicy", 3, () => ({ product: { packings: ["tomato sauce", "spicy"] } }));
    threshold("smoked", 3, () => ({ product: { packings: ["smoked"] } }));
  });

  it("DOM-3.9 packed-in badges also read the older single packing value", () => {
    threshold("smoked", 3, () => ({ product: { packings: [], packing: "smoked" } }));
  });

  it("DOM-3.10 country badges count distinct brand countries, ignoring unknown: Passport 3, Globetrotter 5", () => {
    const countries = ["Portugal", "Spain", "France", "Norway", "Japan"];
    threshold("passport", 3, (i) => ({ product: { brand: { country: countries[i] } } }));
    threshold("globetrotter", 5, (i) => ({ product: { brand: { country: countries[i] } } }));
    const withNull = [...many(2, (i) => ({ product: { brand: { country: countries[i] } } })), makeCheckin({ product: { brand: { country: null } } })];
    expect(has(withNull, "passport")).toBe(false);
  });

  it("DOM-3.11 Brand Hopper needs 10 distinct brands", () => {
    threshold("brands", 10, (i) => ({ product: { brand: { id: `brand${i}` } } }));
    expect(has(many(12, () => ({ product: { brand: { id: "same" } } })), "brands")).toBe(false);
  });

  it("DOM-3.12 Food Photographer needs 10 check-ins with a photo", () => {
    threshold("photographer", 10, (i) => ({ photo_path: `u1/${i}.jpg` }));
    expect(has(many(12, () => ({ photo_path: null })), "photographer")).toBe(false);
  });

  it("DOM-3.13 Perfect Tin needs a 5-star rating; Tough Critic a rating of 1 or less (numeric strings count)", () => {
    expect(has([makeCheckin({ rating: 5 })], "perfect")).toBe(true);
    expect(has([makeCheckin({ rating: "5" as unknown as number })], "perfect")).toBe(true);
    expect(has([makeCheckin({ rating: 4.5 })], "perfect")).toBe(false);
    expect(has([makeCheckin({ rating: 1 })], "critic")).toBe(true);
    expect(has([makeCheckin({ rating: 0.5 })], "critic")).toBe(true);
    expect(has([makeCheckin({ rating: 1.5 })], "critic")).toBe(false);
  });

  it("DOM-3.14 Old Faithful needs the same tin checked in 3 times", () => {
    threshold("loyal", 3, () => ({ product_id: "same" }));
    expect(has(many(6, (i) => ({ product_id: `p${i % 3}` })), "loyal")).toBe(false);
  });

  it("DOM-3.15 earned badges come back in the fixed badge order", () => {
    const c = [makeCheckin({ rating: 5, product: { species: "squid" } })];
    expect(ids(c)).toEqual(["first-tin", "tentacles", "perfect"]);
  });

  it("DOM-3.16 badgesUnlockedBy returns the badges earned with a check-in but not by the check-ins created before it", () => {
    const earlier = many(9, () => ({ product_id: "same" }));
    const tenth = makeCheckin({ product_id: "other", rating: 5 });
    const later = makeCheckin({ product: { species: "squid" } });
    const all = [later, tenth, ...earlier]; // order of the list doesn't matter
    expect(badgesUnlockedBy(tenth, all).map((b) => b.id)).toEqual(["regular", "perfect"]);
    expect(badgesUnlockedBy(earlier[0], all).map((b) => b.id)).toEqual(["first-tin"]);
    expect(badgesUnlockedBy(earlier[1], all)).toEqual([]);
    expect(badgesUnlockedBy(later, all).map((b) => b.id)).toEqual(["tentacles"]);
  });

  it("DOM-3.17 badgesUnlockedBy works when the check-in isn't in the list and ignores a duplicate of itself", () => {
    const earlier = many(2, () => ({ product_id: "same" }));
    const third = makeCheckin({ product_id: "same" });
    expect(badgesUnlockedBy(third, earlier).map((b) => b.id)).toEqual(["loyal"]);
    expect(badgesUnlockedBy(third, [...earlier, third, third]).map((b) => b.id)).toEqual(["loyal"]);
  });
});
