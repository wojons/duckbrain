/**
 * DB-3: shared stdin/stdout helpers for hook processes.
 *
 * Claude Code pipes one JSON object to a hook on stdin. If a hook is invoked
 * manually without a pipe, waiting forever would be indistinguishable from a
 * blocked agent start, so stdin reads are bounded. Output writes are awaited so
 * process.exit() cannot truncate a large snapshot.
 */

const DEFAULT_INPUT_LIMIT_BYTES = 1_000_000;

export async function readStdinText({
  maxBytes = DEFAULT_INPUT_LIMIT_BYTES,
  timeoutMs = 1_000,
} = {}) {
  if (process.stdin.isTTY) return "";
  return new Promise((resolve, reject) => {
    let settled = false;
    let size = 0;
    const chunks = [];

    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      process.stdin.removeAllListeners("data");
      process.stdin.removeAllListeners("end");
      process.stdin.removeAllListeners("error");
      resolve(chunks.join(""));
    };

    const timer = setTimeout(finish, Math.max(1, timeoutMs));
    timer.unref?.();

    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (chunk) => {
      size += Buffer.byteLength(String(chunk));
      if (size <= maxBytes) chunks.push(String(chunk));
      else finish();
    });
    process.stdin.once("end", finish);
    process.stdin.once("error", (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(error);
    });
    process.stdin.resume();
  });
}

export async function readStdinJson() {
  const text = await readStdinText();
  if (!text.trim()) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export function writeStdout(text) {
  return new Promise((resolve, reject) => {
    process.stdout.write(text, (error) => {
      if (error) reject(error);
      else resolve();
    });
  });
}
