// @vitest-environment jsdom
// SPEC domain §10 (photo resizing)
import { afterEach, describe, expect, it, vi } from "vitest";
import { resizeImage } from "@/lib/resize-image";
import { fakeBitmap, mockCanvas, recordingContext } from "./canvas-mock";

afterEach(() => vi.unstubAllGlobals());

const photo = new File(["raw"], "IMG_0001.HEIC", { type: "image/heic" });

function setup(w: number, h: number) {
  const bitmap = fakeBitmap(w, h);
  const createImageBitmap = vi.fn(async () => bitmap);
  vi.stubGlobal("createImageBitmap", createImageBitmap);
  const rec = recordingContext();
  const canvas = mockCanvas(rec.ctx);
  return { bitmap, createImageBitmap, ...rec, ...canvas };
}

describe("§10 photo resizing", () => {
  it("DOM-10.1 decodes the photo honouring its EXIF orientation", async () => {
    const s = setup(100, 100);
    await resizeImage(photo);
    expect(s.createImageBitmap).toHaveBeenCalledWith(photo, { imageOrientation: "from-image" });
  });

  it("DOM-10.2 scales the longest side down to 1600 px by default, keeping the aspect ratio", async () => {
    let s = setup(4000, 3000);
    await resizeImage(photo);
    expect(s.encoded[0]).toMatchObject({ width: 1600, height: 1200 });
    expect(s.log.find((o) => o.op === "drawImage")?.args).toEqual([s.bitmap, 0, 0, 1600, 1200]);
    vi.restoreAllMocks();
    s = setup(3024, 4032);
    await resizeImage(photo);
    expect(s.encoded[0]).toMatchObject({ width: 1200, height: 1600 });
  });

  it("DOM-10.3 never enlarges a photo already within the limit", async () => {
    const s = setup(800, 600);
    await resizeImage(photo);
    expect(s.encoded[0]).toMatchObject({ width: 800, height: 600 });
  });

  it("DOM-10.4 honours a custom size limit and rounds to whole pixels", async () => {
    const s = setup(1000, 333);
    await resizeImage(photo, 400);
    expect(s.encoded[0]).toMatchObject({ width: 400, height: 133 });
  });

  it("DOM-10.5 re-encodes as JPEG at quality 0.82 by default (or the given quality) and frees the decoded bitmap", async () => {
    let s = setup(10, 10);
    const blob = await resizeImage(photo);
    expect(blob.type).toBe("image/jpeg");
    expect(s.encoded[0]).toMatchObject({ type: "image/jpeg", quality: 0.82 });
    expect(s.bitmap.close).toHaveBeenCalled();
    vi.restoreAllMocks();
    s = setup(10, 10);
    await resizeImage(photo, 1600, 0.5);
    expect(s.encoded[0].quality).toBe(0.5);
  });

  it("DOM-10.6 fails with 'Canvas not supported' without a 2D canvas, and 'Could not encode image' when encoding fails", async () => {
    vi.stubGlobal("createImageBitmap", vi.fn(async () => fakeBitmap(10, 10)));
    mockCanvas(null);
    await expect(resizeImage(photo)).rejects.toThrow("Canvas not supported");
    vi.restoreAllMocks();
    mockCanvas(recordingContext().ctx, null);
    await expect(resizeImage(photo)).rejects.toThrow("Could not encode image");
  });
});
