import { describe, expect, it, vi } from "vitest";
import express from "express";
import { createServer } from "http";

vi.mock("../mcp/tools/namespace", () => ({
  createNamespaceTool: vi.fn(async () => ({ success: true, path: "/nonexistent-history-test" })),
  listNamespacesTool: vi.fn(),
  switchNamespaceTool: vi.fn(),
}));
import { createNamespaceRoutes } from "../http/routes/namespaces";

describe("namespace creation history warning", () => {
  it("returns an actionable warning when the created namespace is unwired", async () => {
    const app = express();
    app.use(express.json());
    app.use("/api/namespaces", createNamespaceRoutes);
    const server = createServer(app);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
      const address = server.address();
      if (!address || typeof address === "string") throw new Error("server did not listen");
      const response = await fetch(`http://127.0.0.1:${address.port}/api/namespaces`, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "alpha" }),
      });
      expect(response.status).toBe(201);
      expect(await response.json()).toMatchObject({ historyWarning: "Git history is not wired; run duckbrain s3 history wire alpha" });
    } finally {
      await new Promise<void>((resolve, reject) => server.close((err) => err ? reject(err) : resolve()));
    }
  });
});
