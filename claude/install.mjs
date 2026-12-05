#!/usr/bin/env node
/**
 * DB-3: install the DuckBrain hooks into one Claude Code settings file.
 *
 * This is the non-marketplace path: copy the runtime into a directory the user
 * owns, merge two managed hook entries into Claude Code's settings, and leave
 * every unrelated setting/hook untouched. Configuration contains no secret;
 * the API key is read from DUCKBRAIN_API_KEY at hook runtime.
 *
 *   node claude/install.mjs --namespace my-project
 *   node claude/install.mjs --namespace my-project --journal
 *   node claude/install.mjs --settings /tmp/claude/settings.json \
 *     --install-dir /tmp/claude/duckbrain-hooks --namespace demo --dry-run
 *   node claude/install.mjs --settings /tmp/claude/settings.json \
 *     --install-dir /tmp/claude/duckbrain-hooks --uninstall
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const PLUGIN_DIR = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_URL = "http://127.0.0.1:3000";
const HOOK_FILES = {
  sessionStart: "duckbrain-session-start.mjs",
  journalStop: "duckbrain-journal-stop.mjs",
};
const MANAGED_RE = /duckbrain-(?:session-start|journal-stop)\.mjs/;
const INSTALL_MARKER = ".duckbrain-install.json";

function usage() {
  return `Install DuckBrain session-start memory hooks for Claude Code.

Usage:
  node claude/install.mjs --namespace <name> [options]
  node claude/install.mjs --uninstall [options]

Options:
  --namespace <name>   DuckBrain namespace (required on first install)
  --url <url>          DuckBrain HTTP base URL (default ${DEFAULT_URL})
  --keywords <a,b>     Keywords for the snapshot hit section
  --journal            Enable the opt-in Stop-hook decision journal
  --no-journal         Disable the journal (keeps the hook installed)
  --settings <path>    Claude settings file (default $CLAUDE_CONFIG_DIR/settings.json
                       or ~/.claude/settings.json)
  --install-dir <dir>  Where hook runtime files are copied
                       (default <settings-dir>/duckbrain-hooks)
  --dry-run            Print the plan; write nothing
  --uninstall          Remove managed hooks and the installed runtime
  -h, --help           Show this help

Environment:
  DUCKBRAIN_API_KEY    Read by the hooks at runtime; never written to disk.
  DUCKBRAIN_TOKEN      Fallback spelling accepted by the hooks.
`;
}

function fail(message) {
  process.stderr.write(`duckbrain install: ${message}\n`);
  return 2;
}

function parseArgs(argv) {
  const options = { journal: undefined };
  const valueFlags = new Map([
    ["--namespace", "namespace"],
    ["--url", "url"],
    ["--keywords", "keywords"],
    ["--settings", "settings"],
    ["--install-dir", "installDir"],
  ]);

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "-h" || arg === "--help") {
      options.help = true;
      continue;
    }
    if (arg === "--journal") {
      options.journal = true;
      continue;
    }
    if (arg === "--no-journal") {
      options.journal = false;
      continue;
    }
    if (arg === "--dry-run") {
      options.dryRun = true;
      continue;
    }
    if (arg === "--uninstall") {
      options.uninstall = true;
      continue;
    }

    if (arg.startsWith("--") && arg.includes("=")) {
      const [flag, ...rest] = arg.split("=");
      const key = valueFlags.get(flag);
      if (!key) throw new Error(`unknown option ${flag}`);
      options[key] = rest.join("=");
      continue;
    }

    const key = valueFlags.get(arg);
    if (!key) throw new Error(`unknown argument ${arg}`);
    const value = argv[index + 1];
    if (value === undefined || value.startsWith("--")) {
      throw new Error(`${arg} requires a value`);
    }
    options[key] = value;
    index += 1;
  }
  return options;
}

function readJsonObject(file, fallback) {
  if (!fs.existsSync(file)) return fallback;
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (error) {
    throw new Error(
      `cannot parse ${file}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`${file} must contain a JSON object`);
  }
  return parsed;
}

function writeJsonAtomic(file, value) {
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true });
  const mode = fs.existsSync(file) ? fs.statSync(file).mode & 0o777 : 0o600;
  const temp = path.join(dir, `.${path.basename(file)}.tmp-${process.pid}`);
  fs.writeFileSync(temp, `${JSON.stringify(value, null, 2)}\n`, { mode });
  fs.renameSync(temp, file);
}

function backupOnce(file) {
  if (!fs.existsSync(file)) return;
  const backup = `${file}.duckbrain-backup`;
  if (!fs.existsSync(backup)) fs.copyFileSync(file, backup);
}

function isManagedHook(hook) {
  if (!hook || typeof hook !== "object") return false;
  const fields = [hook.command];
  if (Array.isArray(hook.args)) fields.push(...hook.args);
  return MANAGED_RE.test(fields.filter(Boolean).join(" "));
}

/**
 * Remove only our hook commands. A user may have added their own command to
 * the same group; that group survives with the foreign hook intact.
 */
function stripManagedGroups(groups) {
  if (!Array.isArray(groups)) return [];
  const out = [];
  for (const group of groups) {
    if (!group || typeof group !== "object" || !Array.isArray(group.hooks)) {
      out.push(group);
      continue;
    }
    const hooks = group.hooks.filter((hook) => !isManagedHook(hook));
    if (hooks.length > 0) out.push({ ...group, hooks });
  }
  return out;
}

function removeManagedHooks(settings) {
  const next = JSON.parse(JSON.stringify(settings));
  if (!next.hooks || typeof next.hooks !== "object" || Array.isArray(next.hooks)) {
    return next;
  }
  for (const event of Object.keys(next.hooks)) {
    if (!Array.isArray(next.hooks[event])) continue;
    next.hooks[event] = stripManagedGroups(next.hooks[event]);
    if (next.hooks[event].length === 0) delete next.hooks[event];
  }
  if (Object.keys(next.hooks).length === 0) delete next.hooks;
  return next;
}

function hookGroup(installDir, hookFile, timeout) {
  return {
    hooks: [
      {
        type: "command",
        // Absolute node + args[]. Claude Code's args form is shell-free, so
        // paths containing spaces/apostrophes need no quoting games.
        command: process.execPath,
        args: [path.join(installDir, "hooks", hookFile)],
        timeout,
      },
    ],
  };
}

function installManagedHooks(settings, installDir) {
  const next = JSON.parse(JSON.stringify(settings));
  if (!next.hooks || typeof next.hooks !== "object" || Array.isArray(next.hooks)) {
    next.hooks = {};
  }
  const sessionStart = stripManagedGroups(next.hooks.SessionStart);
  const stop = stripManagedGroups(next.hooks.Stop);
  next.hooks.SessionStart = [
    ...sessionStart,
    hookGroup(installDir, HOOK_FILES.sessionStart, 10),
  ];
  // The installed Stop hook is inert until journal:true. Keeping it present
  // means no reinstall is needed when the user opts in later.
  next.hooks.Stop = [
    ...stop,
    hookGroup(installDir, HOOK_FILES.journalStop, 15),
  ];
  return next;
}

function looksLikeDuckbrainRuntime(installDir) {
  return (
    Object.values(HOOK_FILES).every((file) =>
      fs.existsSync(path.join(installDir, "hooks", file)),
    ) &&
    fs.existsSync(path.join(installDir, "lib", "session-snapshot.mjs"))
  );
}

function assertSafeInstallDir(installDir, action) {
  if (installDir === path.parse(installDir).root) {
    throw new Error(`refusing to ${action} the filesystem root`);
  }
  if (!fs.existsSync(installDir)) return;
  const real = fs.realpathSync(installDir);
  if (real === path.parse(real).root || real === path.resolve(os.homedir())) {
    throw new Error(`refusing to use unsafe --install-dir ${installDir}`);
  }
  const stat = fs.statSync(real);
  if (!stat.isDirectory()) {
    throw new Error(`--install-dir is not a directory: ${installDir}`);
  }
  if (fs.existsSync(path.join(installDir, INSTALL_MARKER))) return;
  // Accept a runtime copied by an earlier release that predates the marker;
  // the file layout is distinctive enough to establish ownership.
  if (looksLikeDuckbrainRuntime(installDir)) return;
  if (fs.readdirSync(installDir).length === 0) return;
  throw new Error(
    `refusing to ${action} ${installDir}: existing non-DuckBrain directory ` +
      `(missing ${INSTALL_MARKER})`,
  );
}

function copyRuntime(installDir) {
  if (path.resolve(PLUGIN_DIR) === path.resolve(installDir)) return;
  fs.mkdirSync(installDir, { recursive: true });
  // Ownership marker: uninstall/refresh may only delete a directory this
  // installer created. Written before the copy so an interrupted install is
  // still recognisably ours on the next run.
  fs.writeFileSync(
    path.join(installDir, INSTALL_MARKER),
    `${JSON.stringify({ runtime: "duckbrain-claude-hooks", version: 1 })}\n`,
    { mode: 0o600 },
  );
  for (const entry of ["hooks", "lib"]) {
    const source = path.join(PLUGIN_DIR, entry);
    if (!fs.existsSync(source)) {
      throw new Error(`plugin runtime is incomplete: missing ${source}`);
    }
    const target = path.join(installDir, entry);
    fs.rmSync(target, { recursive: true, force: true });
    fs.cpSync(source, target, { recursive: true });
  }
  const readme = path.join(PLUGIN_DIR, "README.md");
  if (fs.existsSync(readme)) {
    fs.copyFileSync(readme, path.join(installDir, "README.md"));
  }
  for (const hookFile of Object.values(HOOK_FILES)) {
    fs.chmodSync(path.join(installDir, "hooks", hookFile), 0o755);
  }
}

function splitKeywords(value) {
  if (value === undefined || value === null) return [];
  const source = Array.isArray(value) ? value.join(",") : String(value);
  const out = [];
  const seen = new Set();
  for (const raw of source.split(",")) {
    const keyword = raw.trim();
    if (!keyword) continue;
    if (seen.has(keyword.toLowerCase())) continue;
    seen.add(keyword.toLowerCase());
    out.push(keyword);
  }
  return out;
}

function parseBoolean(value, fallback) {
  if (value === undefined || value === null || value === "") return fallback;
  if (typeof value === "boolean") return value;
  const normalized = String(value).trim().toLowerCase();
  if (["1", "true", "yes", "on"].includes(normalized)) return true;
  if (["0", "false", "no", "off"].includes(normalized)) return false;
  return fallback;
}

function buildConfig(existing, options, namespace, url) {
  const config = { ...existing };
  config.namespace = namespace;
  config.url = url;
  config.journal =
    options.journal !== undefined
      ? options.journal
      : parseBoolean(existing.journal, false);
  const keywords = splitKeywords(
    options.keywords !== undefined ? options.keywords : existing.keywords,
  );
  config.keywords = keywords.length > 0 ? keywords : [namespace];
  // Enforce the environment-only credential contract even when an older
  // hand-written config is being refreshed.
  for (const secret of [
    "apiKey",
    "api_key",
    "token",
    "apiToken",
    "authorization",
    "password",
  ]) {
    delete config[secret];
  }
  return config;
}

function validateUrl(raw) {
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error(`invalid --url value: ${raw}`);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(`--url must be http(s), got ${parsed.protocol}`);
  }
  return raw.replace(/\/+$/, "");
}

function printDryRun({ settingsPath, installDir, settings, config, uninstall }) {
  process.stdout.write(
    `${uninstall ? "DRY RUN — would uninstall" : "DRY RUN — would install"} DuckBrain Claude hooks\n`,
  );
  process.stdout.write(`  settings: ${settingsPath}\n`);
  process.stdout.write(`  runtime:  ${installDir}\n`);
  if (!uninstall) {
    process.stdout.write(`  namespace: ${config.namespace}\n`);
    process.stdout.write(`  url: ${config.url}\n`);
    process.stdout.write(`  journal: ${config.journal ? "enabled" : "disabled"}\n`);
    process.stdout.write(
      `  hooks: SessionStart + Stop (managed entries replaced in place)\n`,
    );
  }
  process.stdout.write(`${JSON.stringify(settings, null, 2)}\n`);
}

function run(argv) {
  let options;
  try {
    options = parseArgs(argv);
  } catch (error) {
    return fail(error instanceof Error ? error.message : String(error));
  }

  if (options.help) {
    process.stdout.write(usage());
    return 0;
  }

  const claudeDir = process.env.CLAUDE_CONFIG_DIR
    ? path.resolve(process.env.CLAUDE_CONFIG_DIR)
    : path.join(os.homedir(), ".claude");
  const settingsPath = path.resolve(
    options.settings || path.join(claudeDir, "settings.json"),
  );
  const installDir = path.resolve(
    options.installDir || path.join(path.dirname(settingsPath), "duckbrain-hooks"),
  );

  try {
    assertSafeInstallDir(installDir, options.uninstall ? "remove" : "write into");
  } catch (error) {
    return fail(error instanceof Error ? error.message : String(error));
  }
  if (!options.uninstall && path.resolve(PLUGIN_DIR) === installDir) {
    return fail("--install-dir must be separate from the plugin source directory");
  }

  let settings;
  try {
    settings = readJsonObject(settingsPath, {});
    if (
      settings.hooks !== undefined &&
      (!settings.hooks ||
        typeof settings.hooks !== "object" ||
        Array.isArray(settings.hooks))
    ) {
      throw new Error(`${settingsPath}: "hooks" must be a JSON object`);
    }
  } catch (error) {
    return fail(error instanceof Error ? error.message : String(error));
  }

  if (options.uninstall) {
    const next = removeManagedHooks(settings);
    const changed = JSON.stringify(next) !== JSON.stringify(settings);
    if (options.dryRun) {
      printDryRun({
        settingsPath,
        installDir,
        settings: next,
        config: {},
        uninstall: true,
      });
      return 0;
    }
    if (changed) {
      backupOnce(settingsPath);
      writeJsonAtomic(settingsPath, next);
    }
    fs.rmSync(installDir, { recursive: true, force: true });
    process.stdout.write(
      `Removed DuckBrain hooks from ${settingsPath} and ${installDir}\n`,
    );
    return 0;
  }

  const configPath = path.join(installDir, "config.json");
  let existingConfig = {};
  try {
    existingConfig = readJsonObject(configPath, {});
  } catch (error) {
    return fail(error instanceof Error ? error.message : String(error));
  }

  const namespace = String(
    options.namespace ?? existingConfig.namespace ?? "",
  ).trim();
  if (!namespace) {
    return fail("--namespace is required on first install");
  }

  let url;
  let config;
  try {
    url = validateUrl(
      String(options.url ?? existingConfig.url ?? DEFAULT_URL).trim(),
    );
    config = buildConfig(existingConfig, options, namespace, url);
  } catch (error) {
    return fail(error instanceof Error ? error.message : String(error));
  }

  const nextSettings = installManagedHooks(settings, installDir);

  if (options.dryRun) {
    printDryRun({
      settingsPath,
      installDir,
      settings: nextSettings,
      config,
      uninstall: false,
    });
    return 0;
  }

  try {
    copyRuntime(installDir);
    writeJsonAtomic(configPath, config);
    if (JSON.stringify(nextSettings) !== JSON.stringify(settings)) {
      backupOnce(settingsPath);
      writeJsonAtomic(settingsPath, nextSettings);
    }
  } catch (error) {
    return fail(error instanceof Error ? error.message : String(error));
  }

  process.stdout.write("Installed DuckBrain Claude Code hooks.\n");
  process.stdout.write(`  settings: ${settingsPath}\n`);
  process.stdout.write(`  runtime:  ${installDir}\n`);
  process.stdout.write(`  namespace: ${namespace}\n`);
  process.stdout.write(`  journal: ${config.journal ? "enabled" : "disabled"}\n`);
  process.stdout.write(
    "  auth: DUCKBRAIN_API_KEY (read from the environment; not stored)\n",
  );
  if (!process.env.DUCKBRAIN_API_KEY && !process.env.DUCKBRAIN_TOKEN) {
    process.stdout.write(
      "  note: export DUCKBRAIN_API_KEY before launching Claude Code if the daemon uses --auth=apikey\n",
    );
  }
  process.stdout.write(
    `Restart Claude Code. Uninstall: node claude/install.mjs --settings '${settingsPath}' --install-dir '${installDir}' --uninstall\n`,
  );
  return 0;
}

try {
  process.exitCode = run(process.argv.slice(2));
} catch (error) {
  process.stderr.write(
    `duckbrain install: ${error instanceof Error ? error.message : String(error)}\n`,
  );
  process.exitCode = 1;
}
