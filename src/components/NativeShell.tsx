"use client";

import { useEffect } from "react";
import { handleBackButton, isNativeApp } from "@/lib/native";

/** Hooks the store apps' native behaviour (Android back button) into the site. Renders nothing. */
export function NativeShell() {
  useEffect(() => {
    if (isNativeApp()) handleBackButton().catch(() => {});
  }, []);
  return null;
}
