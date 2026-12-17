// SPEC server §2–§7: server actions in src/app/actions.ts
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PACKINGS } from "@/lib/types";
import { redirectOf, reset, state } from "./mocks";
import type { FakeSupabase } from "./fakeSupabase";

vi.mock("next/cache", async () => {
  const { state } = await import("./mocks");
  return { revalidatePath: (...a: unknown[]) => void state.revalidated.push(a) };
});
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`NEXT_REDIRECT;${url}`);
  },
}));
vi.mock("next/headers", () => ({ cookies: async () => ({ getAll: () => [], set: () => {} }) }));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), connection: async () => {} }));
vi.mock("@supabase/ssr", async () => {
  const { state } = await import("./mocks");
  return { createServerClient: () => state.fake.client };
});

const { toggleWishlist, deleteCheckin, addTin, linkBarcode, signOut, deleteAccount } = await import("@/app/actions");

let fake: FakeSupabase;
beforeEach(() => {
  fake = reset();
});

function form(fields: Record<string, string | string[]>) {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) for (const x of [v].flat()) f.append(k, x);
  return f;
}

describe("§1 signed-out callers", () => {
  it("SRV-1.5 every action redirects a signed-out caller to /login without touching data", async () => {
    const calls: [string, () => Promise<unknown>][] = [
      ["toggleWishlist", () => toggleWishlist("p1", false)],
      ["deleteCheckin", () => deleteCheckin("c1")],
      ["addTin", () => addTin({}, form({ brand: "A", name: "B", species: "sardines" }))],
      ["linkBarcode", () => linkBarcode(form({ barcode: "12345678", product: "p1" }))],
      ["signOut", () => signOut()],
      ["deleteAccount", () => deleteAccount()],
    ];
    for (const [, run] of calls) {
      fake = reset(null);
      expect(await redirectOf(run())).toBe("/login");
      expect(fake.chains).toEqual([]);
      expect(fake.storageCalls).toEqual([]);
      expect(fake.authCalls).toEqual(["getUser"]);
      expect(state.revalidated).toEqual([]);
    }
  });
});

describe("§2 toggleWishlist", () => {
  it("SRV-2.1 removes the user's wishlist row when the tin is already saved", async () => {
    await toggleWishlist("p1", true);
    expect(fake.chains).toEqual([
      { kind: "from", target: "wishlist", args: [], steps: [["delete", []], ["eq", ["user_id", "user-1"]], ["eq", ["product_id", "p1"]]] },
    ]);
  });

  it("SRV-2.2 adds a wishlist row for the user when the tin is not saved", async () => {
    await toggleWishlist("p1", false);
    expect(fake.chains).toEqual([
      { kind: "from", target: "wishlist", args: [], steps: [["insert", [{ user_id: "user-1", product_id: "p1" }]]] },
    ]);
  });

  it("SRV-2.3 refreshes the tin page and the wishlist", async () => {
    await toggleWishlist("p1", false);
    expect(state.revalidated).toEqual([["/tins/p1"], ["/wishlist"]]);
  });
});

describe("§3 deleteCheckin", () => {
  it("SRV-3.1 looks the check-in up by id and owner, and does nothing if it is not the user's", async () => {
    expect(await redirectOf(deleteCheckin("c1"))).toBeNull();
    expect(fake.chains).toHaveLength(1);
    expect(fake.chains[0].steps).toEqual([
      ["select", ["photo_path, thumb_path, product_id"]],
      ["eq", ["id", "c1"]],
      ["eq", ["user_id", "user-1"]],
      ["single", []],
    ]);
    expect(fake.storageCalls).toEqual([]);
    expect(state.revalidated).toEqual([]);
  });

  it("SRV-3.2 deletes the row and removes its photo and thumbnail from storage", async () => {
    fake.respond = (c) =>
      c.steps[0][0] === "select" ? { data: { photo_path: "user-1/c1.jpg", thumb_path: "user-1/c1_thumb.jpg", product_id: "p9" } } : undefined;
    await redirectOf(deleteCheckin("c1"));
    expect(fake.chains[1]).toEqual({ kind: "from", target: "checkins", args: [], steps: [["delete", []], ["eq", ["id", "c1"]]] });
    expect(fake.storageCalls).toEqual([
      { bucket: "checkin-photos", method: "remove", args: [["user-1/c1.jpg", "user-1/c1_thumb.jpg"]] },
    ]);
  });

  it("SRV-3.2 makes no storage call for a check-in without a photo, and skips a missing thumbnail", async () => {
    fake.respond = (c) => (c.steps[0][0] === "select" ? { data: { photo_path: null, thumb_path: null, product_id: "p9" } } : undefined);
    await redirectOf(deleteCheckin("c1"));
    expect(fake.storageCalls).toEqual([]);

    fake = reset();
    fake.respond = (c) => (c.steps[0][0] === "select" ? { data: { photo_path: "u/a.jpg", thumb_path: null, product_id: "p9" } } : undefined);
    await redirectOf(deleteCheckin("c1"));
    expect(fake.storageCalls[0].args).toEqual([["u/a.jpg"]]);
  });

  it("SRV-3.3 refreshes the whole app and redirects to the tin's page", async () => {
    fake.respond = (c) => (c.steps[0][0] === "select" ? { data: { photo_path: null, thumb_path: null, product_id: "p9" } } : undefined);
    expect(await redirectOf(deleteCheckin("c1"))).toBe("/tins/p9");
    expect(state.revalidated).toEqual([["/", "layout"]]);
  });
});

describe("§4 addTin", () => {
  const ok = (brandId: string | null = "b1") => (c: { target: string; steps: [string, unknown[]][] }) => {
    if (c.target === "brands" && c.steps[0][0] === "select") return { data: brandId ? { id: brandId } : null };
    if (c.target === "brands") return { data: { id: "b-new" } };
    if (c.target === "products") return { data: { id: "p-new" } };
    return undefined;
  };
  const productInsert = () => fake.on("products")[0].steps[0][1][0] as Record<string, unknown>;

  it("SRV-4.1 requires brand, name and species (after trimming) and writes nothing otherwise", async () => {
    const forms: Record<string, string>[] = [
      { brand: "  ", name: "Sardines", species: "sardines" },
      { brand: "Ati Manel", name: "", species: "sardines" },
      { brand: "Ati Manel", name: "Sardines", species: " " },
      {},
    ];
    for (const f of forms) {
      fake = reset();
      expect(await addTin({}, form(f))).toEqual({ error: "Brand, name and species are required." });
      expect(fake.chains).toEqual([]);
    }
  });

  it("SRV-4.2 keeps the kind only when it belongs to the chosen fish", async () => {
    fake.respond = ok();
    await redirectOf(addTin({}, form({ brand: "B", name: "N", species: "tuna", subspecies: " albacore " })));
    expect(productInsert().subspecies).toBe("albacore");

    fake = reset();
    fake.respond = ok();
    await redirectOf(addTin({}, form({ brand: "B", name: "N", species: "sardines", subspecies: "albacore" })));
    expect(productInsert().subspecies).toBeNull();
  });

  it("SRV-4.3 keeps only known packings, trimmed, de-duplicated and in the list's order", async () => {
    fake.respond = ok();
    await redirectOf(
      addTin({}, form({ brand: "B", name: "N", species: "sardines", packings: ["spicy", " olive oil", "gravy", "spicy"] })),
    );
    expect(productInsert().packings).toEqual(["olive oil", "spicy"]);
    expect(PACKINGS.indexOf("olive oil")).toBeLessThan(PACKINGS.indexOf("spicy"));
  });

  it("SRV-4.4 stores a positive size rounded to whole grams, otherwise no size", async () => {
    const cases: [string | undefined, number | null][] = [["120.6", 121], ["0", null], ["-5", null], ["abc", null], [undefined, null], ["", null]];
    for (const [raw, want] of cases) {
      fake = reset();
      fake.respond = ok();
      const f: Record<string, string> = { brand: "B", name: "N", species: "sardines" };
      if (raw !== undefined) f.size_g = raw;
      await redirectOf(addTin({}, form(f)));
      expect(productInsert().size_g).toBe(want);
    }
  });

  it("SRV-4.5 stores a normalised 8–14 digit barcode, otherwise none", async () => {
    const cases: [string, string | null][] = [["5 601010 0123 45", "5601010012345"], ["1234567", null], ["123456789012345", null], ["", null]];
    for (const [raw, want] of cases) {
      fake = reset();
      fake.respond = ok();
      await redirectOf(addTin({}, form({ brand: "B", name: "N", species: "sardines", barcode: raw })));
      expect(productInsert().barcode).toBe(want);
    }
  });

  it("SRV-4.6 reuses an existing brand matched case-insensitively, with LIKE wildcards escaped", async () => {
    fake.respond = ok("b1");
    await redirectOf(addTin({}, form({ brand: "  50%_Off\\Fish ", name: "N", species: "sardines" })));
    expect(fake.on("brands")).toHaveLength(1);
    expect(fake.on("brands")[0].steps).toEqual([["select", ["id"]], ["ilike", ["name", "50\\%\\_Off\\\\Fish"]], ["maybeSingle", []]]);
    expect(productInsert().brand_id).toBe("b1");
  });

  it("SRV-4.7 creates a missing brand owned by the user", async () => {
    fake.respond = ok(null);
    await redirectOf(addTin({}, form({ brand: " Ati Manel ", name: "N", species: "sardines" })));
    expect(fake.on("brands")[1].steps).toEqual([
      ["insert", [{ name: "Ati Manel", created_by: "user-1" }]],
      ["select", ["id"]],
      ["single", []],
    ]);
    expect(productInsert().brand_id).toBe("b-new");
  });

  it("SRV-4.7 returns the database message when the brand cannot be created", async () => {
    fake.respond = (c) => (c.target === "brands" && c.steps[0][0] === "insert" ? { error: { message: "brand boom" } } : undefined);
    expect(await addTin({}, form({ brand: "B", name: "N", species: "sardines" }))).toEqual({ error: "brand boom" });
    expect(fake.on("products")).toEqual([]);
  });

  it("SRV-4.8 inserts the tin with every field and the user as creator", async () => {
    fake.respond = ok();
    await redirectOf(
      addTin({}, form({ brand: "B", name: " Spiced ", species: "sardines", packings: "olive oil", size_g: "120", barcode: "12345678" })),
    );
    expect(fake.on("products")[0].steps).toEqual([
      [
        "insert",
        [{ brand_id: "b1", name: "Spiced", species: "sardines", subspecies: null, packings: ["olive oil"], size_g: 120, barcode: "12345678", created_by: "user-1" }],
      ],
      ["select", ["id"]],
      ["single", []],
    ]);
  });

  it("SRV-4.8 explains a duplicate barcode and passes other errors through", async () => {
    fake.respond = (c) => (c.target === "products" ? { error: { message: "dup", code: "23505" } } : ok()(c));
    expect(await addTin({}, form({ brand: "B", name: "N", species: "sardines" }))).toEqual({
      error: "Another tin in the catalog already has this barcode.",
    });
    fake.respond = (c) => (c.target === "products" ? { error: { message: "other", code: "42501" } } : ok()(c));
    expect(await addTin({}, form({ brand: "B", name: "N", species: "sardines" }))).toEqual({ error: "other" });
    expect(state.revalidated).toEqual([]);
  });

  it("SRV-4.9 on success refreshes the catalog and continues to a check-in for the new tin", async () => {
    fake.respond = ok();
    expect(await redirectOf(addTin({}, form({ brand: "B", name: "N", species: "sardines" })))).toBe("/checkin/new?product=p-new");
    expect(state.revalidated).toEqual([["/tins"]]);
  });
});

describe("§5 linkBarcode", () => {
  it("SRV-5.1 attaches a normalised barcode to the tin through set_product_barcode", async () => {
    await redirectOf(linkBarcode(form({ barcode: "0 12345 67890 5", product: "p1" })));
    expect(fake.chains).toEqual([{ kind: "rpc", target: "set_product_barcode", args: [{ p_product_id: "p1", p_barcode: "012345678905" }], steps: [] }]);
  });

  it("SRV-5.2 skips the database when the barcode is invalid or the tin is missing", async () => {
    await redirectOf(linkBarcode(form({ barcode: "123", product: "p1" })));
    await redirectOf(linkBarcode(form({ barcode: "12345678" })));
    expect(fake.chains).toEqual([]);
  });

  it("SRV-5.3 refreshes the catalog, then continues to the check-in form or the tin page", async () => {
    expect(await redirectOf(linkBarcode(form({ barcode: "12345678", product: "p1", for: "checkin" })))).toBe("/checkin/new?product=p1");
    expect(await redirectOf(linkBarcode(form({ barcode: "12345678", product: "p1" })))).toBe("/tins/p1");
    expect(await redirectOf(linkBarcode(form({ barcode: "nope", product: "p1", for: "other" })))).toBe("/tins/p1");
    expect(state.revalidated).toEqual([["/tins"], ["/tins"], ["/tins"]]);
  });
});

describe("§6 signOut", () => {
  it("SRV-6.1 signs out and redirects to /login", async () => {
    expect(await redirectOf(signOut())).toBe("/login");
    expect(fake.authCalls).toEqual(["getUser", "signOut"]);
  });
});

describe("§7 deleteAccount", () => {
  it("SRV-7.1 removes photos page by page, then deletes the account and signs out", async () => {
    const pages = [[{ name: "a.jpg" }, { name: "a_thumb.jpg" }], [{ name: "b.jpg" }], []];
    fake.storageRespond = (c) => (c.method === "list" ? { data: pages.shift() } : undefined);
    expect(await deleteAccount()).toEqual({});
    expect(fake.storageCalls).toEqual([
      { bucket: "checkin-photos", method: "list", args: ["user-1", { limit: 1000 }] },
      { bucket: "checkin-photos", method: "remove", args: [["user-1/a.jpg", "user-1/a_thumb.jpg"]] },
      { bucket: "checkin-photos", method: "list", args: ["user-1", { limit: 1000 }] },
      { bucket: "checkin-photos", method: "remove", args: [["user-1/b.jpg"]] },
      { bucket: "checkin-photos", method: "list", args: ["user-1", { limit: 1000 }] },
    ]);
    expect(fake.chains).toEqual([{ kind: "rpc", target: "delete_my_account", args: [], steps: [] }]);
    expect(fake.authCalls).toEqual(["getUser", "signOut"]);
  });

  it("SRV-7.2 stops with an error when the photos cannot be listed", async () => {
    fake.storageRespond = () => ({ error: { message: "list down" } });
    expect(await deleteAccount()).toEqual({ error: "Couldn't remove your photos: list down" });
    expect(fake.chains).toEqual([]);
    expect(fake.authCalls).not.toContain("signOut");
  });

  it("SRV-7.3 stops with an error when the photos cannot be removed", async () => {
    fake.storageRespond = (c) => (c.method === "list" ? { data: [{ name: "a.jpg" }] } : { error: { message: "rm down" } });
    expect(await deleteAccount()).toEqual({ error: "Couldn't remove your photos: rm down" });
    expect(fake.chains).toEqual([]);
  });

  it("SRV-7.4 reports a failed account deletion and stays signed in", async () => {
    fake.storageRespond = (c) => (c.method === "list" ? { data: [] } : undefined);
    fake.respond = (c) => (c.target === "delete_my_account" ? { error: { message: "rpc down" } } : undefined);
    expect(await deleteAccount()).toEqual({ error: "Couldn't delete your account: rpc down" });
    expect(fake.authCalls).toEqual(["getUser"]);
  });
});
