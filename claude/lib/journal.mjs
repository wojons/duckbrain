/**
 * DB-3: opt-in Stop-hook journal.
 *
 * Claude Code's Stop hook gives us a bounded, no-manual-call moment to persist
 * what the session decided. This module mirrors the repo's existing
 * `src/cli/session-distiller.ts` record contract so non-Hermes sessions land in
 * the same `/session/<date>/<session>/<hash16>` shape, under `raw_note`, with
 * `attributes.record_type` naming the memory class.
 *
 * Guarantees:
 *   - opt-in only (config.journal / DUCKBRAIN_HOOK_JOURNAL), because a Stop
 *     hook that writes by default is surprising;
 *   - bounded: tail-read of the transcript, newest assistant messages first,
 *     at most MAX_RECORDS_PER_RUN new records, one overall request deadline;
 *   - idempotent: deterministic keys + exact-key GET. A rerun over unchanged
 *     statements writes zero new records;
 *   - redacted: the same token/key patterns as session-distiller;
 *   - silent: the caller never prints on failure (debug is opt-in stderr).
 */
import crypto from "node:crypto";
import fsp from "node:fs/promises";
import {
  DEFAULT_TIMEOUT_MS,
} from "./config.mjs";
import { buildApiUrl, requestJson } from "./http.mjs";

export const MAX_TRANSCRIPT_BYTES = 2 * 1024 * 1024;
export const MAX_TEXT_MESSAGES = 8;
export const MAX_RECORDS_PER_RUN = 5;
export const MAX_CANDIDATES = 20;
export const STATEMENT_CAP = 240;
export const MIN_STATEMENT_CHARS = 20;
export const RECORD_DOMAIN = "raw_note";
export const RECORD_SOURCE = "claude-code";

const DECISION_RE =
  /\b(decided|decision|we(?:'ll| will) go with|going with|final (?:answer|call|decision)|chose|chosen|locked in|agreed(?: to| on)?)\b/i;
const FINDING_RE =
  /\b(verified|confirmed|proven|tests? pass(?:ed)?|all green|green across|measured|evidence shows|root cause)\b/i;
const OPEN_ITEM_RE =
  /\b(TODO|FIXME|follow[- ]?up|still open|unresolved|next step|remaining|blocked)\b/i;

export function redactSecrets(text) {
  let out = text;
  out = out.replace(
    /\b(api[_-]?key|apikey|access[_-]?token|auth[_-]?token|token|password|passwd|secret|client[_-]?secret|private[_-]?key|authorization)\b(\s*[:=]\s*)("?)[^\s"']+/gi,
    "$1$2[REDACTED]",
  );
  out = out.replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer [REDACTED]");
  out = out.replace(/\bsk-[A-Za-z0-9_-]{8,}\b/g, "[REDACTED]");
  out = out.replace(/\bAKIA[0-9A-Z]{16}\b/g, "[REDACTED]");
  out = out.replace(/\bxox[baprs]-[A-Za-z0-9-]+\b/g, "[REDACTED]");
  out = out.replace(
    /\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g,
    "[REDACTED]",
  );
  out = out.replace(/\b[0-9a-f]{64,}\b/gi, "[REDACTED]");
  return out;
}

export function classifyStatement(line) {
  if (DECISION_RE.test(line)) return "decision";
  if (FINDING_RE.test(line)) return "finding";
  if (OPEN_ITEM_RE.test(line)) return "open_item";
  return null;
}

function sha256(text) {
  return crypto.createHash("sha256").update(text, "utf8").digest("hex");
}

function sanitizeKeyFragment(fragment) {
  return fragment.replace(/[^a-zA-Z0-9._-]/g, "_");
}

function clampDeadline(timeoutMs) {
  return Math.max(50, Number(timeoutMs) || DEFAULT_TIMEOUT_MS);
}

/**
 * Read only the tail of a transcript. Claude transcripts can grow large over a
 * long session; the newest records live at the end and the Stop hook has a
 * strict latency budget.
 */
export async function readTranscriptTail(
  filePath,
  maxBytes = MAX_TRANSCRIPT_BYTES,
) {
  const handle = await fsp.open(filePath, "r");
  try {
    const stat = await handle.stat();
    if (!stat.isFile()) return "";
    const start = Math.max(0, stat.size - maxBytes);
    const length = stat.size - start;
    if (length <= 0) return "";
    const buffer = Buffer.alloc(length);
    let offset = 0;
    while (offset < length) {
      const { bytesRead } = await handle.read(
        buffer,
        offset,
        length - offset,
        start + offset,
      );
      if (bytesRead === 0) break;
      offset += bytesRead;
    }
    let text = buffer.subarray(0, offset).toString("utf8");
    if (start > 0) {
      const newline = text.indexOf("\n");
      text = newline >= 0 ? text.slice(newline + 1) : "";
    }
    return text;
  } finally {
    await handle.close();
  }
}

function textParts(content) {
  if (typeof content === "string") return [content];
  if (!Array.isArray(content)) return [];
  const out = [];
  for (const block of content) {
    if (!block || typeof block !== "object") continue;
    if (block.type === "text" && typeof block.text === "string") {
      out.push(block.text);
    }
  }
  return out;
}

/** Parse the assistant text blocks from a Claude Code JSONL transcript tail. */
export function assistantTextsFromTranscript(transcriptText) {
  const texts = [];
  if (!transcriptText) return texts;
  for (const line of transcriptText.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    let event;
    try {
      event = JSON.parse(trimmed);
    } catch {
      continue;
    }
    if (!event || typeof event !== "object") continue;
    const role = event.message?.role ?? event.role;
    if (event.type !== "assistant" && role !== "assistant") continue;
    const content = event.message?.content ?? event.content;
    const text = textParts(content).join("\n").trim();
    if (text) texts.push(text);
  }
  return texts;
}

/**
 * Extract newest-first, hash-keyed records from assistant text.
 *
 * Newest-first matters for a Stop hook: a long session accumulates decisions,
 * and always re-scanning the oldest lines would pin every future run to the
 * first MAX_RECORDS decisions. Reversing both message and line order lets a
 * later Stop pick up what was just decided while exact-key skip keeps reruns
 * idempotent.
 */
export function extractJournalCandidates({
  texts,
  sessionId,
  sessionDate,
  maxCandidates = MAX_CANDIDATES,
}) {
  const records = [];
  const seen = new Set();
  const safeSid = sanitizeKeyFragment(sessionId || "unknown");
  const sourceTexts = Array.isArray(texts)
    ? texts.slice(-MAX_TEXT_MESSAGES)
    : [];

  for (
    let textIndex = sourceTexts.length - 1;
    textIndex >= 0 && records.length < maxCandidates;
    textIndex -= 1
  ) {
    const message = sourceTexts[textIndex];
    if (typeof message !== "string" || !message.trim()) continue;
    const messageHash = sha256(`assistant\n${message}`);
    const lines = message.split("\n");
    for (
      let lineIndex = lines.length - 1;
      lineIndex >= 0 && records.length < maxCandidates;
      lineIndex -= 1
    ) {
      const line = lines[lineIndex].trim();
      if (line.length < MIN_STATEMENT_CHARS) continue;
      const recordType = classifyStatement(line);
      if (!recordType) continue;
      let statement = redactSecrets(line);
      if (statement.length > STATEMENT_CAP) {
        statement = `${statement.slice(0, STATEMENT_CAP - 1)}…`;
      }
      const dedupe = `${recordType}\u0000${statement}`;
      if (seen.has(dedupe)) continue;
      seen.add(dedupe);
      const keySuffix = sha256(
        `${messageHash}:${recordType}:${statement}`,
      ).slice(0, 16);
      records.push({
        key: `/session/${sessionDate}/${safeSid}/${keySuffix}`,
        recordType,
        statement,
        messageHash,
        sessionId: sessionId || "unknown",
        sessionDate,
      });
    }
  }
  return records;
}

function encodeKeyPath(key) {
  return key
    .replace(/^\/+/, "")
    .split("/")
    .map((part) => encodeURIComponent(part))
    .join("/");
}

/**
 * Write new journal records through the HTTP API.
 *
 * @returns {Promise<{written:number, skippedExisting:number, candidates:number, error?:string}>}
 */
export async function journalTranscript({
  transcriptText,
  sessionId,
  sessionDate = new Date().toISOString().slice(0, 10),
  namespace,
  baseUrl,
  apiKey = "",
  timeoutMs = DEFAULT_TIMEOUT_MS,
}) {
  const texts = assistantTextsFromTranscript(transcriptText);
  const candidates = extractJournalCandidates({
    texts,
    sessionId,
    sessionDate,
  });
  const deadline = Date.now() + clampDeadline(timeoutMs);
  let written = 0;
  let skippedExisting = 0;

  for (const record of candidates) {
    if (written >= MAX_RECORDS_PER_RUN) break;
    const remaining = deadline - Date.now();
    if (remaining < 50) break;

    try {
      const keyUrl = buildApiUrl(
        baseUrl,
        `/api/memories/key/${encodeKeyPath(record.key)}`,
        { namespace },
      );
      const existing = await requestJson(keyUrl, {
        apiKey,
        timeoutMs: remaining,
        allowStatuses: [404],
      });
      if (existing.status !== 404) {
        skippedExisting += 1;
        continue;
      }

      const postUrl = buildApiUrl(baseUrl, "/api/memories", { namespace });
      const postRemaining = deadline - Date.now();
      if (postRemaining < 50) break;
      await requestJson(postUrl, {
        apiKey,
        timeoutMs: postRemaining,
        method: "POST",
        body: {
          key: record.key,
          domain: RECORD_DOMAIN,
          content: record.statement,
          attributes: {
            session_id: record.sessionId,
            session_date: record.sessionDate,
            session_source: RECORD_SOURCE,
            record_type: record.recordType,
            memory_class: record.recordType,
            message_hash: record.messageHash,
            distilled_by: "claude-code-journal-hook",
          },
        },
      });
      written += 1;
    } catch (error) {
      // Daemon down / auth refused / malformed response: stop this run, stay
      // silent. The next Stop retries the same deterministic keys.
      return {
        written,
        skippedExisting,
        candidates: candidates.length,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  return { written, skippedExisting, candidates: candidates.length };
}
