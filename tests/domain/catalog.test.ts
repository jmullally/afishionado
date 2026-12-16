// SPEC domain §1 (catalog vocabulary) and §2 (tin wording)
import { describe, expect, it } from "vitest";
import { fishLabel, fishSummary, packingsOf } from "@/lib/fish";
import { CHECKIN_SELECT, kindsFor, PACKINGS, PRODUCT_SELECT, SPECIES, SUBSPECIES } from "@/lib/types";

describe("§1 catalog vocabulary", () => {
  it("DOM-1.1 lists the fish in display order, ending with 'other'", () => {
    expect(SPECIES).toEqual([
      "sardines", "mackerel", "anchovies", "tuna", "salmon", "trout", "herring",
      "mussels", "cockles", "clams", "oysters", "octopus", "squid", "other",
    ]);
  });

  it("DOM-1.2 lists the packed-in options in display order, ending with 'other'", () => {
    expect(PACKINGS).toEqual([
      "olive oil", "sunflower oil", "tomato sauce", "escabeche", "spicy", "lemon",
      "smoked", "brine", "water", "ink", "other",
    ]);
  });

  it("DOM-1.3 has a starter list of kinds for each fish except cockles and other", () => {
    for (const s of SPECIES) {
      if (s === "cockles" || s === "other") expect(SUBSPECIES[s]).toBeUndefined();
      else expect(SUBSPECIES[s]?.length).toBeGreaterThan(0);
    }
    expect(Object.keys(SUBSPECIES).every((k) => (SPECIES as readonly string[]).includes(k))).toBe(true);
    expect(SUBSPECIES.tuna).toEqual(["albacore", "yellowfin", "skipjack", "bluefin", "bigeye", "tongol"]);
    expect(SUBSPECIES.sardines).toEqual(["european", "brisling", "pacific", "sardinella"]);
  });

  it("DOM-1.4 kindsFor returns the kinds for a fish, or an empty list for fish without kinds or unknown fish", () => {
    expect(kindsFor("tuna")).toEqual(SUBSPECIES.tuna);
    expect(kindsFor("salmon")).toContain("sockeye");
    expect(kindsFor("cockles")).toEqual([]);
    expect(kindsFor("other")).toEqual([]);
    expect(kindsFor("whale")).toEqual([]);
    expect(kindsFor("")).toEqual([]);
  });

  it("DOM-1.5 kind names are lower-case and unique within each fish", () => {
    for (const kinds of Object.values(SUBSPECIES)) {
      expect(new Set(kinds).size).toBe(kinds.length);
      for (const k of kinds) expect(k).toBe(k.toLowerCase());
    }
  });

  it("DOM-1.6 select strings embed the brand in a product and the product (with brand) in a check-in", () => {
    expect(PRODUCT_SELECT).toBe("*, brand:brands(*)");
    expect(CHECKIN_SELECT).toBe("*, product:products(*, brand:brands(*))");
  });
});

describe("§2 tin wording", () => {
  it("DOM-2.1 packingsOf returns the packings list when it has entries", () => {
    expect(packingsOf({ species: "tuna", packings: ["olive oil", "lemon"], packing: "brine" })).toEqual(["olive oil", "lemon"]);
  });

  it("DOM-2.2 packingsOf falls back to the older single packing value, else an empty list", () => {
    expect(packingsOf({ species: "tuna", packings: [], packing: "brine" })).toEqual(["brine"]);
    expect(packingsOf({ species: "tuna", packings: null, packing: "water" })).toEqual(["water"]);
    expect(packingsOf({ species: "tuna", packing: "water" })).toEqual(["water"]);
    expect(packingsOf({ species: "tuna", packings: [], packing: null })).toEqual([]);
    expect(packingsOf({ species: "tuna" })).toEqual([]);
  });

  it("DOM-2.3 fishLabel is 'species (kind)', or just the species when the kind is unknown", () => {
    expect(fishLabel({ species: "tuna", subspecies: "albacore" })).toBe("tuna (albacore)");
    expect(fishLabel({ species: "tuna", subspecies: null })).toBe("tuna");
    expect(fishLabel({ species: "tuna", subspecies: "" })).toBe("tuna");
    expect(fishLabel({ species: "cockles" })).toBe("cockles");
  });

  it("DOM-2.4 fishSummary joins the label and comma-separated packings with ' · ', omitting an empty packings part", () => {
    expect(fishSummary({ species: "tuna", subspecies: "albacore", packings: ["olive oil", "tomato sauce"] })).toBe(
      "tuna (albacore) · olive oil, tomato sauce",
    );
    expect(fishSummary({ species: "sardines", packing: "spicy" })).toBe("sardines · spicy");
    expect(fishSummary({ species: "mussels", packings: [] })).toBe("mussels");
  });
});
