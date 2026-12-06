/**
 * Minimal typed S3 client wrapper (AWS SDK v3).
 *
 * Credentials come from the SDK's default provider chain (env vars,
 * ~/.aws/credentials via AWS_PROFILE, etc.) — never from config.
 */

import {
  S3Client,
  ListObjectsV2Command,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
} from "@aws-sdk/client-s3";
import { NodeHttpHandler } from "@smithy/node-http-handler";
import { Agent } from "https";
import type { S3Config } from "./config";
import { resolveEffectiveEndpoint } from "./config";

export interface RemoteObject {
  key: string;
  size: number;
  etag?: string;
  /**
   * S3-DR-HISTORY-001: the object's LastModified. The git-history layer
   * stores one bundle per ref tip and appends across pushes, so "newest" is
   * what git-remote-s3 itself treats as the remote tip (list_refs sorts by
   * LastModified descending). Optional: tests' in-memory stores may omit it.
   */
  lastModified?: Date;
}

/**
 * Build an S3Client honoring endpoint + path-style settings from config.
 *
 * The endpoint is resolved via resolveEffectiveEndpoint() so an
 * AWS_ENDPOINT_URL_S3 / AWS_ENDPOINT_URL env override wins over the config
 * value — the client and the `s3 status` display can never diverge about
 * which store is actually in use. (DOGFOOD-030)
 *
 * S3-GIT-006: every request leg is bounded — connectionTimeout 10s,
 * requestTimeout 120s, maxSockets 20 — so a slow or black-holed S3 endpoint
 * can no longer pin a sync (or the cron wrapper's lock) indefinitely. A
 * rejected request is a LOUD retryable failure; an unbounded hang was a
 * silent lock-holder that starved every later cron tick.
 */
export function buildClient(cfg: S3Config): S3Client {
  const endpoint = resolveEffectiveEndpoint(cfg);
  return new S3Client({
    region: cfg.region,
    // Profile is honored via AWS_PROFILE env by the default chain; pass it
    // explicitly only when set in config so callers don't need env juggling.
    ...(cfg.profile ? { profile: cfg.profile } : {}),
    ...(endpoint ? { endpoint, forcePathStyle: cfg.forcePathStyle } : {}),
    requestHandler: new NodeHttpHandler({
      requestTimeout: 120_000,
      connectionTimeout: 10_000,
      httpsAgent: new Agent({ keepAlive: true, maxSockets: 20 }),
    }),
  });
}

/** List all objects under a prefix (paginated). */
export async function listRemoteObjects(
  client: S3Client,
  bucket: string,
  prefix: string,
  signal?: AbortSignal,
): Promise<Map<string, RemoteObject>> {
  const out = new Map<string, RemoteObject>();
  let token: string | undefined;
  do {
    const resp = await client.send(
      new ListObjectsV2Command({
        Bucket: bucket,
        Prefix: prefix,
        ContinuationToken: token,
        ...(signal ? { signal } : {}),
      }),
    );
    for (const o of resp.Contents ?? []) {
      if (!o.Key) continue;
      out.set(o.Key, {
        key: o.Key,
        size: o.Size ?? 0,
        etag: o.ETag,
        ...(o.LastModified ? { lastModified: o.LastModified } : {}),
      });
    }
    token = resp.NextContinuationToken;
  } while (token);
  return out;
}

/**
 * S3-STATUS-SCALE-001: a BOUNDED listing — one page, no continuation loop.
 *
 * `s3 status` paged the whole namespace prefix on every call, so the
 * namespace with the most objects (scheduler: 258,578 files) was the one whose
 * own status check could not finish. A bounded sample answers the only
 * question a status check needs ("does the bucket still match what we
 * recorded?") at a cost the caller can quote before paying it.
 *
 * `truncated` is S3's own IsTruncated, so a caller can say "this is a sample"
 * instead of presenting a page as the population.
 */
export async function listRemoteObjectsBounded(
  client: S3Client,
  bucket: string,
  prefix: string,
  maxKeys: number,
  signal?: AbortSignal,
): Promise<{ objects: Map<string, RemoteObject>; truncated: boolean }> {
  const out = new Map<string, RemoteObject>();
  const resp = await client.send(
    new ListObjectsV2Command({
      Bucket: bucket,
      Prefix: prefix,
      MaxKeys: Math.max(1, Math.floor(maxKeys)),
      ...(signal ? { signal } : {}),
    }),
  );
  for (const o of resp.Contents ?? []) {
    if (!o.Key) continue;
    out.set(o.Key, { key: o.Key, size: o.Size ?? 0, etag: o.ETag });
  }
  return { objects: out, truncated: resp.IsTruncated === true };
}

/** Upload a local file buffer to a key. Returns the ETag S3 assigned. */
export async function putObject(
  client: S3Client,
  bucket: string,
  key: string,
  body: Buffer,
  contentType: string,
  signal?: AbortSignal,
): Promise<string | undefined> {
  const resp = await client.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: body,
      ContentType: contentType,
      ...(signal ? { signal } : {}),
    }),
  );
  return resp.ETag;
}

/** Download an object's body as a Buffer. */
export async function getObject(
  client: S3Client,
  bucket: string,
  key: string,
  signal?: AbortSignal,
): Promise<Buffer> {
  const resp = await client.send(
    new GetObjectCommand({
      Bucket: bucket,
      Key: key,
      ...(signal ? { signal } : {}),
    }),
  );
  // Body is a streaming blob in Node SDK v3
  const body = resp.Body as unknown as
    { transformToByteArray(): Promise<Uint8Array> } | undefined;
  if (!body) throw new Error(`Empty body for s3://${bucket}/${key}`);
  const bytes = await body.transformToByteArray();
  return Buffer.from(bytes);
}

/** Delete a single object (missing objects are treated as success by S3). */
export async function deleteObject(
  client: S3Client,
  bucket: string,
  key: string,
  signal?: AbortSignal,
): Promise<void> {
  await client.send(
    new DeleteObjectCommand({
      Bucket: bucket,
      Key: key,
      ...(signal ? { signal } : {}),
    }),
  );
}
