import "@testing-library/jest-dom/vitest";
import { afterEach } from "vitest";

// Unmount anything rendered by @testing-library/react between tests (only matters in jsdom files).
afterEach(async () => {
  if (typeof document !== "undefined") {
    const { cleanup } = await import("@testing-library/react");
    cleanup();
  }
});
