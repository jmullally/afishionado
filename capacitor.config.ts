import type { CapacitorConfig } from "@capacitor/cli";

// The store apps are a native shell around https://afishionado.app, so every deploy reaches the
// apps without a store update. The service worker keeps the offline page on the phone; the bundled
// native/www page only shows if the app is opened with no connection before it has ever loaded.
const config: CapacitorConfig = {
  appId: "app.afishionado",
  appName: "afishionado",
  webDir: "native/www",
  server: {
    url: "https://afishionado.app",
    errorPath: "index.html",
  },
  backgroundColor: "#f6f1e7",
  ios: {
    contentInset: "never",
    // Service workers in WKWebView only run for App-Bound Domains (WKAppBoundDomains in Info.plist).
    limitsNavigationsToAppBoundDomains: true,
  },
  android: {
    allowMixedContent: false,
  },
};

export default config;
