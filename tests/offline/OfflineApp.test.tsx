// @vitest-environment jsdom
// SPEC offline §7 (the /offline page) and §8 (per-user isolation on that page)
import "fake-indexeddb/auto";
import { Blob as NodeBlob } from "node:buffer";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearEverything, getPending, getScans, queueCheckin, saveCatalog, saveScan } from "@/lib/offline/db";
import { fakeSupabase, type Query } from "./fakeSupabase";
import { meta, pending, tin } from "./fixtures";

const router = { refresh: vi.fn(), push: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("next/link", async () => ({ default: (await import("./mocks")).MockLink }));
let sb: ReturnType<typeof fakeSupabase>;
vi.mock("@/lib/supabase/client", () => ({ createClient: () => sb.client }));
vi.mock("@/lib/resize-image", () => ({ resizeImage: async () => new NodeBlob(["jpeg"]) }));

/** The camera scanner, replaced by a button that "reads" whatever code the test sets. */
const scanner = { code: "", warmUp: vi.fn() };
vi.mock("@/components/BarcodeScanner", () => ({
  warmUpScanner: () => scanner.warmUp(),
  BarcodeScanner: ({ onDetected, onClose }: { onDetected: (c: string) => void; onClose: () => void }) => (
    <div>
      <button type="button" onClick={() => onDetected(scanner.code)}>
        fake read
      </button>
      <button type="button" onClick={onClose}>
        fake close
      </button>
    </div>
  ),
}));

const { OfflineApp } = await import("@/components/OfflineApp");

const NOW = new Date("2026-12-16T12:00:00.000Z");
let onLine = false;
let siteUp = false;
const fetchMock = vi.fn<(url: string) => Promise<Response>>(async () => (siteUp ? new Response("ok") : Promise.reject(new TypeError("Failed to fetch"))));

const products = (q: Query) =>
  q.table === "products" ? { data: [{ id: "p1", name: "Fresh", species: "sardine", brand: { name: "B" } }] } : { data: [] };

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  onLine = false;
  siteUp = false;
  vi.spyOn(navigator, "onLine", "get").mockImplementation(() => onLine);
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("location", { search: "", href: "/offline" });
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:thumb", revokeObjectURL: () => {} }));
  fetchMock.mockClear();
  scanner.warmUp.mockReset();
  scanner.code = "";
  sb = fakeSupabase({ query: products });
  await clearEverything();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const catalog = [
  tin({ id: "t1", brand: "Ortiz", name: "Sardines in Olive Oil", species: "sardine", packings: ["olive oil"], barcode: "8411320000017" }),
  tin({
    id: "t2",
    brand: "Wild Planet",
    name: "Albacore",
    species: "tuna",
    subspecies: "albacore",
    packings: ["water"],
    barcode: "012345678905",
    count: 3,
    lastRating: 4.5,
    lastTriedOn: "2026-12-01",
  }),
  tin({ id: "t3", brand: "Patagonia", name: "Mackerel", species: "mackerel", packings: [], packing: "lemon", barcode: null, count: 1, lastRating: 3, lastTriedOn: "2026-11-02", wanted: true }),
  tin({ id: "t4", brand: "Fishwife", name: "Smoked Salmon", species: "salmon", packings: ["chili"], barcode: null, wanted: true }),
];

async function renderApp() {
  const view = render(<OfflineApp />);
  await act(async () => {
    await new Promise((r) => setTimeout(r, 30));
  });
  return view;
}

const search = (q: string) => fireEvent.change(screen.getByRole("searchbox"), { target: { value: q } });

describe("OFF-7 the offline page", () => {
  it("OFF-7.1 /offline is titled 'afishionado · offline', kept out of search engines, and renders the offline app", async () => {
    const page = await import("@/app/offline/page");
    expect(page.metadata).toEqual({ title: "afishionado · offline", robots: { index: false } });
    await saveCatalog(catalog, meta());
    render(page.default());
    expect(await screen.findByRole("button", { name: "Scan a barcode" })).toBeInTheDocument();
  });

  it("OFF-7.2 with nothing saved yet, it explains how to get the catalog onto the phone", async () => {
    await renderApp();
    expect(screen.getByText("Nothing saved on this phone yet.")).toBeInTheDocument();
    expect(screen.getByText(/Open afishionado once while you're online and signed in/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Scan a barcode" })).toBeNull();
  });

  it("OFF-7.3 offline: an 'Offline' badge and the reassurance that check-ins upload later; no network call when the device is offline", async () => {
    await saveCatalog(catalog, meta());
    await renderApp();
    expect(screen.getByText("Offline")).toBeInTheDocument();
    expect(screen.getByText(/No connection right now\. You can still look up tins and check in\./)).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("OFF-7.4 'Online' only when the site actually answers; a link back to the diary", async () => {
    onLine = true;
    await saveCatalog(catalog, meta());
    let view = await renderApp();
    expect(fetchMock).toHaveBeenCalled();
    expect(screen.getByText("Offline")).toBeInTheDocument(); // Wi-Fi on, site unreachable
    view.unmount();

    siteUp = true;
    view = await renderApp();
    expect(screen.getByText("Online")).toBeInTheDocument();
    expect(screen.getByText(/You're online\./)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open my diary" })).toHaveAttribute("href", "/");

    await act(async () => {
      window.dispatchEvent(new Event("offline"));
    });
    expect(screen.getByText("Offline")).toBeInTheDocument();
  });

  it("OFF-7.5 search matches every word against brand, name, fish, kind and packings, ignoring case", async () => {
    await saveCatalog(catalog, meta());
    await renderApp();
    expect(screen.getByPlaceholderText("Search 4 saved tins")).toBeInTheDocument();
    const names = () => screen.queryAllByRole("listitem").map((li) => li.textContent);

    search("ORTIZ olive");
    expect(names()).toEqual(["OrtizSardines in Olive Oil"]);
    search("albacore water");
    expect(names()).toEqual(["Wild PlanetAlbacore4.5★"]);
    search("lemon");
    expect(names()).toEqual(["PatagoniaMackerel3.0★"]); // older single 'packing' value
    search("chili");
    expect(names()).toEqual(["FishwifeSmoked Salmon⭐"]); // wanted, never rated
    search("tuna olive");
    expect(names()).toEqual([]);
    expect(screen.getByText("No saved tins match “tuna olive”.")).toBeInTheDocument();
    search("   ");
    expect(names()).toEqual([]); // blank words match nothing
  });

  it("OFF-7.6 search shows at most 30 matches", async () => {
    await saveCatalog(
      Array.from({ length: 40 }, (_, i) => tin({ id: `x${i}`, name: `Sprat ${i}` })),
      meta(),
    );
    await renderApp();
    search("sprat");
    expect(screen.getAllByRole("listitem")).toHaveLength(30);
  });

  it("OFF-7.7 says when the catalog was saved: 'today at …' or 'on Mon D'", async () => {
    await saveCatalog(catalog, meta({ catalogAt: "2026-12-16T09:00:00.000Z" }));
    let view = await renderApp();
    expect(screen.getByText(/^Catalog saved today at .+\.$/)).toBeInTheDocument();
    view.unmount();
    await saveCatalog(catalog, meta({ catalogAt: "2026-12-03T09:00:00.000Z" }));
    view = await renderApp();
    expect(screen.getByText("Catalog saved on Dec 3.")).toBeInTheDocument();
  });

  it("OFF-7.8 a tin you've had shows how often, your last rating and date; Back returns home", async () => {
    await saveCatalog(catalog, meta());
    await queueCheckin(pending({ id: "w1", productId: "t2" }));
    await queueCheckin(pending({ id: "w2", productId: "t2" }));
    await renderApp();
    search("albacore");
    fireEvent.click(screen.getByRole("button", { name: /Albacore/ }));
    expect(screen.getByRole("heading", { name: "Albacore" })).toBeInTheDocument();
    expect(screen.getByText("tuna (albacore) · water")).toBeInTheDocument();
    expect(screen.getByText("You've had this 3 times.")).toBeInTheDocument();
    expect(screen.getByText(/· last on Dec 1, 2026/)).toBeInTheDocument();
    expect(screen.getByText("2 check-ins for this tin waiting to upload.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "‹ Back" }));
    expect(screen.getByRole("button", { name: "Scan a barcode" })).toBeInTheDocument();
  });

  it("OFF-7.9 a new tin says so; a wanted tin says it's on the list; 'once' for a single check-in", async () => {
    await saveCatalog(catalog, meta());
    await renderApp();
    search("ortiz");
    fireEvent.click(screen.getByRole("button", { name: /Ortiz/ }));
    expect(screen.getByText("New to you. You haven't checked this one in yet.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "‹ Back" }));
    search("mackerel");
    fireEvent.click(screen.getByRole("button", { name: /Mackerel/ }));
    expect(screen.getByText("You've had this once.")).toBeInTheDocument();
    expect(screen.getByText("⭐ It's on your want-to-try list.")).toBeInTheDocument();
  });

  it("OFF-7.10 checking in offline saves on the phone, returns home with a notice and lists it as waiting", async () => {
    await saveCatalog(catalog, meta({ defaultVisibility: "private" }));
    await renderApp();
    search("ortiz");
    fireEvent.click(screen.getByRole("button", { name: /Ortiz/ }));
    fireEvent.click(screen.getByRole("button", { name: "Check in this tin" }));
    expect(screen.getByRole("button", { name: "🔒 Only me" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "4 stars" }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Save check-in" }));
    });
    expect(
      await screen.findByText("Saved on this phone. It'll upload to your diary when you're back online."),
    ).toBeInTheDocument();
    const section = screen.getByRole("heading", { name: "Waiting to upload" }).parentElement!;
    expect(within(section).getByText("Ortiz Sardines in Olive Oil")).toBeInTheDocument();
    expect(within(section).getByText("4.0★ · Dec 16, 2026")).toBeInTheDocument();
    const [q] = await getPending();
    expect(q).toMatchObject({ productId: "t1", userId: "user-a", visibility: "private", tinLabel: "Ortiz Sardines in Olive Oil" });
  });

  it("OFF-7.11 arriving with ?queued shows the saved-on-this-phone notice", async () => {
    vi.stubGlobal("location", { search: "?queued=1", href: "/offline?queued=1" });
    await saveCatalog(catalog, meta());
    await renderApp();
    expect(screen.getByRole("status")).toHaveTextContent(
      "Saved on this phone. It'll upload to your diary when you're back online.",
    );
  });

  it("OFF-7.12 scanning a saved tin's barcode opens it, including UPC-A/EAN-13 variants", async () => {
    await saveCatalog(catalog, meta());
    await renderApp();
    scanner.code = "0012345678905"; // EAN-13 form of the saved UPC-A 012345678905
    fireEvent.click(screen.getByRole("button", { name: "Scan a barcode" }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "fake read" }));
    });
    expect(screen.getByRole("heading", { name: "Albacore" })).toBeInTheDocument();
  });

  it("OFF-7.13 a scan that isn't a product barcode is refused", async () => {
    await saveCatalog(catalog, meta());
    await renderApp();
    scanner.code = "12-34";
    fireEvent.click(screen.getByRole("button", { name: "Scan a barcode" }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "fake read" }));
    });
    expect(screen.getByRole("status")).toHaveTextContent("That doesn't look like a product barcode.");
    expect(screen.queryByRole("button", { name: "fake read" })).toBeNull();
  });

  it("OFF-7.14 an unknown barcode is saved for the catalog owner to look up later, and can be removed while offline", async () => {
    await saveCatalog(catalog, meta());
    await renderApp();
    scanner.code = "5000000000001";
    fireEvent.click(screen.getByRole("button", { name: "Scan a barcode" }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "fake read" }));
    });
    expect(
      await screen.findByText((_, el) => el?.tagName === "P" && el.textContent === "Barcode 5000000000001 isn't in the tins saved on this phone."),
    ).toBeInTheDocument();
    expect(await getScans()).toEqual([{ code: "5000000000001", userId: "user-a", scannedAt: NOW.toISOString() }]);
    const section = (await screen.findByRole("heading", { name: "Barcodes to look up later" })).parentElement!;
    expect(within(section).getByText("5000000000001")).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(within(section).getByRole("button", { name: "Remove" }));
    });
    await waitFor(() => expect(screen.queryByRole("heading", { name: "Barcodes to look up later" })).toBeNull());
    expect(await getScans()).toEqual([]);
  });

  it("OFF-7.15 online, saved barcodes link to the lookup page, which forgets them", async () => {
    onLine = true;
    siteUp = true;
    sb = fakeSupabase({ sessionUserId: null });
    await saveCatalog(catalog, meta());
    await saveScan({ code: "5000000000001", userId: "user-a", scannedAt: NOW.toISOString() });
    await renderApp();
    const link = screen.getByRole("link", { name: "Look up" });
    expect(link).toHaveAttribute("href", "/scan/5000000000001?for=checkin");
    fireEvent.click(link);
    await waitFor(async () => expect(await getScans()).toEqual([]));
  });

  it("OFF-7.16 waiting check-ins show label (or 'A tin'), rating, date and thumbnail; failures show the error and can be deleted after confirming", async () => {
    await saveCatalog(catalog, meta());
    await queueCheckin(pending({ id: "ok", tinLabel: "", savedAt: "2026-12-16T08:00:00.000Z", thumb: new NodeBlob(["t"]) as unknown as Blob }));
    await queueCheckin(pending({ id: "bad", tinLabel: "Bad Tin", rating: 2, savedAt: "2026-12-16T10:00:00.000Z", lastError: "violates foreign key constraint" }));
    await renderApp();
    const section = screen.getByRole("heading", { name: "Waiting to upload" }).parentElement!;
    const rows = within(section).getAllByText(/★ ·/).map((el) => el.parentElement!);
    expect(rows.map((r) => r.querySelector("p")!.textContent)).toEqual(["Bad Tin", "A tin"]); // newest first
    expect(within(section).getByText("2.0★ · Dec 15, 2026")).toBeInTheDocument();
    expect(section.querySelector("img")).toHaveAttribute("src", "blob:thumb");
    expect(within(section).getByText("Couldn't upload: violates foreign key constraint")).toBeInTheDocument();
    expect(within(section).getAllByRole("button", { name: "Delete" })).toHaveLength(1);

    const confirm = vi.fn(() => false);
    vi.stubGlobal("confirm", confirm);
    await act(async () => {
      fireEvent.click(within(section).getByRole("button", { name: "Delete" }));
    });
    expect(confirm).toHaveBeenCalledWith("Delete this check-in from the phone? It hasn't been uploaded, so it'll be gone.");
    expect(await getPending()).toHaveLength(2);

    confirm.mockReturnValue(true);
    await act(async () => {
      fireEvent.click(within(section).getByRole("button", { name: "Delete" }));
    });
    await waitFor(() => expect(screen.queryByText("Bad Tin")).toBeNull());
    expect((await getPending()).map((p) => p.id)).toEqual(["ok"]);
  });

  it("OFF-7.17 when the site is reachable, it uploads the queue, says how many went up, refreshes the catalog and warms up the scanner", async () => {
    onLine = true;
    siteUp = true;
    await saveCatalog(catalog, meta());
    await queueCheckin(pending({ id: "a" }));
    await queueCheckin(pending({ id: "b", savedAt: "2026-12-16T10:00:00.000Z" }));
    await renderApp();
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Uploaded 2 check-ins to your diary."));
    expect(await getPending()).toEqual([]);
    await waitFor(() => expect(screen.getByPlaceholderText("Search 1 saved tins")).toBeInTheDocument());
    expect(scanner.warmUp).toHaveBeenCalled();
    expect(screen.queryByRole("heading", { name: "Waiting to upload" })).toBeNull();
  });

  it("OFF-7.18 coming back online triggers the upload; a single upload says '1 check-in'", async () => {
    await saveCatalog(catalog, meta());
    await queueCheckin(pending({ id: "a" }));
    await renderApp();
    expect(screen.getByText("Offline")).toBeInTheDocument();
    onLine = true;
    siteUp = true;
    await act(async () => {
      window.dispatchEvent(new Event("online"));
      await new Promise((r) => setTimeout(r, 30));
    });
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Uploaded 1 check-in to your diary."));
    expect(screen.getByText("Online")).toBeInTheDocument();
  });

  it("OFF-7.19 online with check-ins still waiting: says so and offers 'Retry upload'", async () => {
    onLine = true;
    siteUp = true;
    sb = fakeSupabase({ query: (q) => (q.ops.some(([m]) => m === "insert") ? { error: { message: "nope" } } : products(q)) });
    await saveCatalog(catalog, meta());
    await queueCheckin(pending({ id: "a" }));
    await renderApp();
    await waitFor(() => expect(screen.getByText(/Some check-ins haven't uploaded yet\./)).toBeInTheDocument());
    const inserts = () => sb.queries.filter((q) => q.ops.some(([m]) => m === "insert")).length;
    expect(inserts()).toBe(1);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Retry upload" }));
      await new Promise((r) => setTimeout(r, 30));
    });
    expect(inserts()).toBe(2);
  });

  it("OFF-7.20 signed out while online: nothing is uploaded and the queue stays", async () => {
    onLine = true;
    siteUp = true;
    sb = fakeSupabase({ sessionUserId: null });
    await saveCatalog(catalog, meta());
    await queueCheckin(pending());
    await renderApp();
    expect(sb.queries).toEqual([]);
    expect(await getPending()).toHaveLength(1);
  });
});

describe("OFF-8 another person on the same phone (offline page)", () => {
  it("OFF-8.3 barcodes scanned by a previous user are not listed", async () => {
    await saveCatalog(catalog, meta({ userId: "user-b" }));
    await saveScan({ code: "5000000000001", userId: "user-a", scannedAt: NOW.toISOString() });
    await renderApp();
    expect(screen.queryByRole("heading", { name: "Barcodes to look up later" })).toBeNull();
  });

  it("OFF-8.4 another user's queued check-ins are not uploaded under the signed-in account", async () => {
    onLine = true;
    siteUp = true;
    sb = fakeSupabase({ sessionUserId: "user-b", query: products });
    await saveCatalog(catalog, meta({ userId: "user-b" }));
    await queueCheckin(pending({ userId: "user-a" }));
    await renderApp();
    await waitFor(() => expect(screen.getByText("Online")).toBeInTheDocument());
    expect(sb.queries.filter((q) => q.table === "checkins" && q.ops.some(([m]) => m === "insert"))).toEqual([]);
    expect(await getPending()).toHaveLength(1);
  });

  it("OFF-8.5 the waiting list shows only the catalog owner's check-ins", async () => {
    await saveCatalog(catalog, meta({ userId: "user-b" }));
    await queueCheckin(pending({ userId: "user-a", tinLabel: "Someone else's tin" }));
    await renderApp();
    expect(screen.queryByText("Someone else's tin")).toBeNull();
  });
});
