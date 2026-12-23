// @vitest-environment jsdom
// SPEC screens §18 (admin) and the admin links on /me (SCR-14.11) and /tins/[id] (SCR-5.6)
import { screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import AdminPage from "@/app/(app)/admin/page";
import AdminTinsPage from "@/app/(app)/admin/tins/page";
import AdminTinPage from "@/app/(app)/admin/tins/[id]/page";
import AdminBrandsPage from "@/app/(app)/admin/brands/page";
import AdminBrandPage from "@/app/(app)/admin/brands/[id]/page";
import AdminReportsPage from "@/app/(app)/admin/reports/page";
import MePage from "@/app/(app)/me/page";
import TinPage from "@/app/(app)/tins/[id]/page";
import { ANN, BOB, ME, checkin, product, profile } from "./helpers/fixtures";
import { hrefOf, hrefs, props, renderServer } from "./helpers/render";
import { setClient } from "./helpers/server-mock";
import { allPropsOf, propsOf } from "./helpers/stubs";
import type { FakeOptions } from "./helpers/fake-supabase";

vi.mock("@/lib/supabase/server", () => import("./helpers/server-mock"));
vi.mock("next/navigation", () => import("./helpers/navigation-mock"));
vi.mock("@/app/admin-actions", async () =>
  (await import("./helpers/stubs")).actionsModule(
    "updateTin",
    "setTinHidden",
    "deleteTin",
    "mergeTins",
    "updateBrand",
    "deleteBrand",
    "mergeBrands",
    "removeCheckinPhoto",
    "removeCheckinNote",
    "deleteReportedCheckin",
    "clearDisplayName",
    "dismissReport",
  ),
);
vi.mock("@/components/admin/AdminButtons", async () =>
  (await import("./helpers/stubs")).stubModule(
    "HideTinButton",
    "DeleteTinButton",
    "MergeTinButton",
    "DeleteBrandButton",
    "MergeBrandForm",
    "ReportActions",
  ),
);
// Me and tin detail's other client parts.
vi.mock("@/app/social-actions", async () =>
  (await import("./helpers/stubs")).actionsModule("setDefaultVisibility", "shareAllCheckins", "updateDisplayName"),
);
vi.mock("@/components/ExportButton", async () => (await import("./helpers/stubs")).stubModule("ExportButton"));
vi.mock("@/components/SignOutButton", async () => (await import("./helpers/stubs")).stubModule("SignOutButton"));
vi.mock("@/components/DeleteAccountButton", async () =>
  (await import("./helpers/stubs")).stubModule("DeleteAccountButton"),
);
vi.mock("@/components/WishlistButton", async () => (await import("./helpers/stubs")).stubModule("WishlistButton"));

const ortiz = { id: "b-ortiz", name: "Ortiz", country: "Spain" };
const matiz = { id: "b-matiz", name: "Matiz", country: null };

/** A signed-in admin: is_admin answers true, plus whatever else the test needs. */
const asAdmin = (tables: FakeOptions["tables"] = {}, rpc: FakeOptions["rpc"] = {}) =>
  setClient({ user: ME, tables, rpc: { is_admin: () => true, ...rpc } });
const asUser = (tables: FakeOptions["tables"] = {}) => setClient({ user: ME, tables, rpc: { is_admin: () => false } });

const pages: [string, () => Promise<HTMLElement>][] = [
  ["/admin", () => renderServer(<AdminPage />)],
  ["/admin/tins", () => renderServer(<AdminTinsPage {...props({}, {})} />)],
  ["/admin/tins/[id]", () => renderServer(<AdminTinPage {...props({ id: "p-x" }, {})} />)],
  ["/admin/brands", () => renderServer(<AdminBrandsPage {...props({}, {})} />)],
  ["/admin/brands/[id]", () => renderServer(<AdminBrandPage {...props({ id: ortiz.id }, {})} />)],
  ["/admin/reports", () => renderServer(<AdminReportsPage />)],
];

describe("SCR-18 admin access", () => {
  it.each(pages)("SCR-18.1 %s is a 404 for someone who isn't an admin", async (_path, render) => {
    asUser({ products: [product({ id: "p-x" })], brands: [ortiz] });
    await expect(render()).rejects.toMatchObject({ digest: "NEXT_NOT_FOUND" });
  });

  it.each(pages)("SCR-18.1 %s sends signed-out visitors to /login", async (_path, render) => {
    setClient({ user: null });
    await expect(render()).rejects.toMatchObject({ digest: "NEXT_REDIRECT:/login" });
  });
});

describe("SCR-18 admin home", () => {
  it("SCR-18.2 shows counts of tins (with hidden), brands and open reports, linking to each list", async () => {
    asAdmin({
      products: [product(), product(), product({ status: "rejected" })],
      brands: [ortiz, matiz],
      reports: [{ id: "r1" }, { id: "r2" }],
    });
    await renderServer(<AdminPage />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Admin");
    expect(hrefOf("Back")).toBe("/me");
    expect(screen.getByRole("link", { name: /Tins/ })).toHaveTextContent("3 · 1 hidden ›");
    expect(hrefOf(/Tins/)).toBe("/admin/tins");
    expect(screen.getByRole("link", { name: /Brands/ })).toHaveTextContent("2 ›");
    expect(hrefOf(/Brands/)).toBe("/admin/brands");
    expect(screen.getByRole("link", { name: /Open reports/ })).toHaveTextContent("2 ›");
    expect(hrefOf(/Open reports/)).toBe("/admin/reports");
  });

  it("SCR-18.2 lists tins people added (created_by set), newest first, linking to their edit pages", async () => {
    const seeded = { ...product({ name: "Seeded" }), created_by: null, created_at: "2026-12-20T00:00:00Z" };
    const older = { ...product({ name: "Older" }), created_by: ANN, created_at: "2026-12-01T00:00:00Z" };
    const newer = {
      ...product({ name: "Newer", status: "rejected" }),
      created_by: BOB,
      created_at: "2026-12-10T00:00:00Z",
    };
    asAdmin({ products: [seeded, older, newer] });
    await renderServer(<AdminPage />);
    const list = screen.getByRole("heading", { level: 2, name: "Newest tins added by people" }).closest("section")!;
    const names = within(list)
      .getAllByRole("link")
      .map((a) => a.textContent);
    expect(names).toHaveLength(2);
    expect(names[0]).toContain("Newer");
    expect(names[1]).toContain("Older");
    expect(within(list).getAllByRole("link")[0]).toHaveAttribute("href", `/admin/tins/${newer.id}`);
    expect(within(list).getByText("Hidden")).toBeInTheDocument();
    expect(within(list).getByText("Added Dec 10, 2026")).toBeInTheDocument();
  });

  it("SCR-18.2 says so when nobody has added a tin", async () => {
    asAdmin({ products: [{ ...product(), created_by: null }] });
    await renderServer(<AdminPage />);
    expect(screen.getByText("Nobody has added a tin yet.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Tins/ })).toHaveTextContent("1 ›");
  });
});

describe("SCR-18 admin tins list", () => {
  const a = product({ name: "Sardinas", brand: ortiz });
  const b = product({ name: "Bonito", species: "tuna", status: "rejected", brand: ortiz });
  const c = product({ name: "Anchoas", species: "anchovies", barcode: "8410", brand_id: matiz.id, brand: matiz });

  it("SCR-18.3 lists every tin, hidden ones included and marked, sorted by brand then name, linking to edit", async () => {
    asAdmin({ products: [a, b, c], brands: [ortiz, matiz] });
    await renderServer(<AdminTinsPage {...props({}, {})} />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Tins");
    expect(hrefOf("Back")).toBe("/admin");
    expect(screen.getByText("3 tins, hidden ones included. Tap one to edit it.")).toBeInTheDocument();
    expect(hrefs().filter((h) => h?.startsWith("/admin/tins/"))).toEqual([
      `/admin/tins/${c.id}`,
      `/admin/tins/${b.id}`,
      `/admin/tins/${a.id}`,
    ]);
    expect(screen.getAllByText("Hidden")).toHaveLength(1);
    expect(screen.getByRole("searchbox")).toHaveAttribute("name", "q");
    expect(screen.getByRole("searchbox").closest("form")).toHaveAttribute("action", "/admin/tins");
  });

  it("SCR-18.3 ?q= searches brand, tin name, fish and barcode", async () => {
    asAdmin({ products: [a, b, c], brands: [ortiz, matiz] });
    await renderServer(<AdminTinsPage {...props({}, { q: "tuna" })} />);
    expect(screen.getByRole("searchbox")).toHaveValue("tuna");
    expect(hrefs().filter((h) => h?.startsWith("/admin/tins/"))).toEqual([`/admin/tins/${b.id}`]);

    await renderServer(<AdminTinsPage {...props({}, { q: "matiz" })} />);
    expect(hrefs().filter((h) => h?.startsWith("/admin/tins/"))).toEqual([`/admin/tins/${c.id}`]);

    await renderServer(<AdminTinsPage {...props({}, { q: "8410" })} />);
    expect(screen.getByText("1 tin, hidden ones included. Tap one to edit it.")).toBeInTheDocument();

    await renderServer(<AdminTinsPage {...props({}, { q: "zzz" })} />);
    expect(screen.getByText("No tins match.")).toBeInTheDocument();
  });
});

describe("SCR-18 admin tin edit", () => {
  const tin = product({
    id: "p-edit",
    name: "Bonito",
    species: "tuna",
    subspecies: "albacore",
    brand: ortiz,
    status: "rejected",
  });
  const twin = product({ name: "Bonito del Norte", species: "tuna", brand: ortiz });
  const other = product({ name: "Anchoas", species: "anchovies", brand_id: matiz.id, brand: matiz });
  const render = (q?: string) => renderServer(<AdminTinPage {...props({ id: tin.id }, q ? { q } : {})} />);
  const stats = (n: number) => ({
    product_stats: (x: Record<string, unknown>) => (x.p_product_id === tin.id ? { checkin_count: n } : null),
  });

  it("SCR-18.4 an unknown tin is a 404", async () => {
    asAdmin({ products: [] });
    await expect(render()).rejects.toMatchObject({ digest: "NEXT_NOT_FOUND" });
  });

  it("SCR-18.4 shows the tin, its check-in count and hidden state, a View link and the edit form bound to the tin", async () => {
    asAdmin({ products: [tin, twin, other], brands: [matiz, ortiz] }, stats(3));
    await render();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Edit tin");
    expect(hrefOf("Back")).toBe("/admin/tins");
    expect(hrefOf("View")).toBe(`/tins/${tin.id}`);
    expect(screen.getByText("3 check-ins · Hidden from everyone")).toBeInTheDocument();
    const form = screen.getByRole("button", { name: "Save tin" }).closest("form")!;
    // useActionState renders the bound action with its initial state as the next argument.
    expect(form.getAttribute("action")).toMatch(new RegExp(`^action:updateTin\\(${tin.id},`));
    expect(within(form).getByLabelText("Brand")).toHaveValue(ortiz.id);
    expect(within(form).getByLabelText("Tin name")).toHaveValue("Bonito");
    expect(within(form).getByLabelText("Shown to")).toHaveValue("rejected");
  });

  it("SCR-18.5 hide/unhide and delete get the tin's state; delete gets the check-in count", async () => {
    asAdmin({ products: [tin] }, stats(2));
    await render();
    expect(propsOf("HideTinButton")).toEqual({ id: tin.id, hidden: true });
    expect(propsOf("DeleteTinButton")).toEqual({ id: tin.id, checkinCount: 2 });
    asAdmin({ products: [{ ...tin, status: "approved" }] });
    await render();
    expect(propsOf("HideTinButton")).toEqual({ id: tin.id, hidden: false });
    expect(propsOf("DeleteTinButton")).toEqual({ id: tin.id, checkinCount: 0 });
    expect(screen.getByText("0 check-ins")).toBeInTheDocument();
  });

  it("SCR-18.6 merge candidates default to the brand's other tins; ?q= searches every tin", async () => {
    asAdmin({ products: [tin, twin, other], brands: [ortiz, matiz] });
    await render();
    expect(screen.getByText("Other Ortiz tins:")).toBeInTheDocument();
    expect(allPropsOf("MergeTinButton")).toEqual([
      { fromId: tin.id, intoId: twin.id, intoLabel: "Ortiz Bonito del Norte" },
    ]);

    await render("anchovies");
    expect(allPropsOf("MergeTinButton")).toEqual([{ fromId: tin.id, intoId: other.id, intoLabel: "Matiz Anchoas" }]);
    expect(screen.getByRole("searchbox")).toHaveValue("anchovies");
    expect(screen.getByRole("searchbox").closest("form")).toHaveAttribute("action", `/admin/tins/${tin.id}`);

    await render("bonito");
    expect(allPropsOf("MergeTinButton").map((p) => p.intoId)).toEqual([twin.id]);
  });

  it("SCR-18.6 with nothing to merge into, says so", async () => {
    asAdmin({ products: [tin] });
    await render();
    expect(screen.getByText("No other tins found.")).toBeInTheDocument();
    expect(allPropsOf("MergeTinButton")).toEqual([]);
  });
});

describe("SCR-18 admin brands", () => {
  const brandRows = [
    { ...ortiz, products: [{ count: 2 }] },
    { ...matiz, products: [{ count: 1 }] },
    { id: "b-empty", name: "Empty", country: null, products: [{ count: 0 }] },
  ];

  it("SCR-18.7 lists brands A–Z with country and tin count, linking to edit; ?q= filters by name", async () => {
    asAdmin({ brands: brandRows });
    await renderServer(<AdminBrandsPage {...props({}, {})} />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Brands");
    expect(hrefOf("Back")).toBe("/admin");
    const links = screen.getAllByRole("link").filter((a) => a.getAttribute("href")?.startsWith("/admin/brands/"));
    expect(links.map((a) => a.getAttribute("href"))).toEqual([
      "/admin/brands/b-empty",
      "/admin/brands/b-matiz",
      "/admin/brands/b-ortiz",
    ]);
    expect(links[0]).toHaveTextContent("0 tins ›");
    expect(links[1]).toHaveTextContent("1 tin ›");
    expect(links[2]).toHaveTextContent("OrtizSpain2 tins ›");

    await renderServer(<AdminBrandsPage {...props({}, { q: "ort" })} />);
    expect(hrefs().filter((h) => h?.startsWith("/admin/brands/"))).toEqual(["/admin/brands/b-ortiz"]);
    await renderServer(<AdminBrandsPage {...props({}, { q: "zzz" })} />);
    expect(screen.getByText("No brands match.")).toBeInTheDocument();
  });

  it("SCR-18.8 an unknown brand is a 404", async () => {
    asAdmin({ brands: [] });
    await expect(renderServer(<AdminBrandPage {...props({ id: "nope" }, {})} />)).rejects.toMatchObject({
      digest: "NEXT_NOT_FOUND",
    });
  });

  it("SCR-18.8 edit form bound to the brand, its tins (hidden included), merge list and delete with tin count", async () => {
    const t1 = product({ name: "Sardinas", brand: ortiz });
    const t2 = product({ name: "Bonito", brand: ortiz, status: "rejected" });
    const t3 = product({ name: "Anchoas", brand_id: matiz.id, brand: matiz });
    asAdmin({ brands: [ortiz, matiz], products: [t1, t2, t3] });
    await renderServer(<AdminBrandPage {...props({ id: ortiz.id }, {})} />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Edit brand");
    expect(hrefOf("Back")).toBe("/admin/brands");
    const form = screen.getByRole("button", { name: "Save brand" }).closest("form")!;
    expect(form.getAttribute("action")).toMatch(new RegExp(`^action:updateBrand\\(${ortiz.id},`));
    expect(within(form).getByLabelText("Brand name")).toHaveValue("Ortiz");
    expect(within(form).getByLabelText(/Country/)).toHaveValue("Spain");
    expect(screen.getByRole("heading", { level: 2, name: "2 tins" })).toBeInTheDocument();
    expect(hrefs().filter((h) => h?.startsWith("/admin/tins/"))).toEqual([
      `/admin/tins/${t2.id}`,
      `/admin/tins/${t1.id}`,
    ]);
    expect(screen.getByText("Hidden")).toBeInTheDocument();
    // (The fake client doesn't trim columns, so match only id and name.)
    expect(propsOf("MergeBrandForm")).toMatchObject({
      fromId: ortiz.id,
      brands: [
        { id: matiz.id, name: "Matiz" },
        { id: ortiz.id, name: "Ortiz" },
      ],
    });
    expect(propsOf("DeleteBrandButton")).toEqual({ id: ortiz.id, tinCount: 2 });
  });

  it("SCR-18.8 a brand with no tins can be deleted (tin count 0)", async () => {
    asAdmin({ brands: [matiz], products: [] });
    await renderServer(<AdminBrandPage {...props({ id: matiz.id }, {})} />);
    expect(propsOf("DeleteBrandButton")).toEqual({ id: matiz.id, tinCount: 0 });
    expect(screen.getByRole("heading", { level: 2, name: "0 tins" })).toBeInTheDocument();
  });
});

describe("SCR-18 admin reports", () => {
  const tin = product({ name: "Bonito", brand: ortiz });
  const reported = checkin({
    user_id: ANN,
    product: tin,
    rating: 1.5,
    note: "rude words",
    photo_path: "ann/p.jpg",
    thumb_path: "ann/t.jpg",
  });
  const report = (over: Record<string, unknown>) => ({
    id: "r",
    reporter: BOB,
    checkin_id: null,
    reported_user: null,
    reason: null,
    created_at: "2026-12-20T10:00:00Z",
    ...over,
  });
  const card = (id: string) => document.querySelector(`[data-report="${id}"]`) as HTMLElement;

  it("SCR-18.9 with no reports, says so", async () => {
    asAdmin({ reports: [] });
    await renderServer(<AdminReportsPage />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Reports");
    expect(hrefOf("Back")).toBe("/admin");
    expect(screen.getByText("No open reports.")).toBeInTheDocument();
  });

  it("SCR-18.9 shows when, who reported, the reason, the reported person and their check-in with a signed photo", async () => {
    const client = asAdmin({
      reports: [report({ id: "r1", checkin_id: reported.id, reported_user: ANN, reason: "Offensive" })],
      checkins: [reported],
      profiles: [profile(ANN, "Ann"), profile(BOB, "Bob")],
    });
    await renderServer(<AdminReportsPage />);
    const r1 = within(card("r1"));
    expect(r1.getByText(/Dec 20, 2026 · reported by/)).toHaveTextContent("Dec 20, 2026 · reported by Bob");
    expect(r1.getByText("Offensive")).toBeInTheDocument();
    expect(r1.getByRole("link", { name: "Ann" })).toHaveAttribute("href", `/u/${ANN}`);
    expect(r1.getByRole("link", { name: /Bonito/ })).toHaveAttribute("href", `/admin/tins/${tin.id}`);
    expect(r1.getByLabelText("1.5 out of 5")).toBeInTheDocument();
    expect(r1.getByText("rude words")).toBeInTheDocument();
    expect(r1.getByRole("img", { name: "Reported photo" })).toHaveAttribute("src", "https://signed.test/ann/p.jpg");
    expect(client.signed.flat()).toEqual(["ann/p.jpg", "ann/t.jpg"]);
    expect(propsOf("ReportActions")).toEqual({
      reportId: "r1",
      checkinId: reported.id,
      userId: ANN,
      hasPhoto: true,
      hasNote: true,
      hasName: true,
    });
  });

  it("SCR-18.10 a report whose check-in is gone still shows, with only what can still be done", async () => {
    asAdmin({
      reports: [
        report({ id: "gone", checkin_id: null, reported_user: ANN, created_at: "2026-12-21T00:00:00Z" }),
        report({ id: "hidden", checkin_id: "c-missing", reported_user: null, reason: "  " }),
      ],
      checkins: [],
      profiles: [profile(ANN, null)],
    });
    await renderServer(<AdminReportsPage />);
    expect(within(card("gone")).getByText("The check-in has been deleted.")).toBeInTheDocument();
    expect(within(card("gone")).getByText("Someone (no name)")).toBeInTheDocument();
    expect(card("gone")).toHaveTextContent("Dec 21, 2026 · reported by Someone");
    expect(within(card("hidden")).getByText("The check-in can't be found.")).toBeInTheDocument();
    expect(within(card("hidden")).getByText("No reason given.")).toBeInTheDocument();
    expect(allPropsOf("ReportActions")).toEqual([
      { reportId: "gone", checkinId: null, userId: ANN, hasPhoto: false, hasNote: false, hasName: false },
      { reportId: "hidden", checkinId: null, userId: null, hasPhoto: false, hasNote: false, hasName: false },
    ]);
  });

  it("SCR-18.9 newest report first; the reported person falls back to the check-in's owner", async () => {
    const plain = checkin({ user_id: ANN, product: tin });
    asAdmin({
      reports: [report({ id: "old", checkin_id: plain.id, created_at: "2026-12-01T00:00:00Z" }), report({ id: "new" })],
      checkins: [plain],
      profiles: [profile(ANN, "Ann")],
    });
    await renderServer(<AdminReportsPage />);
    expect([...document.querySelectorAll("[data-report]")].map((e) => e.getAttribute("data-report"))).toEqual([
      "new",
      "old",
    ]);
    expect(allPropsOf("ReportActions")[1]).toEqual({
      reportId: "old",
      checkinId: plain.id,
      userId: ANN,
      hasPhoto: false,
      hasNote: false,
      hasName: true,
    });
    expect(within(card("old")).queryByRole("img")).toBeNull();
  });
});

describe("admin links", () => {
  it("SCR-14.11 /me shows an Admin link to /admin only for admins", async () => {
    asAdmin();
    await renderServer(<MePage />);
    expect(hrefOf(/Admin/)).toBe("/admin");
    asUser();
    await renderServer(<MePage />);
    expect(screen.queryByRole("link", { name: /Admin/ })).toBeNull();
  });

  it("SCR-5.6 /tins/[id] shows an Edit link to the admin edit page only for admins", async () => {
    const tin = product();
    asAdmin({ products: [tin] });
    await renderServer(<TinPage {...props({ id: tin.id })} />);
    expect(hrefOf("Edit")).toBe(`/admin/tins/${tin.id}`);
    asUser({ products: [tin] });
    await renderServer(<TinPage {...props({ id: tin.id })} />);
    expect(screen.queryByRole("link", { name: "Edit" })).toBeNull();
  });
});
