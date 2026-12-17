// SPEC domain §4 (dates)
import { afterEach, describe, expect, it, vi } from "vitest";
import { formatDate, todayLocal } from "@/lib/format";

afterEach(() => vi.useRealTimers());

describe("§4 dates", () => {
  it("DOM-4.1 formatDate renders a YYYY-MM-DD date as 'Mon D, YYYY' in US English", () => {
    expect(formatDate("2026-01-05")).toBe("Jan 5, 2026");
    expect(formatDate("2025-12-31")).toBe("Dec 31, 2025");
  });

  it("DOM-4.2 formatDate uses only the date part of a timestamp, with no timezone drift", () => {
    expect(formatDate("2026-03-01T23:59:59.999Z")).toBe("Mar 1, 2026");
    expect(formatDate("2026-03-01T00:00:00+14:00")).toBe("Mar 1, 2026");
  });

  it("DOM-4.3 todayLocal is the device's local calendar date as zero-padded YYYY-MM-DD", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 1, 3, 0, 5)); // 3 Feb 2026, 00:05 local
    expect(todayLocal()).toBe("2026-02-03");
    vi.setSystemTime(new Date(2026, 10, 30, 23, 59)); // 30 Nov 2026, 23:59 local
    expect(todayLocal()).toBe("2026-11-30");
  });
});
