/**
 * FIND-001 regression tests: `duckbrain token grant <name> --role=<r>` —
 * in-place role promotion of an EXISTING token without rotating its secret.
 *
 * Background: DB-6 (owner-approved) demoted roles-undefined legacy tokens to
 * read-only analyst. The only promotion path before this verb was
 * `token create --replace`, which mints a NEW secret — breaking every lane
 * whose env still carries the old plaintext (measured 2026-12-06: the jnsq
 * sync token's memory POST began 403-ing with `reason: "role"`).
 *
 * Contract pinned here:
 *  1. grant merges roles into the entry and PRESERVES keyHash + every other
 *     field (namespaces, tableGrants, sql, expiresAt, legacy plaintext key).
 *  2. =-form and space form both parse; roles are deduped; unknown roles are
 *     FATAL with nothing written.
 *  3. Missing name / missing --role are usage errors (exit 2); unknown token
 *     is TOKEN_NOT_FOUND (exit 1).
 *  4. Re-granting a held role is an idempotent no-op — the store file is NOT
 *     rewritten.
 *  5. A real-exec parity smoke keeps bin→tsx→runHumanCLI wiring pinned.
 *
 * Hermeticity: every run passes --auth-file pointing at a scratch store; the
 * parity child gets explicit DUCKBRAIN_DATA_DIR / DUCKBRAIN_NAMESPACES_PATH
 * scratch env (token-auth-file-dogfood026 pattern). Nothing here ever
 * touches the real ~/.duckbrain/auth.json.
 */

import { describe, it, expect, vi } from "vitest";
import { spawn } from "child_process";
import crypto from "crypto";
import fs from "fs";
import os from "os";
import path from "path";
import { runHumanCLI } from "./human";

const BIN_PATH = path.resolve(__dirname, "..", "..", "bin", "duckbrain.js");

/* ---------------------------------------------------------------- helpers */

const LEGACY_NAME = "token-1787620243982";
const LEGACY_SECRET = "a".repeat(64);

/** Scratch store holding one legacy-shaped token (roles undefined). */
function scratchStoreWithLegacyToken(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  const scratch = path.join(dir, "scratch-auth.json");
  const digest =
    "$sha256$" +
    crypto.createHash("sha256").update(LEGACY_SECRET).digest("hex");
  fs.writeFileSync(
    scratch,
    JSON.stringify({
      users: [],
      apiKeys: [{ keyHash: digest, name: LEGACY_NAME }],
    }),
  );
  return scratch;
}

function readStore(file: string): { apiKeys: any[] } {
  return JSON.parse(fs.readFileSync(file, "utf-8"));
}

function legacyEntry(file: string): any {
  const entry = readStore(file).apiKeys.find(
    (candidate: any) => candidate.name === LEGACY_NAME,
  );
  expect(entry).toBeDefined();
  return entry;
}

function capture(): { logs: string[]; errors: string[]; restore: () => void } {
  const logs: string[] = [];
  const errors: string[] = [];
  const logSpy = vi
    .spyOn(console, "log")
    .mockImplementation((...a: any[]) => logs.push(a.map(String).join(" ")));
  const errSpy = vi
    .spyOn(console, "error")
    .mockImplementation((...a: any[]) => errors.push(a.map(String).join(" ")));
  return {
    logs,
    errors,
    restore: () => {
      logSpy.mockRestore();
      errSpy.mockRestore();
    },
  };
}

async function runTokenInProcess(
  args: string[],
): Promise<{ exitCode: number | undefined; stdout: string; stderr: string }> {
  const { logs, errors, restore } = capture();
  const prevExitCode = process.exitCode;
  process.exitCode = undefined;
  try {
    await runHumanCLI("token", args);
    return {
      exitCode: process.exitCode,
      stdout: logs.join("\n"),
      stderr: errors.join("\n"),
    };
  } finally {
    restore();
    process.exitCode = prevExitCode;
  }
}

/* ------------------------------------------------------------------ tests */

describe("FIND-001 token grant — in-place role promotion", () => {
  it("grants writer to a legacy token in place: roles added, keyHash and other fields preserved", async () => {
    const authFile = scratchStoreWithLegacyToken("find001-grant-basic-");
    const before = legacyEntry(authFile);

    const { exitCode, stdout } = await runTokenInProcess([
      "grant",
      LEGACY_NAME,
      `--role=writer`,
      `--auth-file=${authFile}`,
    ]);

    expect(exitCode).toBeUndefined();
    expect(stdout).toContain(`Granted writer to token ${LEGACY_NAME}`);
    const after = legacyEntry(authFile);
    expect(after.roles).toEqual(["writer"]);
    // the secret is untouched — the lane's configured plaintext keeps working
    expect(after.keyHash).toBe(before.keyHash);
    expect(after).not.toHaveProperty("key");
    expect(fs.readFileSync(authFile, "utf-8")).not.toContain(LEGACY_SECRET);
  });

  it("preserves scope fields (namespaces, tableGrants, sql, expiresAt) and a legacy plaintext key entry shape", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "find001-grant-scope-"));
    const authFile = path.join(dir, "scratch-auth.json");
    fs.writeFileSync(
      authFile,
      JSON.stringify({
        users: [],
        apiKeys: [
          {
            keyHash:
              "$sha256$" +
              crypto.createHash("sha256").update(LEGACY_SECRET).digest("hex"),
            name: LEGACY_NAME,
            namespaces: ["sync"],
            tableGrants: { memories: "rw" },
            sql: { read: true },
            expiresAt: "2030-01-01T00:00:00Z",
          },
        ],
      }),
    );

    const { exitCode } = await runTokenInProcess([
      "grant",
      LEGACY_NAME,
      "--role",
      "writer",
      `--auth-file=${authFile}`,
    ]);

    expect(exitCode).toBeUndefined();
    const after = legacyEntry(authFile);
    expect(after.roles).toEqual(["writer"]);
    expect(after.namespaces).toEqual(["sync"]);
    expect(after.tableGrants).toEqual({ memories: "rw" });
    expect(after.sql).toEqual({ read: true });
    expect(after.expiresAt).toBe("2030-01-01T00:00:00Z");
  });

  it("merges into existing roles without duplication (union, existing first)", async () => {
    const authFile = scratchStoreWithLegacyToken("find001-grant-merge-");
    await runTokenInProcess([
      "grant",
      LEGACY_NAME,
      "--role=writer",
      `--auth-file=${authFile}`,
    ]);
    const { exitCode } = await runTokenInProcess([
      "grant",
      LEGACY_NAME,
      "--role=writer",
      "--role=analyst",
      `--auth-file=${authFile}`,
    ]);
    expect(exitCode).toBeUndefined();
    expect(legacyEntry(authFile).roles).toEqual(["writer", "analyst"]);
  });

  it("unknown role is fatal (exit 1) and writes nothing", async () => {
    const authFile = scratchStoreWithLegacyToken("find001-grant-unknown-");
    const before = fs.readFileSync(authFile, "utf-8");
    const { exitCode, stderr } = await runTokenInProcess([
      "grant",
      LEGACY_NAME,
      "--role=superadmin",
      `--auth-file=${authFile}`,
    ]);
    expect(exitCode).toBe(1);
    expect(stderr).toContain("Unknown role: superadmin");
    expect(fs.readFileSync(authFile, "utf-8")).toBe(before);
  });

  it("missing name exits 2; missing --role exits 2; bare --role exits 2", async () => {
    const authFile = scratchStoreWithLegacyToken("find001-grant-usage-");

    const noName = await runTokenInProcess([
      "grant",
      "--role=writer",
      `--auth-file=${authFile}`,
    ]);
    expect(noName.exitCode).toBe(2);

    const noRole = await runTokenInProcess([
      "grant",
      LEGACY_NAME,
      `--auth-file=${authFile}`,
    ]);
    expect(noRole.exitCode).toBe(2);

    const bareRole = await runTokenInProcess([
      "grant",
      LEGACY_NAME,
      "--role",
      `--auth-file=${authFile}`,
    ]);
    expect(bareRole.exitCode).toBe(2);

    expect(legacyEntry(authFile).roles).toBeUndefined();
  });

  it("unknown token exits 1 with TOKEN_NOT_FOUND message", async () => {
    const authFile = scratchStoreWithLegacyToken("find001-grant-missing-");
    const { exitCode, stderr } = await runTokenInProcess([
      "grant",
      "no-such-token",
      "--role=writer",
      `--auth-file=${authFile}`,
    ]);
    expect(exitCode).toBe(1);
    expect(stderr).toContain("No token named 'no-such-token'");
  });

  it("re-granting a held role is an idempotent no-op — the store file is not rewritten", async () => {
    const authFile = scratchStoreWithLegacyToken("find001-grant-idem-");
    await runTokenInProcess([
      "grant",
      LEGACY_NAME,
      "--role=writer",
      `--auth-file=${authFile}`,
    ]);
    const before = fs.readFileSync(authFile, "utf-8");
    const statBefore = fs.statSync(authFile);

    const { exitCode, stdout } = await runTokenInProcess([
      "grant",
      LEGACY_NAME,
      "--role=writer",
      `--auth-file=${authFile}`,
    ]);

    expect(exitCode).toBeUndefined();
    expect(stdout).toContain("Roles now: writer");
    expect(fs.readFileSync(authFile, "utf-8")).toBe(before);
    expect(fs.statSync(authFile).mtimeMs).toBe(statBefore.mtimeMs);
  });

  it("real-exec parity smoke: bin → tsx → grant writes the same store change", async () => {
    const authFile = scratchStoreWithLegacyToken("find001-grant-exec-");
    const scratchHome = fs.mkdtempSync(
      path.join(os.tmpdir(), "find001-grant-home-"),
    );
    const result = spawn(
      process.execPath,
      [BIN_PATH, "token", "grant", LEGACY_NAME, "--role=writer", `--auth-file=${authFile}`],
      {
        env: {
          ...process.env,
          HOME: scratchHome,
          DUCKBRAIN_DATA_DIR: scratchHome,
          DUCKBRAIN_NAMESPACES_PATH: path.join(scratchHome, "namespaces"),
        },
      },
    );
    let stdout = "";
    result.stdout.on("data", (chunk) => (stdout += chunk));
    await new Promise<void>((resolve, reject) => {
      result.on("exit", (code) =>
        code === 0
          ? resolve()
          : reject(new Error(`exit ${code}: ${stdout}`)),
      );
      result.on("error", reject);
    });
    expect(legacyEntry(authFile).roles).toEqual(["writer"]);
  });
});
