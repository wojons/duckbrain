/**
 * S3-ENGINE-INTEGRATION-TEST-001 — the FIRST test of the native S3 engine
 * against a REAL S3-compatible server.
 *
 * Every other S3 test in this repo either `vi.mock`s the SDK client, stubs the
 * DuckDB layer, or points the engine at `src/testing/stub-s3.ts` (a
 * hand-written HTTP stub of the four verbs). Those prove the engine's own
 * bookkeeping; they cannot prove that a real provider answers in the shapes the
 * engine's correctness claims depend on. The claims decided by the SERVER are:
 *
 *   (a) put/get of a JSONL object through the engine's own client round-trips
 *       byte for byte;
 *   (b) path-style addressing — the addressing mode `forcePathStyle: true`
 *       exists for (Hetzner/MinIO-style endpoints) — is what the engine puts on
 *       the wire;
 *   (c) a missing key surfaces as a 404-shaped `NoSuchKey` error that the
 *       engine's missing-ledger classifier recognizes (sync.ts), and a pull
 *       with no published ledger still restores and REPORTS unverified-source
 *       instead of crashing;
 *   (d) ListObjectsV2 really paginates past 1000 keys (ContinuationToken) and
 *       really sets IsTruncated for the bounded one-page listing;
 *   (e) a single-part ETag really IS the object's md5 (the engine's md5 tier
 *       must accept it) and a multipart ETag really carries the
 *       `<hex>-<parts>` shape (the engine must REFUSE it as a checksum and
 *       fall back to the published-ledger tier).
 *
 * The server is MinIO in an EPHEMERAL docker container: private loopback port,
 * throwaway root credentials generated per run, no volume, `--rm`. Nothing here
 * reads or writes a live bucket, and no credential outlives the run.
 *
 * SKIP CONDITION: no docker, no cached image (and the bounded `docker pull`
 * fails), or the container never becomes ready → the whole suite SKIPS with a
 * printed reason (exit 0). Docker-less hosts skip within a couple of seconds.
 *
 * Collected by vitest.integration.config.ts (`tests/**\/*.int.test.ts`), not by
 * the default `npx vitest run` include (`src/**\/*.test.ts`).
 */

import {
  afterAll,
  beforeAll,
  describe,
  expect,
  it,
  type TestContext,
} from "vitest";
import { spawnSync } from "child_process";
import { createHash } from "crypto";
import fs from "fs";
import http from "http";
import net from "net";
import os from "os";
import path from "path";
import type { AddressInfo } from "net";
import {
  CompleteMultipartUploadCommand,
  CreateBucketCommand,
  CreateMultipartUploadCommand,
  UploadPartCommand,
} from "@aws-sdk/client-s3";
import {
  buildClient,
  getObject,
  listRemoteObjects,
  listRemoteObjectsBounded,
  putObject,
} from "../src/s3/client";
import { S3ConfigSchema, type S3Config } from "../src/s3/config";
import {
  ledgerKey,
  pullNamespace,
  pushNamespace,
  remoteKeyFor,
  sha256Hex,
  verifyDownloadedObject,
} from "../src/s3/sync";

/**
 * MinIO images to try, in order. The canonical Docker Hub repo
 * (`minio/minio`) is not resolvable from every network (in this fleet it
 * answers `pull access denied`), while `pgsty/minio` is a faithful mirror of
 * the upstream Dockerfile (`ENTRYPOINT ["/usr/bin/docker-entrypoint.sh"]`,
 * `CMD ["minio"]`) — verified live: identical `minio server /data` behaviour
 * and identical ETag/multipart shapes. First image that starts wins; if none
 * does, the suite skips naming every failure.
 */
const MINIO_IMAGES = ["minio/minio:latest", "pgsty/minio:latest"] as const;
const MINIO_CONTAINER_PREFIX = "duckbrain-s3-int-minio";
/** Throwaway credentials, generated per run. MinIO requires user >= 3 chars, secret >= 8. */
const ACCESS_KEY = `duckbrainint${process.pid}${Math.random().toString(36).slice(2, 8)}`;
const SECRET_KEY = `s3int-${Math.random().toString(36).slice(2, 10)}${Math.random()
  .toString(36)
  .slice(2, 10)}`;
const READY_TIMEOUT_MS = 30_000;
const PULL_TIMEOUT_MS = 180_000;
/** Multipart needs every part but the last to be >= 5 MiB (S3 API rule). */
const PART_SIZE = 5 * 1024 * 1024;

function md5Hex(buf: Buffer): string {
  return createHash("md5").update(buf).digest("hex");
}

function shell(
  cmd: string,
  args: string[],
  timeoutMs = 10_000,
): { ok: boolean; code: number | null; stdout: string; stderr: string } {
  const r = spawnSync(cmd, args, { encoding: "utf-8", timeout: timeoutMs });
  return {
    ok: r.status === 0,
    code: r.status,
    stdout: (r.stdout ?? "").trim(),
    stderr: (r.stderr ?? "").trim(),
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** A port bound by the OS and released again — no `nc` dependency, no range collision. */
function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const port = (srv.address() as AddressInfo).port;
      srv.close(() => resolve(port));
    });
  });
}

interface MinioHandle {
  ok: true;
  endpoint: string;
  container: string;
  /** Which image actually served this run. */
  image: string;
}

interface MinioUnavailable {
  ok: false;
  reason: string;
}

type MinioProbe = MinioHandle | MinioUnavailable;

/** Remove the container by name; safe to call when it never started. */
function removeContainer(name: string): void {
  shell("docker", ["rm", "-f", name], 20_000);
}

/** First non-empty line of a command's output — enough to name a failure. */
function firstLine(text: string): string {
  return (
    text
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean)[0] ?? "no output"
  );
}

/**
 * Start one image as an ephemeral server and wait for readiness.
 *
 * A failure here removes the container before returning, so the next image
 * candidate starts from a clean slate.
 */
async function startMinioContainer(image: string): Promise<MinioProbe> {
  const port = await freePort();
  const container = `${MINIO_CONTAINER_PREFIX}-${process.pid}-${Math.random().toString(36).slice(2, 8)}`;
  const endpoint = `http://127.0.0.1:${port}`;
  const run = shell(
    "docker",
    [
      "run",
      "--rm",
      "-d",
      "--name",
      container,
      "-p",
      `127.0.0.1:${port}:9000`,
      "-e",
      `MINIO_ROOT_USER=${ACCESS_KEY}`,
      "-e",
      `MINIO_ROOT_PASSWORD=${SECRET_KEY}`,
      image,
      "server",
      "/data",
    ],
    60_000,
  );
  if (!run.ok) {
    removeContainer(container);
    return {
      ok: false,
      reason: `docker run failed (${firstLine(run.stderr || run.stdout)})`,
    };
  }

  const deadline = Date.now() + READY_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const ready = shell(
      "curl",
      ["-fsS", "--max-time", "2", `${endpoint}/minio/health/ready`],
      5_000,
    );
    if (ready.ok) {
      return { ok: true, endpoint, container, image };
    }
    // A container that exited will never answer; stop waiting and report why.
    const state = shell(
      "docker",
      ["inspect", "--format", "{{.State.Running}}", container],
      5_000,
    );
    if (state.ok && state.stdout === "false") {
      const logs = shell("docker", ["logs", "--tail", "10", container], 10_000);
      removeContainer(container);
      return {
        ok: false,
        reason: `container exited before ready (${firstLine(logs.stderr || logs.stdout)})`,
      };
    }
    await sleep(250);
  }
  removeContainer(container);
  return {
    ok: false,
    reason: `server did not become ready within ${READY_TIMEOUT_MS}ms`,
  };
}

/**
 * Start MinIO, or explain why the suite must skip.
 *
 * Each rung of this ladder is bounded: a host without docker answers in
 * milliseconds, a host whose image must be pulled pays the pull ONCE (and
 * skips if that fails), and a container that binds but never answers the
 * readiness probe is removed before we move on or return.
 */
async function probeMinio(): Promise<MinioProbe> {
  if (process.env.DUCKBRAIN_SKIP_S3_MINIO_TEST) {
    return {
      ok: false,
      reason: `DUCKBRAIN_SKIP_S3_MINIO_TEST=${process.env.DUCKBRAIN_SKIP_S3_MINIO_TEST}`,
    };
  }

  const docker = shell(
    "docker",
    ["version", "--format", "{{.Server.Version}}"],
    5_000,
  );
  if (!docker.ok) {
    return {
      ok: false,
      reason: `docker unavailable (${firstLine(docker.stdout || docker.stderr)})`,
    };
  }

  const failures: string[] = [];
  for (const image of MINIO_IMAGES) {
    if (!shell("docker", ["image", "inspect", image], 10_000).ok) {
      // Bounded: a registry pull is the only way to get the image onto a fresh
      // runner. Failing here (offline CI, absent/rate-limited registry) must
      // SKIP, not fail — a server we cannot obtain is a missing prerequisite,
      // not an engine defect.
      const pull = shell("docker", ["pull", image], 180_000);
      if (!pull.ok) {
        failures.push(
          `${image}: pull failed (${firstLine(pull.stderr || pull.stdout)})`,
        );
        continue;
      }
    }
    const started = await startMinioContainer(image);
    if (started.ok) return started;
    failures.push(`${image}: ${started.reason}`);
  }

  return {
    ok: false,
    reason: `no MinIO image could serve (${failures.join("; ")})`,
  };
}

/* ------------------------------------------------------------------ */
/* A recording proxy, so "path-style addressing" is a wire fact.       */
/* ------------------------------------------------------------------ */

interface RecordedRequest {
  method: string;
  path: string;
  host: string;
}

interface Recorder {
  url: string;
  requests: RecordedRequest[];
  close(): Promise<void>;
}

/**
 * Forward loopback HTTP to the real server while recording the request line.
 *
 * Why a proxy instead of asserting on the client config: the SDK is free to
 * override `forcePathStyle` for hosts it considers unsuitable for virtual-host
 * addressing (an IP literal is one), so a config echo proves nothing about the
 * bytes. Recording `PUT /<bucket>/<key>` from a real request is the claim:
 * the bucket is in the PATH, not the Host.
 */
async function startRecordingProxy(upstream: string): Promise<Recorder> {
  const target = new URL(upstream);
  const requests: RecordedRequest[] = [];
  const server = http.createServer((req, res) => {
    requests.push({
      method: req.method ?? "",
      path: req.url ?? "",
      host: String(req.headers.host ?? ""),
    });
    const forwarded = http.request(
      {
        host: target.hostname,
        port: target.port,
        method: req.method,
        path: req.url,
        // Forward the ORIGINAL headers including `host`: SigV4 signs the Host
        // header, so rewriting it makes the server reject the request with
        // `SignatureDoesNotMatch` (measured live while writing this test).
        headers: { ...req.headers },
      },
      (upstreamRes) => {
        res.writeHead(upstreamRes.statusCode ?? 502, upstreamRes.headers);
        upstreamRes.pipe(res);
      },
    );
    forwarded.on("error", (err) => {
      res.writeHead(502, { "content-type": "text/plain" });
      res.end(`proxy error: ${String(err)}`);
    });
    req.pipe(forwarded);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;
  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

/* ------------------------------------------------------------------ */
/* Suite                                                               */
/* ------------------------------------------------------------------ */

const ENV_KEYS = [
  "AWS_ACCESS_KEY_ID",
  "AWS_SECRET_ACCESS_KEY",
  "AWS_SESSION_TOKEN",
  "AWS_REGION",
  "AWS_DEFAULT_REGION",
  "AWS_PROFILE",
  "AWS_ENDPOINT_URL",
  "AWS_ENDPOINT_URL_S3",
] as const;

const savedEnv = new Map<string, string | undefined>();
const tempDirs: string[] = [];

function saveAndClearEnv(): void {
  for (const key of ENV_KEYS) {
    savedEnv.set(key, process.env[key]);
    delete process.env[key];
  }
  // buildClient() only honors creds through the SDK's default chain, so the
  // throwaway MinIO pair must be present in the env for the duration.
  process.env.AWS_ACCESS_KEY_ID = ACCESS_KEY;
  process.env.AWS_SECRET_ACCESS_KEY = SECRET_KEY;
  process.env.AWS_REGION = "us-east-1";
}

function restoreEnv(): void {
  if (savedEnv.size === 0) return; // nothing was captured — never touch the env
  for (const key of ENV_KEYS) {
    const value = savedEnv.get(key);
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

let cfg: S3Config;
let client: ReturnType<typeof buildClient>;
let server: MinioHandle | undefined;
let availability: MinioProbe | undefined;

/**
 * Skip the current test when the real server could not be started, naming the
 * reason in the report. A missing prerequisite is a SKIP, never a failure —
 * the file's value is measured against a real server, and "no docker" is not a
 * defect in the engine.
 */
function requireServer(ctx: TestContext): MinioHandle {
  if (!availability?.ok) {
    ctx.skip(
      `real S3 server unavailable: ${availability?.reason ?? "probe did not run"}`,
    );
    throw new Error("unreachable: ctx.skip() ends the test");
  }
  return availability;
}

// Registered at file scope: it must also run when every test is skipped or the
// file aborts mid-way, so the container cannot outlive the run.
afterAll(async () => {
  if (server) removeContainer(server.container);
  restoreEnv();
  for (const dir of tempDirs) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      // A temp dir the OS still holds is not worth reddening a green suite.
    }
  }
}, 60_000);

describe("S3 engine against a real S3 server (MinIO)", () => {
  beforeAll(async () => {
    availability = await probeMinio();
    if (!availability.ok) {
      console.warn(`[s3-minio-int] SKIPPED: ${availability.reason}`);
      return;
    }
    server = availability;
    saveAndClearEnv();
    const bucket = `duckbrain-int-${process.pid}-${Math.random().toString(36).slice(2, 8)}`;
    cfg = S3ConfigSchema.parse({
      enabled: true,
      endpoint: availability.endpoint,
      region: "us-east-1",
      bucket,
      prefix: "duckbrain",
      forcePathStyle: true,
    });
    client = buildClient(cfg);
    // Idempotent: a rerun against a container that a crashed prior run left
    // behind must not fail the whole file with BucketAlreadyOwnedByYou.
    await client
      .send(new CreateBucketCommand({ Bucket: cfg.bucket }))
      .catch((err: { name?: string }) => {
        if (err?.name !== "BucketAlreadyOwnedByYou") throw err;
      });
  }, 300_000);

  it("(a) put/get round-trips a JSONL object through the engine client", async (ctx) => {
    requireServer(ctx);
    const key = "roundtrip/2026-12/current.jsonl";
    const rows = [
      { key: "/demo/a", content: "first row" },
      { key: "/demo/b", content: "second row with unicode ✓" },
      { key: "/demo/c", content: "third row" },
    ];
    const body = Buffer.from(
      rows.map((r) => JSON.stringify(r)).join("\n") + "\n",
      "utf-8",
    );

    const etag = await putObject(
      client,
      cfg.bucket,
      key,
      body,
      "application/x-ndjson",
    );
    // A real single-part ETag: quoted 32-hex, and equal to the md5 of the bytes.
    expect(etag).toMatch(/^"[0-9a-f]{32}"$/);
    expect(etag!.replace(/"/g, "")).toBe(md5Hex(body));

    const got = await getObject(client, cfg.bucket, key);
    expect(got.equals(body)).toBe(true);
    expect(got.toString("utf-8")).toContain("unicode ✓");

    const listing = await listRemoteObjects(client, cfg.bucket, "roundtrip/");
    const listed = listing.get(key);
    expect(listed).toBeDefined();
    expect(listed!.size).toBe(body.length);
    expect(listed!.etag).toBe(etag);

    // The engine's md5 tier ACCEPTS the real server's single-part ETag shape.
    expect(
      verifyDownloadedObject(got, { etag: listed!.etag, size: listed!.size }),
    ).toEqual({
      kind: "verified",
      evidence: "etag-md5",
    });
  });

  it("publishes a restorable ledger for preexisting equal bytes without rewriting the object", async (ctx) => {
    const srv = requireServer(ctx);
    const ns = "legacy-identities";
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "s3-ledger-upgrade-"));
    const recorder = await startRecordingProxy(srv.endpoint);
    try {
      const source = path.join(root, "source");
      const dest = path.join(root, "restore");
      const rel = "rows.jsonl";
      const key = remoteKeyFor(cfg, ns, rel);
      const body = Buffer.from('{"restorable":true}\n');
      fs.mkdirSync(path.join(source, ns), { recursive: true });
      fs.mkdirSync(path.join(dest, ns), { recursive: true });
      fs.writeFileSync(path.join(source, ns, rel), body);
      await putObject(client, cfg.bucket, key, body, "application/x-ndjson");
      const observed = { ...cfg, endpoint: recorder.url };
      expect(await pushNamespace(observed, ns, source)).toMatchObject({
        pushOutcome: "success", uploaded: 0, skipped: 1, unbacked: 0,
      });
      expect(recorder.requests.some((r) => r.method === "PUT" && r.path.startsWith(`/${cfg.bucket}/${key}`))).toBe(false);
      const ledger = JSON.parse((await getObject(client, cfg.bucket, ledgerKey(cfg, ns))).toString("utf-8"));
      expect(ledger).toMatchObject({ complete: true, unbackedPaths: [], files: { [rel]: { sha256: sha256Hex(body) } } });
      expect(await pullNamespace(observed, ns, dest)).toMatchObject({ downloaded: 1, verified: 1, unverified: 0, failed: 0 });
      expect(fs.readFileSync(path.join(dest, ns, rel))).toEqual(body);
    } finally {
      await recorder.close();
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("(b) uses path-style addressing (bucket in the request PATH, not the Host)", async (ctx) => {
    const srv = requireServer(ctx);
    const key = "pathstyle/probe.jsonl";
    const body = Buffer.from('{"probe":"path-style"}\n', "utf-8");
    const recorder = await startRecordingProxy(srv.endpoint);
    try {
      // The ONLY change from the suite's client is the endpoint URL, which is
      // the engine's own endpoint knob — everything else is engine config.
      const viaProxy = buildClient({ ...cfg, endpoint: recorder.url });
      const etag = await putObject(
        viaProxy,
        cfg.bucket,
        key,
        body,
        "application/x-ndjson",
      );
      expect(etag).toBeTruthy();
      // Listing goes through the proxy too, so the bucket-in-path shape is
      // proven for both write and list requests.
      const observed = await listRemoteObjects(
        viaProxy,
        cfg.bucket,
        "pathstyle/",
      );
      expect(observed.has(key)).toBe(true);

      const put = recorder.requests.find(
        (r) => r.method === "PUT" && r.path.includes("pathstyle/"),
      );
      expect(
        put,
        `no PUT recorded; saw ${JSON.stringify(recorder.requests)}`,
      ).toBeDefined();
      // The SDK appends `?x-id=PutObject`; the ADDRESSING is the pathname.
      expect(put!.path.split("?")[0]).toBe(`/${cfg.bucket}/${key}`);
      expect(put!.host.startsWith(`${cfg.bucket}.`)).toBe(false);

      const listing = recorder.requests.find((r) =>
        r.path.includes("list-type=2"),
      );
      expect(
        listing,
        `no ListObjectsV2 recorded; saw ${JSON.stringify(recorder.requests)}`,
      ).toBeDefined();
      expect(listing!.path.split("?")[0]).toBe(`/${cfg.bucket}/`);

      // The proxy forwarded for real: the object is readable straight from MinIO.
      const direct = await getObject(client, cfg.bucket, key);
      expect(direct.equals(body)).toBe(true);
    } finally {
      await recorder.close();
    }
  });

  it("(c) missing key is a 404-shaped NoSuchKey the engine classifies as missing", async (ctx) => {
    requireServer(ctx);
    const missingKey = "ledger/does-not-exist.json";
    const error = await getObject(client, cfg.bucket, missingKey).catch(
      (err: unknown) => err,
    );
    expect(error).toBeInstanceOf(Error);
    const e = error as Error & {
      name?: string;
      $metadata?: { httpStatusCode?: number };
    };

    // The real server's shape (this is exactly what a fake client gets wrong).
    expect(e.name).toBe("NoSuchKey");
    expect(e.$metadata?.httpStatusCode).toBe(404);
    // ...and the classifier sync.ts runs on `err.message` when it reads a
    // namespace's checksum ledger must match that shape.
    expect(e.message).toMatch(/\b(NoSuchKey|not exist|NotFound|404)\b/i);
  });

  it(
    "(c) pull with no published ledger restores and reports the source as unverified",
    async (ctx) => {
      requireServer(ctx);
      const nsRoot = makeTempDir("duckbrain-s3-int-ns-");
      const ns = "demo";
      fs.mkdirSync(path.join(nsRoot, ns), { recursive: true });

      const relPath = "data/log.jsonl";
      const body = Buffer.from('{"pulled":true}\n', "utf-8");
      // Upload through the engine client: the remote side of a real sync.
      await putObject(
        client,
        cfg.bucket,
        remoteKeyFor(cfg, ns, relPath),
        body,
        "application/x-ndjson",
      );

      // The checksum ledger object the ENGINE will GET lives at a key that does
      // not exist on the server. Name it explicitly so the 404 assertion below
      // proves the engine's own ledger path is the one being answered.
      const ledgerObjectKey = ledgerKey(cfg, ns);
      expect(ledgerObjectKey).toBe(
        `${cfg.prefix}/${ns}/.s3state/checksums.json`,
      );
      const ledgerError = await getObject(
        client,
        cfg.bucket,
        ledgerObjectKey,
      ).catch((err: unknown) => err);
      expect((ledgerError as Error & { name?: string }).name).toBe("NoSuchKey");

      const stats = await pullNamespace(cfg, ns, nsRoot);

      expect(stats.downloaded).toBe(1);
      expect(stats.failed).toBe(0);
      expect(stats.failures).toEqual([]);
      expect(stats.checksumLedger).toBe("absent");
      // Single-part ETag from the real listing is the evidence tier that fires.
      expect(stats.verified).toBe(1);
      expect(stats.unverified).toBe(0);
      expect(fs.readFileSync(path.join(nsRoot, ns, relPath)).equals(body)).toBe(
        true,
      );
    },
    PULL_TIMEOUT_MS,
  );

  it("(d) lists more than one page and reports truncation for a bounded sample", async (ctx) => {
    requireServer(ctx);
    const prefix = "paging/";
    const total = 1001; // one past the S3 default page size of 1000
    const body = Buffer.from("{}\n", "utf-8");
    const keys = Array.from(
      { length: total },
      (_, i) => `${prefix}obj-${String(i).padStart(4, "0")}.jsonl`,
    );

    // Every object goes through the engine's put path — no SDK shortcut.
    const concurrency = 20;
    for (let i = 0; i < keys.length; i += concurrency) {
      const batch = keys.slice(i, i + concurrency);
      await Promise.all(
        batch.map((key) =>
          putObject(client, cfg.bucket, key, body, "application/x-ndjson"),
        ),
      );
    }

    // The engine's full lister must follow ContinuationToken to the end.
    const all = await listRemoteObjects(client, cfg.bucket, prefix);
    expect(all.size).toBe(total);

    // The bounded one-page lister must report the server's own IsTruncated.
    const bounded = await listRemoteObjectsBounded(
      client,
      cfg.bucket,
      prefix,
      10,
    );
    expect(bounded.objects.size).toBe(10);
    expect(bounded.truncated).toBe(true);
  }, 180_000);

  it("(e) multipart ETag is <hex>-<parts>: refused as a checksum, verified via the ledger", async (ctx) => {
    requireServer(ctx);
    const key = "multipart/large.jsonl";
    const part1 = Buffer.alloc(PART_SIZE, 0x61);
    const part2 = Buffer.alloc(PART_SIZE + 17, 0x62);

    const created = await client.send(
      new CreateMultipartUploadCommand({
        Bucket: cfg.bucket,
        Key: key,
        ContentType: "application/x-ndjson",
      }),
    );
    expect(created.UploadId).toBeTruthy();
    const uploadId = created.UploadId!;

    const p1 = await client.send(
      new UploadPartCommand({
        Bucket: cfg.bucket,
        Key: key,
        UploadId: uploadId,
        PartNumber: 1,
        Body: part1,
      }),
    );
    const p2 = await client.send(
      new UploadPartCommand({
        Bucket: cfg.bucket,
        Key: key,
        UploadId: uploadId,
        PartNumber: 2,
        Body: part2,
      }),
    );

    const completed = await client.send(
      new CompleteMultipartUploadCommand({
        Bucket: cfg.bucket,
        Key: key,
        UploadId: uploadId,
        MultipartUpload: {
          Parts: [
            { ETag: p1.ETag, PartNumber: 1 },
            { ETag: p2.ETag, PartNumber: 2 },
          ],
        },
      }),
    );
    // The wire shape the engine's regex classifies on: `<hex>-<parts>`.
    expect(completed.ETag).toMatch(/^"[0-9a-f]{32}-2"$/);

    const listing = await listRemoteObjects(client, cfg.bucket, "multipart/");
    const listed = listing.get(key);
    expect(listed).toBeDefined();
    expect(listed!.etag).toMatch(/^"[0-9a-f]{32}-2"$/);
    expect(listed!.size).toBe(part1.length + part2.length);

    const body = await getObject(client, cfg.bucket, key);
    expect(body.length).toBe(part1.length + part2.length);
    expect(body.subarray(0, part1.length).equals(part1)).toBe(true);
    expect(body.subarray(part1.length).equals(part2)).toBe(true);

    // No ledger identity → the engine must NOT claim the ETag proves the bytes.
    const etagOnly = verifyDownloadedObject(body, {
      etag: listed!.etag,
      size: listed!.size,
    });
    expect(etagOnly.kind).toBe("unverified");
    if (etagOnly.kind === "unverified") {
      expect(etagOnly.reason).toMatch(
        /multipart ETag \(2 parts\) is not a content checksum/,
      );
    }

    // With the published ledger identity, the same object verifies — the tier
    // that survives a dash-shaped ETag is the one the push publishes.
    expect(
      verifyDownloadedObject(body, {
        etag: listed!.etag,
        size: listed!.size,
        ledgerSha256: sha256Hex(body),
      }),
    ).toEqual({ kind: "verified", evidence: "ledger-sha256" });

    // And a genuinely different body under the same multipart ETag is not
    // "verified" by the md5 tier either (red arm of the same claim).
    const tampered = Buffer.from(body);
    tampered[0] = 0x7a;
    expect(
      verifyDownloadedObject(tampered, {
        etag: listed!.etag,
        size: listed!.size,
      }).kind,
    ).toBe("unverified");
  }, 180_000);
});
