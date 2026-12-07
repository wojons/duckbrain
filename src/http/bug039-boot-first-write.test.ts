/**
 * BUG-039 regression: extension-loading connections must skip duckdb
 * 1.4.4's heap-corrupting signature verifier, and an immediate first table
 * write after boot must survive on an ISOLATED HOME.
 *
 * Root cause (proven 2026-12-06; repro matrix in the BUG-039 report):
 * duckdb 1.4.4's extension signature verifier
 * (ExtensionHelper::CheckExtensionSignature / CheckExtensionBufferSignature,
 * the MbedTlsWrapper::ComputeSha256Hash frames) overruns memory on any
 * process whose duckdb extension cache was not created by that exact
 * install. The HTTP daemon runs the verifier on its first FTS sidecar
 * rebuild (warm-up -> ensureFreshIndex -> INSTALL/LOAD fts), so a
 * scratch/isolated-HOME daemon — every judge, CI runner and fresh install —
 * aborted natively (`*** stack smashing detected ***` or a glibc
 * `malloc.c:2371 (sysmalloc)` assertion) seconds after boot. Writes 201'd
 * and then the daemon died; the DB-5 worker measured 0/6 immediate-write
 * survivals. Whether a given process dies is a deterministic-per-environment
 * heap-layout lottery (our matrix: 12/12 shell-spawned daemons died, the
 * production HOME happens to survive), so the authoritative pre-fix RED pin
 * is the config assertion below; the behavioral tests prove the fix works
 * end to end.
 *
 * The fix (src/duckdb/extension-safety.ts) sets allow_unsigned_extensions on
 * the extension-loading connections, which gates off the corrupting verifier
 * (duckdb 1.4.4 extension_load.cpp / extension_install.cpp). The security
 * trade-off is disclosed there.
 */
import { describe, it, expect, afterAll } from "vitest";
import { execFile } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import { promisify } from "util";
import { Database } from "duckdb";

import { DB_CONFIG } from "../search/index";
import {
  getRandomPort,
  startDuckbrainHttp,
  stopProcess,
  waitForUrl,
  getStderrTail,
} from "../../tests/helpers";

const execFileAsync = promisify(execFile);

const SCRATCH_ROOTS: string[] = [];

afterAll(async () => {
  for (const root of SCRATCH_ROOTS.splice(0)) {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

/** The isolated-HOME env every test in this file runs under. */
function makeScratchEnv(): { root: string; env: Record<string, string> } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "duckbrain-bug039-"));
  SCRATCH_ROOTS.push(root);
  const home = path.join(root, "home");
  const namespacesPath = path.join(root, "namespaces");
  const dataDir = path.join(root, "data");
  fs.mkdirSync(home, { recursive: true });
  fs.mkdirSync(namespacesPath, { recursive: true });
  fs.mkdirSync(dataDir, { recursive: true });

  // BUG-039 trigger: the daemon must NOT see the host's duckdb extension
  // cache. Pre-seed the fts extension binary from the host cache when it
  // exists so the (deterministic) verify arm runs without a network
  // download; on hosts without a cache, INSTALL fts downloads at boot —
  // the same corrupting verifier via the install arm.
  const hostFts = hostFtsExtensionPath();
  if (hostFts) {
    const extDir = path.join(
      home,
      ".duckdb",
      "extensions",
      "v1.4.4",
      "linux_amd64",
    );
    fs.mkdirSync(extDir, { recursive: true });
    fs.copyFileSync(hostFts, path.join(extDir, "fts.duckdb_extension"));
    const hostInfo = `${hostFts}.info`;
    if (fs.existsSync(hostInfo)) {
      fs.copyFileSync(
        hostInfo,
        `${path.join(extDir, "fts.duckdb_extension")}.info`,
      );
    }
  }

  const authFile = path.join(root, "auth.json");
  fs.writeFileSync(
    authFile,
    JSON.stringify({
      users: [],
      apiKeys: [
        {
          key: "bug039-regression-key",
          name: "bug039-regression",
          roles: ["writer"],
          namespaces: ["bug039"],
        },
      ],
    }),
  );

  const env: Record<string, string> = {
    HOME: home,
    DUCKBRAIN_NAMESPACES_PATH: namespacesPath,
    DUCKBRAIN_DATA_DIR: dataDir,
    DUCKBRAIN_CONFIG_PATH: path.join(root, "duckbrain.config.json"),
    DUCKBRAIN_AUTH_FILE: authFile,
    DUCKBRAIN_EMBEDDING_PROVIDER: "openai",
    DUCKBRAIN_EMBEDDING_API_KEY: "",
  };
  return { root, env };
}

/** Host duckdb 1.4.4 fts extension binary, when the host has one cached. */
function hostFtsExtensionPath(): string | null {
  const candidate = path.join(
    os.homedir(),
    ".duckdb",
    "extensions",
    "v1.4.4",
    "linux_amd64",
    "fts.duckdb_extension",
  );
  return fs.existsSync(candidate) ? candidate : null;
}

describe("BUG-039: extension loads must not run duckdb 1.4.4's corrupting verifier", () => {
  // ------------------------------------------------------------------
  // The authoritative pre-fix RED pin: the extension-loading connections
  // must carry allow_unsigned_extensions ("true"), which gates off the
  // corrupting verifier in duckdb 1.4.4. Pre-fix this is undefined and
  // the assertion fails deterministically on every machine.
  // ------------------------------------------------------------------
  it("the fts sidecar connection config disables the signature verifier", () => {
    expect(DB_CONFIG.allow_unsigned_extensions).toBe("true");
    expect(DB_CONFIG.threads).toBe("1");
  });

  // ------------------------------------------------------------------
  // Behavioral seam: INSTALL/LOAD fts over a FRESH extension cache must
  // not abort the process. Pre-fix this natively aborts on the layouts
  // that lose the heap lottery (/tmp-relative caches died 5/5 in the
  // probe matrix); post-fix it completes.
  // ------------------------------------------------------------------
  it(
    "INSTALL/LOAD fts on an isolated HOME completes without a native abort",
    async () => {
      const home = fs.mkdtempSync("/tmp/bug039fts-");
      SCRATCH_ROOTS.push(home);
      const hostFts = hostFtsExtensionPath();
      if (hostFts) {
        const extDir = path.join(
          home,
          ".duckdb",
          "extensions",
          "v1.4.4",
          "linux_amd64",
        );
        fs.mkdirSync(extDir, { recursive: true });
        fs.copyFileSync(hostFts, path.join(extDir, "fts.duckdb_extension"));
        const hostInfo = `${hostFts}.info`;
        if (fs.existsSync(hostInfo)) {
          fs.copyFileSync(
            hostInfo,
            `${path.join(extDir, "fts.duckdb_extension")}.info`,
          );
        }
      }
      const dbPath = path.join(home, "sidecar.duckdb");
      const db = new Database(dbPath, DB_CONFIG);
      try {
        await new Promise<void>((resolve, reject) => {
          db.exec("INSTALL fts;", (err) => (err ? reject(err) : resolve()));
        });
        await new Promise<void>((resolve, reject) => {
          db.exec("LOAD fts;", (err) => (err ? reject(err) : resolve()));
        });
        await new Promise<void>((resolve, reject) => {
          db.exec(
            "CREATE TABLE memories (id VARCHAR, search_text VARCHAR)",
            (err) => (err ? reject(err) : resolve()),
          );
        });
        await new Promise<void>((resolve, reject) => {
          db.exec(
            "PRAGMA create_fts_index('memories', 'id', 'search_text')",
            (err) => (err ? reject(err) : resolve()),
          );
        });
      } catch (err) {
        const detail = err instanceof Error ? err.message : String(err);
        throw new Error(
          `fts extension INSTALL/LOAD failed under the isolated HOME ` +
            `(post-fix this must not happen; a native abort kills this ` +
            `worker instead of reaching this message): ${detail}`,
          { cause: err },
        );
      } finally {
        await new Promise<void>((resolve) => db.close(() => resolve()));
      }
      expect(fs.existsSync(dbPath)).toBe(true);
    },
    120_000,
  );

  // ------------------------------------------------------------------
  // The reported surface: boot a scratch daemon (isolated HOME — the
  // trigger every previous suite normalized away), write IMMEDIATELY,
  // and require the daemon to still be alive and serving afterwards.
  // A burned readiness timeout fails LOUDLY with the daemon's stderr
  // tail — a degraded daemon must never read as a skip.
  // ------------------------------------------------------------------
  it(
    "boot -> POST row immediately -> 201 and the daemon stays alive",
    async () => {
      const { root, env } = makeScratchEnv();

      // Declare the namespace + table on disk BEFORE booting the daemon, so
      // the boot-window loop's only HTTP call is the row insert itself. The
      // CLI child runs under the SAME isolated env (it never touches duckdb).
      await execFileAsync(
        "node",
        [
          "--import",
          "tsx",
          "bin/duckbrain.ts",
          "tables",
          "declare",
          "bug039",
          "widgets",
          "--column",
          "id=integer",
          "--column",
          "name=varchar",
          "--primary",
          "id",
        ],
        { env: { ...process.env, ...env }, cwd: process.cwd() },
      );
      expect(
        fs.existsSync(
          path.join(env.DUCKBRAIN_NAMESPACES_PATH, "bug039", "schema.json"),
        ),
      ).toBe(true);

      const port = getRandomPort();
      const daemon = await startDuckbrainHttp({
        port,
        authType: "apikey",
        authFile: path.join(root, "auth.json"),
        env,
      });
      try {
        // LOUD readiness gate: a timeout throws with the daemon's stderr
        // tail — a degraded daemon must fail the test, never skip it.
        await waitForUrl(`http://127.0.0.1:${port}/health`, 60_000, daemon);

        const post = async (id: number): Promise<number> => {
          const res = await fetch(
            `http://127.0.0.1:${port}/api/ns/bug039/tables/widgets`,
            {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                "x-api-key": "bug039-regression-key",
              },
              body: JSON.stringify({ id, name: `row${id}` }),
            },
          );
          return res.status;
        };

        // The first write, IMMEDIATELY after readiness.
        expect(await post(1)).toBe(201);

        // Pre-fix, the daemon aborted natively during the boot-window FTS
        // rebuild seconds after boot (with or without the write). Give that
        // window plenty of room, then require the process to still be here.
        await new Promise((r) => setTimeout(r, 8_000));
        expect(daemon.exitCode).toBeNull();
        expect(daemon.signalCode).toBeNull();

        // And the daemon must still SERVE: a follow-up write lands too.
        expect(await post(2)).toBe(201);
      } catch (err) {
        const tail = getStderrTail(daemon);
        if (tail) {
          throw new Error(
            `BUG-039 regression failed; daemon stderr tail:\n${tail}`,
            { cause: err },
          );
        }
        throw err;
      } finally {
        await stopProcess(daemon);
      }
    },
    // tsx boot + (on hosts without an extension cache) the fts download can
    // take a while under fleet load; the 8s settle window rides on top.
    180_000,
  );
});
