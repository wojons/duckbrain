/**
 * AUTH-TOKEN-MINT-001 (AC1, CLI half): `duckbrain token create` mints a
 * LEAST-PRIVILEGE principal.
 *
 * Before this row the CLI could only write `roles` + `namespaces`: a token
 * restricted per table, per expiry or per SQL direction had to be hand-written
 * into `auth.json`. These tests pin the new contract end to end at the CLI
 * boundary:
 *
 *  1. --table-grant / --expires-at / --sql-scope land in the hashed store as
 *     `tableGrants` / `expiresAt` / `sql`, and the secret exists only as a
 *     digest plus one printed line.
 *  2. A grant naming an UNDECLARED table is fatal: nothing is written.
 *  3. An unknown --sql-scope is fatal: nothing is written.
 *  4. A duplicate name is refused (no silent re-mint) unless --replace, which
 *     rotates in place instead of creating a second entry under one name.
 *  5. `token list` / `token revoke` never print a secret or a digest.
 *
 * The namespace root is redirected by src/test-setup.ts, and every run passes
 * an explicit --auth-file inside a temp dir, so the production store
 * `~/.duckbrain/auth.json` is never opened (DB-GAP-041).
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import crypto from "crypto";
import fs from "fs";
import os from "os";
import path from "path";

import { runHumanCLI } from "./human";

let root: string;
let authFile: string;
const NS = "tsk1";

function capture(): { logs: string[]; errors: string[]; restore: () => void } {
  const logs: string[] = [];
  const errors: string[] = [];
  const logSpy = vi
    .spyOn(console, "log")
    .mockImplementation((...a: unknown[]) => logs.push(a.map(String).join(" ")));
  const errSpy = vi
    .spyOn(console, "error")
    .mockImplementation((...a: unknown[]) => errors.push(a.map(String).join(" ")));
  return {
    logs,
    errors,
    restore: () => {
      logSpy.mockRestore();
      errSpy.mockRestore();
    },
  };
}

async function runToken(
  args: string[],
): Promise<{ exitCode: number | undefined; stdout: string; stderr: string }> {
  const { logs, errors, restore } = capture();
  const prevExitCode = process.exitCode;
  process.exitCode = undefined;
  try {
    await runHumanCLI("token", args);
    return { exitCode: process.exitCode, stdout: logs.join("\n"), stderr: errors.join("\n") };
  } finally {
    restore();
    process.exitCode = prevExitCode;
  }
}

function store(): { apiKeys: Array<Record<string, unknown>> } {
  return JSON.parse(fs.readFileSync(authFile, "utf-8"));
}

function digestOf(secret: string): string {
  return "$sha256$" + crypto.createHash("sha256").update(secret).digest("hex");
}

beforeAll(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "cli-token-auth001-"));
  authFile = path.join(root, "auth.json");
  fs.writeFileSync(authFile, JSON.stringify({ apiKeys: [] }));
  // The declared tables the grant targets are graded against.
  const nsDir = path.join(root, "namespaces", NS);
  fs.mkdirSync(path.join(nsDir, "tables", "cards"), { recursive: true });
  fs.writeFileSync(
    path.join(nsDir, "schema.json"),
    JSON.stringify({
      schemaVersion: 1,
      tables: {
        cards: {
          schemaVersion: 1,
          storage: { path: "tables/cards/current.jsonl" },
          rowShape: "object",
          keyColumns: ["id"],
          columns: [{ name: "id", type: "string", nullable: false }],
        },
      },
      views: {},
    }),
  );
  process.env.DUCKBRAIN_NAMESPACES_PATH = path.join(root, "namespaces");
});

afterAll(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

describe("AUTH-TOKEN-MINT-001 — CLI token create/list/revoke", () => {
  it("stores tableGrants / expiresAt / sql and prints the secret exactly once", async () => {
    const run = await runToken([
      "create",
      "--name=cli-reader",
      `--namespace=${NS}`,
      "--role=writer",
      "--table-grant=cards=read",
      "--expires-at=2030-01-01T00:00:00.000Z",
      "--sql-scope=read",
      `--auth-file=${authFile}`,
    ]);

    expect(run.exitCode).toBeUndefined();
    const secret = run.stdout.match(/^[0-9a-f]{64}$/m)?.[0];
    expect(secret).toBeDefined();

    const entry = store().apiKeys.find((key) => key.name === "cli-reader");
    expect(entry).toBeDefined();
    expect(entry!.keyHash).toBe(digestOf(secret!));
    expect(entry).not.toHaveProperty("key");
    expect(entry!.tableGrants).toEqual({ cards: "read" });
    expect(entry!.expiresAt).toBe("2030-01-01T00:00:00.000Z");
    expect(entry!.sql).toEqual({ read: true, write: false });
    expect(entry!.roles).toEqual(["writer"]);
    expect(entry!.namespaces).toEqual([NS]);

    // The plaintext secret exists only in the printed line.
    expect(fs.readFileSync(authFile, "utf-8")).not.toContain(secret!);
  });

  it("refuses a grant naming an undeclared table and writes nothing", async () => {
    const before = store().apiKeys.length;
    const run = await runToken([
      "create",
      "--name=cli-typo",
      `--namespace=${NS}`,
      "--table-grant=cardz=read",
      `--auth-file=${authFile}`,
    ]);

    expect(run.exitCode).toBe(1);
    expect(run.stderr).toMatch(/cardz/);
    expect(store().apiKeys).toHaveLength(before);
  });

  it("refuses an unknown --sql-scope and writes nothing", async () => {
    const before = store().apiKeys.length;
    const run = await runToken([
      "create",
      "--name=cli-badscope",
      `--namespace=${NS}`,
      "--sql-scope=everything",
      `--auth-file=${authFile}`,
    ]);

    expect(run.exitCode).toBe(1);
    expect(run.stderr).toMatch(/sql-scope/i);
    expect(store().apiKeys).toHaveLength(before);
  });

  it("refuses a duplicate name, and --replace rotates that one entry", async () => {
    const duplicate = await runToken([
      "create",
      "--name=cli-reader",
      `--namespace=${NS}`,
      "--role=writer",
      "--table-grant=cards=read",
      `--auth-file=${authFile}`,
    ]);
    expect(duplicate.exitCode).toBe(1);
    expect(duplicate.stderr).toMatch(/already exists/);
    expect(duplicate.stderr).toMatch(/--replace/);

    const before = store().apiKeys.find((key) => key.name === "cli-reader")!;
    const rotated = await runToken([
      "create",
      "--name=cli-reader",
      `--namespace=${NS}`,
      "--role=writer",
      "--table-grant=cards=rw",
      `--auth-file=${authFile}`,
      "--replace",
    ]);
    expect(rotated.exitCode).toBeUndefined();

    const entries = store().apiKeys.filter((key) => key.name === "cli-reader");
    expect(entries).toHaveLength(1);
    expect(entries[0].keyHash).not.toBe(before.keyHash);
    expect(entries[0].tableGrants).toEqual({ cards: "rw" });
  });

  it("token list and token revoke never print a secret or a digest", async () => {
    const listed = await runToken(["list", `--auth-file=${authFile}`]);
    expect(listed.exitCode).toBeUndefined();
    expect(listed.stdout).toContain("cli-reader");
    expect(listed.stdout).not.toContain("$sha256$");
    expect(listed.stdout).not.toMatch(/^[0-9a-f]{64}$/m);

    const revoked = await runToken(["revoke", "cli-reader", `--auth-file=${authFile}`]);
    expect(revoked.exitCode).toBeUndefined();
    expect(store().apiKeys.find((key) => key.name === "cli-reader")).toBeUndefined();
  });
});
