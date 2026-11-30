/**
 * Memory Fabric mount events over the canonical commit-gated change feed.
 *
 * These tests do not add or exercise a second protocol. They declare a real
 * `fabric_mounts` table, write a protocol-shaped row through the real
 * namespace serializer, commit the namespace repository, and consume it over
 * the untouched `GET /api/ns/:ns/changes` route. The invalid-cursor arm
 * proves the route fails closed before any SSE byte.
 */

import { describe, it, expect, afterEach } from "vitest";
import fs from "fs";
import path from "path";
import express from "express";
import {
  FABRIC_MOUNT_EVENT,
  FABRIC_MOUNT_KEY,
  FABRIC_MOUNT_LAST_EVENT_ID_HEADER,
  FABRIC_MOUNT_STREAM_PATH,
  FABRIC_MOUNT_TABLE,
  FABRIC_MOUNT_TABLE_DECLARATION,
  FabricMountRowSchema,
  fabricMountChangesQuery,
  fabricMountKey,
  fabricMountRow,
} from "./fabric-mount-events";
import {
  REALTIME_ROUTE_PATH,
  createRealtimeRoutes,
  invalidateRealtimeTableCache,
} from "./realtime";
import { RealtimeHub } from "../realtime/hub";
import { RealtimeError } from "../realtime/cursor";
import { TableSchemaRegistry } from "../../serialization/registry";
import {
  configNamespacesPath,
  createRealtimeFixture,
  createRecordingSink,
  memoryInput,
  openSseClient,
  principalMiddleware,
  startApp,
  type RealtimeFixture,
  type RunningApp,
} from "../realtime/fixtures";

const fixtures: RealtimeFixture[] = [];
const hubs: RealtimeHub[] = [];
const apps: RunningApp[] = [];
const namespaces: string[] = [];
let namespaceCounter = 0;

function uniqueNamespace(): string {
  namespaceCounter += 1;
  const name = `fabric-mount-events-${process.pid}-${Date.now()}-${namespaceCounter}`;
  namespaces.push(name);
  return name;
}

function declareFabricMountTable(namespacePath: string): void {
  const tablesDir = path.join(namespacePath, "tables");
  fs.mkdirSync(tablesDir, { recursive: true });
  fs.writeFileSync(
    path.join(tablesDir, `${FABRIC_MOUNT_TABLE}.table.json`),
    `${JSON.stringify(FABRIC_MOUNT_TABLE_DECLARATION)}\n`,
    "utf-8",
  );
  invalidateRealtimeTableCache();
}

function writerRegistry(ns: string): TableSchemaRegistry {
  const registry = new TableSchemaRegistry();
  registry.register(ns, FABRIC_MOUNT_TABLE, FabricMountRowSchema);
  return registry;
}

async function server(): Promise<{
  hub: RealtimeHub;
  app: RunningApp;
}> {
  const hub = new RealtimeHub({
    namespacesPath: configNamespacesPath(),
    pollIntervalMs: 60 * 60 * 1000,
    heartbeatMs: 60 * 60 * 1000,
  });
  hubs.push(hub);

  const app = express();
  app.use(express.json());
  app.use(principalMiddleware(undefined));
  app.use(REALTIME_ROUTE_PATH, createRealtimeRoutes({ hub }));
  const running = await startApp(app);
  apps.push(running);
  return { hub, app: running };
}

function mountInput(
  ns: string,
  identity: {
    session_id: string;
    uri: string;
    slice: string;
    turn: string;
    source_rule: string;
  },
) {
  return {
    ns,
    table: FABRIC_MOUNT_TABLE,
    op: "insert" as const,
    record: fabricMountRow({
      session_id: identity.session_id,
      uri: identity.uri,
      slice: identity.slice,
      mounted_at_turn: identity.turn,
      last_hit_turn: identity.turn,
      pinned: false,
      token_cost_chars: 412,
      mounted_by: "memory-fabric-plugin",
      source_rule: identity.source_rule,
    }),
    principal: undefined,
    targetPath: `${FABRIC_MOUNT_TABLE}/current.jsonl`,
    partitionPath: `${FABRIC_MOUNT_TABLE}/`,
  };
}

function assertNoChangeFrames(text: string): void {
  expect(text).not.toContain("event:");
  expect(text).not.toContain(FABRIC_MOUNT_EVENT);
  expect(text).not.toContain("dbch1.");
}

afterEach(async () => {
  for (const app of apps.splice(0)) await app.close();
  for (const hub of hubs.splice(0)) hub.closeAll();
  for (const fixture of fixtures.splice(0)) fixture.cleanup();
  for (const ns of namespaces.splice(0)) {
    invalidateRealtimeTableCache(ns);
    fs.rmSync(path.join(configNamespacesPath(), ns), {
      recursive: true,
      force: true,
    });
  }
});

describe("fabric mount events on the canonical change feed", () => {
  it(
    "delivers a committed mount write live, cursors it, and replays strictly after the requested cursor",
    async () => {
      expect(FABRIC_MOUNT_STREAM_PATH).toBe(REALTIME_ROUTE_PATH);
      expect(FABRIC_MOUNT_EVENT).toBe("duckbrain.change.v1");
      const ns = uniqueNamespace();
      const fixture = createRealtimeFixture("duckbrain-fabric-mount-live-", {
        root: configNamespacesPath(),
        namespace: ns,
        commitOnFlush: false,
        writerOptions: { registry: writerRegistry(ns) },
      });
      fixtures.push(fixture);
      declareFabricMountTable(fixture.nsPath);
      const { hub, app } = await server();

      const client = await openSseClient(
        app.port,
        `/api/ns/${ns}/changes?${fabricMountChangesQuery()}`,
      );
      expect(client.status).toBe(200);
      await client.waitFor((current) => current.frames().length >= 1);
      const ready = JSON.parse(client.frames()[0]?.data ?? "{}");
      expect(ready).toEqual({ version: 1, namespace: ns, head: null });

      const first = mountInput(ns, {
        session_id: "s-123",
        uri: "duckbrain://ns/proj-acme/kinds/prd",
        slice: "head",
        turn: "14",
        source_rule: "recent-5",
      });
      const writeResult = await fixture.writer.enqueue(first);
      expect(writeResult.ok).toBe(true);
      await fixture.writer.flush();

      // Nothing is published before the namespace commit lands.
      expect(fixture.head()).toBeNull();
      expect(client.events()).toHaveLength(0);

      fixture.commit("test: fabric mount insert");
      const firstHead = fixture.head();
      expect(firstHead).toMatch(/^[0-9a-f]{40}$/);
      await hub.check(ns);
      await client.waitFor((current) => current.events().length >= 1);

      const events = client.events();
      expect(events).toHaveLength(1);
      const event = events[0] as Record<string, unknown>;
      expect(event.version).toBe(1);
      expect(event.namespace).toBe(ns);
      expect(event.table).toBe(FABRIC_MOUNT_TABLE);
      expect(event.op).toBe("insert");
      expect(event.tombstone).toBe(false);
      expect(event.key).toEqual({
        [FABRIC_MOUNT_KEY]: fabricMountKey(
          first.record.session_id,
          first.record.uri,
          first.record.slice,
        ),
      });
      expect(event.row).toEqual(first.record);
      expect(event.position).toEqual({
        commit: firstHead,
        ordinal: 1,
      });
      expect(String(event.cursor)).toMatch(/^dbch1\./);

      const frame = client
        .frames()
        .find((current) => current.event === FABRIC_MOUNT_EVENT);
      expect(frame?.id).toBe(event.cursor);
      expect(frame?.data).toBe(JSON.stringify(event));

      // The published event really is derived from the committed data row.
      const committedData = fixture.git([
        "show",
        `${firstHead}:${first.targetPath}`,
      ]);
      expect(committedData).toContain(
        `"mount_key":"${String(event.key ? (event.key as Record<string, unknown>)[FABRIC_MOUNT_KEY] : "")}"`,
      );

      // A second commit gives the replay a strictly-after target.
      const second = mountInput(ns, {
        session_id: "s-123",
        uri: "file:///home/x/proj/MEMORY.md",
        slice: "whole",
        turn: "15",
        source_rule: "project-load",
      });
      expect((await fixture.writer.enqueue(second)).ok).toBe(true);
      await fixture.writer.flush();
      fixture.commit("test: second fabric mount insert");
      const secondHead = fixture.head();
      expect(secondHead).not.toBe(firstHead);
      await hub.check(ns);
      await client.waitFor((current) => current.events().length >= 2);
      const liveCursors = client.cursors();
      expect(liveCursors).toHaveLength(2);
      const firstCursor = liveCursors[0] as string;
      const secondEvent = client.events()[1] as Record<string, unknown>;

      client.close();

      // The requested cursor is also accepted as the SSE Last-Event-ID; the
      // boundary event itself is never repeated.
      const replay = await openSseClient(
        app.port,
        `/api/ns/${ns}/changes?${fabricMountChangesQuery()}&cursor=${encodeURIComponent(firstCursor)}`,
        { headers: { [FABRIC_MOUNT_LAST_EVENT_ID_HEADER]: firstCursor } },
      );
      expect(replay.status).toBe(200);
      await replay.waitFor((current) => current.events().length >= 1);
      // Leave time for an incorrect duplicate to arrive before asserting.
      await new Promise((resolve) => setTimeout(resolve, 120));
      const replayed = replay.events();
      expect(replayed).toHaveLength(1);
      expect(replayed[0]).toEqual(secondEvent);
      expect(replay.cursors()).toEqual([secondEvent.cursor]);
      expect(replayed.map((current) => current.position)).toEqual([
        { commit: secondHead, ordinal: 1 },
      ]);
      replay.close();
    },
    30_000,
  );

  it(
    "filters mount changes by declared table and namespace",
    async () => {
      const ns = uniqueNamespace();
      const otherNs = uniqueNamespace();
      const fixture = createRealtimeFixture("duckbrain-fabric-mount-filter-", {
        root: configNamespacesPath(),
        namespace: ns,
        commitOnFlush: false,
        writerOptions: { registry: writerRegistry(ns) },
      });
      fixtures.push(fixture);
      declareFabricMountTable(fixture.nsPath);

      // A separate namespace shares the hub root but declares no fabric table.
      const otherFixture = createRealtimeFixture(
        "duckbrain-fabric-mount-other-",
        {
          root: configNamespacesPath(),
          namespace: otherNs,
          commitOnFlush: false,
        },
      );
      fixtures.push(otherFixture);
      invalidateRealtimeTableCache(otherNs);

      const { hub, app } = await server();
      const mountClient = await openSseClient(
        app.port,
        `/api/ns/${ns}/changes?${fabricMountChangesQuery()}`,
      );
      const memoryClient = await openSseClient(
        app.port,
        `/api/ns/${ns}/changes?tables=memories`,
      );
      const otherClient = await openSseClient(
        app.port,
        `/api/ns/${otherNs}/changes?tables=memories`,
      );
      for (const client of [mountClient, memoryClient, otherClient]) {
        expect(client.status).toBe(200);
        await client.waitFor((current) => current.frames().length >= 1);
      }

      const mount = mountInput(ns, {
        session_id: "s-456",
        uri: "duckbrain://ns/proj-acme/kinds/brief",
        slice: "task-packet",
        turn: "7",
        source_rule: "packet-on-task",
      });
      expect((await fixture.writer.enqueue(mount)).ok).toBe(true);
      expect(
        (await fixture.writer.enqueue(memoryInput(1, ns))).ok,
      ).toBe(true);
      await fixture.writer.flush();
      fixture.commit("test: mount and memory in one namespace commit");
      await hub.check(ns);
      // The other namespace feed only observes its own repository HEAD.
      await hub.check(otherNs);

      await mountClient.waitFor((current) => current.events().length >= 1);
      await memoryClient.waitFor((current) => current.events().length >= 1);
      await new Promise((resolve) => setTimeout(resolve, 120));

      expect(mountClient.events().map((event) => event.table)).toEqual([
        FABRIC_MOUNT_TABLE,
      ]);
      expect(mountClient.events().map((event) => event.row)).toEqual([
        mount.record,
      ]);
      expect(memoryClient.events().map((event) => event.table)).toEqual([
        "memories",
      ]);
      expect(otherClient.events()).toHaveLength(0);
      expect(otherClient.text()).not.toContain(FABRIC_MOUNT_TABLE);
      expect(otherClient.text()).not.toContain("s-456");

      for (const client of [mountClient, memoryClient, otherClient]) {
        client.close();
      }
    },
    30_000,
  );

  it("fails closed on an invalid cursor with no fabricated mount event", async () => {
    const ns = uniqueNamespace();
    const fixture = createRealtimeFixture("duckbrain-fabric-mount-cursor-", {
      root: configNamespacesPath(),
      namespace: ns,
      commitOnFlush: false,
      writerOptions: { registry: writerRegistry(ns) },
    });
    fixtures.push(fixture);
    declareFabricMountTable(fixture.nsPath);
    const { hub, app } = await server();

    const client = await openSseClient(
      app.port,
      `/api/ns/${ns}/changes?${fabricMountChangesQuery()}&cursor=not-a-cursor`,
    );
    expect(client.status).toBe(400);
    expect(client.headers["content-type"]).toContain("application/json");
    const error = JSON.parse(client.text());
    expect(error.code).toBe("INVALID_CURSOR");
    expect(error.error).toContain("cursor");
    assertNoChangeFrames(client.text());
    client.close();

    // The route's failure is the existing RealtimeError surface: it is raised
    // before headers and delivers zero frames to the caller-provided sink.
    const sink = createRecordingSink();
    const rejected = hub.subscribe(
      {
        ns,
        principal: undefined,
        tables: [FABRIC_MOUNT_TABLE],
        ops: ["insert", "update", "delete"],
        cursor: "dbch1.not-canonical",
        sink,
      },
      () => undefined,
    );
    await expect(rejected).rejects.toBeInstanceOf(RealtimeError);
    await expect(rejected).rejects.toMatchObject({
      name: "RealtimeError",
      code: "INVALID_CURSOR",
      status: 400,
    });
    expect(sink.text()).toBe("");
    expect(sink.changeEvents()).toHaveLength(0);
    expect(hub.countFor(ns)).toBe(0);
  }, 30_000);
});
