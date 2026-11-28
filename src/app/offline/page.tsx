import type { Metadata } from "next";
import { OfflineApp } from "@/components/OfflineApp";

export const metadata: Metadata = {
  title: "afishionado · offline",
  robots: { index: false },
};

/** Static, so the service worker can keep a copy and open it with no connection. */
export default function OfflinePage() {
  return <OfflineApp />;
}
