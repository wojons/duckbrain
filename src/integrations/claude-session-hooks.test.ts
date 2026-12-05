/**
 * DB-3 regression suite.
 *
 * Covers the acceptance-critical seams without touching a live daemon:
 *   - pure snapshot rendering, dedupe, ordering, and output bound;
 *   - SessionStart against a fake DuckBrain HTTP server (env-only auth);
 *   - degraded daemon (closed port) and hung daemon (timeout) both exit 0
 *     with no stdout/stderr;
 *   - opt-in Stop journal capture + exact-key idempotence + redaction;
 *   - the installer against scratch settings, including dry-run and uninstall.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { beforeEach, describe, expect, it } from "vitest";

const ROOT = path.resolve(__dirname, "..", "..");
const CLAUDE_DIR = path.join(ROOT, "claude");
const SESSION_HOOK = path.join(
  CLAUDE_DIR,
  "hooks",
  "duckbrain-session-start.mjs",
);
const JOURNAL_HOOK = path.join(
  CLAUDE_DIR,
  "hooks",
  "duckbrain-journal-stop.mjs",
);
const INSTALLER = path.join(CLAUDE_DIR, "install.mjs");
const SNAPSHOT_MODULE = path.join(CLAUDE_DIR, "lib", "session-snapshot.mjs");

const MANAGED_ENV = [
  "DUCKBRAIN_HOOK_URL",
  "DUCKBRAIN_HOOK_NAMESPACE",
  "DUCKBRAIN_HOOK_KEYWORDS",
  "DUCKBRAIN_HOOK_JOURNAL",
  "DUCKBRAIN_HOOK_TIMEOUT_MS",
  "DUCKBRAIN_HOOK_MAX_CHARS",
  "DUCKBRAIN_HOOK_DEBUG",
  "DUCKBRAIN_HOOK_CONFIG",
  "DUCKBRAIN_URL",
  "DUCKBRAIN_NAMESPACE",
  "DUCKBRAIN_API_KEY",
  "DUCKBRAIN_TOKEN",
  "CLAUDE_PLUGIN_OPTION_URL",
  "CLAUDE_PLUGIN_OPTION_NAMESPACE",
  "CLAUDE_PLUGIN_OPTION_KEYWORDS",
  "CLAUDE_PLUGIN_OPTION_JOURNAL",
  "CLAUDE_PLUGIN_OPTION_TIMEOUT_MS",
  "CLAUDE_PLUGIN_OPTION_MAX_CHARS",
];

function hookEnv(overrides: Record<string, string> = {}) {
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const key of MANAGED_ENV) delete env[key];
  return { ...env, ...overrides };
}

interface RunResult {
  code: number | null;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
  durationMs: number;
}

function runNode(
  script: string,
  args: string[],
  options: { env?: NodeJS.ProcessEnv; stdin?: string; timeoutMs?: number } = {},
): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const child = spawn(process.execPath, [script, ...args], {
      cwd: ROOT,
      env: options.env ?? hookEnv(),
    });
    let stdout = "";
    let stderr = "";
    let killedByTimeout = false;
    const timer = setTimeout(() => {
      killedByTimeout = true;
      child.kill("SIGKILL");
    }, options.timeoutMs ?? 10_000);

    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.once("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.once("close", (code, signal) => {
      clearTimeout(timer);
      if (killedByTimeout) {
        reject(new Error(`child timed out; stdout=${stdout} stderr=${stderr}`));
        return;
      }
      resolve({
        code,
        signal,
        stdout,
        stderr,
        durationMs: Date.now() - started,
      });
    });
    child.stdin.end(options.stdin ?? "");
  });
}

async function readRequestBody(req: http.IncomingMessage): Promise<string> {
  let body = "";
  for await (const chunk of req) body += String(chunk);
  return body;
}

async function startHttpServer(
  handler: (
    req: http.IncomingMessage,
    res: http.ServerResponse,
    body: string,
  ) => Promise<void> | void,
): Promise<{ url: string; close: () => Promise<void> }> {
  const server = http.createServer((req, res) => {
    Promise.resolve()
      .then(async () => handler(req, res, await readRequestBody(req)))
      .catch((error) => {
        res.statusCode = 500;
        res.end(JSON.stringify({ error: String(error) }));
      });
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (!address || typeof address === "string") {
    throw new Error("fake server did not bind a TCP port");
  }
  return {
    url: `http://127.0.0.1:${address.port}`,
    close: async () => {
      server.closeAllConnections?.();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

async function unusedPort(): Promise<number> {
  const server = http.createServer();
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  if (!address || typeof address === "string") {
    throw new Error("probe server did not bind a TCP port");
  }
  const port = address.port;
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return port;
}

function memory(key: string, timestamp: string, content: string) {
  return {
    key,
    timestamp,
    content,
    domain: "event",
    attributes: {},
  };
}

interface SnapshotModule {
  buildSessionSnapshot: (input: {
    namespace?: string;
    recent?: Array<Record<string, unknown>>;
    hits?: Array<Record<string, unknown>>;
    keywords?: string[];
    capturedAt?: string | number | Date;
    maxChars?: number;
  }) => string;
}

let snapshot: SnapshotModule;

beforeEach(async () => {
  if (!snapshot) {
    snapshot = (await import(
      pathToFileURL(SNAPSHOT_MODULE).href
    )) as SnapshotModule;
  }
});

describe("buildSessionSnapshot", () => {
  it("renders today's keys before keyword hits, newest first and deduped", () => {
    const output = snapshot.buildSessionSnapshot({
      namespace: "demo",
      keywords: ["demo", "journal"],
      capturedAt: "2026-12-05T15:04:05Z",
      recent: [
        memory(
          "/projects/demo/older",
          "2026-12-05T09:00:00Z",
          "Older decision\nwith a second line",
        ),
        {
          ...memory(
            "/projects/demo/newer",
            "2026-12-05T14:00:00Z",
            "Newest recent row",
          ),
          attributes: { record_type: "decision" },
        },
      ],
      hits: [
        memory(
          "/projects/demo/newer",
          "2026-12-05T14:00:00Z",
          "duplicate of recent",
        ),
        {
          ...memory(
            "/projects/demo/hit",
            "2026-12-04T10:00:00Z",
            "keyword snippet",
          ),
          matchedKeyword: "demo",
        },
      ],
    });

    expect(output).toContain(
      '<duckbrain-session-snapshot namespace="demo" captured="2026-12-05T15:04:05.000Z">',
    );
    expect(output).toContain("## Recent memories today (2026-12-05)");
    expect(output).toContain("## Keyword hits — demo, journal");
    expect(output).toContain("[decision]");
    expect(output).toContain("Older decision with a second line");
    expect(output).toContain("keyword snippet");
    expect(output.indexOf("/projects/demo/newer")).toBeLessThan(
      output.indexOf("/projects/demo/older"),
    );
    expect(
      output.split("`/projects/demo/newer`").length - 1,
      "a key present in both legs must render exactly once",
    ).toBe(1);
    expect(output.endsWith("</duckbrain-session-snapshot>\n")).toBe(true);
  });

  it("stays silent when both inputs are empty", () => {
    expect(
      snapshot.buildSessionSnapshot({
        namespace: "demo",
        capturedAt: "2026-12-05T15:04:05Z",
        recent: [],
        hits: [],
      }),
    ).toBe("");
  });

  it("bounds output and closes the wrapper when truncating", () => {
    const recent = Array.from({ length: 40 }, (_, index) =>
      memory(
        `/projects/demo/${index}`,
        `2026-12-05T${String(index % 24).padStart(2, "0")}:00:00Z`,
        `memory ${index} ${"x".repeat(180)}`,
      ),
    );
    const output = snapshot.buildSessionSnapshot({
      namespace: "demo",
      capturedAt: "2026-12-05T15:04:05Z",
      recent,
      maxChars: 900,
    });

    expect(output.length).toBeLessThanOrEqual(900);
    expect(output).toContain("[snapshot truncated]");
    expect(output.endsWith("</duckbrain-session-snapshot>\n")).toBe(true);
  });
});

describe("SessionStart hook", () => {
  it("fetches with env auth and prints today's snapshot", async () => {
    const requests: Array<{
      method: string;
      path: string;
      query: Record<string, string>;
      apiKey: string;
    }> = [];
    const server = await startHttpServer((req, res) => {
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      requests.push({
        method: req.method ?? "",
        path: url.pathname,
        query: Object.fromEntries(url.searchParams),
        apiKey: String(req.headers["x-api-key"] ?? ""),
      });
      res.setHeader("Content-Type", "application/json");
      const contains = url.searchParams.get("contains");
      res.end(
        JSON.stringify({
          items: contains
            ? [
                memory(
                  "/projects/demo/keyword-hit",
                  "2026-12-04T12:00:00Z",
                  "remembered keyword content",
                ),
              ]
            : [
                memory(
                  "/projects/demo/recent",
                  new Date().toISOString(),
                  "today's recent memory",
                ),
              ],
        }),
      );
    });

    try {
      const input = JSON.stringify({
        hook_event_name: "SessionStart",
        source: "startup",
        cwd: ROOT,
        session_id: "db3-session",
      });
      const result = await runNode(SESSION_HOOK, [], {
        env: hookEnv({
          DUCKBRAIN_URL: server.url,
          DUCKBRAIN_NAMESPACE: "demo",
          DUCKBRAIN_HOOK_KEYWORDS: "demo",
          DUCKBRAIN_API_KEY: "env-only-key",
          DUCKBRAIN_HOOK_CONFIG: path.join(os.tmpdir(), "db3-no-config.json"),
        }),
        stdin: input,
      });

      expect(result.code).toBe(0);
      expect(result.stderr).toBe("");
      expect(result.stdout).toContain("/projects/demo/recent");
      expect(result.stdout).toContain("today's recent memory");
      expect(result.stdout).toContain("/projects/demo/keyword-hit");
      expect(result.stdout).toContain("remembered keyword content");
      expect(requests).toHaveLength(2);
      for (const request of requests) {
        expect(request.path).toBe("/api/memories");
        expect(request.query.namespace).toBe("demo");
        expect(request.apiKey).toBe("env-only-key");
      }
      const recentRequest = requests.find((request) => !request.query.contains);
      const keywordRequest = requests.find(
        (request) => request.query.contains === "demo",
      );
      expect(recentRequest?.query.after).toMatch(
        /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/,
      );
      expect(Number.isFinite(Date.parse(recentRequest?.query.after ?? ""))).toBe(
        true,
      );
      expect(keywordRequest).toBeTruthy();
    } finally {
      await server.close();
    }
  });

  it("exits 0 with no output when the daemon is down", async () => {
    const port = await unusedPort();
    const result = await runNode(SESSION_HOOK, [], {
      env: hookEnv({
        DUCKBRAIN_URL: `http://127.0.0.1:${port}`,
        DUCKBRAIN_NAMESPACE: "demo",
        DUCKBRAIN_HOOK_KEYWORDS: "demo",
        DUCKBRAIN_HOOK_TIMEOUT_MS: "300",
        DUCKBRAIN_HOOK_CONFIG: path.join(os.tmpdir(), "db3-no-config.json"),
      }),
      stdin: JSON.stringify({ cwd: ROOT }),
    });

    expect(result.code).toBe(0);
    expect(result.stdout).toBe("");
    expect(result.stderr).toBe("");
  });

  it("exits 0 with no output when the daemon hangs past the timeout", async () => {
    const server = await startHttpServer(() => {
      // Intentionally never respond: the hook's AbortController must win.
    });
    try {
      const result = await runNode(SESSION_HOOK, [], {
        env: hookEnv({
          DUCKBRAIN_URL: server.url,
          DUCKBRAIN_NAMESPACE: "demo",
          DUCKBRAIN_HOOK_KEYWORDS: "demo",
          DUCKBRAIN_HOOK_TIMEOUT_MS: "150",
          DUCKBRAIN_HOOK_CONFIG: path.join(os.tmpdir(), "db3-no-config.json"),
        }),
        stdin: JSON.stringify({ cwd: ROOT }),
      });

      expect(result.code).toBe(0);
      expect(result.stdout).toBe("");
      expect(result.stderr).toBe("");
      expect(result.durationMs).toBeLessThan(5_000);
    } finally {
      await server.close();
    }
  });
});

describe("Stop journal hook", () => {
  it("captures a decision without manual remember and skips on rerun", async () => {
    const stored = new Map<string, Record<string, unknown>>();
    const posts: Array<{
      key: string;
      body: Record<string, unknown>;
      query: Record<string, string>;
      apiKey: string;
    }> = [];
    const gets: string[] = [];
    const server = await startHttpServer(async (req, res, body) => {
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      res.setHeader("Content-Type", "application/json");
      if (req.method === "POST" && url.pathname === "/api/memories") {
        const payload = JSON.parse(body) as Record<string, unknown>;
        stored.set(String(payload.key), payload);
        posts.push({
          key: String(payload.key),
          body: payload,
          query: Object.fromEntries(url.searchParams),
          apiKey: String(req.headers["x-api-key"] ?? ""),
        });
        res.statusCode = 201;
        res.end(JSON.stringify(payload));
        return;
      }
      if (
        req.method === "GET" &&
        url.pathname.startsWith("/api/memories/key/")
      ) {
        const suffix = url.pathname.slice("/api/memories/key/".length);
        const key = `/${suffix
          .split("/")
          .map((part) => decodeURIComponent(part))
          .join("/")}`;
        gets.push(key);
        if (stored.has(key)) {
          res.statusCode = 200;
          res.end(JSON.stringify(stored.get(key)));
        } else {
          res.statusCode = 404;
          res.end(JSON.stringify({ error: "not found" }));
        }
        return;
      }
      res.statusCode = 404;
      res.end(JSON.stringify({ error: "unexpected path" }));
    });

    const temp = fs.mkdtempSync(path.join(os.tmpdir(), "db3-journal-"));
    const transcript = path.join(temp, "session.jsonl");
    const assistantText =
      "We decided to use SQLite for the journal; api_key=supersecretvalue.";
    fs.writeFileSync(
      transcript,
      [
        JSON.stringify({
          type: "user",
          message: { role: "user", content: "Decision: this user line is ignored" },
        }),
        JSON.stringify({
          type: "assistant",
          message: {
            role: "assistant",
            content: [{ type: "text", text: assistantText }],
          },
        }),
      ].join("\n"),
    );

    const env = hookEnv({
      DUCKBRAIN_URL: server.url,
      DUCKBRAIN_NAMESPACE: "demo",
      DUCKBRAIN_API_KEY: "journal-key",
      DUCKBRAIN_HOOK_JOURNAL: "1",
      DUCKBRAIN_HOOK_TIMEOUT_MS: "2000",
      DUCKBRAIN_HOOK_CONFIG: path.join(temp, "missing-config.json"),
    });
    const input = JSON.stringify({
      hook_event_name: "Stop",
      session_id: "db3-journal-session",
      transcript_path: transcript,
      cwd: ROOT,
      stop_hook_active: false,
    });

    try {
      const first = await runNode(JOURNAL_HOOK, [], { env, stdin: input });
      expect(first.code).toBe(0);
      expect(first.stdout).toBe("");
      expect(first.stderr).toBe("");
      expect(posts).toHaveLength(1);
      expect(posts[0].key).toMatch(
        /^\/session\/\d{4}-\d{2}-\d{2}\/db3-journal-session\/[0-9a-f]{16}$/,
      );
      expect(posts[0].query.namespace).toBe("demo");
      expect(posts[0].apiKey).toBe("journal-key");
      expect(posts[0].body.domain).toBe("raw_note");
      expect(posts[0].body.content).toContain("We decided to use SQLite");
      expect(posts[0].body.content).toContain("[REDACTED]");
      expect(posts[0].body.content).not.toContain("supersecretvalue");
      expect(posts[0].body.attributes).toMatchObject({
        session_id: "db3-journal-session",
        session_source: "claude-code",
        record_type: "decision",
        memory_class: "decision",
        distilled_by: "claude-code-journal-hook",
      });

      const second = await runNode(JOURNAL_HOOK, [], { env, stdin: input });
      expect(second.code).toBe(0);
      expect(posts).toHaveLength(1);
      expect(gets.length).toBeGreaterThanOrEqual(2);
    } finally {
      await server.close();
      fs.rmSync(temp, { recursive: true, force: true });
    }
  });

  it("does nothing unless opted in", async () => {
    let requests = 0;
    const server = await startHttpServer((_req, res) => {
      requests += 1;
      res.statusCode = 500;
      res.end();
    });
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), "db3-journal-off-"));
    const transcript = path.join(temp, "session.jsonl");
    fs.writeFileSync(
      transcript,
      JSON.stringify({
        type: "assistant",
        message: {
          role: "assistant",
          content: [{ type: "text", text: "We decided to do nothing here." }],
        },
      }),
    );

    try {
      const result = await runNode(JOURNAL_HOOK, [], {
        env: hookEnv({
          DUCKBRAIN_URL: server.url,
          DUCKBRAIN_NAMESPACE: "demo",
          DUCKBRAIN_HOOK_CONFIG: path.join(temp, "missing-config.json"),
        }),
        stdin: JSON.stringify({
          hook_event_name: "Stop",
          session_id: "db3-off",
          transcript_path: transcript,
          cwd: ROOT,
        }),
      });
      expect(result.code).toBe(0);
      expect(result.stdout).toBe("");
      expect(requests).toBe(0);
    } finally {
      await server.close();
      fs.rmSync(temp, { recursive: true, force: true });
    }
  });

  it("exits 0 silently when the daemon is down", async () => {
    const port = await unusedPort();
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), "db3-journal-down-"));
    const transcript = path.join(temp, "session.jsonl");
    fs.writeFileSync(
      transcript,
      JSON.stringify({
        type: "assistant",
        message: {
          role: "assistant",
          content: [{ type: "text", text: "We decided to journal this decision." }],
        },
      }),
    );

    try {
      const result = await runNode(JOURNAL_HOOK, [], {
        env: hookEnv({
          DUCKBRAIN_URL: `http://127.0.0.1:${port}`,
          DUCKBRAIN_NAMESPACE: "demo",
          DUCKBRAIN_HOOK_JOURNAL: "1",
          DUCKBRAIN_HOOK_TIMEOUT_MS: "300",
          DUCKBRAIN_HOOK_CONFIG: path.join(temp, "missing-config.json"),
        }),
        stdin: JSON.stringify({
          hook_event_name: "Stop",
          session_id: "db3-journal-down",
          transcript_path: transcript,
          cwd: ROOT,
        }),
      });
      expect(result.code).toBe(0);
      expect(result.stdout).toBe("");
      expect(result.stderr).toBe("");
      expect(result.durationMs).toBeLessThan(5000);
    } finally {
      fs.rmSync(temp, { recursive: true, force: true });
    }
  });
});

describe("installer", () => {
  it("dry-runs, installs into scratch settings, then uninstalls cleanly", async () => {
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), "db3-install-"));
    const settingsPath = path.join(temp, "settings.json");
    const installDir = path.join(temp, "duckbrain-hooks");
    const original = {
      permissions: { allow: ["Bash(ls:*)"] },
      hooks: {
        SessionStart: [
          {
            hooks: [
              { type: "command", command: "echo", args: ["keep-me"] },
            ],
          },
        ],
      },
    };
    fs.writeFileSync(settingsPath, `${JSON.stringify(original, null, 2)}\n`);

    try {
      const before = fs.readFileSync(settingsPath, "utf8");
      const dryRun = await runNode(INSTALLER, [
        "--settings",
        settingsPath,
        "--install-dir",
        installDir,
        "--namespace",
        "demo",
        "--url",
        "http://127.0.0.1:3999",
        "--journal",
        "--dry-run",
      ]);
      expect(dryRun.code).toBe(0);
      expect(dryRun.stdout).toContain("DRY RUN");
      expect(fs.readFileSync(settingsPath, "utf8")).toBe(before);
      expect(fs.existsSync(installDir)).toBe(false);
      expect(fs.existsSync(`${settingsPath}.duckbrain-backup`)).toBe(false);

      const installed = await runNode(INSTALLER, [
        "--settings",
        settingsPath,
        "--install-dir",
        installDir,
        "--namespace",
        "demo",
        "--url",
        "http://127.0.0.1:3999",
        "--journal",
      ]);
      expect(installed.code).toBe(0);

      const settings = JSON.parse(fs.readFileSync(settingsPath, "utf8"));
      expect(settings.permissions).toEqual(original.permissions);
      const sessionGroups = settings.hooks.SessionStart as Array<{
        hooks: Array<{ command?: string; args?: string[] }>;
      }>;
      expect(
        sessionGroups.some((group) =>
          group.hooks.some((hook) => hook.command === "echo"),
        ),
      ).toBe(true);
      const allHooks = [
        ...settings.hooks.SessionStart,
        ...settings.hooks.Stop,
      ].flatMap((group: { hooks: Array<{ args?: string[] }> }) => group.hooks);
      expect(
        allHooks.some((hook) =>
          (hook.args ?? []).some((arg) =>
            arg.includes("duckbrain-session-start.mjs"),
          ),
        ),
      ).toBe(true);
      expect(
        allHooks.some((hook) =>
          (hook.args ?? []).some((arg) =>
            arg.includes("duckbrain-journal-stop.mjs"),
          ),
        ),
      ).toBe(true);
      expect(
        fs.existsSync(
          path.join(installDir, "hooks", "duckbrain-session-start.mjs"),
        ),
      ).toBe(true);
      expect(
        fs.existsSync(path.join(installDir, "lib", "session-snapshot.mjs")),
      ).toBe(true);

      const configText = fs.readFileSync(
        path.join(installDir, "config.json"),
        "utf8",
      );
      const config = JSON.parse(configText);
      expect(config).toMatchObject({
        namespace: "demo",
        url: "http://127.0.0.1:3999",
        journal: true,
        keywords: ["demo"],
      });
      expect(configText).not.toMatch(/api[_-]?key|token|secret/i);
      expect(fs.existsSync(`${settingsPath}.duckbrain-backup`)).toBe(true);

      const removed = await runNode(INSTALLER, [
        "--settings",
        settingsPath,
        "--install-dir",
        installDir,
        "--uninstall",
      ]);
      expect(removed.code).toBe(0);
      const after = JSON.parse(fs.readFileSync(settingsPath, "utf8"));
      expect(after.permissions).toEqual(original.permissions);
      expect(after.hooks.Stop).toBeUndefined();
      expect(
        after.hooks.SessionStart.some((group: { hooks: Array<{ command?: string }> }) =>
          group.hooks.some((hook) => hook.command === "echo"),
        ),
      ).toBe(true);
      expect(
        JSON.stringify(after.hooks).includes("duckbrain-session-start.mjs"),
      ).toBe(false);
      expect(fs.existsSync(installDir)).toBe(false);
    } finally {
      fs.rmSync(temp, { recursive: true, force: true });
    }
  });

  it("refuses to overwrite a foreign non-empty install dir", async () => {
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), "db3-install-safe-"));
    const settingsPath = path.join(temp, "settings.json");
    const installDir = path.join(temp, "not-ours");
    fs.mkdirSync(installDir);
    const keep = path.join(installDir, "keep.txt");
    fs.writeFileSync(keep, "do not delete\n");

    try {
      const result = await runNode(INSTALLER, [
        "--settings",
        settingsPath,
        "--install-dir",
        installDir,
        "--namespace",
        "demo",
      ]);
      expect(result.code).toBe(2);
      expect(result.stderr).toContain("existing non-DuckBrain directory");
      expect(fs.readFileSync(keep, "utf8")).toBe("do not delete\n");
      expect(fs.existsSync(settingsPath)).toBe(false);
    } finally {
      fs.rmSync(temp, { recursive: true, force: true });
    }
  });

  it("runs the copied SessionStart hook without ambient DuckBrain env", async () => {
    const server = await startHttpServer((_req, res) => {
      res.setHeader("content-type", "application/json");
      res.end(
        JSON.stringify({
          items: [
            memory(
              "/installed/one",
              new Date().toISOString(),
              "installed snapshot row",
            ),
          ],
        }),
      );
    });
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), "db3-install-run-"));
    const settingsPath = path.join(temp, "settings.json");
    const installDir = path.join(temp, "duckbrain-hooks");

    try {
      const installed = await runNode(INSTALLER, [
        "--settings",
        settingsPath,
        "--install-dir",
        installDir,
        "--namespace",
        "demo",
        "--url",
        server.url,
      ]);
      expect(installed.code).toBe(0);
      expect(installed.stderr).toBe("");
      expect(
        fs.existsSync(path.join(installDir, ".duckbrain-install.json")),
      ).toBe(true);

      const result = await runNode(
        path.join(installDir, "hooks", "duckbrain-session-start.mjs"),
        [],
        {
          env: hookEnv({
            DUCKBRAIN_HOOK_CONFIG: path.join(installDir, "config.json"),
          }),
          stdin: JSON.stringify({
            hook_event_name: "SessionStart",
            source: "startup",
            cwd: temp,
          }),
        },
      );
      expect(result.code).toBe(0);
      expect(result.stderr).toBe("");
      expect(result.stdout).toContain("installed snapshot row");
    } finally {
      await server.close();
      fs.rmSync(temp, { recursive: true, force: true });
    }
  });

  it("installs twice into one HOME without duplicating hooks or rewriting settings", async () => {
    // Fresh temp HOME: no --settings/--install-dir, so the installer resolves
    // $HOME/.claude/settings.json and $HOME/.claude/duckbrain-hooks itself.
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "db3-home-"));
    const claudeDir = path.join(home, ".claude");
    fs.mkdirSync(claudeDir, { recursive: true });
    const settingsPath = path.join(claudeDir, "settings.json");
    const installDir = path.join(claudeDir, "duckbrain-hooks");
    const backupPath = `${settingsPath}.duckbrain-backup`;

    const preexisting = {
      permissions: { allow: ["Bash(ls:*)"] },
      model: "claude-sonnet-4-5",
      env: { KEEP_ME: "yes" },
      hooks: {
        SessionStart: [
          {
            hooks: [
              { type: "command", command: "echo", args: ["keep-me"] },
            ],
          },
        ],
      },
    };
    fs.writeFileSync(
      settingsPath,
      `${JSON.stringify(preexisting, null, 2)}\n`,
    );
    const preexistingBytes = fs.readFileSync(settingsPath);

    const env: NodeJS.ProcessEnv = {
      ...hookEnv(),
      HOME: home,
      CLAUDE_CONFIG_DIR: claudeDir,
    };
    const installArgs = [
      "--namespace",
      "demo",
      "--url",
      "http://127.0.0.1:3999",
      "--journal",
    ];

    try {
      const first = await runNode(INSTALLER, installArgs, { env });
      expect(first.code).toBe(0);
      expect(first.stderr).toBe("");
      expect(fs.existsSync(path.join(installDir, ".duckbrain-install.json"))).toBe(
        true,
      );

      const afterFirstBytes = fs.readFileSync(settingsPath);
      const firstHookText = fs.readFileSync(
        path.join(installDir, "hooks", "duckbrain-session-start.mjs"),
        "utf8",
      );
      const firstConfigText = fs.readFileSync(
        path.join(installDir, "config.json"),
        "utf8",
      );
      const firstBackupBytes = fs.readFileSync(backupPath);

      // Second run against the SAME HOME.
      const second = await runNode(INSTALLER, installArgs, { env });
      expect(second.code).toBe(0);
      expect(second.stderr).toBe("");

      // (4) idempotent: settings bytes unchanged by the second run, with the
      // runtime payload and config rewritten to identical content.
      expect(fs.readFileSync(settingsPath).equals(afterFirstBytes)).toBe(true);
      expect(
        fs.readFileSync(
          path.join(installDir, "hooks", "duckbrain-session-start.mjs"),
          "utf8",
        ),
      ).toBe(firstHookText);
      expect(
        fs.readFileSync(path.join(installDir, "config.json"), "utf8"),
      ).toBe(firstConfigText);
      // The backup is taken once from the pristine file, never re-taken.
      expect(fs.readFileSync(backupPath).equals(firstBackupBytes)).toBe(true);
      expect(firstBackupBytes.equals(preexistingBytes)).toBe(true);

      const settings = JSON.parse(fs.readFileSync(settingsPath, "utf8"));
      const sessionGroups = settings.hooks.SessionStart as Array<{
        hooks: Array<{ type?: string; command?: string; args?: string[] }>;
      }>;
      const stopGroups = settings.hooks.Stop as Array<{
        hooks: Array<{ type?: string; command?: string; args?: string[] }>;
      }>;
      const sessionHooks = sessionGroups.flatMap((group) => group.hooks);
      const stopHooks = stopGroups.flatMap((group) => group.hooks);

      // (3) exactly one managed entry per event after two installs.
      const managedSession = sessionHooks.filter((hook) =>
        (hook.args ?? []).some((arg) =>
          arg.includes("duckbrain-session-start.mjs"),
        ),
      );
      const managedStop = stopHooks.filter((hook) =>
        (hook.args ?? []).some((arg) =>
          arg.includes("duckbrain-journal-stop.mjs"),
        ),
      );
      expect(managedSession).toHaveLength(1);
      expect(managedStop).toHaveLength(1);
      expect(
        sessionGroups.length,
        "the user's own SessionStart group must not be duplicated either",
      ).toBe(2);

      // (5) merge, not clobber: unrelated keys and the foreign hook survive.
      expect(settings.permissions).toEqual(preexisting.permissions);
      expect(settings.model).toBe(preexisting.model);
      expect(settings.env).toEqual(preexisting.env);
      expect(
        sessionHooks.some((hook) => hook.command === "echo"),
      ).toBe(true);
      expect(JSON.stringify(JSON.parse(afterFirstBytes.toString("utf8")))).toBe(
        JSON.stringify(settings),
      );

      // (6) the installed command and snapshot script resolve to real files.
      const [managedHook] = managedSession;
      expect(managedHook.command).toBe(process.execPath);
      expect(fs.existsSync(managedHook.command as string)).toBe(true);
      const hookScript = (managedHook.args ?? [])[0] as string;
      expect(hookScript).toBe(
        path.join(installDir, "hooks", "duckbrain-session-start.mjs"),
      );
      expect(fs.existsSync(hookScript)).toBe(true);
      const snapshotScript = path.join(
        installDir,
        "lib",
        "session-snapshot.mjs",
      );
      expect(fs.existsSync(snapshotScript)).toBe(true);
      const journalScript = path.join(
        installDir,
        "hooks",
        "duckbrain-journal-stop.mjs",
      );
      expect(fs.existsSync(journalScript)).toBe(true);
    } finally {
      fs.rmSync(home, { recursive: true, force: true });
    }
  });
});
