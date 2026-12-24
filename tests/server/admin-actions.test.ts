// SPEC server §14: admin server actions in src/app/admin-actions.ts
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PACKINGS } from "@/lib/types";
import { redirectOf, reset, state } from "./mocks";
import type { Chain, FakeSupabase, Result } from "./fakeSupabase";

vi.mock("next/cache", async () => {
  const { state } = await import("./mocks");
  return { revalidatePath: (...a: unknown[]) => void state.revalidated.push(a) };
});
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`NEXT_REDIRECT;${url}`);
  },
  notFound: () => {
    throw new Error("NEXT_HTTP_ERROR_FALLBACK;404");
  },
}));
vi.mock("next/headers", () => ({ cookies: async () => ({ getAll: () => [], set: () => {} }) }));
vi.mock("next/server", async (orig) => ({ ...(await orig<typeof import("next/server")>()), connection: async () => {} }));
vi.mock("@supabase/ssr", async () => {
  const { state } = await import("./mocks");
  return { createServerClient: () => state.fake.client };
});

const {
  updateTin, setTinHidden, deleteTin, mergeTins, updateBrand, deleteBrand, mergeBrands,
  removeCheckinPhoto, removeCheckinNote, deleteReportedCheckin, clearDisplayName, dismissReport,
} = await import("@/app/admin-actions");

const LAYOUT = [["/", "layout"]];
const IS_ADMIN: Chain = { kind: "rpc", target: "is_admin", args: [], steps: [] };

let fake: FakeSupabase;

/** A signed-in admin; `respond` answers every other chain. */
function admin(respond: (c: Chain) => Result | undefined = () => undefined) {
  fake.respond = (c) => (c.target === "is_admin" ? { data: true } : respond(c));
}
/** Chains after the admin check. */
const work = () => fake.chains.filter((c) => c.target !== "is_admin");

beforeEach(() => {
  fake = reset();
  admin();
});

function form(fields: Record<string, string | string[]>) {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) for (const x of [v].flat()) f.append(k, x);
  return f;
}

const tinForm = (over: Record<string, string | string[]> = {}) =>
  form({ brand_id: "b1", name: "Sardines in olive oil", species: "sardines", status: "approved", ...over });
const tinUpdate = () => work()[0].steps[0][1][0] as Record<string, unknown>;

const everyAction: [string, () => Promise<unknown>][] = [
  ["updateTin", () => updateTin("p1", {}, tinForm())],
  ["setTinHidden", () => setTinHidden("p1", true)],
  ["deleteTin", () => deleteTin("p1")],
  ["mergeTins", () => mergeTins("p1", "p2")],
  ["updateBrand", () => updateBrand("b1", {}, form({ name: "Ati Manel" }))],
  ["deleteBrand", () => deleteBrand("b1")],
  ["mergeBrands", () => mergeBrands("b1", "b2")],
  ["removeCheckinPhoto", () => removeCheckinPhoto("c1")],
  ["removeCheckinNote", () => removeCheckinNote("c1")],
  ["deleteReportedCheckin", () => deleteReportedCheckin("c1")],
  ["clearDisplayName", () => clearDisplayName("u2")],
  ["dismissReport", () => dismissReport("r1")],
];

describe("§14 the admin gate on every action", () => {
  it("SRV-14.3 every admin action gives a non-admin a 404 and reads or writes nothing else", async () => {
    for (const [name, run] of everyAction) {
      fake = reset();
      fake.respond = (c) => (c.target === "is_admin" ? { data: false } : undefined);
      await expect(run(), name).rejects.toThrow("NEXT_HTTP_ERROR_FALLBACK;404");
      expect(fake.chains, name).toEqual([IS_ADMIN]);
      expect(fake.storageCalls, name).toEqual([]);
      expect(state.revalidated, name).toEqual([]);
    }
  });

  it("SRV-14.3 a failed admin check counts as not an admin", async () => {
    for (const [name, run] of everyAction) {
      fake = reset();
      fake.respond = (c) => (c.target === "is_admin" ? { data: null, error: { message: "boom" } } : undefined);
      await expect(run(), name).rejects.toThrow("NEXT_HTTP_ERROR_FALLBACK;404");
      expect(fake.chains, name).toEqual([IS_ADMIN]);
    }
  });

  it("SRV-1.5 SRV-14.3 every admin action redirects a signed-out caller to /login without touching data", async () => {
    for (const [name, run] of everyAction) {
      fake = reset(null);
      expect(await redirectOf(run()), name).toBe("/login");
      expect(fake.chains, name).toEqual([]);
      expect(fake.storageCalls, name).toEqual([]);
      expect(state.revalidated, name).toEqual([]);
    }
  });
});

describe("§14 refreshing", () => {
  it("SRV-14.4 every admin action that changes something refreshes the whole app, once", async () => {
    for (const [name, run] of everyAction) {
      fake = reset();
      admin((c) => {
        if (c.target === "admin_delete_product" || c.target === "admin_delete_brand") return { data: true };
        if (c.target === "checkins" && c.steps[0][0] === "select") return { data: { photo_path: "u2/c1.jpg", thumb_path: null } };
        return undefined;
      });
      await redirectOf(run());
      expect(state.revalidated, name).toEqual(LAYOUT);
    }
  });
});

describe("§14 updateTin", () => {
  it("SRV-14.5 requires brand, name and species (after trimming) and writes nothing otherwise", async () => {
    for (const over of [{ brand_id: " " }, { name: "" }, { species: "  " }] as Record<string, string>[]) {
      fake = reset();
      admin();
      expect(await updateTin("p1", {}, tinForm(over))).toEqual({ error: "Brand, name and species are required." });
      expect(work()).toEqual([]);
      expect(state.revalidated).toEqual([]);
    }
  });

  it("SRV-14.5 keeps the kind only when it belongs to the fish, and only known packings in list order", async () => {
    await updateTin("p1", {}, tinForm({ species: "tuna", subspecies: " albacore ", packings: ["spicy", " olive oil", "gravy", "spicy"] }));
    expect(tinUpdate().subspecies).toBe("albacore");
    expect(tinUpdate().packings).toEqual(["olive oil", "spicy"]);
    expect(PACKINGS.indexOf("olive oil")).toBeLessThan(PACKINGS.indexOf("spicy"));

    fake = reset();
    admin();
    await updateTin("p1", {}, tinForm({ species: "sardines", subspecies: "albacore" }));
    expect(tinUpdate().subspecies).toBeNull();
    expect(tinUpdate().packings).toEqual([]);
  });

  it("SRV-14.6 stores a positive size rounded to whole grams, clears an empty one, and rejects anything else", async () => {
    for (const [raw, want] of [["120.6", 121], [" 85 ", 85], ["", null]] as const) {
      fake = reset();
      admin();
      expect(await updateTin("p1", {}, tinForm({ size_g: raw }))).toEqual({ saved: true });
      expect(tinUpdate().size_g).toBe(want);
    }
    for (const raw of ["0", "-5", "abc"]) {
      fake = reset();
      admin();
      expect(await updateTin("p1", {}, tinForm({ size_g: raw }))).toEqual({ error: "Size must be a number of grams above 0." });
      expect(work()).toEqual([]);
    }
  });

  it("SRV-14.7 stores a normalised barcode, clears an empty one, and rejects one that isn't 8–14 digits", async () => {
    for (const [raw, want] of [["5 601010 0123 45", "5601010012345"], ["  ", null]] as const) {
      fake = reset();
      admin();
      await updateTin("p1", {}, tinForm({ barcode: raw }));
      expect(tinUpdate().barcode).toBe(want);
    }
    for (const raw of ["1234567", "123456789012345", "abc"]) {
      fake = reset();
      admin();
      expect(await updateTin("p1", {}, tinForm({ barcode: raw }))).toEqual({ error: "A barcode is 8 to 14 digits." });
      expect(work()).toEqual([]);
    }
  });

  it("SRV-14.8 accepts status approved, rejected or pending (approved when missing) and rejects anything else", async () => {
    await updateTin("p1", {}, tinForm({ status: "rejected" }));
    expect(tinUpdate().status).toBe("rejected");

    fake = reset();
    admin();
    await updateTin("p1", {}, tinForm({ status: "pending" }));
    expect(tinUpdate().status).toBe("pending");

    fake = reset();
    admin();
    const f = tinForm();
    f.delete("status");
    await updateTin("p1", {}, f);
    expect(tinUpdate().status).toBe("approved");

    fake = reset();
    admin();
    expect(await updateTin("p1", {}, tinForm({ status: "public" }))).toEqual({ error: "Pick whether the tin is shown or hidden." });
    expect(work()).toEqual([]);
  });

  it("SRV-14.9 updates the tin by id with every field, refreshes the app and reports it saved", async () => {
    const result = await updateTin(
      "p1",
      {},
      form({
        brand_id: "b2", name: " Spiced sardines ", species: "sardines", subspecies: "brisling",
        packings: ["olive oil", "spicy"], size_g: "120", barcode: "12345678", status: "approved",
      }),
    );
    expect(result).toEqual({ saved: true });
    expect(work()).toEqual([
      {
        kind: "from", target: "products", args: [],
        steps: [
          ["update", [{ brand_id: "b2", name: "Spiced sardines", species: "sardines", subspecies: "brisling", packings: ["olive oil", "spicy"], size_g: 120, barcode: "12345678", status: "approved" }]],
          ["eq", ["id", "p1"]],
        ],
      },
    ]);
    expect(state.revalidated).toEqual(LAYOUT);
  });

  it("SRV-14.9 turns a duplicate barcode and a missing brand into friendly errors, and passes others through", async () => {
    const cases: [Result["error"], string][] = [
      [{ message: "duplicate key", code: "23505" }, "Another tin in the catalog already has this barcode."],
      [{ message: "fk violation", code: "23503" }, "That brand no longer exists."],
      [{ message: "boom" }, "boom"],
    ];
    for (const [error, want] of cases) {
      fake = reset();
      admin(() => ({ error }));
      expect(await updateTin("p1", {}, tinForm())).toEqual({ error: want });
      expect(state.revalidated).toEqual([]);
    }
  });
});

describe("§14 setTinHidden", () => {
  it("SRV-14.10 hides a tin by setting status rejected, shows it with approved, and refreshes", async () => {
    await setTinHidden("p1", true);
    expect(work()).toEqual([{ kind: "from", target: "products", args: [], steps: [["update", [{ status: "rejected" }]], ["eq", ["id", "p1"]]] }]);
    expect(state.revalidated).toEqual(LAYOUT);

    fake = reset();
    admin();
    await setTinHidden("p1", false);
    expect(work()[0].steps[0]).toEqual(["update", [{ status: "approved" }]]);
  });
});

describe("§14 deleteTin", () => {
  const answer = (r: Result) => admin((c) => (c.target === "admin_delete_product" ? r : undefined));

  it("SRV-14.11 asks admin_delete_product, and a false answer (the tin has check-ins) is a friendly refusal", async () => {
    answer({ data: false });
    expect(await redirectOf(deleteTin("p1"))).toBeNull();
    expect(await deleteTin("p1")).toEqual({
      error: "This tin has check-ins, so it can't be deleted. Merge it into another tin or hide it instead.",
    });
    expect(work()[0]).toEqual({ kind: "rpc", target: "admin_delete_product", args: [{ p_id: "p1" }], steps: [] });
    expect(fake.on("products")).toEqual([]);
    expect(state.revalidated).toEqual([]);
  });

  it("SRV-14.11 returns the database's message when the RPC fails, without redirecting", async () => {
    answer({ data: null, error: { message: "Tin not found", code: "P0002" } });
    expect(await deleteTin("p1")).toEqual({ error: "Tin not found" });
    expect(state.revalidated).toEqual([]);
  });

  it("SRV-14.12 on a true answer refreshes and redirects to the tin list", async () => {
    answer({ data: true });
    expect(await redirectOf(deleteTin("p1"))).toBe("/admin/tins");
    expect(work()).toEqual([{ kind: "rpc", target: "admin_delete_product", args: [{ p_id: "p1" }], steps: [] }]);
    expect(state.revalidated).toEqual(LAYOUT);
  });
});

describe("§14 mergeTins", () => {
  it("SRV-14.13 calls admin_merge_products, refreshes and redirects to the kept tin", async () => {
    expect(await redirectOf(mergeTins("p1", "p2"))).toBe("/admin/tins/p2");
    expect(work()).toEqual([{ kind: "rpc", target: "admin_merge_products", args: [{ p_from: "p1", p_into: "p2" }], steps: [] }]);
    expect(state.revalidated).toEqual(LAYOUT);
  });

  it("SRV-14.13 refuses a missing target or merging a tin into itself without calling the database", async () => {
    expect(await mergeTins("p1", "")).toEqual({ error: "Pick a tin to merge into." });
    expect(await mergeTins("p1", "p1")).toEqual({ error: "A tin can't be merged into itself." });
    expect(work()).toEqual([]);
  });

  it("SRV-14.13 returns the database's message when the merge fails", async () => {
    admin(() => ({ error: { message: "Tin not found" } }));
    expect(await redirectOf(mergeTins("p1", "p2"))).toBeNull();
    expect(await mergeTins("p1", "p2")).toEqual({ error: "Tin not found" });
    expect(state.revalidated).toEqual([]);

    fake = reset();
    admin(() => ({ error: { message: "Unhide the tin you are merging into first", code: "22023" } }));
    expect(await mergeTins("p1", "p2")).toEqual({ error: "Unhide the tin you are merging into first" });
    expect(state.revalidated).toEqual([]);
  });
});

describe("§14 updateBrand", () => {
  it("SRV-14.14 requires a name and writes nothing otherwise", async () => {
    expect(await updateBrand("b1", {}, form({ name: "  ", country: "Portugal" }))).toEqual({ error: "A brand needs a name." });
    expect(work()).toEqual([]);
  });

  it("SRV-14.14 saves the trimmed name and country (blank country cleared), refreshes and reports it saved", async () => {
    expect(await updateBrand("b1", {}, form({ name: " Ati Manel ", country: " Portugal " }))).toEqual({ saved: true });
    expect(work()).toEqual([
      { kind: "from", target: "brands", args: [], steps: [["update", [{ name: "Ati Manel", country: "Portugal" }]], ["eq", ["id", "b1"]]] },
    ]);
    expect(state.revalidated).toEqual(LAYOUT);

    fake = reset();
    admin();
    await updateBrand("b1", {}, form({ name: "Ati Manel", country: "  " }));
    expect(work()[0].steps[0]).toEqual(["update", [{ name: "Ati Manel", country: null }]]);
  });

  it("SRV-14.14 turns a duplicate name into a friendly error and passes others through", async () => {
    admin(() => ({ error: { message: "duplicate key", code: "23505" } }));
    expect(await updateBrand("b1", {}, form({ name: "Nuri" }))).toEqual({ error: "Another brand already has this name. Merge them instead." });
    expect(state.revalidated).toEqual([]);

    fake = reset();
    admin(() => ({ error: { message: "boom" } }));
    expect(await updateBrand("b1", {}, form({ name: "Nuri" }))).toEqual({ error: "boom" });
  });
});

describe("§14 deleteBrand", () => {
  const answer = (r: Result) => admin((c) => (c.target === "admin_delete_brand" ? r : undefined));

  it("SRV-14.15 asks admin_delete_brand, and a false answer (the brand has tins) is a friendly refusal", async () => {
    answer({ data: false });
    expect(await redirectOf(deleteBrand("b1"))).toBeNull();
    expect(await deleteBrand("b1")).toEqual({
      error: "This brand still has tins, so it can't be deleted. Merge it into another brand instead.",
    });
    expect(work()[0]).toEqual({ kind: "rpc", target: "admin_delete_brand", args: [{ p_id: "b1" }], steps: [] });
    expect(fake.on("brands")).toEqual([]);
    expect(state.revalidated).toEqual([]);
  });

  it("SRV-14.15 returns the database's message when the RPC fails, without redirecting", async () => {
    answer({ data: null, error: { message: "Brand not found", code: "P0002" } });
    expect(await deleteBrand("b1")).toEqual({ error: "Brand not found" });
    expect(state.revalidated).toEqual([]);
  });

  it("SRV-14.16 on a true answer refreshes and redirects to the brand list", async () => {
    answer({ data: true });
    expect(await redirectOf(deleteBrand("b1"))).toBe("/admin/brands");
    expect(state.revalidated).toEqual(LAYOUT);
  });
});

describe("§14 mergeBrands", () => {
  it("SRV-14.17 calls admin_merge_brands, refreshes and redirects to the kept brand", async () => {
    expect(await redirectOf(mergeBrands("b1", "b2"))).toBe("/admin/brands/b2");
    expect(work()).toEqual([{ kind: "rpc", target: "admin_merge_brands", args: [{ p_from: "b1", p_into: "b2" }], steps: [] }]);
    expect(state.revalidated).toEqual(LAYOUT);
  });

  it("SRV-14.17 refuses a missing target or merging a brand into itself, and returns database errors", async () => {
    expect(await mergeBrands("", "b2")).toEqual({ error: "Pick a brand to merge into." });
    expect(await mergeBrands("b1", "b1")).toEqual({ error: "A brand can't be merged into itself." });
    expect(work()).toEqual([]);

    admin(() => ({ error: { message: "Brand not found" } }));
    expect(await mergeBrands("b1", "b2")).toEqual({ error: "Brand not found" });
    expect(state.revalidated).toEqual([]);
  });
});

describe("§14 acting on reports", () => {
  const withPhoto = (photo_path: string | null, thumb_path: string | null, log?: string[]) => {
    admin((c) => {
      log?.push(`${c.target}:${c.steps[0][0]}`);
      return c.target === "checkins" && c.steps[0][0] === "select" ? { data: { photo_path, thumb_path } } : undefined;
    });
    if (log) fake.storageRespond = (s) => void log.push(`storage:${s.method}`);
  };

  it("SRV-14.18 removes the photo files from storage before clearing the check-in's photo paths", async () => {
    const log: string[] = [];
    withPhoto("u2/c1.jpg", "u2/c1_thumb.jpg", log);
    await removeCheckinPhoto("c1");
    expect(log).toEqual(["checkins:select", "storage:remove", "checkins:update"]);
    expect(fake.storageCalls).toEqual([{ bucket: "checkin-photos", method: "remove", args: [["u2/c1.jpg", "u2/c1_thumb.jpg"]] }]);
    expect(fake.on("checkins")).toEqual([
      { kind: "from", target: "checkins", args: [], steps: [["select", ["photo_path, thumb_path"]], ["eq", ["id", "c1"]], ["maybeSingle", []]] },
      { kind: "from", target: "checkins", args: [], steps: [["update", [{ photo_path: null, thumb_path: null }]], ["eq", ["id", "c1"]]] },
    ]);
    expect(state.revalidated).toEqual(LAYOUT);
  });

  it("SRV-14.18 keeps the photo paths when storage refuses, so the photo can still be found and retried", async () => {
    withPhoto("u2/c1.jpg", null);
    fake.storageRespond = () => ({ error: { message: "denied" } });
    await removeCheckinPhoto("c1");
    expect(fake.on("checkins")).toHaveLength(1);
    expect(state.revalidated).toEqual([]);
  });

  it("SRV-14.18 does nothing for a check-in it can't see, and makes no storage call when there is no photo", async () => {
    await removeCheckinPhoto("c1");
    expect(work()).toHaveLength(1);
    expect(fake.storageCalls).toEqual([]);
    expect(state.revalidated).toEqual([]);

    fake = reset();
    withPhoto(null, null);
    await removeCheckinPhoto("c1");
    expect(fake.storageCalls).toEqual([]);
  });

  it("SRV-14.19 clears the check-in's note and refreshes", async () => {
    await removeCheckinNote("c1");
    expect(work()).toEqual([{ kind: "from", target: "checkins", args: [], steps: [["update", [{ note: null }]], ["eq", ["id", "c1"]]] }]);
    expect(state.revalidated).toEqual(LAYOUT);
  });

  it("SRV-14.20 deletes a reported check-in's photo files before the row, then refreshes", async () => {
    const log: string[] = [];
    withPhoto("u2/c1.jpg", "u2/c1_thumb.jpg", log);
    expect(await redirectOf(deleteReportedCheckin("c1"))).toBeNull();
    expect(log).toEqual(["checkins:select", "storage:remove", "checkins:delete"]);
    expect(fake.storageCalls[0].args).toEqual([["u2/c1.jpg", "u2/c1_thumb.jpg"]]);
    expect(fake.on("checkins")[1].steps).toEqual([["delete", []], ["eq", ["id", "c1"]]]);
    expect(state.revalidated).toEqual(LAYOUT);
  });

  it("SRV-14.20 keeps the check-in when storage refuses, and does nothing for a check-in it can't see", async () => {
    withPhoto("u2/c1.jpg", null);
    fake.storageRespond = () => ({ error: { message: "denied" } });
    await deleteReportedCheckin("c1");
    expect(fake.on("checkins")).toHaveLength(1);
    expect(state.revalidated).toEqual([]);

    fake = reset();
    admin();
    await deleteReportedCheckin("c1");
    expect(work()).toHaveLength(1);
    expect(fake.storageCalls).toEqual([]);

    fake = reset();
    withPhoto(null, null);
    await deleteReportedCheckin("c1");
    expect(fake.storageCalls).toEqual([]);
    expect(fake.on("checkins")[1].steps[0]).toEqual(["delete", []]);
  });

  it("SRV-14.21 clears a reported person's display name with admin_clear_display_name and refreshes", async () => {
    await clearDisplayName("u2");
    expect(work()).toEqual([{ kind: "rpc", target: "admin_clear_display_name", args: [{ p_user_id: "u2" }], steps: [] }]);
    expect(state.revalidated).toEqual(LAYOUT);
  });

  it("SRV-14.22 dismisses a report by deleting it and refreshes", async () => {
    await dismissReport("r1");
    expect(work()).toEqual([{ kind: "from", target: "reports", args: [], steps: [["delete", []], ["eq", ["id", "r1"]]] }]);
    expect(state.revalidated).toEqual(LAYOUT);
  });
});
