// @vitest-environment jsdom
// SPEC domain §9 (sharing a file)
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ isNativeApp: vi.fn(() => false), nativeShareFile: vi.fn() }));
vi.mock("@/lib/native", () => m);

import { shareFile } from "@/lib/share";

const file = new File(["x"], "afishionado-tin.jpg", { type: "image/jpeg" });

function stubNavigator(canShare: ((d: ShareData) => boolean) | undefined, share?: (d: ShareData) => Promise<void>) {
  Object.defineProperty(navigator, "canShare", { value: canShare, configurable: true });
  Object.defineProperty(navigator, "share", { value: share, configurable: true });
}

beforeEach(() => {
  m.isNativeApp.mockReturnValue(false);
  m.nativeShareFile.mockReset();
});
afterEach(() => {
  stubNavigator(undefined, undefined);
  vi.useRealTimers();
});

describe("§9 sharing a file", () => {
  it("DOM-9.1 in the native app, shareFile hands the file to the native share sheet under its own name", async () => {
    m.isNativeApp.mockReturnValue(true);
    m.nativeShareFile.mockResolvedValue("err");
    const share = vi.fn();
    stubNavigator(() => true, share);
    expect(await shareFile(file, "Title", "Text")).toBe("err");
    expect(m.nativeShareFile).toHaveBeenCalledWith(file, "afishionado-tin.jpg", "Title", "Text");
    expect(share).not.toHaveBeenCalled();
  });

  it("DOM-9.2 in a browser that can share files, shareFile opens the Web Share sheet with the file, title and text", async () => {
    const share = vi.fn(async () => {});
    const canShare = vi.fn(() => true);
    stubNavigator(canShare, share);
    expect(await shareFile(file, "Title", "Text")).toBeNull();
    expect(canShare).toHaveBeenCalledWith({ files: [file] });
    expect(share).toHaveBeenCalledWith({ files: [file], title: "Title", text: "Text" });
  });

  it("DOM-9.3 dismissing the Web Share sheet is not an error; other share failures return 'Couldn't open the share sheet.'", async () => {
    stubNavigator(() => true, async () => { throw new DOMException("dismissed", "AbortError"); });
    expect(await shareFile(file, "T", "x")).toBeNull();
    stubNavigator(() => true, async () => { throw new DOMException("not allowed", "NotAllowedError"); });
    expect(await shareFile(file, "T", "x")).toBe("Couldn't open the share sheet.");
    stubNavigator(() => true, async () => { throw new Error("AbortError"); });
    expect(await shareFile(file, "T", "x")).toBe("Couldn't open the share sheet.");
  });

  it("DOM-9.4 without file sharing, shareFile downloads the file under its name and frees the object URL after a second", async () => {
    vi.useFakeTimers();
    for (const canShare of [undefined, () => false]) {
      stubNavigator(canShare, vi.fn());
      const create = vi.fn(() => "blob:fake");
      const revoke = vi.fn();
      Object.assign(URL, { createObjectURL: create, revokeObjectURL: revoke });
      const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
        expect(this.href).toBe("blob:fake");
        expect(this.download).toBe("afishionado-tin.jpg");
      });
      expect(await shareFile(file, "T", "x")).toBeNull();
      expect(create).toHaveBeenCalledWith(file);
      expect(click).toHaveBeenCalledTimes(1);
      expect(revoke).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1000);
      expect(revoke).toHaveBeenCalledWith("blob:fake");
      click.mockRestore();
    }
  });
});
