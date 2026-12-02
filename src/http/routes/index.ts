/**
 * HTTP Routes Barrel File
 *
 * Central export point for all API route modules.
 */

// Route modules will be exported here once created
export { createMemoryRoutes } from "./memories";
export { createKeyRoutes } from "./keys";
export { createNamespaceRoutes } from "./namespaces";
export { createEventsRoutes } from "./events";
export { createCompactionRoutes } from "./compaction";
export { createTableRoutes, createNamespaceOpenApiRoutes } from "./tables";
// QUERY-HTTP-001: POST /api/ns/:ns/query (read-only SQL + raw-SQL grant)
export { createQueryRoutes } from "./query";
export { createRealtimeRoutes, REALTIME_ROUTE_PATH } from "./realtime";
// OBS-DUCKBRAIN-001: read-ledger query routes (additive export)
export { createReadsRoutes } from "./reads";
// DF-2026-28: Memory Fabric route family (/api/fabric/v1/*)
export { createFabricRoutes, fabricVersionGuard } from "./fabric";
// AUTH-TOKEN-MINT-001: admin-only API token management (/api/admin/tokens)
export {
  createAdminTokenRoutes,
  type AdminTokenRoutesOptions,
  type WritableTokenStore,
} from "./adminTokens";
