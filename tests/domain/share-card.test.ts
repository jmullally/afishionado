// @vitest-environment jsdom
// SPEC domain §11 (share card)
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderShareCard, type CardInput } from "@/lib/share-card";
import { CHAR_W, fakeBitmap, mockCanvas, recordingContext } from "./canvas-mock";

const fontsLoad = vi.fn<(font: string) => Promise<FontFace[]>>();

beforeEach(() => {
  fontsLoad.mockReset().mockResolvedValue([]);
  Object.defineProperty(document, "fonts", { value: { load: fontsLoad }, configurable: true });
  vi.stubGlobal("Path2D", class { constructor(public d?: string) {} });
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  document.documentElement.removeAttribute("style");
});

const input = (over: Partial<CardInput> = {}): CardInput => ({
  photoUrl: null,
  brand: "Ramón Peña",
  name: "Sardines in olive oil",
  rating: 4.5,
  note: null,
  meta: "Jan 5, 2026 · Lisbon",
  ...over,
});

function setup() {
  const rec = recordingContext();
  const canvas = mockCanvas(rec.ctx);
  return { ...rec, ...canvas };
}

function stubPhoto(width: number, height: number) {
  const bitmap = fakeBitmap(width, height);
  const fetchMock = vi.fn(async () => ({ ok: true, status: 200, blob: async () => new Blob(["img"]) }) as unknown as Response);
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("createImageBitmap", vi.fn(async () => bitmap));
  return { bitmap, fetchMock };
}

describe("§11 share card", () => {
  it("DOM-11.1 renders a 1080×1350 JPEG at quality 0.9", async () => {
    const s = setup();
    const blob = await renderShareCard(input());
    expect(blob.type).toBe("image/jpeg");
    expect(s.encoded).toEqual([{ width: 1080, height: 1350, type: "image/jpeg", quality: 0.9 }]);
  });

  it("DOM-11.2 shows the brand in capitals, the name, the rating to one decimal and the afishionado wordmark", async () => {
    const s = setup();
    await renderShareCard(input());
    const t = s.texts();
    expect(t).toContain("RAMÓN PEÑA");
    expect(t).toContain("Sardines in olive oil");
    expect(t).toContain("4.5");
    expect(t.slice(-3)).toEqual(["a", "fish", "ionado"]);
    expect(t).toContain("Jan 5, 2026 · Lisbon");
    await renderShareCard(input({ rating: 4 }));
    expect(s.texts()).toContain("4.0");
  });

  it("DOM-11.3 draws five stars filled in proportion to the rating", async () => {
    const s = setup();
    await renderShareCard(input({ rating: 3.5 }));
    const starW = "★★★★★".length * CHAR_W;
    const clip = s.log.find((o) => o.op === "rect" && (o.args[2] as number) < starW + 1 && (o.args[3] as number) === 60 * 1.3);
    expect(clip?.args[2]).toBeCloseTo((starW * 3.5) / 5);
    expect(s.texts().filter((x) => x === "★★★★★")).toHaveLength(2);
  });

  it("DOM-11.4 wraps the name to at most two lines, ending with '…' when cut short", async () => {
    const s = setup();
    const long = Array.from({ length: 40 }, (_, i) => `word${i}`).join(" ");
    await renderShareCard(input({ name: long }));
    const nameLines = s.log.filter((o) => o.op === "fillText" && String(o.font).startsWith("700 64px")).map((o) => o.args[0] as string);
    expect(nameLines).toHaveLength(2);
    expect(nameLines[0].startsWith("word0 word1")).toBe(true);
    expect(nameLines[1].endsWith("…")).toBe(true);
    for (const l of nameLines) expect(l.length * CHAR_W).toBeLessThanOrEqual(1080 - 72 * 2);
  });

  it("DOM-11.5 shows the note (collapsed whitespace, at most two lines) only when there is one", async () => {
    let s = setup();
    await renderShareCard(input({ note: "  Lovely\n\n  and   firm " }));
    const noteLines = () => s.log.filter((o) => o.op === "fillText" && String(o.font).startsWith("400 34px")).map((o) => o.args[0]);
    expect(noteLines()).toEqual(["Lovely and firm"]);
    vi.restoreAllMocks();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    s = setup();
    await renderShareCard(input({ note: null }));
    expect(noteLines()).toEqual([]);
  });

  it("DOM-11.6 cuts the footer date/place to one line with '…' so it never runs into the wordmark", async () => {
    const s = setup();
    await renderShareCard(input({ meta: "Dec 31, 2026 · A very long place name somewhere far away" }));
    const meta = s.log.find((o) => o.op === "fillText" && String(o.font).startsWith("400 28px"))!.args[0] as string;
    expect(meta.endsWith("…")).toBe(true);
    expect(meta.startsWith("Dec 31, 2026")).toBe(true);
    expect(meta.length * CHAR_W).toBeLessThanOrEqual(1080 - 72 * 2 - 420);
  });

  it("DOM-11.7 uses the page's display and body fonts, falling back to Georgia and system-ui", async () => {
    let s = setup();
    await renderShareCard(input());
    expect(s.log.some((o) => o.font === "700 64px Georgia, serif")).toBe(true);
    expect(s.log.some((o) => o.font === "600 32px system-ui, sans-serif")).toBe(true);

    vi.restoreAllMocks();
    document.documentElement.style.setProperty("--font-display-face", "'Fraunces', 'Fraunces Fallback'");
    document.documentElement.style.setProperty("--font-body", "'Inter', 'Inter Fallback'");
    s = setup();
    await renderShareCard(input());
    expect(s.log.some((o) => o.font === "700 64px 'Fraunces', 'Fraunces Fallback'")).toBe(true);
    expect(s.log.some((o) => o.font === "600 32px 'Inter', 'Inter Fallback'")).toBe(true);
  });

  it("DOM-11.8 preloads only the first font of each family list, and still renders if fonts fail to load", async () => {
    document.documentElement.style.setProperty("--font-display-face", "'Fraunces', 'Fraunces Fallback'");
    document.documentElement.style.setProperty("--font-body", "'Inter', 'Inter Fallback'");
    setup();
    await renderShareCard(input());
    expect(fontsLoad.mock.calls.map((c) => c[0])).toEqual(["700 64px 'Fraunces'", "600 32px 'Inter'", "400 34px 'Inter'"]);
    fontsLoad.mockRejectedValue(new DOMException("bad font", "NetworkError"));
    await expect(renderShareCard(input())).resolves.toBeInstanceOf(Blob);
  });

  it("DOM-11.9 cover-crops the photo into the 936×720 frame, centred, and frees it", async () => {
    const s = setup();
    const { bitmap, fetchMock } = stubPhoto(2000, 1000);
    await renderShareCard(input({ photoUrl: "https://signed/photo.jpg" }));
    expect(fetchMock).toHaveBeenCalledWith("https://signed/photo.jpg");
    const draw = s.log.find((o) => o.op === "drawImage")!;
    // scale = max(936/2000, 720/1000) = 0.72 → 1440×720, centred horizontally in the frame at x=72
    expect(draw.args[0]).toBe(bitmap);
    expect(draw.args.slice(1)).toEqual([72 + (936 - 1440) / 2, 72, 1440, 720]);
    expect(bitmap.close).toHaveBeenCalled();
  });

  it("DOM-11.10 draws the tin logo instead of a photo when there is none, without downloading anything", async () => {
    const s = setup();
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await renderShareCard(input({ photoUrl: null }));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(s.log.some((o) => o.op === "drawImage")).toBe(false);
    // big tin in the frame + small tin by the wordmark
    expect(s.log.filter((o) => o.op === "fill" && o.args[0] instanceof (globalThis.Path2D as unknown as typeof Function))).toHaveLength(2);
  });

  it("DOM-11.11 falls back to the tin logo when the photo can't be downloaded or decoded", async () => {
    for (const fail of ["status", "network", "decode"] as const) {
      vi.restoreAllMocks();
      vi.spyOn(console, "warn").mockImplementation(() => {});
      const s = setup();
      vi.stubGlobal("fetch", vi.fn(async () => {
        if (fail === "network") throw new TypeError("Failed to fetch");
        return { ok: fail !== "status", status: 403, blob: async () => new Blob(["x"]) } as unknown as Response;
      }));
      vi.stubGlobal("createImageBitmap", vi.fn(async () => { throw new DOMException("bad image", "InvalidStateError"); }));
      await expect(renderShareCard(input({ photoUrl: "https://signed/x.jpg" }))).resolves.toBeInstanceOf(Blob);
      expect(s.log.some((o) => o.op === "drawImage")).toBe(false);
      expect(console.warn).toHaveBeenCalledWith("Share card photo didn't load", expect.anything());
    }
  });

  it("DOM-11.12 works where the canvas lacks roundRect, using plain rectangles", async () => {
    const rec = recordingContext();
    (rec.ctx as unknown as Record<string, unknown>).roundRect = undefined;
    mockCanvas(rec.ctx);
    await expect(renderShareCard(input())).resolves.toBeInstanceOf(Blob);
    expect(rec.log.some((o) => o.op === "rect" && o.args[2] === 936 && o.args[3] === 720)).toBe(true);
  });

  it("DOM-11.13 fails with 'Canvas not supported' without a 2D canvas and 'Could not create the card' when encoding fails", async () => {
    mockCanvas(null);
    await expect(renderShareCard(input())).rejects.toThrow("Canvas not supported");
    vi.restoreAllMocks();
    mockCanvas(recordingContext().ctx, null);
    await expect(renderShareCard(input())).rejects.toThrow("Could not create the card");
  });
});
