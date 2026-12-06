/**
 * DUCKBRAIN-001 — scoped namespace-prefix grants.
 *
 * A token could only be granted EXACT namespaces, so the tiered provider's
 * dynamically-created `thread-*` namespaces could never be reached by a scoped
 * principal (every read was a 403). This adds an optional
 * `namespacePrefixes` field to the auth store / principal and makes the grant
 * decision "in `namespaces` OR starts with any prefix". Legacy entries without
 * the field must behave byte-for-byte as before.
 */
import { describe, expect, it, vi } from "vitest";
import type { Request, Response, NextFunction } from "express";

import {
  authMiddleware,
  requireNamespaceGrant,
  getPrincipal,
  type AuthConfig,
} from "./middleware";
import { buildApiKeyEntry } from "./tokenAdmin";

function mockReq(overrides: Partial<Request> = {}): Partial<Request> {
  return {
    path: "/",
    headers: {},
    ip: "127.0.0.1",
    ...overrides,
  } as Partial<Request>;
}

function mockRes(): {
  res: Partial<Response>;
  json: ReturnType<typeof vi.fn>;
  status: ReturnType<typeof vi.fn>;
} {
  const json = vi.fn().mockReturnThis();
  const status = vi.fn().mockReturnValue({ json });
  return {
    res: { status, json } as Partial<Response>,
    json,
    status,
  };
}

function mockNext(): NextFunction {
  return vi.fn();
}

function runGrant(
  principal: Record<string, unknown>,
  namespace: string,
): { next: NextFunction; status: ReturnType<typeof vi.fn>; json: ReturnType<typeof vi.fn> } {
  const req = mockReq();
  (req as Request & { user?: unknown }).user = principal;
  req.query = { namespace };
  const { res, status, json } = mockRes();
  const next = mockNext();
  requireNamespaceGrant((r) => (r.query as { namespace?: string }).namespace || "default")(
    req as Request,
    res as Response,
    next,
  );
  return { next, status, json };
}

describe("namespace prefix grants (DUCKBRAIN-001)", () => {
  it("grants a namespace that starts with a configured prefix", () => {
    const principal = {
      name: "hermes-recall-scoped",
      authenticated: true,
      namespacePrefixes: ["thread-"],
    };
    const { next, status } = runGrant(principal, "thread-probe-20261206");
    expect(next).toHaveBeenCalled();
    expect(status).not.toHaveBeenCalled();
  });

  it("denies a namespace that matches no prefix", () => {
    const principal = {
      name: "hermes-recall-scoped",
      authenticated: true,
      namespacePrefixes: ["thread-"],
    };
    const { next, status, json } = runGrant(principal, "anime");
    expect(status).toHaveBeenCalledWith(403);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({ reason: "namespace_scope" }),
    );
    expect(next).not.toHaveBeenCalled();
  });

  it("honors BOTH exact namespaces and prefixes on the same entry", () => {
    const principal = {
      name: "both",
      authenticated: true,
      namespaces: ["hermes"],
      namespacePrefixes: ["thread-"],
    };
    expect(runGrant(principal, "hermes").next).toHaveBeenCalled();
    expect(runGrant(principal, "thread-1").next).toHaveBeenCalled();
    expect(runGrant(principal, "other").status).toHaveBeenCalledWith(403);
  });

  it("keeps a legacy exact-only entry unchanged (no prefixes)", () => {
    const principal = {
      name: "legacy-scoped",
      authenticated: true,
      namespaces: ["hermes"],
    };
    expect(runGrant(principal, "hermes").next).toHaveBeenCalled();
    expect(runGrant(principal, "thread-1").status).toHaveBeenCalledWith(403);
  });

  it("keeps a legacy unrestricted entry (neither field) unrestricted", () => {
    const principal = { name: "bypass", authenticated: true };
    expect(runGrant(principal, "hermes").next).toHaveBeenCalled();
    expect(runGrant(principal, "thread-1").next).toHaveBeenCalled();
  });

  it("surfaces namespacePrefixes from the store entry onto the principal", async () => {
    const config: AuthConfig = {
      type: "apikey",
      apiKeys: [
        {
          key: "prefix-secret",
          name: "prefix-agent",
          namespaces: ["hermes"],
          namespacePrefixes: ["thread-"],
        },
      ],
    };
    const middleware = authMiddleware(config);
    const req = mockReq({
      path: "/api/memories",
      headers: { "x-api-key": "prefix-secret" },
    });
    const { res } = mockRes();
    const next = mockNext();

    await middleware(req as Request, res as Response, next);

    expect(next).toHaveBeenCalled();
    expect(getPrincipal(req as Request)).toMatchObject({
      name: "prefix-agent",
      namespaces: ["hermes"],
      namespacePrefixes: ["thread-"],
    });
  });
});

describe("mint-time prefix validation (DUCKBRAIN-001)", () => {
  it("stores normalized prefixes on the entry and the summary", () => {
    const { entry, summary } = buildApiKeyEntry(
      {
        name: "prefix-mint",
        namespaces: ["hermes"],
        namespacePrefixes: ["thread-", "agent-"],
        roles: ["writer"],
      },
      "not-a-real-secret-just-a-fixture",
    );
    expect(entry.namespacePrefixes).toEqual(["agent-", "thread-"]);
    expect(summary.namespacePrefixes).toEqual(["agent-", "thread-"]);
  });

  it("refuses an empty prefix", () => {
    expect(() =>
      buildApiKeyEntry(
        { name: "bad-prefix", namespacePrefixes: [""] },
        "fixture",
      ),
    ).toThrowError(/non-empty/);
  });

  it("refuses a prefix with characters outside the namespace alphabet", () => {
    expect(() =>
      buildApiKeyEntry(
        { name: "bad-prefix", namespacePrefixes: ["thread*"] },
        "fixture",
      ),
    ).toThrowError(/Invalid namespace prefix/);
    expect(() =>
      buildApiKeyEntry(
        { name: "bad-prefix", namespacePrefixes: ["thread/slash"] },
        "fixture",
      ),
    ).toThrowError(/Invalid namespace prefix/);
  });

  it("refuses a non-array prefix value", () => {
    expect(() =>
      buildApiKeyEntry(
        { name: "bad-prefix", namespacePrefixes: "thread-" as never },
        "fixture",
      ),
    ).toThrowError(/array/);
  });
});
