import { describe, expect, it } from "vitest";
import { mainNavItems } from "@/config/navigation";

describe("mainNavItems", () => {
  it("includes core module routes", () => {
    const hrefs = mainNavItems.map((item) => item.href);
    expect(hrefs).toContain("/dashboard");
    expect(hrefs).toContain("/profile");
    expect(hrefs).toContain("/documents");
    expect(hrefs).toContain("/jobs");
    expect(hrefs).toContain("/applications");
    expect(hrefs).toContain("/schedules");
    expect(hrefs).toContain("/integrations");
    expect(hrefs).toContain("/settings");
  });

  it("uses unique hrefs", () => {
    const hrefs = mainNavItems.map((item) => item.href);
    expect(new Set(hrefs).size).toBe(hrefs.length);
  });
});
