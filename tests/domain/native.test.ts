// @vitest-environment jsdom
// SPEC domain §8 (native app shell)
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  isNativePlatform: vi.fn(() => false),
  getPlatform: vi.fn(() => "web"),
  isModuleAvailable: vi.fn(),
  installModule: vi.fn(),
  scan: vi.fn(),
  writeFile: vi.fn(),
  share: vi.fn(),
  addListener: vi.fn(),
  exitApp: vi.fn(),
}));

vi.mock("@capacitor/core", () => ({ Capacitor: { isNativePlatform: m.isNativePlatform, getPlatform: m.getPlatform } }));
vi.mock("@capacitor-mlkit/barcode-scanning", () => ({
  BarcodeFormat: { Ean13: "EAN_13", Ean8: "EAN_8", UpcA: "UPC_A", UpcE: "UPC_E" },
  BarcodeScanner: {
    isGoogleBarcodeScannerModuleAvailable: m.isModuleAvailable,
    installGoogleBarcodeScannerModule: m.installModule,
    scan: m.scan,
  },
}));
vi.mock("@capacitor/filesystem", () => ({ Filesystem: { writeFile: m.writeFile }, Directory: { Cache: "CACHE" } }));
vi.mock("@capacitor/share", () => ({ Share: { share: m.share } }));
vi.mock("@capacitor/app", () => ({ App: { addListener: m.addListener, exitApp: m.exitApp } }));

import { handleBackButton, isNativeApp, nativeScan, nativeShareFile, nativeShareLink } from "@/lib/native";

beforeEach(() => {
  for (const fn of Object.values(m)) fn.mockReset();
  m.isNativePlatform.mockReturnValue(false);
  m.getPlatform.mockReturnValue("web");
  m.installModule.mockResolvedValue(undefined);
  m.writeFile.mockResolvedValue({ uri: "file:///cache/card.jpg" });
  m.share.mockResolvedValue(undefined);
  m.addListener.mockResolvedValue({ remove: vi.fn() });
});

describe("§8 native app shell", () => {
  it("DOM-8.1 isNativeApp reports whether Capacitor runs on a native platform", () => {
    expect(isNativeApp()).toBe(false);
    m.isNativePlatform.mockReturnValue(true);
    expect(isNativeApp()).toBe(true);
  });

  it("DOM-8.2 nativeScan opens the scanner for EAN-13, EAN-8, UPC-A and UPC-E and returns the first code", async () => {
    m.getPlatform.mockReturnValue("ios");
    m.scan.mockResolvedValue({ barcodes: [{ rawValue: "5601234567890" }, { rawValue: "1" }] });
    expect(await nativeScan()).toEqual({ code: "5601234567890" });
    expect(m.scan).toHaveBeenCalledWith({ formats: ["EAN_13", "EAN_8", "UPC_A", "UPC_E"] });
    expect(m.isModuleAvailable).not.toHaveBeenCalled();
  });

  it("DOM-8.3 nativeScan reports canceled when no code comes back or the scanner says it was canceled", async () => {
    m.scan.mockResolvedValue({ barcodes: [] });
    expect(await nativeScan()).toEqual({ canceled: true });
    m.scan.mockRejectedValue(new Error("scan canceled."));
    expect(await nativeScan()).toEqual({ canceled: true });
  });

  it("DOM-8.4 nativeScan reports unavailable on any other scanner error", async () => {
    m.scan.mockRejectedValue(new Error("Camera permission denied"));
    expect(await nativeScan()).toEqual({ unavailable: true });
  });

  it("DOM-8.5 on Android without Google's scanner module, nativeScan starts installing it and reports unavailable", async () => {
    m.getPlatform.mockReturnValue("android");
    m.isModuleAvailable.mockResolvedValue({ available: false });
    m.installModule.mockRejectedValue(new Error("offline")); // a failed install is ignored
    expect(await nativeScan()).toEqual({ unavailable: true });
    expect(m.installModule).toHaveBeenCalled();
    expect(m.scan).not.toHaveBeenCalled();

    m.isModuleAvailable.mockResolvedValue({ available: true });
    m.scan.mockResolvedValue({ barcodes: [{ rawValue: "12345678" }] });
    expect(await nativeScan()).toEqual({ code: "12345678" });
  });

  it("DOM-8.6 nativeShareFile writes the file as base64 to the cache folder and shares its URI", async () => {
    const blob = new Blob(["hi"], { type: "image/jpeg" });
    expect(await nativeShareFile(blob, "card.jpg", "My tin", "4.5★")).toBeNull();
    expect(m.writeFile).toHaveBeenCalledWith({ path: "card.jpg", data: btoa("hi"), directory: "CACHE" });
    expect(m.share).toHaveBeenCalledWith({ title: "My tin", text: "4.5★", files: ["file:///cache/card.jpg"], dialogTitle: "My tin" });
  });

  it("DOM-8.7 nativeShareFile returns null when the sheet is dismissed and an error message on other failures", async () => {
    const blob = new Blob(["hi"]);
    m.share.mockRejectedValue(new Error("Share canceled"));
    expect(await nativeShareFile(blob, "a.jpg", "t")).toBeNull();
    m.share.mockRejectedValue(new Error("boom"));
    expect(await nativeShareFile(blob, "a.jpg", "t")).toBe("Couldn't open the share sheet.");
    m.writeFile.mockRejectedValue(new Error("disk full"));
    expect(await nativeShareFile(blob, "a.jpg", "t")).toBe("Couldn't open the share sheet.");
  });

  it("DOM-8.8 nativeShareLink shares title, text and url, ignores a dismissed sheet and rethrows other errors", async () => {
    const data = { title: "Join me", text: "Add me", url: "https://afishionado.app/x" };
    await nativeShareLink(data);
    expect(m.share).toHaveBeenCalledWith({ ...data, dialogTitle: "Join me" });
    m.share.mockRejectedValue(new Error("User cancelled"));
    await expect(nativeShareLink(data)).resolves.toBeUndefined();
    m.share.mockRejectedValue(new Error("boom"));
    await expect(nativeShareLink(data)).rejects.toThrow("boom");
  });

  it("DOM-8.9 handleBackButton does nothing outside Android", async () => {
    m.getPlatform.mockReturnValue("ios");
    await handleBackButton();
    expect(m.addListener).not.toHaveBeenCalled();
  });

  it("DOM-8.10 on Android the back button goes back a page, or leaves the app when there is no page to go back to", async () => {
    m.getPlatform.mockReturnValue("android");
    await handleBackButton();
    expect(m.addListener).toHaveBeenCalledWith("backButton", expect.any(Function));
    const listener = m.addListener.mock.calls[0][1] as (e: { canGoBack: boolean }) => void;
    const back = vi.spyOn(window.history, "back").mockImplementation(() => {});
    listener({ canGoBack: true });
    expect(back).toHaveBeenCalledTimes(1);
    expect(m.exitApp).not.toHaveBeenCalled();
    listener({ canGoBack: false });
    expect(m.exitApp).toHaveBeenCalledTimes(1);
    expect(back).toHaveBeenCalledTimes(1);
  });
});
