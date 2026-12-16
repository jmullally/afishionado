// @vitest-environment jsdom
// SPEC components §8 — SharePhotoButton, ShareCardButton and ExportButton.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { strFromU8, unzipSync } from "fflate";
import { makeCheckin, makeProduct } from "./fixtures";

const share = vi.hoisted(() => ({ shareFile: vi.fn() }));
vi.mock("@/lib/share", () => share);

const card = vi.hoisted(() => ({ renderShareCard: vi.fn() }));
vi.mock("@/lib/share-card", () => card);

const native = vi.hoisted(() => ({ isNativeApp: vi.fn(() => false), nativeShareFile: vi.fn() }));
vi.mock("@/lib/native", () => native);

const sb = vi.hoisted(() => ({
  user: { id: "user-1" } as { id: string } | null,
  checkins: { data: [] as unknown[], error: null as unknown },
  wishlist: { data: [] as unknown[] },
  photos: {} as Record<string, Blob | null>,
  calls: {} as Record<string, unknown[][]>,
}));
vi.mock("@/lib/supabase/client", async () => {
  const { queryBuilder } = await import("./fixtures");
  return {
    createClient: () => ({
      auth: { getUser: async () => ({ data: { user: sb.user } }) },
      from: (table: string) => {
        const q = queryBuilder(table === "checkins" ? sb.checkins : sb.wishlist);
        sb.calls[table] = q.calls;
        return q.builder;
      },
      storage: { from: () => ({ download: async (path: string) => ({ data: sb.photos[path] ?? null }) }) },
    }),
  };
});

import { SharePhotoButton } from "@/components/SharePhotoButton";
import { ShareCardButton } from "@/components/ShareCardButton";
import { ExportButton } from "@/components/ExportButton";
import type { CardInput } from "@/lib/share-card";

let objectUrls: Blob[] = [];
beforeEach(() => {
  objectUrls = [];
  vi.stubGlobal(
    "URL",
    Object.assign(URL, {
      createObjectURL: vi.fn((b: Blob) => {
        objectUrls.push(b);
        return `blob:${objectUrls.length}`;
      }),
      revokeObjectURL: vi.fn(),
    }),
  );
  share.shareFile.mockReset().mockResolvedValue(null);
  card.renderShareCard.mockReset();
  native.isNativeApp.mockReset().mockReturnValue(false);
  native.nativeShareFile.mockReset().mockResolvedValue(null);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("SharePhotoButton", () => {
  const props = { url: "https://signed/p.jpg", filename: "ortiz.jpg", title: "Ortiz", text: "4.5 stars" };

  it("UI-8.1 fetches the photo first, then shares it as a named file", async () => {
    const user = userEvent.setup();
    let respond!: (r: unknown) => void;
    const fetchMock = vi.fn(() => new Promise((r) => (respond = r)));
    vi.stubGlobal("fetch", fetchMock);
    render(<SharePhotoButton {...props} />);
    expect(fetchMock).toHaveBeenCalledWith("https://signed/p.jpg");
    expect(screen.getByRole("button", { name: "Preparing photo…" })).toBeDisabled();
    await act(async () => respond({ blob: async () => new Blob(["x"], { type: "image/png" }) }));
    const btn = await screen.findByRole("button", { name: "Share or save just the photo" });
    await user.click(btn);
    const [file, title, text] = share.shareFile.mock.calls[0];
    expect(file).toBeInstanceOf(File);
    expect(file.name).toBe("ortiz.jpg");
    expect(file.type).toBe("image/png");
    expect([title, text]).toEqual(["Ortiz", "4.5 stars"]);
  });

  it("UI-8.1 a photo without a type is shared as image/jpeg; a share error is shown", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("fetch", async () => ({ blob: async () => new Blob(["x"]) }));
    share.shareFile.mockResolvedValue("Couldn't open the share sheet.");
    render(<SharePhotoButton {...props} />);
    await user.click(await screen.findByRole("button", { name: "Share or save just the photo" }));
    expect(share.shareFile.mock.calls[0][0].type).toBe("image/jpeg");
    expect(await screen.findByText("Couldn't open the share sheet.")).toBeInTheDocument();
  });

  it("UI-8.1 a photo that can't be fetched shows an error and the button stays disabled", async () => {
    vi.stubGlobal("fetch", async () => Promise.reject(new TypeError("Failed to fetch")));
    render(<SharePhotoButton {...props} />);
    expect(await screen.findByText("Couldn't load the photo.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Preparing photo…" })).toBeDisabled();
  });
});

describe("ShareCardButton", () => {
  const input: CardInput = { photoUrl: null, brand: "Ortiz", name: "Bonito", rating: 4.5, note: "Great", meta: "Dec 1, 2026" } as CardInput;
  const props = { card: input, filename: "card.jpg", title: "Ortiz Bonito", text: "My check-in" };

  it("UI-8.2 builds the card on load, offers a preview, and shares it as a JPEG file", async () => {
    const user = userEvent.setup();
    let done!: (b: Blob) => void;
    card.renderShareCard.mockReturnValue(new Promise((r) => (done = r)));
    render(<ShareCardButton {...props} />);
    expect(card.renderShareCard).toHaveBeenCalledWith(input);
    expect(screen.getByRole("button", { name: "Making your card…" })).toBeDisabled();
    await act(async () => done(new Blob(["card"])));
    expect(screen.getByText("Preview the card")).toBeInTheDocument();
    expect(screen.getByAltText("Share card preview")).toHaveAttribute("src", "blob:1");
    await user.click(screen.getByRole("button", { name: "Share as a card" }));
    const [file, title, text] = share.shareFile.mock.calls[0];
    expect([file.name, file.type, title, text]).toEqual(["card.jpg", "image/jpeg", "Ortiz Bonito", "My check-in"]);
  });

  it("UI-8.2 a failure explains why and offers to try again, which rebuilds the card", async () => {
    const user = userEvent.setup();
    vi.spyOn(console, "error").mockImplementation(() => {});
    card.renderShareCard.mockRejectedValueOnce(new Error("photo blocked")).mockResolvedValueOnce(new Blob(["card"]));
    render(<ShareCardButton {...props} />);
    expect(await screen.findByText("Couldn't create the card (photo blocked).")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Try making the card again" }));
    expect(await screen.findByRole("button", { name: "Share as a card" })).toBeEnabled();
    expect(card.renderShareCard).toHaveBeenCalledTimes(2);
    expect(screen.queryByText(/Couldn't create the card/)).not.toBeInTheDocument();
  });

  it("UI-8.2 a failure without a message gives the plain wording", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    card.renderShareCard.mockRejectedValue("nope");
    render(<ShareCardButton {...props} />);
    expect(await screen.findByText("Couldn't create the card.")).toBeInTheDocument();
  });

  it("UI-8.2 the preview's object URL is released on unmount", async () => {
    card.renderShareCard.mockResolvedValue(new Blob(["card"]));
    const { unmount } = render(<ShareCardButton {...props} />);
    await screen.findByRole("button", { name: "Share as a card" });
    unmount();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:1");
  });
});

describe("ExportButton", () => {
  const withPhoto = makeCheckin({
    id: "abcdef12-0000", tried_on: "2026-11-02", rating: 4.5, note: 'Smoky, "rich"\nlovely', location: "Porto",
    photo_path: "user-1/a.jpg",
    product: makeProduct({ name: "Bonito del Norte", species: "tuna", subspecies: "albacore", packings: ["olive oil", "lemon"] }),
  });
  const plain = makeCheckin({ id: "99999999-xxxx", tried_on: "2026-12-01", rating: 3 });

  let clicks: HTMLAnchorElement[] = [];
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-16T10:00:00Z"));
    clicks = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      clicks.push(this);
    });
    sb.user = { id: "user-1" };
    sb.checkins = { data: [withPhoto, plain], error: null };
    sb.wishlist = { data: [{ created_at: "x", product: makeProduct({ id: "w1" }) }] };
    sb.photos = { "user-1/a.jpg": new Blob([new Uint8Array([1, 2, 3])]) };
  });

  async function runExport() {
    const user = userEvent.setup();
    render(<ExportButton />);
    expect(screen.getByText("Download my diary")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Download (.zip)" }));
  }
  const zipEntries = async () => unzipSync(new Uint8Array(await objectUrls[0].arrayBuffer()));

  it("UI-8.3 downloads a dated zip with a CSV, a JSON copy and every photo", async () => {
    await runExport();
    expect(await screen.findByText("Done: 2 check-ins and 1 photos.")).toBeInTheDocument();
    expect(sb.calls.checkins).toEqual([
      ["select", "*, product:products(*, brand:brands(*))"], ["eq", "user_id", "user-1"], ["order", "tried_on"],
    ]);
    expect(clicks).toHaveLength(1);
    expect(clicks[0].download).toBe("afishionado-diary-2026-12-16.zip");
    expect(clicks[0].href).toBe("blob:1");
    expect(objectUrls[0].type).toBe("application/zip");

    const files = await zipEntries();
    const photo = "photos/2026-11-02-ortiz-bonito-del-norte-abcdef12.jpg";
    expect(Object.keys(files).sort()).toEqual(["afishionado.json", "checkins.csv", photo]);
    expect(Array.from(files[photo])).toEqual([1, 2, 3]);
    expect(strFromU8(files["checkins.csv"]).split("\n")[0]).toBe("date,brand,tin,fish,kind,packing,rating,notes,where,photo");
    const json = JSON.parse(strFromU8(files["afishionado.json"]));
    expect(json.exported_at).toBe("2026-12-16T10:00:00.000Z");
    expect(json.checkins.map((c: { id: string; photo_file: string | null }) => [c.id, c.photo_file])).toEqual([
      ["abcdef12-0000", photo], ["99999999-xxxx", null],
    ]);
    expect(json.checkins[0].product.name).toBe("Bonito del Norte");
    expect(json.want_to_try.map((p: { id: string }) => p.id)).toEqual(["w1"]);
  });

  it("UI-8.4 CSV rows quote commas, quotes and line breaks, and join packings with '; '", async () => {
    await runExport();
    await screen.findByText(/^Done:/);
    const csv = strFromU8((await zipEntries())["checkins.csv"]);
    expect(csv).toBe(
      [
        "date,brand,tin,fish,kind,packing,rating,notes,where,photo",
        '2026-11-02,Ortiz,Bonito del Norte,tuna,albacore,olive oil; lemon,4.5,"Smoky, ""rich""\nlovely",Porto,photos/2026-11-02-ortiz-bonito-del-norte-abcdef12.jpg',
        "2026-12-01,Ortiz,Sardines in Olive Oil,sardines,,olive oil,3,,,",
      ].join("\n"),
    );
  });

  it("UI-8.3 a photo that can't be downloaded is skipped", async () => {
    sb.photos = {};
    await runExport();
    expect(await screen.findByText("Done: 2 check-ins and 0 photos.")).toBeInTheDocument();
    expect(Object.keys(await zipEntries()).sort()).toEqual(["afishionado.json", "checkins.csv"]);
  });

  it("UI-8.5 in the native app the zip goes to the share sheet instead of a download", async () => {
    native.isNativeApp.mockReturnValue(true);
    await runExport();
    await screen.findByText(/^Done:/);
    expect(clicks).toHaveLength(0);
    const [blob, filename, title] = native.nativeShareFile.mock.calls[0];
    expect(blob).toBeInstanceOf(Blob);
    expect([filename, title]).toEqual(["afishionado-diary-2026-12-16.zip", "Your afishionado diary"]);
  });

  it("UI-8.5 a native share error is reported as a failed export", async () => {
    native.isNativeApp.mockReturnValue(true);
    native.nativeShareFile.mockResolvedValue("Couldn't open the share sheet.");
    await runExport();
    expect(await screen.findByText("Export failed: Couldn't open the share sheet.")).toBeInTheDocument();
  });

  it("UI-8.6 shows progress and disables the button while working", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    sb.photos = { "user-1/a.jpg": { arrayBuffer: async () => (await gate, new Uint8Array([9]).buffer) } as unknown as Blob };
    await runExport();
    expect(await screen.findByText("Downloading photos (1 of 1)…")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Preparing…" })).toBeDisabled();
    await act(async () => release());
    await screen.findByText(/^Done:/);
    expect(screen.getByRole("button", { name: "Download (.zip)" })).toBeEnabled();
  });

  it("UI-8.6 signed out or a query error ends in 'Export failed: …'", async () => {
    sb.user = null;
    await runExport();
    expect(await screen.findByText("Export failed: You've been signed out. Sign in again.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Download (.zip)" })).toBeEnabled();
  });

  it("UI-8.6 a non-Error failure says just 'Export failed.'", async () => {
    sb.checkins = { data: [], error: { message: "boom" } };
    await runExport();
    expect(await screen.findByText("Export failed.")).toBeInTheDocument();
  });
});
