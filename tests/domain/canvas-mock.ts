import { vi } from "vitest";

/** Every text is measured as this many px per character, whatever the font. */
export const CHAR_W = 20;

export type Op = { op: string; args: unknown[]; font?: unknown; fillStyle?: unknown };

/** A fake 2D context that records every method call together with the font and fill at the time. */
export function recordingContext() {
  const log: Op[] = [];
  const state: Record<string | symbol, unknown> = {};
  const ctx = new Proxy(state, {
    get(target, prop) {
      if (prop === "measureText") return (s: string) => ({ width: s.length * CHAR_W });
      if (prop in target) return target[prop];
      if (typeof prop === "symbol" || prop === "then") return undefined;
      return (...args: unknown[]) => {
        log.push({ op: prop, args, font: target.font, fillStyle: target.fillStyle });
      };
    },
    set(target, prop, value) {
      target[prop] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  const texts = () => log.filter((o) => o.op === "fillText").map((o) => o.args[0] as string);
  return { ctx, log, texts };
}

/**
 * Makes document.createElement("canvas") hand out `ctx` (or null) and encode to a fake JPEG blob
 * (or null). Returns what the code asked for when encoding.
 */
export function mockCanvas(ctx: CanvasRenderingContext2D | null, blob: Blob | null = new Blob(["jpeg"], { type: "image/jpeg" })) {
  const encoded: { width: number; height: number; type?: string; quality?: unknown }[] = [];
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(() => ctx as never);
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(function (
    this: HTMLCanvasElement,
    cb: BlobCallback,
    type?: string,
    quality?: unknown,
  ) {
    encoded.push({ width: this.width, height: this.height, type, quality });
    cb(blob);
  });
  return { encoded };
}

/** A stand-in ImageBitmap of the given size. */
export const fakeBitmap = (width: number, height: number) => ({ width, height, close: vi.fn() });
