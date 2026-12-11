import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";

const root = path.resolve(__dirname, "../..");
const scratch = fs.mkdtempSync(path.join(root, ".scratch-stdout-test-"));
fs.mkdirSync(path.join(scratch, "home"));
const env = {
  ...process.env,
  HOME: path.join(scratch, "home"),
  DUCKBRAIN_NAMESPACES_PATH: path.join(scratch, "namespaces"),
  DUCKBRAIN_CONFIG_PATH: path.join(scratch, "config.json"),
};
const cli = path.join(root, "bin/duckbrain.js");

function run(...args: string[]) {
  return execFileSync(process.execPath, [cli, ...args], { cwd: root, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}

function sleepSync(ms: number) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

afterAll(() => {
  // CLI children can flush the scratch namespace git store (namespaces/default/.git)
  // briefly after their process exits, so a single rmSync can race a late write and
  // leave nested-repository residue in the repo (breaks gitreins verdict persistence).
  // Bounded retry, mirroring the drainAsyncCommits + removeTempDirSafely teardown
  // convention in src/cli/http-auth.test.ts.
  for (let attempt = 0; attempt < 12; attempt++) {
    try {
      fs.rmSync(scratch, { recursive: true, force: true });
      return;
    } catch {
      sleepSync(250);
    }
  }
  try {
    fs.rmSync(scratch, { recursive: true, force: true });
  } catch {
    // give up quietly: OS tmp cleanup owns it, and leaving it beats a red afterAll
  }
});

describe("DOGFOOD-032 read stdout", () => {
  it("pipes recall, list-keys, and search into a JSON parser", () => {
    run("namespace", "create", "default");
    run("namespace", "use", "default");
    run("remember", "/pm-stdout-1/", "--domain=raw_note", "--content={\"note\":\"stdoutprobe\"}", "--namespace=default", "--wait");
    for (const [args, check] of [
      [["recall", "--key=/pm-stdout-1/"], ".key == \"/pm-stdout-1/\""],
      [["list-keys"], ".keys | index(\"/pm-stdout-1/\") != null"],
      [["search", "stdoutprobe"], ".memories | any(.key == \"/pm-stdout-1/\")"],
    ] as const) {
      const cliResult = spawnSync(process.execPath, [cli, ...args], { cwd: root, env, encoding: "utf8" });
      expect(cliResult.status, cliResult.stderr).toBe(0);
      const parser = spawnSync("jq", ["-e", check], { input: cliResult.stdout, encoding: "utf8" });
      expect(parser.status, `${args[0]} stdout: ${cliResult.stdout}\n${parser.stderr}`).toBe(0);
    }
  }, 120_000);
});
