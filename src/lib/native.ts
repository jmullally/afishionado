import { Capacitor } from "@capacitor/core";
import { BarcodeFormat, BarcodeScanner } from "@capacitor-mlkit/barcode-scanning";

/** True inside the App Store / Google Play app (the Capacitor shell), false in a browser. */
export const isNativeApp = () => Capacitor.isNativePlatform();

export type NativeScan = { code: string } | { canceled: true } | { unavailable: true };

/**
 * Opens the phone's own barcode scanner (Google's on Android, ML Kit on iOS). Reports
 * "unavailable" when it can't run, so the caller can fall back to the in-page camera scanner.
 */
export async function nativeScan(): Promise<NativeScan> {
  try {
    if (Capacitor.getPlatform() === "android") {
      const { available } = await BarcodeScanner.isGoogleBarcodeScannerModuleAvailable();
      if (!available) {
        // Google Play downloads the scanner the first time; use the in-page scanner meanwhile.
        BarcodeScanner.installGoogleBarcodeScannerModule().catch(() => {});
        return { unavailable: true };
      }
    }
    const { barcodes } = await BarcodeScanner.scan({
      formats: [BarcodeFormat.Ean13, BarcodeFormat.Ean8, BarcodeFormat.UpcA, BarcodeFormat.UpcE],
    });
    const code = barcodes[0]?.rawValue;
    return code ? { code } : { canceled: true };
  } catch (err) {
    return String((err as Error)?.message ?? err).includes("canceled") ? { canceled: true } : { unavailable: true };
  }
}

const blobToBase64 = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

const isCancel = (err: unknown) => /cancel/i.test(String((err as Error)?.message ?? err));

/**
 * Opens the native share sheet with a file (Save Image, Messages, Save to Files…). The app's
 * WebView can't share or download blobs itself, so the file goes through the app's cache folder.
 * Returns an error message, or null on success or when the sheet is dismissed.
 */
export async function nativeShareFile(file: Blob, filename: string, title: string, text?: string): Promise<string | null> {
  const [{ Filesystem, Directory }, { Share }] = await Promise.all([import("@capacitor/filesystem"), import("@capacitor/share")]);
  try {
    const { uri } = await Filesystem.writeFile({ path: filename, data: await blobToBase64(file), directory: Directory.Cache });
    await Share.share({ title, text, files: [uri], dialogTitle: title });
    return null;
  } catch (err) {
    return isCancel(err) ? null : "Couldn't open the share sheet.";
  }
}

/** Opens the native share sheet with a link. */
export async function nativeShareLink(data: { title: string; text: string; url: string }): Promise<void> {
  const { Share } = await import("@capacitor/share");
  try {
    await Share.share({ ...data, dialogTitle: data.title });
  } catch (err) {
    if (!isCancel(err)) throw err;
  }
}

/** Android's back button goes back a page, and only leaves the app from the first page. */
export async function handleBackButton() {
  if (Capacitor.getPlatform() !== "android") return;
  const { App } = await import("@capacitor/app");
  await App.addListener("backButton", ({ canGoBack }) => (canGoBack ? window.history.back() : App.exitApp()));
}
