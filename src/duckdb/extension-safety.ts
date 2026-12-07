/**
 * DuckDB config for connections that INSTALL/LOAD native extensions
 * (`fts`, `httpfs`) — BUG-039.
 *
 * WHY THIS EXISTS — upstream duckdb 1.4.4 heap corruption in the extension
 * signature verifier.
 *
 * Every INSTALL/LOAD of a signed external extension runs DuckDB's
 * signature verification (ExtensionHelper::CheckExtensionSignature /
 * CheckExtensionBufferSignature), which hashes the whole extension binary
 * with one std::thread per MiB (ComputeHashesOnSegments over
 * ComputeSHA256FileSegment / ComputeSHA256Buffer — the mbedtls
 * MbedTlsWrapper::ComputeSha256Hash frames). In duckdb 1.4.4 that verifier
 * corrupts process memory (measured on this codebase, 2026-12-06):
 *
 *   - Any process whose DuckDB extension cache was NOT created by this
 *     exact install (every fresh/isolated HOME — CI runners, judges, scratch
 *     daemons, fresh installs) aborts DETERMINISTICALLY during the first
 *     extension load: either `*** stack smashing detected ***` inside
 *     MbedTlsWrapper::ComputeSha256Hash or a glibc `malloc.c:2371
 *     (sysmalloc)` heap assertion. Repro matrix: 0/4 daemons survived with
 *     an isolated empty HOME, 0/4 with a pre-seeded extension cache; the
 *     abort fired with or without any HTTP traffic.
 *   - A long-lived HOME whose cache duckdb itself populated (the production
 *     daemon's ~/.duckdb) happens to survive, which is why this stayed
 *     invisible in production until a scratch/isolated-HOME daemon was
 *     booted (DB-5's suite, every judge, every CI runner).
 *   - The node binding is PINNED at 1.4.4 — no newer duckdb npm release
 *     exists to upgrade to (npm `duckdb` tops out at 1.4.4), so the
 *     upstream fix cannot be adopted.
 *
 * The verifier is gated by `allow_unsigned_extensions` in duckdb 1.4.4
 * (extension_load.cpp: `if (!db.config.options.allow_unsigned_extensions)
 * signature_valid = CheckExtensionSignature(...)`; extension_install.cpp
 * gates the install-time buffer verification the same way). Setting it to
 * true on the connections below SKIPS the corrupting verifier entirely.
 *
 * SECURITY NOTE (deliberate, disclosed trade-off): with this flag the
 * connection will dlopen an extension binary found in the extension cache
 * without re-verifying its DuckDB signature. The cache directory lives in
 * the operator's own HOME — anyone who can write there already owns the
 * process (they can edit this source). Downloads still go to the official
 * extension repository over HTTPS via duckdb's own INSTALL. The alternative
 * is a daemon-killing native abort on every fresh environment, which is
 * strictly worse. The namespace singleton connection deliberately does NOT
 * get this config: it never loads extensions (see connection.ts) and keeps
 * the stricter default.
 */

/**
 * Config for DuckDB connections that INSTALL/LOAD native extensions.
 * Values are strings — the node binding takes Record<string, string>.
 */
export const EXTENSION_LOAD_DB_CONFIG: Record<string, string> = {
  threads: "1",
  allow_unsigned_extensions: "true",
};
