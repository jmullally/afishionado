import { describe, expect, it } from "vitest";
import { safeNextPath } from "@/lib/safe-next";

// SPEC server §10–§11 (SRV-10.4, SRV-11.3): the shared guard behind every post-sign-in redirect.
describe("safeNextPath", () => {
  it.each(["/", "/u/123", "/tins/abc?x=1#y", "/checkin/new?product=p1"])("SRV-10.4 keeps the same-site path %s", (p) => {
    expect(safeNextPath(p)).toBe(p);
  });

  it.each([null, undefined, "", "evil.com", "https://evil.com/", "//evil.com", "/\\evil.com", "/\t/evil.com", "/\n/evil.com", "javascript:alert(1)"])(
    "SRV-10.4 falls back to / for %j",
    (p) => {
      expect(safeNextPath(p)).toBe("/");
    },
  );
});
