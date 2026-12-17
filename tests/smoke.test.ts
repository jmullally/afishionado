import { describe, expect, it } from "vitest";
import { formatDate } from "@/lib/format";

describe("test harness", () => {
  it("resolves the @ alias", () => {
    expect(typeof formatDate).toBe("function");
  });
});
