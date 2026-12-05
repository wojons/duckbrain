import { describe, expect, it, vi } from "vitest";
import { createNamespaceTool, deleteNamespaceTool, switchNamespaceTool } from "./namespace";

describe("DB-6 namespace mutation authorization", () => {
  it("denies and audits legacy and analyst principals before mutation", async () => {
    for (const roles of [undefined, ["analyst" as const]]) {
      const auditDenial = vi.fn();
      const context = { principal: { name: "reader", authenticated: true, roles }, auditDenial };
      const results = await Promise.all([
        createNamespaceTool({ name: "db6-test", setDefault: false }, context),
        switchNamespaceTool({ name: "db6-test" }, context),
        deleteNamespaceTool({ name: "db6-test", confirm: true }, context),
      ]);
      for (const result of results) expect(result).toMatchObject({ success: false, code: "FORBIDDEN" });
      expect(auditDenial).toHaveBeenCalledTimes(3);
      expect(auditDenial).toHaveBeenCalledWith(expect.objectContaining({ principal: "reader", reason: "role" }));
    }
  });
});
