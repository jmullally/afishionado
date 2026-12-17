// @vitest-environment jsdom
// SPEC components §9 — ScanButton and BarcodeScanner (camera, native scanner and typed entry).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const router = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

// next/dynamic is swapped for React.lazy so the scanner loads the same way, without Next's loader.
vi.mock("next/dynamic", async () => {
  const React = await import("react");
  return {
    default: (load: () => Promise<React.ComponentType<Record<string, unknown>>>) => {
      const Lazy = React.lazy(async () => ({ default: await load() }));
      return (props: Record<string, unknown>) => React.createElement(React.Suspense, null, React.createElement(Lazy, props));
    },
  };
});

const detector = vi.hoisted(() => ({
  detect: vi.fn(),
  formats: null as unknown,
  prepare: vi.fn(() => Promise.resolve()),
}));
vi.mock("barcode-detector/ponyfill", () => ({
  BarcodeDetector: class {
    constructor(opts: { formats: string[] }) {
      detector.formats = opts.formats;
    }
    detect = detector.detect;
  },
  prepareZXingModule: detector.prepare,
}));

const native = vi.hoisted(() => ({ isNativeApp: vi.fn(() => false), nativeScan: vi.fn() }));
vi.mock("@/lib/native", () => native);

import { ScanButton } from "@/components/ScanButton";
import { BarcodeScanner, warmUpScanner } from "@/components/BarcodeScanner";

// Captured now: the module prepares the reader once when it loads, and mock calls are cleared per test.
const prepareAtLoad = detector.prepare.mock.calls.slice() as unknown as [{ overrides: { locateFile: (p: string, x: string) => string } }][];

const track = { stop: vi.fn() };
const stream = { getTracks: () => [track] } as unknown as MediaStream;
const getUserMedia = vi.fn();

beforeEach(() => {
  router.push.mockReset();
  detector.detect.mockReset().mockResolvedValue([]);
  native.isNativeApp.mockReset().mockReturnValue(false);
  native.nativeScan.mockReset();
  track.stop.mockReset();
  getUserMedia.mockReset().mockResolvedValue(stream);
  Object.defineProperty(navigator, "mediaDevices", { value: { getUserMedia }, configurable: true });
  Object.defineProperty(navigator, "vibrate", { value: vi.fn(), configurable: true, writable: true });
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, "readyState", "get").mockReturnValue(4);
});
afterEach(() => {
  delete (navigator as unknown as Record<string, unknown>).mediaDevices;
  delete (navigator as unknown as Record<string, unknown>).vibrate;
});

describe("BarcodeScanner — camera", () => {
  it("UI-9.3 opens the back camera and reports the first EAN/UPC it reads, once, with a buzz", async () => {
    detector.detect.mockResolvedValueOnce([]).mockResolvedValue([{ rawValue: "5601234567890" }]);
    const onDetected = vi.fn();
    render(<BarcodeScanner onDetected={onDetected} onClose={vi.fn()} />);
    expect(screen.getByText("Scan a barcode")).toBeInTheDocument();
    await waitFor(() => expect(onDetected).toHaveBeenCalledWith("5601234567890"), { timeout: 2000 });
    expect(detector.formats).toEqual(["ean_13", "ean_8", "upc_a", "upc_e"]);
    expect(getUserMedia).toHaveBeenCalledWith({
      video: { facingMode: "environment", width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: false,
    });
    expect(navigator.vibrate).toHaveBeenCalledWith(60);
    await new Promise((r) => setTimeout(r, 300));
    expect(onDetected).toHaveBeenCalledTimes(1);
  });

  it("UI-9.3 a frame that can't be read is skipped and scanning carries on", async () => {
    detector.detect.mockRejectedValueOnce(new Error("bad frame")).mockResolvedValue([{ rawValue: "12345670" }]);
    const onDetected = vi.fn();
    render(<BarcodeScanner onDetected={onDetected} onClose={vi.fn()} />);
    await waitFor(() => expect(onDetected).toHaveBeenCalledWith("12345670"), { timeout: 2000 });
  });

  it("UI-9.3 without camera access it says so and suggests typing the number", async () => {
    getUserMedia.mockRejectedValue(new DOMException("denied", "NotAllowedError"));
    render(<BarcodeScanner onDetected={vi.fn()} onClose={vi.fn()} />);
    expect(
      await screen.findByText("Camera not available. Allow camera access, or type the numbers under the barcode instead."),
    ).toBeInTheDocument();
  });

  it("UI-9.5 closing stops the camera", async () => {
    const { unmount } = render(<BarcodeScanner onDetected={vi.fn()} onClose={vi.fn()} />);
    await waitFor(() => expect(detector.detect).toHaveBeenCalled());
    unmount();
    expect(track.stop).toHaveBeenCalled();
  });

  it("UI-9.5 Cancel calls onClose", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<BarcodeScanner onDetected={vi.fn()} onClose={onClose} />);
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalled();
  });

  it("UI-9.6 the reader's WebAssembly file is served from /zxing/, and warmUpScanner preloads it", async () => {
    expect(prepareAtLoad).toHaveLength(1);
    const opts = prepareAtLoad[0][0];
    expect(opts.overrides.locateFile("zxing_reader.wasm", "https://cdn/")).toBe("/zxing/zxing_reader.wasm");
    expect(opts.overrides.locateFile("other.js", "https://cdn/")).toBe("https://cdn/other.js");
    detector.prepare.mockReturnValueOnce(Promise.reject(new Error("offline")));
    await expect(warmUpScanner()).resolves.toBeUndefined();
    expect(detector.prepare).toHaveBeenLastCalledWith(expect.objectContaining({ fireImmediately: true }));
  });
});

describe("BarcodeScanner — typed entry", () => {
  it("UI-9.4 'Look up' needs at least 8 digits; other characters are ignored", async () => {
    const user = userEvent.setup();
    getUserMedia.mockRejectedValue(new Error("no camera"));
    const onDetected = vi.fn();
    render(<BarcodeScanner onDetected={onDetected} onClose={vi.fn()} />);
    const input = screen.getByPlaceholderText("Or type the barcode number");
    expect(input).toHaveAttribute("inputMode", "numeric");
    await user.type(input, "560 123-4");
    expect(screen.getByRole("button", { name: "Look up" })).toBeDisabled();
    await user.type(input, "5");
    expect(screen.getByRole("button", { name: "Look up" })).toBeEnabled();
    await user.click(screen.getByRole("button", { name: "Look up" }));
    expect(onDetected).toHaveBeenCalledWith("56012345");
  });

  it("UI-9.4 pressing Enter with too few digits does nothing", async () => {
    const user = userEvent.setup();
    getUserMedia.mockRejectedValue(new Error("no camera"));
    const onDetected = vi.fn();
    render(<BarcodeScanner onDetected={onDetected} onClose={vi.fn()} />);
    await user.type(screen.getByPlaceholderText("Or type the barcode number"), "1234567{Enter}");
    expect(onDetected).not.toHaveBeenCalled();
  });
});

describe("BarcodeScanner — native app", () => {
  beforeEach(() => native.isNativeApp.mockReturnValue(true));

  it("UI-9.2 uses the phone's scanner first and reports its code without opening the camera", async () => {
    native.nativeScan.mockResolvedValue({ code: "5601234567890" });
    const onDetected = vi.fn();
    render(<BarcodeScanner onDetected={onDetected} onClose={vi.fn()} />);
    await waitFor(() => expect(onDetected).toHaveBeenCalledWith("5601234567890"));
    expect(getUserMedia).not.toHaveBeenCalled();
  });

  it("UI-9.2 cancelling the phone's scanner closes", async () => {
    native.nativeScan.mockResolvedValue({ canceled: true });
    const onClose = vi.fn();
    render(<BarcodeScanner onDetected={vi.fn()} onClose={onClose} />);
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it("UI-9.2 when the phone's scanner is unavailable it falls back to the camera view", async () => {
    native.nativeScan.mockResolvedValue({ unavailable: true });
    render(<BarcodeScanner onDetected={vi.fn()} onClose={vi.fn()} />);
    await waitFor(() => expect(getUserMedia).toHaveBeenCalled());
  });
});

describe("ScanButton", () => {
  it.each([
    ["browse", "/scan/5601234567890"],
    ["checkin", "/scan/5601234567890?for=checkin"],
  ] as const)("UI-9.1 (%s) opens the scanner and goes to %s after a read", async (mode, href) => {
    const user = userEvent.setup();
    getUserMedia.mockRejectedValue(new Error("no camera"));
    render(<ScanButton mode={mode} />);
    const btn = screen.getByRole("button", { name: "Scan a barcode" });
    expect(btn).toHaveTextContent("Scan");
    expect(screen.queryByPlaceholderText("Or type the barcode number")).not.toBeInTheDocument();
    await user.click(btn);
    const input = await screen.findByPlaceholderText("Or type the barcode number");
    await user.type(input, "5601234567890{Enter}");
    expect(router.push).toHaveBeenCalledWith(href);
    expect(screen.queryByPlaceholderText("Or type the barcode number")).not.toBeInTheDocument();
  });

  it("UI-9.1 Cancel closes the scanner without navigating", async () => {
    const user = userEvent.setup();
    getUserMedia.mockRejectedValue(new Error("no camera"));
    render(<ScanButton mode="browse" />);
    await user.click(screen.getByRole("button", { name: "Scan a barcode" }));
    await user.click(await screen.findByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("button", { name: "Cancel" })).not.toBeInTheDocument();
    expect(router.push).not.toHaveBeenCalled();
    await act(async () => {});
  });
});
